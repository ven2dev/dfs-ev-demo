// Read-only owner preflight; importing never connects. Dashboard lifecycle only.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {check,exactKeys,readInput,text,endpoint,serviceFiles,commandContext,
  removeCredentialCopies,jsonWrite,hash,Refusal} from './private-command.mjs';
import {settings314,SETTINGS314} from './settings-cost.ts';
import {targetVersion} from './contracts.mjs';
export const INSPECT_SQL314 = `SELECT json_build_object('database',current_database(),'role',current_user,
  'version',current_setting('server_version'),'versionNum',current_setting('server_version_num')::integer,
  'maxConnections',current_setting('max_connections')::integer,
  'workMemKb',(SELECT setting::integer FROM pg_settings WHERE name='work_mem'),
  'inRecovery',pg_is_in_recovery())::text;`;
export async function inspectLive314(sql,connection,localSettings) {
  const m=JSON.parse((await sql.query(INSPECT_SQL314)).trim());
  check(m.database===connection.database && m.role===connection.sqlRole && m.inRecovery===false,'CONNECTED_IDENTITY');
  check(targetVersion({server_version_num:m.versionNum,server_version:m.version}).verdict==='PASS','TARGET_MAJOR_VERSION');
  const limits=localSettings??SETTINGS314;
  check(m.maxConnections===limits.maxConnections && m.workMemKb===limits.workMemKb,'TARGET_SETTINGS_MISMATCH');
  return m; // Exact identity/patch stay in private receipt only.
}
export function inspectFingerprint314() {
  return hash(['inspect-target.mjs','settings-cost.ts','private-command.mjs','contracts.mjs']
    .map(n=>n+'\0'+fs.readFileSync(new URL(n,import.meta.url))).join('\0'));
}
export async function runInspect314({inputPath,local,tool,signal,emit=console.log}) {
  let dir,ctx,sql; const receipt={issue:314,stage:'inspect-target',verdict:'STOP',code:'PREFLIGHT',cleanupRequired:true};
  try {
    check(process.versions.node==='24.18.1','CLIENT_VERSION');
    const i=readInput(inputPath);
    exactKeys(i,['formatVersion','stage','ownerApprovedExecution','ownerConfirmedUnsyncedPrivateStorage',
      'commandSha256','target','pooler']);
    check(i.formatVersion===1 && i.stage==='inspect-target' && i.commandSha256===inspectFingerprint314(),'COMMAND_PIN');
    exactKeys(i.target,['url','expected','resourceId']);text(i.target.resourceId);
    const conn=endpoint(i.target.url,i.target.expected,'target',local);
    const limits=settings314(i.pooler);check(limits.verdict==='PASS',limits.code);
    dir=fs.mkdtempSync(path.join(path.dirname(inputPath),'inspect-'));fs.chmodSync(dir,0o700);
    ctx=commandContext(dir,serviceFiles(conn,dir,{readonly:true,local:Boolean(local)}),{tool,signal});
    sql=await ctx.sql();
    const actual=await inspectLive314(sql,conn,local?.settings);
    receipt.private={actual,resourceId:i.target.resourceId,pooler:i.pooler};
    receipt.work=ctx.metrics();check(receipt.work.queries===1,'INSPECT_BUDGET');
    receipt.verdict='PASS';receipt.code='TARGET_INSPECTED';receipt.cleanupRequired=false;
  } catch(e) {receipt.code=e instanceof Refusal?e.code:'INSPECT_UNKNOWN';}
  finally {
    try {await sql?.close();}catch {receipt.verdict='STOP';receipt.code='INSPECT_UNKNOWN';receipt.cleanupRequired=true;}
    ctx?.close();
    try {if(dir){removeCredentialCopies(dir);jsonWrite(path.join(dir,'receipt.json'),receipt);}}
    catch {receipt.verdict='STOP';receipt.code='INSPECT_UNKNOWN';receipt.cleanupRequired=true;}
  }
  emit(JSON.stringify({issue:314,stage:receipt.stage,verdict:receipt.verdict,
    code:receipt.code,cleanupRequired:receipt.cleanupRequired,
    ...(receipt.verdict==='PASS'?{serverVersion:'18.x',sqlSubmissions:1}: {})}));
  return receipt;
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  process.umask(0o077);const [flag,inputPath,...rest]=process.argv.slice(2);
  if(flag!=='--input'||!inputPath||rest.length)process.exitCode=1;
  else {const stop=new AbortController();for(const s of ['SIGINT','SIGTERM'])process.once(s,()=>stop.abort());
    const r=await runInspect314({inputPath,signal:stop.signal});process.exitCode=r.verdict==='PASS'?0:1;}
}
