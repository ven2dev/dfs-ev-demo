import {afterEach,describe,it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {settings314,cost314, type Cost314Input} from '../../scripts/rehearsal/settings-cost';
import {inspectLive314,runInspect314} from '../../scripts/rehearsal/inspect-target.mjs';
import {ownerInventory314} from '../../scripts/rehearsal/owner-inventory.mjs';
import {openVercelJournal314} from '../../scripts/rehearsal/vercel-journal.mjs';
import {BRANCHES} from '../../scripts/rehearsal/contracts.mjs';
const roots:string[]=[];
afterEach(()=>{for(const p of roots.splice(0))fs.rmSync(p,{recursive:true,force:true});});
const pooler=()=>({maxClientConn:400,defaultPoolSize:20,reservePoolSize:0,processes:1,
  maxDbConnections:20,transactionMode:true,providerReserve:5,ownerConfirmed:true});
const cost=():Cost314Input=>({matrixSeconds:900,failedTailSeconds:800,readinessRequests:12,
  readinessSeconds:800,memoryGb:4,vcpus:2,databases:2,databaseHours:2,storageGbEach:10,egressGbEach:10,
  builds:2,buildMinutesEach:10,transferGb:8,ancillaryUsd:1,capUsd:10,
  completionBoundProven:false,buildTailBoundProven:true,ratesConfirmed:true,isolatedTrafficConfirmed:true});
const conn={database:'synthetic',sqlRole:'synthetic_app'};
const live=()=>({database:conn.database,role:conn.sqlRole,version:'18.7',versionNum:180007,
  maxConnections:50,workMemKb:4096,inRecovery:false});
const journal=()=>{const dir=fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(),'dfs314-journal-')));
  fs.chmodSync(dir,0o700);roots.push(dir);const file=path.join(dir,'journal.jsonl');
  const identity={runNonce:'a'.repeat(32),projectId:'synthetic-project'};
  return {file,identity,j:openVercelJournal314(file,{...identity,create:true})};};
const binding=(key='DATABASE_URL')=>({id:'id-'+key,key,type:'sensitive',target:['preview'],
  gitBranch:BRANCHES.rehearsal,createdAt:100,updatedAt:100});
const deployment=(n:number)=>({id:'deployment-'+n,projectId:'synthetic-project',target:'preview',
  gitBranch:BRANCHES.rehearsal,createdAt:100,updatedAt:100,runNonce:'a'.repeat(32)});
