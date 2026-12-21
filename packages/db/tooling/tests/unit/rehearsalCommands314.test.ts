import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { endpoint, privateFile, privateDirectory, serviceFiles, BASE_ENV } from '../../scripts/rehearsal/private-command.mjs';
import { commandFingerprint, runSource, validateEnvelope } from '../../scripts/rehearsal/snapshot-command.mjs';
import { archiveSequences, schemaDigest } from '../../scripts/rehearsal/reconcile.mjs';
import { referenceEnvironment } from '../../scripts/rehearsal/reference-restore.mjs';

const roots:string[]=[];
const root=()=>{const p=fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(),'dfs314-unit-')));fs.chmodSync(p,0o700);roots.push(p);return p;};
const expected={host:'ep-synthetic.c-4.us-west-2.aws.neon.tech',database:'synthetic',role:'synthetic',endpointId:'ep-synthetic',projectId:'synthetic-project'};
const sourceUrl=`postgresql://synthetic:synthetic-password@${expected.host}/synthetic`;
const envelope=()=>({formatVersion:1,stage:'source',ownerApprovedExecution:true,ownerConfirmedUnsyncedPrivateStorage:true,
  ownerConfirmedIdentityMapping:true,commandSha256:commandFingerprint(),runNonce:randomBytes(16).toString('hex')});
const source=()=>({...envelope(),source:{url:sourceUrl,NEON_PROJECT_ID:expected.projectId,expected},externalReferences:[],ownerConfirmedReferenceInventory:true});
const input=(dir:string,value:unknown)=>{const f=path.join(dir,'input.json');fs.writeFileSync(f,JSON.stringify(value),{mode:0o600});return f;};
afterEach(()=>{for(const p of roots.splice(0))fs.rmSync(p,{recursive:true,force:true});});

