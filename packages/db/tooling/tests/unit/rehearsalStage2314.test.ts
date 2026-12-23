import { expect, it, vi } from "vitest";
import { stage2Matrix314, stage2Preflight314, httpAttempt314, summarize314 } from "../../scripts/rehearsal/stage2-command.mjs";
import { BRANCHES } from "../../scripts/rehearsal/contracts.mjs";

const proof = ["DATABASE_URL","DATABASE_URL_UNPOOLED"].map((key,i)=>({key,id:"synthetic-"+i,
  type:"sensitive",target:["preview"],gitBranch:BRANCHES.rehearsal,createdAt:1000,updatedAt:1000,fingerprint:"ab".repeat(32)}));
const input = () => ({run:"ab".repeat(16),nonce:"cd".repeat(32),applicationRole:"app",kickoff:"2030-01-06T18:00:00Z",
  artifact:"ef".repeat(20),keyHex:"12".repeat(32),expiresAt:Date.now()+600_000,protectionBypass:"synthetic-private-bypass",
  ownerApprovedExecution:true,ownerConfirmedIsolatedQualificationTarget:true,protectionConfirmed:true,
  capacity:{ownerConfirmed:true,maxClientConn:250,maxConnections:100,aggregateServerConnections:80,backendReserve:10},
  deployments:[0,1].map(i=>({url:`https://synthetic-${i}.vercel.app`,artifact:"ef".repeat(20),region:"iad1"})),bindingProof:proof});
