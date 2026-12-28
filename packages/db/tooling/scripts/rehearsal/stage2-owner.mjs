// One owner command over an already deployed qualification target. D owns
// provision/deploy/cleanup and produces the pinned pool-readiness receipt.
// Importing this file performs no account, network or database operation.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { commandContext, serviceFiles, removeCredentialCopies, privateFile, readInput,
  jsonWrite, check, exactKeys, text, endpoint, hash, Refusal } from './private-command.mjs';
import { MATRIX314, stage2Preflight314, stage2Matrix314, signedHeaders314, telemetry314, httpAttempt314 } from './stage2-command.mjs';
import { observePlans314 } from './plans314.mjs';

export function stage2Fingerprint314() {
  const files=['stage2-owner.mjs','stage2-command.mjs','plans314.mjs','binding-proof.mjs',
    'capacity.ts','qualification-fixture.mjs','private-command.mjs','contracts.mjs',
    '../../../src/providerQuota.ts','../../../../../apps/web/src/lib/playerPropMarkets.ts'];
  return hash(files.map(name=>name+'\0'+fs.readFileSync(new URL(name,import.meta.url))).join('\0'));
}
export function validateStage2Owner314(input, now=Date.now()) {
  exactKeys(input,['formatVersion','stage','ownerApprovedExecution','ownerConfirmedUnsyncedPrivateStorage',
    'commandSha256','qualification','vercel','target','poolReadiness']);
  check(input.formatVersion===1 && input.stage==='stage2' && input.ownerApprovedExecution===true &&
    input.ownerConfirmedUnsyncedPrivateStorage===true && input.commandSha256===stage2Fingerprint314(),'COMMAND_PIN');
  exactKeys(input.qualification,['run','nonce','applicationRole','kickoff','artifact','keyHex','expiresAt',
    'protectionBypass','ownerApprovedExecution','ownerConfirmedIsolatedQualificationTarget',
    'protectionConfirmed','capacity','deployments','bindingProof']);
  exactKeys(input.vercel,['project','team','token']); Object.values(input.vercel).forEach(text);
  check(/^[a-zA-Z0-9_-]+$/.test(input.vercel.project) && /^[a-zA-Z0-9_-]+$/.test(input.vercel.team),'VERCEL_IDENTITY');
  exactKeys(input.target,['url','expected']);
  const connection=endpoint(input.target.url,input.target.expected,'target');
  check(connection.sqlRole===input.qualification.applicationRole,'APPLICATION_ROLE');
  exactKeys(input.poolReadiness,['file','sha256']); text(input.poolReadiness.file);
  check(/^[0-9a-f]{64}$/.test(input.poolReadiness.sha256),'READINESS_PIN');
  for(const deployment of input.qualification.deployments ?? []){
    exactKeys(deployment,['url','artifact','region','readinessSecret']);text(deployment.readinessSecret);
  }
  return {capacity:stage2Preflight314(input.qualification,now),connection};
}
export function validatePoolReceipt314(input, bytes, now=Date.now()) {
  check(hash(bytes)===input.poolReadiness.sha256,'READINESS_PIN');
  const value=JSON.parse(bytes);
  check(value.stage==='pool-readiness' && value.verdict==='PASS' && value.run===input.qualification.run &&
    value.artifact===input.qualification.artifact && value.targetHost===input.target.expected.host &&
    value.targetDatabase===input.target.expected.database && value.applicationRole===input.qualification.applicationRole &&
    value.method==='220-full-pool-step-3' && value.poolMaximum===2 &&
    value.expiresAt>=input.qualification.expiresAt && value.expiresAt>now &&
    value.actualPoolerRefusalObserved===true && value.allObservedBackendsVerified===true &&
    value.whitespaceOptionsAccepted===true && typeof value.refusalErrorClass==='string' &&
    value.refusalErrorClass.length>0,'POOL_READINESS');
  // Do not propagate raw provider errors or backend identities to HTTP/receipts.
  return {verdict:'PASS',actualPoolerRefusalObserved:true,allObservedBackendsVerified:true,whitespaceOptionsAccepted:true};
}

export function stage2Transport314(input,{fetcher=fetch,signal}={}) {
  const get=async(url,headers)=>{
    const response=await fetcher(url,{headers,method:'GET',redirect:'error',cache:'no-store',
      signal:signal?AbortSignal.any([signal,AbortSignal.timeout(30_000)]):AbortSignal.timeout(30_000)});
    check(response.ok,'PROTECTED_READ_REFUSED');
    check(response.body,'PROTECTED_READ_SIZE');
    const reader=response.body.getReader();let size=0;const chunks=[];
    try {
      while(true){const item=await reader.read();if(item.done)break;
        size+=item.value.byteLength;check(size<=1024*1024,'PROTECTED_READ_SIZE');chunks.push(item.value);}
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } finally {await reader.cancel().catch(()=>{});}
  };
  return {
    async metadata(){
      // Never set decrypt=true or call the decrypted-value endpoint. Discard
      // the provider envelope immediately; the verifier reads metadata only.
      const url=new URL('https://api.vercel.com/v10/projects/'+encodeURIComponent(input.vercel.project)+'/env');
      url.searchParams.set('teamId',input.vercel.team);url.searchParams.set('decrypt','false');
      const value=await get(url,{authorization:'Bearer '+input.vercel.token});
      const records=Array.isArray(value)?value:value.envs;
      check(Array.isArray(records) && !value.pagination?.next,'BINDING_METADATA');
      return records.map(({key,type,visibility,target,gitBranch,id,createdAt,updatedAt})=>
        ({key,type,visibility,target,gitBranch,id,createdAt,updatedAt}));
    },
    async attest(deployment){
      const route='/api/health/database?rehearsal314=attest';
      const headers=signedHeaders314(input.qualification,'N',route,0);
      // A distinct existing bearer protects health before the signed adapter.
      // D delivers it via the same private protection input; it is never read
      // from the environment by this command.
      headers.authorization='Bearer '+deployment.readinessSecret;
      const result=await get(new URL(route,deployment.url),headers);
      const telemetry=telemetry314(result.telemetry);
      check(telemetry.batches===1 && telemetry.paid===0,'ATTEST_BUDGET');
      return {roleMatches:result.roleMatches===true,sentinelMatches:result.sentinelMatches===true,artifact:telemetry.artifact};
    },
  };
}

