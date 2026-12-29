// Test-only transport for the existing pinned PG18 fixture on Linux CI. It is
// not imported by owner tooling. No provider endpoint/credential is accepted.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { getTestDatabaseLane, parseTestDatabaseUrl } from './target.mts';

const [name,...original]=process.argv.slice(2);
if(!['psql','pg_dump','pg_restore'].includes(name)) throw Error('TEST_TOOL');
const lane=getTestDatabaseLane(process.env.DB_TEST_LANE);
parseTestDatabaseUrl(lane.url,process.env.DB_TEST_LANE);
const service=fs.readFileSync(process.env.PGSERVICEFILE,'utf8');
const database=service.match(/^dbname=(dfs_ev_test_[a-f0-9]{20})$/m)?.[1];
if(!database) throw Error('TEST_DATABASE');
const user=service.match(/^user=(.+)$/m)?.[1];
if(user!=='dfs_ev_test' && !/^dfs314_owner_[a-f0-9]{20}$/.test(user??'')) throw Error('TEST_ROLE');
const args=original.map(a=>a==='--dbname=service=rehearsal'?'--dbname='+database:a);
const inputFiles = name==='psql' ? args.filter(a=>a.startsWith('--file=')).map(a=>a.slice(7)) : [];
if(inputFiles.length) {
  for(let i=args.length-1;i>=0;i--) if(args[i].startsWith('--file=')) args.splice(i,1);
  args.push('--file=-');
}
const outputIndex=args.findIndex(a=>a.startsWith('--file=')&&a!=='--file=-');
const output=outputIndex<0 || name==='psql'?undefined:args.splice(outputIndex,1)[0].slice(7);
let archive;
if(name==='pg_restore'&&args.at(-1)&&!args.at(-1).startsWith('-')) archive=args.pop();
// pg_restore requires an explicit output destination when generating SQL.
// Host output is redirected below; stdout is the container-side destination.
if(output && name==='pg_restore') args.push('--file=-');
// Owner files contain only generated synthetic fixtures here. Stream archives
// across docker exec, without copying or leaving private files in the container.
const fd=output?fs.openSync(output,'wx',0o600):undefined;
const docker = process.platform === 'darwin' ? '/usr/local/bin/docker' : '/usr/bin/docker';
const child=spawn(docker,['exec','--interactive',lane.project+'-postgres-1','env','-i',
  'PATH=/usr/local/bin:/usr/bin:/bin','LANG=C','LC_ALL=C','PGHOST=127.0.0.1','PGPORT=5432',
  'PGUSER='+user,'PGPASSWORD=dfs_ev_test','PGDATABASE='+database,
  'PGOPTIONS='+service.match(/^options=(.*)$/m)[1],name,...args],
  {stdio:['pipe',fd??'inherit','inherit']});
child.on('error',()=>{process.exitCode=1;});
if(archive) fs.createReadStream(archive).pipe(child.stdin);
else if(inputFiles.length) child.stdin.end(Buffer.concat(inputFiles.flatMap(file=>[fs.readFileSync(file),Buffer.from('\n')])));
else process.stdin.pipe(child.stdin);
child.stdin.on('error',()=>{});
child.once('close',code=>{if(fd!==undefined)fs.closeSync(fd);process.exitCode=code??1;});