function hooks() {
  const states: Record<string,unknown>[]=[];
  return {states,journal:vi.fn(async(value:Record<string,unknown>)=>{states.push(value);}),
    metadata:vi.fn(async()=>proof),attest:vi.fn(async()=>({roleMatches:true,sentinelMatches:true,artifact:input().artifact})),
    readiness:vi.fn(async()=>({verdict:"PASS",actualPoolerRefusalObserved:true,allObservedBackendsVerified:true,whitespaceOptionsAccepted:true})),
    query:vi.fn(async(sql:string)=>{ void sql; }),attempt:vi.fn(async({url,headers}:{url:string,headers:Record<string,string>})=>({
      outcome:"tick",status:200,httpMs:50,telemetry:{mode:headers["x-rehearsal-mode"],boot:(url.includes("synthetic-0.")?"ab":"cd").repeat(32),
        artifact:input().artifact,region:"iad1",ordinal:2,batches:12,sqlMs:5,upstream:3,paid:1,connections:0,catalogBatches:0,
        beforeProvider:{elapsedMs:50,batches:9,cacheBatches:4,admissionBatches:1,subjectKeys:headers["x-rehearsal-mode"]==="N"?2:4}}}))};
}
it("blocks absent capacity before any SQL, HTTP, metadata or journal operation",async()=>{
  const h=hooks();const value={...input(),capacity:{ownerConfirmed:false}};
  expect(stage2Preflight314(value).verdict).toBe("BLOCKED");
  expect(await stage2Matrix314(value,h)).toMatchObject({verdict:"BLOCKED",attempts:0});
  for(const fn of [h.query,h.attempt,h.metadata,h.attest,h.readiness,h.journal])expect(fn).not.toHaveBeenCalled();
});
it("executes exactly 6000 leaders in N/U waves of20, plus40warmups; reset/reservation precedes every wave",async()=>{
  const h=hooks(),result=await stage2Matrix314(input(),h);
  expect(result).toMatchObject({verdict:"PASS",owners:2,attempts:6040});
  if(!('rounds' in result))throw new Error('Matrix result missing');
  expect(result.rounds).toHaveLength(6);
  expect(result.rounds.every(r=>r.warm===1000&&r.p95Ms===50&&r.maxMs===50&&r.pass)).toBe(true);
  expect(h.query).toHaveBeenCalledTimes(302);expect(h.attempt).toHaveBeenCalledTimes(6040);
  const waves=h.states.filter(x=>x.state==="WAVE_RESERVED");expect(waves).toHaveLength(302);
  expect(waves.every(x=>(x.attempts as unknown[]).length===20)).toBe(true);
  expect(h.states.filter(x=>x.state==="ATTEMPT_RESULT")).toHaveLength(6040);
  expect(h.query.mock.calls.every(([sql])=>typeof sql==="string"&&sql.startsWith("BEGIN;")&&sql.includes("rehearsal_314_sentinel"))).toBe(true);
  expect(h.journal.mock.invocationCallOrder[0]).toBeLessThan(h.query.mock.invocationCallOrder[0]);
  expect(h.journal.mock.invocationCallOrder[1]).toBeLessThan(h.attempt.mock.invocationCallOrder[0]);
  // Alternates order by round, never redeploys/changes configuration midmatrix.
  const modes=waves.slice(2).map(x=>(x.attempts as {mode:string}[])[0].mode);
  expect(modes.slice(0,4)).toEqual(["N","U","N","U"]);expect(modes.slice(100,104)).toEqual(["U","N","U","N"]);
});
it("drains every in-flight attempt after a refusal, retains failures and never retries or starts another wave",async()=>{
  const h=hooks(),attempt=h.attempt.getMockImplementation()!;let calls=0,finished=0;
  h.attempt.mockImplementation(async args=>{calls++;await Promise.resolve();const value=await attempt(args);finished++;
    return {...value,outcome:finished===1?"denied":"tick"};});
  expect(await stage2Matrix314(input(),h)).toMatchObject({verdict:"STOP",code:"WARMUP_FAILED",attempts:20,denied:1});
  expect(calls).toBe(20);expect(finished).toBe(20);expect(h.query).toHaveBeenCalledTimes(1);
  expect(h.states.filter(x=>x.state==="ATTEMPT_RESULT")).toHaveLength(20);
});
it("refuses changed binding, wrong runtime identity and missing runtime pooler proof before matrix",async()=>{
  for(const scenario of ["binding","identity","pooler"]){const h=hooks();
    if(scenario==="binding")h.metadata.mockResolvedValue([{...proof[0],updatedAt:1001},proof[1]]);
    if(scenario==="identity")h.attest.mockResolvedValue({roleMatches:false,sentinelMatches:true,artifact:input().artifact});
    if(scenario==="pooler")h.readiness.mockResolvedValue({verdict:"PASS",actualPoolerRefusalObserved:false,allObservedBackendsVerified:true,whitespaceOptionsAccepted:true});
    await expect(stage2Matrix314(input(),h)).rejects.toThrow();expect(h.query).not.toHaveBeenCalled();expect(h.attempt).not.toHaveBeenCalled();
  }
});
it("retains cold samples and hard/p95 misses without replacement or sample deletion",()=>{
  const rows=Array.from({length:1000},(_,i)=>({kind:"matrix",round:0,mode:"N",outcome:"tick",classification:i===0?"cold":"warm",budgetPass:true,
    telemetry:{boot:"ab".repeat(32),beforeProvider:{elapsedMs:i===5?91:64}}}));
  const result=summarize314(rows);expect(result.verdict).toBe("STOP");
  expect(result.rounds[0]).toMatchObject({attempts:1000,warm:999,p95Ms:64,maxMs:91,pass:false});expect(result.cold).toBe(1);
});
it("HTTP reader cancels after the first result; allowlists telemetry; denied and malformed bodies cannot inject receipt fields",async()=>{
  const t=(await hooks().attempt({url:"https://synthetic-0.vercel.app",headers:{"x-rehearsal-mode":"N"}})).telemetry;
  const cancel=vi.fn();const fetcher=vi.fn(async()=>new Response(new ReadableStream({start(c){
    c.enqueue(new TextEncoder().encode('data: '+JSON.stringify({type:"rehearsal314",...t,secret:"synthetic-private-marker"})+'\n\ndata: {"type":"tick"}\n\n'));},cancel}),{headers:{"content-type":"text/event-stream"}}));
  const result=await httpAttempt314({url:"https://synthetic.invalid/api/stream",headers:{},fetcher});
  expect(result.outcome).toBe("tick");expect(cancel).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(result)).not.toContain("synthetic-private-marker");expect(fetcher).toHaveBeenCalledTimes(1);
  expect(await httpAttempt314({url:"https://synthetic.invalid/",headers:{},fetcher:async()=>new Response("private",{status:403})})).toMatchObject({outcome:"denied",status:403,telemetry:null});
});