/** @param {{inputPath?:string,validateOnly?:boolean,signal?:AbortSignal,fetcher?:typeof fetch,emit?:(value:object)=>void}} options */
export async function runStage2Owner314({inputPath,validateOnly=false,signal,fetcher,emit=value=>{process.stdout.write(JSON.stringify(value)+'\n');}}={}) {
  const result={issue:314,stage:'stage2',verdict:'STOP',code:'PREFLIGHT',attempts:0};
  let context,session,directory,fd;
  try {
    check(process.versions.node==='24.18.1','NODE_VERSION');
    const input=readInput(inputPath),preflight=validateStage2Owner314(input);
    if(preflight.capacity.verdict!=='PASS'){
      result.verdict=preflight.capacity.verdict;result.code=preflight.capacity.code;return result;
    }
    const ready=validatePoolReceipt314(input,privateFile(input.poolReadiness.file,64*1024));
    if(validateOnly){result.verdict='PASS';result.code='OFFLINE_PREFLIGHT';return result;}
    // Exclusive creation forbids retry/resume with the same run identity.
    const proposedDirectory=path.join(path.dirname(inputPath),'stage2-'+input.qualification.run);
    fs.mkdirSync(proposedDirectory,{mode:0o700});directory=proposedDirectory;
    fd=fs.openSync(path.join(directory,'attempts.jsonl'),'wx',0o600);
    let reservedRequests=0,reservedBatches=0;
    const journal=async row=>{
      if(row.state==='WAVE_RESERVED')reservedRequests+=row.attempts.length;
      if(row.state==='CONTROL_RESERVED')reservedBatches+=row.batches;
      check(reservedRequests<=MATRIX314.applicationRequests && reservedBatches<=MATRIX314.controlBatches,'STAGE2_WORK_CAP');
      fs.writeSync(fd,JSON.stringify(row)+'\n');fs.fsyncSync(fd);
    };
    const stop=new AbortController();
    const deadline=setTimeout(()=>stop.abort(),Math.max(0,input.qualification.expiresAt-Date.now()));
    const combined=signal?AbortSignal.any([signal,stop.signal]):stop.signal;
    try {
      const transport=stage2Transport314(input,{fetcher,signal:combined});
      // Identity checks run before opening the target control SQL connection.
      let plans;
      const matrix=await stage2Matrix314(input.qualification,{
        journal,metadata:transport.metadata,
        attest:async deployment=>{
          await journal({state:'WAVE_RESERVED',attempts:[{kind:'attestation'}]});
          return transport.attest(deployment);
        },
        readiness:async()=>{
          context=commandContext(directory,serviceFiles(preflight.connection,directory,{readonly:false}),{signal:combined});
          session=await context.sql();
          plans=await observePlans314((sql,statements)=>session.query(statements??[sql]),journal,input.qualification,{hosted:true});return ready;
        },
        query:(sql,statements)=>session.query(statements??[sql]),
        attempt:args=>httpAttempt314({...args,fetcher,signal:combined}),
      });
      jsonWrite(path.join(directory,'result.json'),{matrix,plans,reservedRequests,reservedBatches});
      result.verdict=matrix.verdict;result.code=matrix.code;result.attempts=matrix.attempts;
      result.planOwnerReviewRequired=plans?.ownerReviewRequired===true;
      if(result.verdict==='PASS' && result.planOwnerReviewRequired){
        result.verdict='REVIEW';result.code='REPORT_PLAN_OWNER_REVIEW';
      }
      result.sqlControlBatches=reservedBatches;result.httpRequests=reservedRequests;
    } finally {clearTimeout(deadline);}
  } catch(error){result.verdict='STOP';result.code=error instanceof Refusal?error.code:'COMMAND_UNCERTAIN';}
  finally {
    try{await session?.close();}catch{result.verdict='STOP';result.code='SQL_UNCERTAIN';}
    context?.close();
    try{if(directory)removeCredentialCopies(directory);if(fd!==undefined)fs.closeSync(fd);
      if(directory)jsonWrite(path.join(directory,'receipt.json'),result);
    }catch{result.verdict='STOP';result.code='PRIVATE_IO_UNCERTAIN';}
    emit(result);
  }
  return result;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  process.umask(0o077);
  const args=process.argv.slice(2),validateOnly=args[0]==='--validate';if(validateOnly)args.shift();
  if(args.length!==2||args[0]!=='--input'){
    process.stdout.write('Usage: stage2-owner.mjs [--validate] --input PRIVATE_JSON\n');process.exitCode=1;
  }else{
    const stop=new AbortController();for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>stop.abort());
    const result=await runStage2Owner314({inputPath:args[1],validateOnly,signal:stop.signal});
    process.exitCode=result.verdict==='PASS'?0:1;
  }
}
