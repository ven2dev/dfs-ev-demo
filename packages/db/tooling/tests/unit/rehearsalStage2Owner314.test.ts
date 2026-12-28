import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, expect, it, vi } from 'vitest';
import { BRANCHES } from '../../scripts/rehearsal/contracts.mjs';
import { hash } from '../../scripts/rehearsal/private-command.mjs';
import { stage2Fingerprint314, validateStage2Owner314, validatePoolReceipt314,
  stage2Transport314, runStage2Owner314 } from '../../scripts/rehearsal/stage2-owner.mjs';
import { planCounters314, observePlans314 } from '../../scripts/rehearsal/plans314.mjs';

const roots:string[]=[];
const root=()=>{const dir=fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(),'dfs314-stage2-')));
  fs.chmodSync(dir,0o700);roots.push(dir);return dir;};
const proof=['DATABASE_URL','DATABASE_URL_UNPOOLED'].map((key,i)=>({key,id:'synthetic-'+i,type:'sensitive',
  target:['preview'],gitBranch:BRANCHES.rehearsal,createdAt:1000,updatedAt:1000,fingerprint:'ab'.repeat(32)}));
function fixture(){
  const dir=root(),expiresAt=Date.now()+600_000;
  const expected={host:'synthetic.horizon.psdb.cloud',database:'synthetic',role:'app',endpointId:'synthetic-branch',projectId:'synthetic-project'};
  const readiness={stage:'pool-readiness',verdict:'PASS',run:'ab'.repeat(16),artifact:'cd'.repeat(20),
    targetHost:expected.host,targetDatabase:expected.database,applicationRole:'app',method:'220-full-pool-step-3',
    poolMaximum:2,expiresAt,actualPoolerRefusalObserved:true,allObservedBackendsVerified:true,
    whitespaceOptionsAccepted:true,refusalErrorClass:'synthetic-private-error'};
  const bytes=JSON.stringify(readiness),file=path.join(dir,'readiness.json');fs.writeFileSync(file,bytes,{mode:0o600});
  const input={formatVersion:1,stage:'stage2',ownerApprovedExecution:true,ownerConfirmedUnsyncedPrivateStorage:true,
    commandSha256:stage2Fingerprint314(),qualification:{run:readiness.run,nonce:'ef'.repeat(32),applicationRole:'app',
      kickoff:'2030-01-06T18:00:00Z',artifact:readiness.artifact,keyHex:'12'.repeat(32),expiresAt,
      protectionBypass:'synthetic-private-bypass',ownerApprovedExecution:true,ownerConfirmedIsolatedQualificationTarget:true,
      protectionConfirmed:true,capacity:{ownerConfirmed:true,maxClientConn:250,maxConnections:100,aggregateServerConnections:80,backendReserve:10},
      deployments:[0,1].map(i=>({url:`https://synthetic-${i}.vercel.app`,artifact:readiness.artifact,region:'iad1',readinessSecret:'synthetic-private-health'})),
      bindingProof:proof},vercel:{project:'synthetic-project',team:'synthetic-team',token:'synthetic-private-token'},
    target:{url:`postgresql://app.synthetic-branch:synthetic-private-password@${expected.host}/synthetic`,expected},
    poolReadiness:{file,sha256:hash(bytes)}};
  const inputPath=path.join(dir,'input.json');
  const write=()=>fs.writeFileSync(inputPath,JSON.stringify(input),{mode:0o600});write();
  return {dir,input,inputPath,readiness,bytes,write};
}
afterEach(()=>{for(const dir of roots.splice(0))fs.rmSync(dir,{recursive:true,force:true});});
it('runs the owner offline preflight with zero network, SQL, credential copies or session creation',async()=>{
  const f=fixture(),fetcher=vi.fn(),emit=vi.fn();
  expect(validateStage2Owner314(f.input).capacity.verdict).toBe('PASS');
  expect(await runStage2Owner314({inputPath:f.inputPath,validateOnly:true,fetcher,emit})).toMatchObject({verdict:'PASS',code:'OFFLINE_PREFLIGHT',attempts:0});
  expect(fetcher).not.toHaveBeenCalled();expect(fs.readdirSync(f.dir).sort()).toEqual(['input.json','readiness.json']);
  expect(JSON.stringify(emit.mock.calls)).not.toMatch(/synthetic|password|token|cause|message/);
});
it('blocks unknown capacity and refuses altered pin/role/receipt before any network',async()=>{
  for(const scenario of ['capacity','pin','role','receipt']){
    const f=fixture(),fetcher=vi.fn();
    if(scenario==='capacity')f.input.qualification.capacity.ownerConfirmed=false;
    if(scenario==='pin')f.input.commandSha256='00'.repeat(32);
    if(scenario==='role')f.input.qualification.applicationRole='maintenance';
    if(scenario==='receipt')fs.writeFileSync(f.input.poolReadiness.file,f.bytes+' ',{mode:0o600});
    f.write();const result=await runStage2Owner314({inputPath:f.inputPath,fetcher,emit:()=>{}});
    expect(result.verdict).toBe(scenario==='capacity'?'BLOCKED':'STOP');expect(fetcher).not.toHaveBeenCalled();
  }
});
it('requires observed pooler/backend/startup facts bound to the run, target, app role and expiry',()=>{
  const f=fixture();expect(validatePoolReceipt314(f.input,f.bytes)).toEqual({verdict:'PASS',
    actualPoolerRefusalObserved:true,allObservedBackendsVerified:true,whitespaceOptionsAccepted:true});
  for(const patch of [{actualPoolerRefusalObserved:false},{allObservedBackendsVerified:false},{whitespaceOptionsAccepted:false},
    {run:'00'.repeat(16)},{applicationRole:'owner'},{expiresAt:1}]){
    const bytes=JSON.stringify({...f.readiness,...patch});
    expect(()=>validatePoolReceipt314({...f.input,poolReadiness:{...f.input.poolReadiness,sha256:hash(bytes)}},bytes)).toThrow('POOL_READINESS');
  }
});
it('reads only nondecrypting binding metadata; rejects pagination and bounds its response',async()=>{
  const f=fixture(),fetcher=vi.fn(async()=>Response.json({envs:proof.map(x=>({...x,value:'synthetic-private-value'}))}));
  const transport=stage2Transport314(f.input,{fetcher});const rows=await transport.metadata();
  const url=fetcher.mock.calls[0] as unknown as [URL];
  expect(url[0].origin).toBe('https://api.vercel.com');expect(url[0].searchParams.get('decrypt')).toBe('false');
  expect(JSON.stringify(rows)).not.toContain('synthetic-private-value');
  await expect(stage2Transport314(f.input,{fetcher:async()=>Response.json({envs:proof,pagination:{next:1}})}).metadata()).rejects.toThrow('BINDING_METADATA');
  await expect(stage2Transport314(f.input,{fetcher:async()=>new Response('x'.repeat(1024*1024+1))}).metadata()).rejects.toThrow('PROTECTED_READ_SIZE');
});
it('stops before SQL on changed metadata; refuses retry without touching the existing journal',async()=>{
  const f=fixture(),fetcher=vi.fn(async()=>Response.json({envs:[{...proof[0],updatedAt:1001},proof[1]]})),emit=vi.fn();
  const run=()=>runStage2Owner314({inputPath:f.inputPath,fetcher,emit});
  expect(await run()).toMatchObject({verdict:'STOP',code:'BINDING_CHANGED'});
  const dir=path.join(f.dir,'stage2-'+f.input.qualification.run),journal=fs.readFileSync(path.join(dir,'attempts.jsonl'),'utf8');
  expect(journal).toBe('');expect(fs.readdirSync(dir).sort()).toEqual(['attempts.jsonl','receipt.json']);
  expect((await run()).verdict).toBe('STOP');expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fs.readFileSync(path.join(dir,'attempts.jsonl'),'utf8')).toBe(journal);
  expect(JSON.stringify(emit.mock.calls)).not.toMatch(/synthetic|password|token|cause|message/);
});
it('enforces fixed plan work, buffer/temp and index budgets without returning SQL/row data',async()=>{
  const plan=(shared=5,temp=0,index='odds_admission_latest_quota')=>[{Plan:{'Node Type':'Index Scan','Index Name':index,
    'Shared Hit Blocks':shared,'Temp Read Blocks':temp}}];
  expect(planCounters314(plan(),16,'odds_admission_latest_quota')).toEqual({shared:5,temp:0,tempRead:0,tempWritten:0,indexConfirmed:true});
  expect(()=>planCounters314(plan(17),16)).toThrow('PLAN_BUDGET');expect(()=>planCounters314(plan(5,1),16)).toThrow('PLAN_BUDGET');
  expect(()=>planCounters314(plan(),16,'missing')).toThrow('PLAN_INDEX');
  const query=vi.fn(async(sql:string)=>sql.startsWith('EXPLAIN')?plan(5,0,sql.includes('FOR UPDATE')?'odds_subject_limits_pkey':'odds_admission_latest_quota'):'4MB');
  const journal=vi.fn();const result=await observePlans314(query,journal,fixture().input.qualification);
  expect(query).toHaveBeenCalledTimes(5);expect(journal).toHaveBeenCalledTimes(5);expect(result.batches).toBe(5);
  expect(JSON.stringify(result)).not.toMatch(/SELECT|synthetic|Index Scan/);
});