it("keeps a successful reconnection in every 250 requests as cold and fills only the warm-count deficit",async()=>{
  const h=hooks(),attempt=h.attempt.getMockImplementation()!;let calls=0;
  h.attempt.mockImplementation(async args=>{const value=await attempt(args);calls++;
    return {...value,telemetry:{...value.telemetry,connections:calls%250===0?1:0,
      beforeProvider:{...value.telemetry.beforeProvider,elapsedMs:calls%250===0?140:50}}};});
  const result=await stage2Matrix314(input(),h);
  expect(result).toMatchObject({verdict:"PASS",attempts:6160,
    coldLatency:{newConnection:{count:24,p95Ms:140,maxMs:140}}});
  if(!('rounds' in result))throw new Error('Matrix result missing');
  expect(result.rounds.every(r=>r.attempts===1020&&r.warm>=1000&&r.warm<1020&&r.pass)).toBe(true);
  expect(h.states.filter(x=>x.state==="ATTEMPT_RESULT")).toHaveLength(result.attempts);
  // Both deficient modes get one wave each in the existing alternating order.
  const waves=h.states.filter(x=>x.state==="WAVE_RESERVED").map(x=>x.attempts as {wave:number;mode:string;round:number}[]);
  for(let round=0;round<3;round++)expect(waves.filter(x=>x[0].round===round&&x[0].wave===50).map(x=>x[0].mode))
    .toEqual(round%2?["U","N"]:["N","U"]);
});
it("accepts a new instance mid-run with exactly two catalog batches and reports its latency separately",async()=>{
  const h=hooks(),attempt=h.attempt.getMockImplementation()!;let calls=0;
  h.attempt.mockImplementation(async args=>{const value=await attempt(args);calls++;
    const restart=calls===250;return {...value,telemetry:{...value.telemetry,
      boot:restart?"56".repeat(32):value.telemetry.boot,connections:restart?1:0,
      catalogBatches:restart?2:0,batches:restart?14:12,
      beforeProvider:{...value.telemetry.beforeProvider,elapsedMs:restart?170:50}}};});
  const result=await stage2Matrix314(input(),h);
  expect(result).toMatchObject({verdict:"PASS",owners:3,attempts:6060,
    coldLatency:{newConnection:{count:1,p95Ms:170,maxMs:170},newInstance:{count:21,maxMs:170}}});
  expect(h.states.filter(x=>x.state==="ATTEMPT_RESULT")).toHaveLength(6060);
});
it.each([
  {phase:"warmup",start:1,split:[1,1]},
  {phase:"matrix",start:241,split:[1,1]},
  {phase:"warmup",start:1,split:[2]},
  {phase:"matrix",start:241,split:[2]},
])("accepts first-wave catalog $split in $phase and keeps the runtime's whole first wave cold",async({start,split})=>{
  const h=hooks(),attempt=h.attempt.getMockImplementation()!;let calls=0;
  h.attempt.mockImplementation(async args=>{const value=await attempt(args);const offset=++calls-start;
    const catalog=split[offset]??0;
    return offset>=0&&offset<20?{...value,telemetry:{...value.telemetry,boot:"56".repeat(32),
      catalogBatches:catalog,batches:12+catalog}}:value;});
  const result=await stage2Matrix314(input(),h);
  expect(result).toMatchObject({verdict:"PASS",owners:3,attempts:start===1?6040:6060});
  const rows=h.states.filter(x=>x.state==="ATTEMPT_RESULT").map(x=>x.attempt as {
    classification:string;budgetPass:boolean;telemetry:{boot:string;catalogBatches:number}});
  const first=rows.filter(x=>x.telemetry.boot==="56".repeat(32));
  expect(first.map(x=>x.telemetry.catalogBatches)).toEqual([...split,...Array(20-split.length).fill(0)]);
  expect(first.every(x=>x.classification==="cold"&&x.budgetPass)).toBe(true);
});
it.each([
  {phase:"warmup",start:1,split:[2,1]},
  {phase:"warmup",start:1,split:[2,2]},
  {phase:"matrix",start:241,split:[2,1]},
  {phase:"matrix",start:241,split:[2,2]},
])("stops after draining first-wave catalog $split in $phase without another wave",async({start,split})=>{
  const h=hooks(),attempt=h.attempt.getMockImplementation()!;let calls=0;
  h.attempt.mockImplementation(async args=>{const value=await attempt(args);const offset=++calls-start;
    const catalog=split[offset]??0;
    return offset>=0&&offset<20?{...value,telemetry:{...value.telemetry,boot:"56".repeat(32),
      catalogBatches:catalog,batches:12+catalog}}:value;});
  const result=await stage2Matrix314(input(),h);
  expect(result).toMatchObject({verdict:"STOP",code:start===1?"WARMUP_FAILED":"WAVE_FAILED",attempts:start===1?20:260});
  const rows=h.states.filter(x=>x.state==="ATTEMPT_RESULT").map(x=>x.attempt as {
    budgetPass:boolean;telemetry:{boot:string}});
  expect(rows.filter(x=>x.telemetry.boot==="56".repeat(32)).every(x=>!x.budgetPass)).toBe(true);
  expect(calls).toBe(start===1?20:260);expect(rows).toHaveLength(calls);
});
it("refuses even one later catalog batch after an initially valid split startup wave",async()=>{
  const h=hooks(),attempt=h.attempt.getMockImplementation()!;let calls=0;
  h.attempt.mockImplementation(async args=>{const value=await attempt(args);calls++;
    const catalog=calls===1||calls===3||calls===41?1:0;
    return {...value,telemetry:{...value.telemetry,catalogBatches:catalog,batches:12+catalog}};});
  expect(await stage2Matrix314(input(),h)).toMatchObject({verdict:"STOP",code:"WAVE_FAILED",attempts:60});
  expect(h.query).toHaveBeenCalledTimes(3);expect(h.attempt).toHaveBeenCalledTimes(60);
});
it("refuses extra catalog work on an existing instance and any third startup catalog batch",async()=>{
  for(const extra of [2,3]){
    const h=hooks(),attempt=h.attempt.getMockImplementation()!;let calls=0;
    h.attempt.mockImplementation(async args=>{const value=await attempt(args);calls++;
      return calls===250?{...value,telemetry:{...value.telemetry,boot:extra===3?"56".repeat(32):value.telemetry.boot,
        catalogBatches:extra,batches:12+extra}}:value;});
    expect(await stage2Matrix314(input(),h)).toMatchObject({verdict:"STOP",code:"WAVE_FAILED",attempts:260});
  }
});
it("a slow warm sample fails without adding waves, even when a cold sample leaves that mode short",async()=>{
  const h=hooks(),attempt=h.attempt.getMockImplementation()!;let calls=0;
  h.attempt.mockImplementation(async args=>{const value=await attempt(args);calls++;
    return {...value,telemetry:{...value.telemetry,connections:calls===250?1:0,
      beforeProvider:{...value.telemetry.beforeProvider,elapsedMs:calls===251?91:50}}};});
  const result=await stage2Matrix314(input(),h);
  expect(result).toMatchObject({verdict:"STOP",code:"WARM_LATENCY",attempts:2040});
  const waves=h.states.filter(x=>x.state==="WAVE_RESERVED");
  expect(waves).toHaveLength(102);expect(waves.every(x=>(x.attempts as {wave:number}[])[0].wave<50)).toBe(true);
});
it("judges every extra warm sample too, without dropping observations beyond the required 1000",async()=>{
  const h=hooks(),attempt=h.attempt.getMockImplementation()!;let calls=0;
  h.attempt.mockImplementation(async args=>{const value=await attempt(args);calls++;
    return {...value,telemetry:{...value.telemetry,connections:calls===250?1:0,
      beforeProvider:{...value.telemetry.beforeProvider,elapsedMs:calls===2060?91:50}}};});
  const result=await stage2Matrix314(input(),h);
  expect(result).toMatchObject({verdict:"STOP",code:"WARM_LATENCY",attempts:2060});
  if(!('rounds' in result))throw new Error('Matrix result missing');
  expect(result.rounds[0]).toMatchObject({attempts:1020,warm:1019,maxMs:91,pass:false});
});
it("stops after five extra waves when a mode is still short, retaining all failed qualification samples",async()=>{
  const h=hooks(),attempt=h.attempt.getMockImplementation()!;let calls=0;
  h.attempt.mockImplementation(async args=>{const value=await attempt(args);calls++;
    return {...value,telemetry:{...value.telemetry,connections:calls>40?1:0}};});
  expect(await stage2Matrix314(input(),h)).toMatchObject({verdict:"STOP",code:"WARM_SHORTFALL",attempts:2240});
  const extra=h.states.filter(x=>x.state==="WAVE_RESERVED").map(x=>x.attempts as {wave:number;mode:string}[]).filter(x=>x[0].wave>=50);
  expect(extra.map(x=>x[0].mode)).toEqual(Array.from({length:5},()=>["N","U"]).flat());
  expect(h.states.filter(x=>x.state==="ATTEMPT_RESULT")).toHaveLength(2240);
});
it("fits the maximum 6642 HTTP/337 control envelope in the unchanged 900s session under a 2s all-in wave budget",async()=>{
  const h=hooks(),attempt=h.attempt.getMockImplementation()!;let calls=0,clock=Date.now();const start=clock;
  const value=input();value.expiresAt=start+900_000;
  // Thirty seconds to connect plus five statements at their full 30s bound.
  h.readiness.mockImplementation(async()=>{clock+=180_000;return {verdict:"PASS",actualPoolerRefusalObserved:true,
    allObservedBackendsVerified:true,whitespaceOptionsAccepted:true};});
  h.query.mockImplementation(async()=>{clock+=2_000;});
  h.attempt.mockImplementation(async args=>{const response=await attempt(args);const wave=Math.floor((calls++-40)/20);
    // First five planned waves per mode are cold in every round: exactly
    // 100 missing warm observations require all five extra waves per mode.
    const cold=wave>=0 && wave%110<10;
    return {...response,telemetry:{...response.telemetry,connections:cold?1:0}};});
  const result=await stage2Matrix314(value,{...h,now:()=>clock});
  expect(result).toMatchObject({verdict:"PASS",attempts:6640});
  expect(h.query).toHaveBeenCalledTimes(332);
  expect(h.attempt.mock.calls.length+2).toBe(6642);expect(h.query.mock.calls.length+5).toBe(337);
  expect(clock-start).toBe(844_000);expect(clock-start).toBeLessThan(900_000);
});
it("a p95-only warm miss cannot trigger deficit waves or be diluted",async()=>{
  const h=hooks(),attempt=h.attempt.getMockImplementation()!;let calls=0;
  h.attempt.mockImplementation(async args=>{const value=await attempt(args);calls++;
    return {...value,telemetry:{...value.telemetry,connections:calls===250?1:0,
      beforeProvider:{...value.telemetry.beforeProvider,elapsedMs:64}}};});
  const result=await stage2Matrix314(input(),h);
  expect(result).toMatchObject({verdict:"STOP",code:"WARM_LATENCY",attempts:2040});
  if(!('rounds' in result))throw new Error('Matrix result missing');
  expect(result.rounds[0]).toMatchObject({p95Ms:64,maxMs:64,pass:false});
  expect(h.query).toHaveBeenCalledTimes(102);
});