describe('314 owner-command preflight and refusal boundary',()=>{
  it('requires private exclusive regular files and canonical private directories',()=>{
    const dir=root(),f=input(dir,source());expect(privateFile(f).length).toBeGreaterThan(0);
    fs.chmodSync(f,0o644);expect(()=>privateFile(f)).toThrow('PRIVATE_FILE_PERMISSIONS');fs.chmodSync(f,0o600);
    fs.linkSync(f,path.join(dir,'hardlink'));expect(()=>privateFile(f)).toThrow('PRIVATE_FILE_PERMISSIONS');
    fs.unlinkSync(path.join(dir,'hardlink'));fs.symlinkSync(f,path.join(dir,'symlink'));
    expect(()=>privateFile(path.join(dir,'symlink'))).toThrow('PRIVATE_FILE_PERMISSIONS');
    fs.chmodSync(dir,0o755);expect(()=>privateDirectory(dir)).toThrow('PRIVATE_DIRECTORY_PERMISSIONS');
  });
  it('checks direct endpoint identities without accepting pooled, external or overridden connections',()=>{
    expect(endpoint(sourceUrl,expected,'source',undefined).sqlRole).toBe('synthetic');
    for(const suffix of ['?options=secret','?sslmode=disable','?connect_timeout=1&connect_timeout=2','#secret'])
      expect(()=>endpoint(sourceUrl+suffix,expected,'source',undefined)).toThrow();
    for(const host of ['ep-synthetic-pooler.c-4.us-west-2.aws.neon.tech','synthetic.invalid','127.0.0.1'])
      expect(()=>endpoint(sourceUrl.replace(expected.host,host),{...expected,host,endpointId:host.split('.')[0]},'source',undefined)).toThrow();
    const target={host:'synthetic.horizon.psdb.cloud',database:'synthetic',role:'synthetic',endpointId:'synthetic-branch',projectId:'synthetic-project'};
    expect(endpoint(`postgresql://synthetic.synthetic-branch:synthetic@${target.host}/synthetic`,target,'target',undefined).sqlRole).toBe('synthetic');
    expect(()=>endpoint(`postgresql://synthetic.synthetic-branch:synthetic@${target.host}:6432/synthetic`,target,'target',undefined)).toThrow('CONNECTION_PORT');
  });
  it('uses a clean child environment and service/pass files, never a credential argument or ambient PG variable',()=>{
    const dir=root(),connection=endpoint(sourceUrl,expected,'source',undefined);
    const env=serviceFiles(connection,dir,{readonly:true});
    expect(env).toEqual({...BASE_ENV,PGSERVICEFILE:path.join(dir,'pg_service.conf'),PGSERVICE:'rehearsal',PGPASSFILE:path.join(dir,'pgpass'),PGSYSCONFDIR:dir,TMPDIR:dir});
    expect(JSON.stringify(env)).not.toContain('synthetic-password');
    expect(fs.readFileSync(env.PGSERVICEFILE,'utf8')).toContain('sslmode=verify-full\n');
    expect(fs.readFileSync(env.PGSERVICEFILE,'utf8')).toContain('channel_binding=require\n');
    expect(fs.readFileSync(env.PGSERVICEFILE,'utf8')).toContain('connect_timeout=30\n');
    expect(fs.statSync(env.PGPASSFILE).mode&0o777).toBe(0o600);
  });
  it('pins the executable and owner approvals before any subprocess or connection',async()=>{
    for(const patch of [{commandSha256:'0'.repeat(64)},{ownerApprovedExecution:false},{ownerConfirmedIdentityMapping:false},
      {extra:'synthetic-secret'}, {source:{...source().source,NEON_PROJECT_ID:'wrong-project'}}]) {
      let calls=0;const logs:string[]=[];
      const result=await runSource({inputPath:input(root(),{...source(),...patch}),local:undefined,signal:undefined,
        tool:()=>{calls++;throw Error('synthetic-secret');},emit:(line:string)=>logs.push(line)});
      expect(result.verdict).toBe('STOP');expect(calls).toBe(0);expect(logs.join('')).not.toContain('synthetic-secret');
    }
    expect(()=>validateEnvelope({...envelope(),runNonce:'secret'},'source')).toThrow('RUN_NONCE');
  });
  it('refuses insufficient space before any subprocess',async()=>{
    let calls=0;const result=await runSource({inputPath:input(root(),source()),local:undefined,signal:undefined,
      tool:()=>{calls++;throw Error();},space:()=>0,emit:()=>{}});
    expect(result.code).toBe('LOCAL_FREE_SPACE');expect(calls).toBe(0);
  });
  it('sanitizes failed subprocess diagnostics and removes credential copies without retry',async()=>{
    const dir=root(),logs:string[]=[];let calls=0;
    const result=await runSource({inputPath:input(dir,source()),local:undefined,signal:undefined,
      tool:(_command:unknown,_args:unknown,options:Parameters<typeof spawn>[2])=>{calls++;return spawn(process.execPath,['-e',
        `process.stderr.write('synthetic-secret-from-tool');process.exit(1)`],options);},emit:(line:string)=>logs.push(line)});
    expect(calls).toBe(1);expect(result.verdict).toBe('STOP');expect(result.code).toBe('TOOL_UNCERTAIN');
    expect(logs.join('')).not.toMatch(/synthetic|postgres|password|cause|message/);
    const stage=fs.readdirSync(dir).find(n=>n.startsWith('source-')&&!n.endsWith('.json'))!;
    expect(fs.existsSync(path.join(dir,stage,'pgpass'))).toBe(false);
    expect(fs.existsSync(path.join(dir,stage,'pg_service.conf'))).toBe(false);
    expect(privateFile(path.join(dir,stage,'tool-1.stderr')).toString()).toBe('synthetic-secret-from-tool');
  });
  it('an already cancelled command starts no subprocess and cannot resume',async()=>{
    const dir=root(),file=input(dir,source());let calls=0;
    const options={inputPath:file,local:undefined,signal:AbortSignal.abort(),tool:()=>{calls++;throw Error();},emit:()=>{}};
    expect((await runSource(options)).verdict).toBe('STOP');
    expect((await runSource({...options,signal:undefined})).verdict).toBe('STOP');expect(calls).toBe(0);
  });
  it('removes only positional outer framing and preserves all schema SQL bytes',()=>{
    const schema=(token:string,version:string,body:string)=>`--\n-- PostgreSQL database dump\n--\n\n\\restrict ${token}\n\n-- Dumped from database version ${version}\n-- Dumped by pg_dump version 18.6\n${body}\n\\unrestrict ${token}\n\n`;
    expect(schemaDigest(schema('ABC','18.7','CREATE TABLE t(id integer);')))
      .toBe(schemaDigest(schema('DEF','18.8','CREATE TABLE t(id integer);')));
    expect(schemaDigest(schema('ABC','18.7','-- Dumped from database version secret')))
      .not.toBe(schemaDigest(schema('ABC','18.7','-- Dumped from database version changed')));
    expect(schemaDigest(schema('ABC','18.7','CHECK (n > 0)')))
      .not.toBe(schemaDigest(schema('ABC','18.7','CHECK (n >= 0)')));
    expect(schemaDigest(schema('ABC','18.7','SELECT  42;')))
      .not.toBe(schemaDigest(schema('ABC','18.7','SELECT 42;')));
    expect(()=>schemaDigest(schema('ABC','18.7','SELECT 42;').replace('\\unrestrict ABC','\\unrestrict DEF'))).toThrow('SCHEMA_FORMAT');
    expect(()=>schemaDigest('arbitrary sql')).toThrow('SCHEMA_FORMAT');
  });
  it('permits references only on a registered disposable lane with an explicit role map',()=>{
    const reference={lane:'lane-3',testDatabaseUrl:'postgresql://dfs_ev_test:dfs_ev_test@127.0.0.1:54349/dfs_ev_test',roleMap:{synthetic:'dfs_ev_test'}};
    expect(referenceEnvironment(reference)).toEqual({DB_TEST_LANE:reference.lane,TEST_DATABASE_URL:reference.testDatabaseUrl});
    for(const patch of [{testDatabaseUrl:'postgresql://synthetic:synthetic@remote.invalid/synthetic'},
      {testDatabaseUrl:reference.testDatabaseUrl.replace('/dfs_ev_test','/not_disposable')},
      {lane:'not-registered'},{roleMap:{}},{roleMap:{synthetic:''}},{extra:true}])
      expect(()=>referenceEnvironment({...reference,...patch})).toThrow();
  });
  it('records archive sequence state exactly and refuses incomplete or duplicate coverage',()=>{
    const expected=[{identity:'public.s'}];
    expect(archiveSequences("SELECT pg_catalog.setval('public.s', 9007199254740993, false);",expected))
      .toEqual([{identity:'public.s',value:'9007199254740993',called:false}]);
    expect(()=>archiveSequences('',expected)).toThrow('ARCHIVE_SEQUENCE_COVERAGE');
    expect(()=>archiveSequences("SELECT pg_catalog.setval('public.s', 1, true);\n".repeat(2),expected)).toThrow('ARCHIVE_SEQUENCE_COVERAGE');
  });
});