it('records a hosted reporting miss and continues observations; other plan misses still stop',async()=>{
  const plan=(shared:number,temp=0,index='odds_admission_latest_quota')=>[{Plan:{'Node Type':'Index Scan',
    'Index Name':index,'Shared Hit Blocks':shared,'Temp Read Blocks':temp}}];
  const queryFor=(bad:string)=>vi.fn(async(sql:string)=>{
    if(!sql.startsWith('EXPLAIN'))return '4MB';
    if(sql.includes('report_odds_subjects'))return plan(2166,3776);
    if(sql.includes('FOR UPDATE'))return plan(bad==='lock'?81:5,0,'odds_subject_limits_pkey');
    return plan(bad==='other'?81:5);
  });
  const query=queryFor('report');
  const result=await observePlans314(query,vi.fn(),fixture().input.qualification,{hosted:true});
  expect(query).toHaveBeenCalledTimes(5);expect(result.ownerReviewRequired).toBe(true);
  expect(result.plans.find(p=>p.name==='reporting')).toMatchObject({shared:2166,temp:3776,budgetPass:false});
  expect(result.plans.find(p=>p.name==='subject-lock')?.budgetPass).toBe(true);
  await expect(observePlans314(queryFor('report'),vi.fn(),fixture().input.qualification)).rejects.toThrow('PLAN_BUDGET');
  for(const bad of ['other','lock']){
    await expect(observePlans314(queryFor(bad),vi.fn(),fixture().input.qualification,{hosted:true})).rejects.toThrow('PLAN_BUDGET');
  }
});
