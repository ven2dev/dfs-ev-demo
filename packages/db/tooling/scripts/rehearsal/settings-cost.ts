// D2: pure contracts. No account access and no spending authorization.
export interface Pooler314 {
  maxClientConn: number; defaultPoolSize: number; reservePoolSize: number;
  processes: number; maxDbConnections: number; transactionMode: boolean;
  providerReserve: number | null; ownerConfirmed: boolean;
}
export const SETTINGS314 = Object.freeze({maxClientConn:400, minimumClients:243,
  maxConnections:50, workMemKb:4096, pooled:20, direct:2, control:2, admin:1});
export function settings314(pooler: Pooler314) {
  if (!pooler || Object.keys(pooler).sort().join() !==
    'defaultPoolSize,maxClientConn,maxDbConnections,ownerConfirmed,processes,providerReserve,reservePoolSize,transactionMode' ||
    pooler.ownerConfirmed !== true || pooler.providerReserve === null ||
    !Number.isSafeInteger(pooler.providerReserve) || pooler.providerReserve < 0)
    return {verdict:'BLOCKED' as const,code:'SETTINGS_FACTS_MISSING'};
  const pass = pooler.maxClientConn === 400 && pooler.defaultPoolSize === 20 &&
    pooler.reservePoolSize === 0 && pooler.processes === 1 && pooler.maxDbConnections === 20 &&
    pooler.transactionMode === true && 25 + pooler.providerReserve <= 50;
  return {verdict:pass?'PASS' as const:'STOP' as const,code:pass?'SETTINGS_READY':'SETTINGS_MISMATCH',
    plannedClients:170, minimumClients:243, backendReserved:25+pooler.providerReserve};
}
export interface Cost314Input {
  matrixSeconds: number; failedTailSeconds: number; readinessRequests: number;
  readinessSeconds: number; memoryGb: number; vcpus: number; databases: number;
  databaseHours: number; storageGbEach: number; egressGbEach: number;
  builds: number; buildMinutesEach: number; transferGb: number; ancillaryUsd: number;
  capUsd: number; completionBoundProven: false; buildTailBoundProven: boolean;
  ratesConfirmed: boolean; isolatedTrafficConfirmed: boolean;
}
// List-price envelope, not a bill or an automatic spending permit. Owner facts
// and the remote completion bound remain independent readiness requirements.
export function cost314(i: Cost314Input) {
  const limits={matrixSeconds:900,failedTailSeconds:800,readinessRequests:12,readinessSeconds:800,
    memoryGb:4,vcpus:2,databases:2,databaseHours:2,storageGbEach:10,egressGbEach:10,
    builds:2,buildMinutesEach:10,transferGb:8,ancillaryUsd:1,capUsd:10};
  const flags=['completionBoundProven','buildTailBoundProven','ratesConfirmed','isolatedTrafficConfirmed'];
  if (!i || Object.keys(i).sort().join() !== [...Object.keys(limits),...flags].sort().join() ||
    Object.entries(limits).some(([k,value]) => typeof i[k as keyof Cost314Input] !== 'number' ||
      !Number.isFinite(i[k as keyof Cost314Input] as number) || (i[k as keyof Cost314Input] as number)<=0 ||
      (k==='capUsd' ? (i[k as keyof Cost314Input] as number)>value : i[k as keyof Cost314Input]!==value)))
    return {verdict:'BLOCKED' as const,code:'COST_ENVELOPE',hostedAuthorized:false};
  // D3a has no termination proof yet. A JSON assertion cannot authorize it.
  if(i.completionBoundProven!==false || flags.slice(1).some(k=>typeof i[k as keyof Cost314Input]!=='boolean'))
    return {verdict:'BLOCKED' as const,code:'COST_PROOF_UNREVIEWED',hostedAuthorized:false};
  // Matrix concurrency is fixed at 20; every request is retained. Readiness
  // includes the two Stage 2 attestations in the same future runner ledger.
  const seconds=20*i.matrixSeconds+20*i.failedTailSeconds+i.readinessRequests*i.readinessSeconds;
  const up=(n:number)=>Math.ceil(n*1000)/1000;
  const rows={database:up(i.databases*i.databaseHours*5/(28*24)),
    builds:up(i.builds*i.buildMinutesEach*0.105), memory:up(seconds/3600*i.memoryGb*0.0106),
    cpu:up(seconds/3600*i.vcpus*0.128),requests:up(6654*2.60/1e6),
    transfer:up(i.transferGb*0.21),ancillary:up(i.ancillaryUsd)};
  const maximumUsd=Math.ceil(Object.values(rows).reduce((a,b)=>a+b,0)*100)/100;
  const pass=maximumUsd<=i.capUsd;
  return {verdict:pass?'BLOCKED' as const:'STOP' as const,code:pass?'COST_PROOF_MISSING':'COST_CAP',
    hostedAuthorized:false,instanceSeconds:seconds,maximumUsd,rows};
}