describe('314 D2 settings, cost and Vercel-only lifecycle',()=>{
  it('accepts tested 400/20/50/4MB settings and refuses missing provider reserve or backend overflow',()=>{
    expect(settings314(pooler()).verdict).toBe('PASS');
    expect(settings314({...pooler(),providerReserve:null}).verdict).toBe('BLOCKED');
    expect(settings314({...pooler(),providerReserve:26}).verdict).toBe('STOP');
    for(const patch of [{maxClientConn:200},{maxClientConn:250},{processes:2},{maxDbConnections:0},
      {reservePoolSize:1},{transactionMode:false},{defaultPoolSize:21}])
      expect(settings314({...pooler(),...patch}).verdict).toBe('STOP');
  });
  it('reads live identity, major and settings in exactly one read before permitting writes',async()=>{
    let calls=0;const sql={query:async(q:string)=>{calls++;expect(q).not.toMatch(/INSERT|UPDATE|ALTER|CREATE/);return JSON.stringify(live());}};
    expect((await inspectLive314(sql,conn)).version).toBe('18.7');expect(calls).toBe(1);
    for(const patch of [{version:'18.9',versionNum:180009}])
      await expect(inspectLive314({query:async()=>JSON.stringify({...live(),...patch})},conn)).resolves.toBeDefined();
    for(const patch of [{version:'17.9',versionNum:170009},{role:'other'},{database:'other'},
      {maxConnections:25},{workMemKb:2048},{inRecovery:true}])
      await expect(inspectLive314({query:async()=>JSON.stringify({...live(),...patch})},conn)).rejects.toThrow();
  });
  it('budgets 43,600 instance-seconds and upward rounds one total, without spending approval',()=>{
    expect(cost314(cost())).toMatchObject({verdict:'BLOCKED',code:'COST_PROOF_MISSING',instanceSeconds:43600,maximumUsd:8.45,hostedAuthorized:false});
    expect(cost314({...cost(),capUsd:8.44}).verdict).toBe('STOP');
  });
  it('blocks unproven stream termination, build tail, account rates and extra traffic',()=>{
    expect(cost314({...cost(),completionBoundProven:true} as unknown as Cost314Input)).toMatchObject({verdict:'BLOCKED',code:'COST_PROOF_UNREVIEWED'});
    for(const key of ['buildTailBoundProven','ratesConfirmed','isolatedTrafficConfirmed'])
      expect(cost314({...cost(),[key]:false}).verdict).toBe('BLOCKED');
    for(const patch of [{readinessRequests:13},{matrixSeconds:901},{failedTailSeconds:801},
      {builds:3},{databaseHours:2.01},{storageGbEach:4096},{memoryGb:5},{transferGb:9},{ancillaryUsd:1.01}])
      expect(cost314({...cost(),...patch}).verdict).toBe('BLOCKED');
  });
  it('refuses understated quantities for every reviewed workload field',()=>{
    for(const [key,value] of Object.entries(cost()))if(typeof value==='number'&&key!=='capUsd')
      expect(cost314({...cost(),[key]:value/2}),key).toMatchObject({verdict:'BLOCKED',code:'COST_ENVELOPE'});
  });
  it('published input examples refuse without any transport and retain the reviewed envelope',async()=>{
    const costExample=JSON.parse(fs.readFileSync(new URL('../../scripts/rehearsal/settings-cost-input.example.json',import.meta.url),'utf8'));
    expect(cost314(costExample)).toMatchObject({verdict:'BLOCKED',code:'COST_PROOF_MISSING',instanceSeconds:43600,maximumUsd:8.45});
    const inspectExample=JSON.parse(fs.readFileSync(new URL('../../scripts/rehearsal/inspect-target-input.example.json',import.meta.url),'utf8'));
    expect(settings314(inspectExample.pooler).code).toBe('SETTINGS_FACTS_MISSING');
    const {file}=journal();const input=path.join(path.dirname(file),'input.json');
    fs.writeFileSync(input,JSON.stringify(inspectExample),{mode:0o600});let calls=0;
    const result=await runInspect314({inputPath:input,local:false,signal:undefined,
      tool:()=>{calls++;throw Error('unexpected transport');},emit:()=>{}});
    expect(result).toMatchObject({verdict:'STOP',code:'OWNER_APPROVAL_REQUIRED'});expect(calls).toBe(0);
  });
  it('inventories all distinct object owners and refuses a table owner without schema CREATE',async()=>{
    const data={objects:[{owner:'a'},{owner:'b'},{owner:'a'}],databaseOwner:'c',
      schemaCreate:[{schemaOwner:'d',tableOwner:'b',canCreate:true}]};let calls=0;
    expect((await ownerInventory314({query:async()=>{calls++;return JSON.stringify(data);}})).distinctOwners).toEqual(['a','b','c','d']);
    expect(calls).toBe(1);data.schemaCreate[0].canCreate=false;
    await expect(ownerInventory314({query:async()=>JSON.stringify(data)})).rejects.toThrow('OWNER_SCHEMA_CREATE');
  });
  it('reserves only four exact resources, survives reopen and excludes provider-returned values',()=>{
    const {j,file,identity}=journal();
    for(const key of ['DATABASE_URL','DATABASE_URL_UNPOOLED']){j.intent(key);j.created(key,{...binding(key),value:'synthetic-private-value'});}
    for(const n of [0,1]){j.intent('deployment-'+n);j.created('deployment-'+n,deployment(n));}
    expect(openVercelJournal314(file,identity).snapshot()).toHaveLength(4);
    expect(fs.readFileSync(file,'utf8')).not.toContain('synthetic-private-value');
    expect(()=>j.intent('deployment-2')).toThrow('JOURNAL_SLOT');
    expect(()=>j.intent('DATABASE_URL')).toThrow();
    expect(fs.statSync(file).mode&0o777).toBe(0o600);
  });
  it('refuses shared Preview values, Production and later-edited records',()=>{
    for(const patch of [{gitBranch:null},{target:['production']},{type:'encrypted'},{updatedAt:101}]){
      const {j}=journal();j.intent('DATABASE_URL');expect(()=>j.created('DATABASE_URL',{...binding(),...patch})).toThrow();
    }
  });
  it('durably records only a valid returned ID when creation metadata is invalid',async()=>{
    for(const patch of [{updatedAt:101},{id:undefined},{id:'invalid\nid'}]){
      const {j,file,identity}=journal();j.intent('DATABASE_URL');j.intent('deployment-0');
      expect(()=>j.created('DATABASE_URL',{...binding(),...patch,
        value:'private-provider-value',diagnostic:'private-provider-diagnostic'})).toThrow('JOURNAL_METADATA');
      const events=fs.readFileSync(file,'utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
      const hasId=!Object.hasOwn(patch,'id');
      expect(events.at(-1)).toEqual({state:'UNKNOWN',slot:'DATABASE_URL',...(hasId?{resourceId:binding().id}:{})});
      expect(fs.readFileSync(file,'utf8')).not.toMatch(/private-provider|invalid|updatedAt|createdAt|sensitive|gitBranch/);
      j.created('deployment-0',deployment(0));
      for(const handle of [j,openVercelJournal314(file,identity)]){
        expect(handle.snapshot()[0]).toEqual(events.at(-1));
        expect(handle.snapshot()[1]).toEqual({state:'CREATED',slot:'deployment-0',metadata:deployment(0)});
        expect(()=>handle.intent('deployment-1')).toThrow('JOURNAL_FORWARD_REFUSED');
        let calls=0;
        await expect(handle.cleanup({list:async()=>{calls++;}})).rejects.toThrow('CLEANUP_UNKNOWN');
        expect(calls).toBe(0);
      }
    }
  });
  it('deletes exact recorded IDs only and proves complete absence, preserving unrelated resources',async()=>{
    const {j}=journal();j.intent('DATABASE_URL');j.created('DATABASE_URL',binding());
    const rows=[binding(),{...binding(),id:'shared',gitBranch:null}];const deleted:string[]=[];
    const result=await j.cleanup({list:async()=>({complete:true,bindings:rows,deployments:[]}),
      remove:async(_kind:string,id:string)=>{deleted.push(id);rows.splice(rows.findIndex(r=>r.id===id),1);}});
    expect(result).toMatchObject({verdict:'PASS',absenceVerified:true});expect(deleted).toEqual([binding().id]);
    expect(rows[0].id).toBe('shared');
  });
  it('an unknown write stops all forward work and cleanup without retry',async()=>{
    const {j}=journal();j.intent('DATABASE_URL');j.unknown('DATABASE_URL');let calls=0;
    expect(()=>j.intent('DATABASE_URL_UNPOOLED')).toThrow('JOURNAL_FORWARD_REFUSED');
    await expect(j.cleanup({list:async()=>{calls++;}})).rejects.toThrow('CLEANUP_UNKNOWN');expect(calls).toBe(0);
  });
  it('refuses incomplete pagination and metadata changes before any deletion',async()=>{
    for(const incomplete of [true,false]){
      const {j}=journal();j.intent('DATABASE_URL');j.created('DATABASE_URL',binding());let deletes=0;
      await expect(j.cleanup({list:async()=>({complete:!incomplete,deployments:[],bindings:[{...binding(),updatedAt:101}]}),
        remove:async()=>{deletes++;}})).rejects.toThrow();expect(deletes).toBe(0);
    }
  });
  it('a lost delete acknowledgement stays unknown and a retained object is not absence',async()=>{
    for(const lose of [true,false]){
      const {j,file,identity}=journal();j.intent('DATABASE_URL');j.created('DATABASE_URL',binding());let calls=0;
      const provider={list:async()=>({complete:true,bindings:[binding()],deployments:[]}),
        remove:async()=>{calls++;if(lose)throw Error('private diagnostic');}};
      await expect(j.cleanup(provider)).rejects.toThrow(lose?'CLEANUP_UNKNOWN':'CLEANUP_NOT_ABSENT');
      expect(j.snapshot()[0]).toMatchObject({state:'UNKNOWN',metadata:binding()});
      await expect(openVercelJournal314(file,identity).cleanup(provider)).rejects.toThrow('CLEANUP_UNKNOWN');expect(calls).toBe(1);
    }
  });
  it('refuses a truncated last line before JSON decoding and types malformed complete JSON',()=>{
    const {file,identity}=journal();fs.appendFileSync(file,'{"state":');
    expect(()=>openVercelJournal314(file,identity)).toThrow('JOURNAL_TRUNCATED');
    fs.appendFileSync(file,'\n');
    expect(()=>openVercelJournal314(file,identity)).toThrow('JOURNAL_JSON');
  });
  it('a crash after INTENT refuses forward work and cleanup without provider calls',async()=>{
    const {j,file,identity}=journal();j.intent('DATABASE_URL');
    const reopened=openVercelJournal314(file,identity);let calls=0;
    expect(reopened.snapshot()[0]).toMatchObject({state:'INTENT'});
    expect(()=>reopened.intent('deployment-0')).toThrow('JOURNAL_FORWARD_REFUSED');
    await expect(reopened.cleanup({list:async()=>{calls++;}})).rejects.toThrow('CLEANUP_UNKNOWN');
    expect(calls).toBe(0);
  });
  it('a crash after DELETE_INTENT retains the resource for owner reconciliation',async()=>{
    const {j,file,identity}=journal();j.intent('DATABASE_URL');j.created('DATABASE_URL',binding());
    // Complete durable prefix left by a process dying before the remove call.
    fs.appendFileSync(file,JSON.stringify({state:'DELETE_INTENT',slot:'DATABASE_URL'})+'\n');
    const reopened=openVercelJournal314(file,identity);let calls=0;
    expect(reopened.snapshot()[0]).toMatchObject({state:'DELETE_INTENT',metadata:binding()});
    expect(()=>reopened.intent('deployment-0')).toThrow('JOURNAL_FORWARD_REFUSED');
    await expect(reopened.cleanup({list:async()=>{calls++;}})).rejects.toThrow('CLEANUP_UNKNOWN');
    expect(calls).toBe(0);
  });
  it('refuses stale handles before writes or cleanup and refuses concurrent writer locks',async()=>{
    const {j,file,identity}=journal();const stale=openVercelJournal314(file,identity);
    j.intent('DATABASE_URL');j.created('DATABASE_URL',binding());let calls=0;
    expect(()=>stale.intent('deployment-0')).toThrow('JOURNAL_STALE_WRITER');
    await expect(stale.cleanup({list:async()=>{calls++;}})).rejects.toThrow('JOURNAL_STALE_WRITER');
    expect(calls).toBe(0);
    fs.writeFileSync(file+'.writer','',{mode:0o600});
    expect(()=>openVercelJournal314(file,identity)).toThrow('JOURNAL_CONCURRENT_WRITER');
    expect(()=>j.intent('deployment-0')).toThrow('JOURNAL_CONCURRENT_WRITER');
    fs.unlinkSync(file+'.writer');
  });
  it('keeps UNKNOWN metadata after reopen and does not let snapshot callers alter it',()=>{
    const {j,file,identity}=journal();j.intent('deployment-0');j.created('deployment-0',deployment(0));
    j.unknown('deployment-0');const reopened=openVercelJournal314(file,identity);
    const first=reopened.snapshot();expect(first[0]).toMatchObject({state:'UNKNOWN',metadata:deployment(0)});
    first[0].metadata.id='changed';expect(reopened.snapshot()[0].metadata.id).toBe(deployment(0).id);
  });

});
