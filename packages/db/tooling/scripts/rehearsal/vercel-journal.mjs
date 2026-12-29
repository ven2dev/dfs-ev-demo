// Durable intent log for two deployments and two exact-branch Secret bindings.
// No PlanetScale transport, credentials, values, URLs, or ambient account calls.
import fs from 'node:fs';
import {check,exactKeys,privateFile,privateWrite,text,Refusal} from './private-command.mjs';
import {BRANCHES} from './contracts.mjs';
const slots=['deployment-0','deployment-1','DATABASE_URL','DATABASE_URL_UNPOOLED'];
const isBinding=s=>s.startsWith('DATABASE_URL');
function metadata(slot,m,run,project) {
  const keys=isBinding(slot)?['id','key','type','target','gitBranch','createdAt','updatedAt']:
    ['id','projectId','target','gitBranch','createdAt','updatedAt','runNonce'];
  // Project only known metadata; values returned by an API are never persisted.
  const out=Object.fromEntries(keys.map(k=>[k,m?.[k]]));
  text(out.id);
  check(out.gitBranch===BRANCHES.rehearsal && Number.isSafeInteger(out.createdAt) &&
    out.createdAt>0 && out.updatedAt===out.createdAt,'JOURNAL_METADATA');
  if(isBinding(slot))check(out.key===slot && out.type==='sensitive' &&
    JSON.stringify(out.target)==='["preview"]','JOURNAL_METADATA');
  else check(out.projectId===project && out.target==='preview' && out.runNonce===run,'JOURNAL_METADATA');
  return out;
}
export function openVercelJournal314(file,{runNonce,projectId,create=false}) {
  check(/^[a-f0-9]{32}$/.test(runNonce),'RUN_NONCE');text(projectId);
  if(create)privateWrite(file,JSON.stringify({state:'OPEN',runNonce,projectId})+'\n');
  const lock=file+'.writer';
  const acquire=()=>{
    try{return fs.openSync(lock,'wx',0o600);}
    catch(e){if(e.code==='EEXIST')throw new Refusal('JOURNAL_CONCURRENT_WRITER');throw e;}
  };
  const release=fd=>{try{fs.closeSync(fd);}finally{fs.unlinkSync(lock);}};
  // A crashed writer's lock is never silently stolen. The owner reconciles the
  // private intent log before any further operation, preventing duplicate writes.
  const opening=acquire();let observed;
  try{observed=privateFile(file);}finally{release(opening);}
  const parse=bytes=>{
    check(bytes.toString('utf8').endsWith('\n'),'JOURNAL_TRUNCATED');
    try{return bytes.toString('utf8').slice(0,-1).split('\n').map(l=>JSON.parse(l));}
    catch{throw new Refusal('JOURNAL_JSON');}
  };
  const lines=parse(observed);
  const first=lines.shift();exactKeys(first,['state','runNonce','projectId']);
  check(first.state==='OPEN'&&first.runNonce===runNonce&&first.projectId===projectId,'JOURNAL_IDENTITY');
  const current=new Map();let uncertain=false;
  function apply(e) {
    check(slots.includes(e.slot),'JOURNAL_SLOT');
    const prev=current.get(e.slot);
    if(e.state==='INTENT') {exactKeys(e,['state','slot']);check(!prev && !uncertain,'JOURNAL_FORWARD_REFUSED');}
    else if(e.state==='CREATED') {exactKeys(e,['state','slot','metadata']);check(prev?.state==='INTENT','JOURNAL_TRANSITION');
      e={...e,metadata:metadata(e.slot,e.metadata,runNonce,projectId)};}
    else if(e.state==='UNKNOWN') {exactKeys(e,Object.hasOwn(e,'resourceId')?['state','slot','resourceId']:['state','slot']);
      if(Object.hasOwn(e,'resourceId'))text(e.resourceId);
      check(prev && prev.state!=='ABSENT','JOURNAL_TRANSITION');uncertain=true;e={...e,...(prev.metadata?{metadata:prev.metadata}:{})};}
    else if(e.state==='DELETE_INTENT') {exactKeys(e,['state','slot']);check(prev?.state==='CREATED','JOURNAL_TRANSITION');e={...e,metadata:prev.metadata};}
    else if(e.state==='ABSENT') {exactKeys(e,['state','slot']);check(prev?.state==='DELETE_INTENT','JOURNAL_TRANSITION');}
    else check(false,'JOURNAL_TRANSITION');
    current.set(e.slot,e);
  }
  for(const line of lines)apply(line);
  if([...current.values()].some(e=>['INTENT','DELETE_INTENT'].includes(e.state)))uncertain=true;
  let poisoned=false;
  function assertFresh() {
    check(!poisoned,'JOURNAL_WRITE_UNKNOWN');
    const bytes=privateFile(file);parse(bytes);
    check(bytes.equals(observed),'JOURNAL_STALE_WRITER');
  }
  function append(e) {
    const writer=acquire();
    try{
      assertFresh();
      // Validate before writing. If durable append fails, this handle is poisoned
      // and cannot make any further hosted-write decision.
      apply(e);let fd;
      try{
        fd=fs.openSync(file,'a');fs.writeFileSync(fd,JSON.stringify(e)+'\n');fs.fsyncSync(fd);
        fs.closeSync(fd);fd=undefined;observed=privateFile(file);
      } catch{poisoned=true;throw new Refusal('JOURNAL_WRITE_UNKNOWN');}
      finally{if(fd!==undefined)fs.closeSync(fd);}
    } finally{release(writer);}
  }
  return {
    intent(slot){append({state:'INTENT',slot});},
    created(slot,m){
      let validated;
      try{validated=metadata(slot,m,runNonce,projectId);}
      catch{
        // A provider may have created the object even when its metadata is bad.
        // Persist only a validated ID so the owner can reconcile it manually.
        let resourceId;try{resourceId=text(m?.id);}catch{/* No trustworthy ID. */}
        append({state:'UNKNOWN',slot,...(resourceId?{resourceId}:{})});
        throw new Refusal('JOURNAL_METADATA');
      }
      append({state:'CREATED',slot,metadata:validated});
    },
    unknown(slot){append({state:'UNKNOWN',slot});},
    snapshot(){assertFresh();return structuredClone([...current].map(([slot,e])=>({slot,...e})));},
    async cleanup(provider) {
      assertFresh();
      // Incomplete pagination or an unknown create requires owner reconciliation,
      // not a broad branch wipe or a forward retry.
      check(!uncertain && [...current.values()].every(e=>['CREATED','ABSENT'].includes(e.state)),'CLEANUP_UNKNOWN');
      const list=async()=>{const r=await provider.list();check(r?.complete===true &&
        Array.isArray(r.bindings)&&Array.isArray(r.deployments),'CLEANUP_INCOMPLETE');return r;};
      const inventory=await list();
      // Validate ALL recorded objects before deleting any one of them.
      for(const [slot,e] of current)if(e.state==='CREATED') {
        const rows=(isBinding(slot)?inventory.bindings:inventory.deployments).filter(r=>r.id===e.metadata.id);
        check(rows.length===1 && JSON.stringify(metadata(slot,rows[0],runNonce,projectId))===JSON.stringify(e.metadata),'CLEANUP_CHANGED');
      }
      for(const [slot,e] of [...current])if(e.state==='CREATED') {
        append({state:'DELETE_INTENT',slot});
        try {await provider.remove(isBinding(slot)?'binding':'deployment',e.metadata.id);}
        catch {append({state:'UNKNOWN',slot});check(false,'CLEANUP_UNKNOWN');}
        let after;
        try{after=await list();}
        catch{append({state:'UNKNOWN',slot});check(false,'CLEANUP_UNKNOWN');}
        if((isBinding(slot)?after.bindings:after.deployments).some(r=>r.id===e.metadata.id)) {
          append({state:'UNKNOWN',slot});check(false,'CLEANUP_NOT_ABSENT');
        }
        append({state:'ABSENT',slot});
      }
      return {verdict:'PASS',deleted:[...current.values()].length,absenceVerified:true};
    },
  };
}
