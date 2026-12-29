import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createScratchHarness } from './scratch.mjs';
import { ensureLegacyPredictiveRoles } from './legacyRoles.ts';
import { ensureCorpusImporterRole } from './corpusRoles.ts';
import { commandContext, serviceFiles, removeCredentialCopies, hash } from '../scripts/rehearsal/private-command.mjs';
import { SESSION_SQL, compareManifest } from '../scripts/rehearsal/reconcile.mjs';
import { runSource, runRestore, verifyCopy, commandFingerprint } from '../scripts/rehearsal/snapshot-command.mjs';

import { runInspect314, inspectFingerprint314 } from '../scripts/rehearsal/inspect-target.mjs';
import { ownerInventory314 } from '../scripts/rehearsal/owner-inventory.mjs';

const fixtureTool=(command,args,options)=> process.platform==='linux' || process.env.DFS314_CONTAINER_CLIENTS==='1'
  ? spawn(process.execPath,[fileURLToPath(new URL('./rehearsal-client.mjs',import.meta.url)),path.basename(command),...args],
    {...options,env:{...options.env,DB_TEST_LANE:process.env.DB_TEST_LANE??'default'}})
  : spawn(command,args,options);
const nonce = () => randomBytes(16).toString('hex');
const envelope = stage => ({ formatVersion: 1, stage, ownerApprovedExecution: true,
  ownerConfirmedUnsyncedPrivateStorage: true, ownerConfirmedIdentityMapping: true,
  commandSha256: commandFingerprint(), runNonce: nonce() });
const expected = c => ({ host: c.host, database: c.database, role: c.user,
  endpointId: 'synthetic-endpoint', projectId: 'synthetic-project' });
const url = c => `postgresql://${c.user}:${c.password}@${c.host}:${c.port}/${c.database}`;
const reference = roleMap => ({ lane: process.env.DB_TEST_LANE ?? 'default', testDatabaseUrl: process.env.TEST_DATABASE_URL, roleMap });
const write = (root, name, input) => {
  const file = path.join(root, name); fs.writeFileSync(file, JSON.stringify(input), { mode: 0o600 }); return file;
};

test('314 real PG18 source and restore preserve complete synthetic copy', { timeout: 120_000 }, async (t) => {
  // The normal test:db runner owns the lane lease, as for the other registered Node DB cases.
  const lease = {failureSignal:AbortSignal.timeout(120_000)};
  const harness = await createScratchHarness(process.env);
  const root = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'dfs314-copy-'))); fs.chmodSync(root, 0o700);
  const emitted = [];
  try {
    await harness.withDatabase(async (source, sourceConfig) => {
      await source.query(`CREATE TYPE public.copy_kind AS ENUM ('alpha','β');
        CREATE DOMAIN public.copy_positive AS numeric(40,20) CHECK (VALUE>0);
        CREATE TABLE public.serial_fixture (id bigserial PRIMARY KEY, kind public.copy_kind, positive public.copy_positive);
        INSERT INTO public.serial_fixture(kind,positive) VALUES ('β',1.00000000000000000001);
        CREATE TABLE public.copy_fixture (id bigint, n numeric(40,20), b bytea,
        t timestamptz, a text[], j jsonb, nullable text, payload text NOT NULL, CONSTRAINT copy_positive_n CHECK (n>0));
        INSERT INTO public.copy_fixture SELECT 9007199254740993, 1.00000000000000000001,
          decode('00ff','hex'),'2026-12-18T00:00:00Z',ARRAY[NULL,'','é'],
          '{"key":"value"}',NULL,repeat(md5((g%4096)::text),16) FROM generate_series(1,4096) g;
        CREATE TABLE public.refs (key text); INSERT INTO public.refs VALUES ('synthetic-object'),('synthetic-object'),(NULL),('');
        CREATE SEQUENCE public.called_seq; SELECT setval('public.called_seq',9007199254740993,true);
        CREATE SEQUENCE public.uncalled_seq; SELECT setval('public.uncalled_seq',42,false);
        CREATE INDEX copy_fixture_id ON public.copy_fixture(id);
        CREATE FUNCTION public.copy_value() RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 42';
        GRANT SELECT ON public.copy_fixture TO PUBLIC;
        GRANT SELECT ON public.refs TO pg_monitor;
        ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO pg_monitor;`);
      const input = { ...envelope('source'), source: { url: url(sourceConfig), NEON_PROJECT_ID: 'synthetic-project',
        expected: expected(sourceConfig) }, externalReferences: [{ schema: 'public', table: 'refs', column: 'key' }],
        ownerConfirmedReferenceInventory: true };
      const snapshot = await runSource({ inputPath: write(root, 'source.json', input),
        local: { config: sourceConfig, assertTarget: harness.assertTarget }, signal: lease.failureSignal,tool:fixtureTool,
        emit: line => emitted.push(line) });
      assert.equal(snapshot.verdict, 'PASS', snapshot.code);
      assert.equal(snapshot.counts.rows, 4101);
      assert.deepEqual(snapshot.work,{processes:8,queries:21});
      await harness.withDatabase(async (target, targetConfig) => {
        const manifest = JSON.parse(fs.readFileSync(path.join(snapshot.private.directory,'manifest.json')));
        const names = new Set([...manifest.security,...manifest.defaults,...manifest.extensions]
          .flatMap(o => [o.owner, ...(o.grants ?? []).flatMap(g => [g.grantor,g.grantee])]).filter(n => n !== 'PUBLIC'));
        const input = { ...envelope('copy'), target: { url: url(targetConfig), expected: expected(targetConfig), resourceId: 'synthetic-resource' },
          snapshot: snapshot.private, roleMap: Object.fromEntries([...names].map(n => [n,n === 'pg_monitor' ? 'pg_read_all_stats' : n])),
          reference: reference(Object.fromEntries([...names].map(n => [n,n]))),
          ownerApprovedRoleMapping: true, ownerConfirmedIsolatedCopyTarget: true };
        const restored = await runRestore({ inputPath: write(root,'copy.json',input),
          local: { config: targetConfig, assertTarget: harness.assertTarget }, signal: lease.failureSignal,tool:fixtureTool,
          emit: line => emitted.push(line) });
        assert.equal(restored.verdict, 'PASS', restored.code);
        assert.equal(restored.work.restore.securitySubmissions,2);
        assert.ok(restored.work.target.queries <= 30);
        assert.ok(restored.work.reference.queries <= 30);
        assert.equal(restored.private.reference.fixedPoint,true);
        assert.deepEqual(restored.private.reference.providerExceptions,[]);
        t.diagnostic(JSON.stringify({ fixture: 'synthetic-2MiB', source: snapshot.work, copy: restored.work, counts: restored.counts, timingsMs: restored.timingsMs }));

        assert.equal((await target.query('SELECT count(*)::int AS n FROM public.copy_fixture')).rows[0].n,4096);
        assert.deepEqual((await target.query(`SELECT id::text,n::text,encode(b,'hex') AS b,a,j,nullable FROM public.copy_fixture LIMIT 1`)).rows[0],
          {id:'9007199254740993',n:'1.00000000000000000001',b:'00ff',a:[null,'','é'],j:{key:'value'},nullable:null});
        assert.deepEqual((await target.query(`SELECT last_value::text,is_called FROM public.called_seq`)).rows[0],
          {last_value:'9007199254740993',is_called:true});
        assert.deepEqual((await target.query(`SELECT last_value::text,is_called FROM public.uncalled_seq`)).rows[0],
          {last_value:'42',is_called:false});
        const verify = async () => {
          const dir=fs.mkdtempSync(path.join(root,'verify-')); fs.chmodSync(dir,0o700);
          const ctx=commandContext(dir,serviceFiles({...targetConfig,sqlRole:targetConfig.user},dir,{readonly:true,local:true}),{signal:lease.failureSignal,tool:fixtureTool});
          const sql=await ctx.sql();
          try { await sql.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;'+SESSION_SQL);
            const actual=await verifyCopy(sql,ctx,manifest,input.roleMap,restored.private.reference); await sql.query('COMMIT;'); return actual;
          } finally { await sql.close();ctx.close();removeCredentialCopies(dir); }
        };
        await verify();
        const probes=[
          ['missing table','DROP TABLE public.serial_fixture','RELATION_MISMATCH',null],
          ['missing row',`DELETE FROM public.refs WHERE ctid=(SELECT ctid FROM public.refs WHERE key='synthetic-object' LIMIT 1)`,'ROW_MISMATCH',`INSERT INTO public.refs VALUES ('synthetic-object')`],
          ['missing index','DROP INDEX public.copy_fixture_id','STRUCTURE_MISMATCH','CREATE INDEX copy_fixture_id ON public.copy_fixture(id)'],
          ['missing function','DROP FUNCTION public.copy_value()','SECURITY_MISMATCH',`CREATE FUNCTION public.copy_value() RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 42'`],
          ['missing grant','REVOKE SELECT ON public.copy_fixture FROM PUBLIC','SECURITY_MISMATCH','GRANT SELECT ON public.copy_fixture TO PUBLIC'],
          ['altered CHECK', 'ALTER TABLE public.copy_fixture DROP CONSTRAINT copy_positive_n; ALTER TABLE public.copy_fixture ADD CONSTRAINT copy_positive_n CHECK (n > -1)', 'SCHEMA_MISMATCH', 'ALTER TABLE public.copy_fixture DROP CONSTRAINT copy_positive_n; ALTER TABLE public.copy_fixture ADD CONSTRAINT copy_positive_n CHECK (n > 0)'],
          ['missing constraint','ALTER TABLE public.copy_fixture DROP CONSTRAINT copy_positive_n','STRUCTURE_MISMATCH','ALTER TABLE public.copy_fixture ADD CONSTRAINT copy_positive_n CHECK (n>0)'],
          ['extra constraint','ALTER TABLE public.copy_fixture ADD CONSTRAINT extra_check CHECK (id>0)','STRUCTURE_MISMATCH','ALTER TABLE public.copy_fixture DROP CONSTRAINT extra_check'],
          ['missing NOT NULL','ALTER TABLE public.copy_fixture ALTER COLUMN payload DROP NOT NULL','STRUCTURE_MISMATCH','ALTER TABLE public.copy_fixture ALTER COLUMN payload SET NOT NULL'],
          ['extra index','CREATE INDEX extra_index ON public.copy_fixture(n)','STRUCTURE_MISMATCH','DROP INDEX public.extra_index'],
          ['extra function',`CREATE FUNCTION public.extra_value() RETURNS integer LANGUAGE sql AS 'SELECT 7'`,'SECURITY_MISMATCH','DROP FUNCTION public.extra_value()'],
          ['changed function body',`CREATE OR REPLACE FUNCTION public.copy_value() RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 43'`,'STRUCTURE_MISMATCH',`CREATE OR REPLACE FUNCTION public.copy_value() RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 42'`],
          ['extra grant','GRANT INSERT ON public.copy_fixture TO PUBLIC','SECURITY_MISMATCH','REVOKE INSERT ON public.copy_fixture FROM PUBLIC'],
          ['extra extension','CREATE EXTENSION hstore','SECURITY_MISMATCH','DROP EXTENSION hstore'],
          ['sequence state',`SELECT setval('public.uncalled_seq',43,true)`,'SEQUENCE_MISMATCH',`SELECT setval('public.uncalled_seq',42,false)`],
          ['default grant','ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT ON TABLES FROM pg_read_all_stats','SECURITY_MISMATCH','ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO pg_read_all_stats'],
        ];
        // Roll each mutation back, including DROP, so the exact same copy is
        // independently verified before and after every negative probe.
        for(const [name,mutation,code,undo] of probes) {
          t.diagnostic('negative probe: ' + name);
          if(name==='missing table') {
            await target.query('ALTER TABLE public.serial_fixture RENAME TO missing_serial_fixture');
            await assert.rejects(verify(),e=>e.code===code,name);
            await target.query('ALTER TABLE public.missing_serial_fixture RENAME TO serial_fixture');
          } else {
            await target.query(mutation); await assert.rejects(verify(),e=>e.code===code,name); await target.query(undo);
          }
          await verify();
        }
        const observed=await verify();
        const externalOnly=structuredClone(observed);externalOnly.external[0].sha256='0'.repeat(64);
        assert.throws(()=>compareManifest(manifest,externalOnly,input.roleMap),e=>e.code==='EXTERNAL_REFERENCE_MISMATCH');
        // The actual row verifier also refuses a changed reference value.
        await target.query(`UPDATE public.refs SET key='other-reference' WHERE key='synthetic-object'`);
        await assert.rejects(verify(),e=>e.code==='ROW_MISMATCH');
        await target.query(`UPDATE public.refs SET key='synthetic-object' WHERE key='other-reference'`);
        await verify();
        // initdb's plpgsql is intentionally absent from pg_dump. Recreating it
        // would make it a user extension, so test its removal last on this copy.
        await target.query('DROP EXTENSION plpgsql');
        await assert.rejects(verify(),e=>e.code==='SECURITY_MISMATCH','missing extension');
        assert.equal((await target.query(`SELECT nextval('public.serial_fixture_id_seq')::text AS id`)).rows[0].id,'2');
        // Pin and mapping refusals happen before any subprocess can connect.
        for(const patch of [{snapshot:{...input.snapshot,archiveSha256:'0'.repeat(64)}},{roleMap:{}},
          {target:{...input.target,expected:{...input.target.expected,database:'wrong-target'}}}]) {
          let calls=0;
          const refused=await runRestore({inputPath:write(root,nonce()+'.json',{...input,...patch,runNonce:nonce()}),
            local:{config:targetConfig,assertTarget:harness.assertTarget},tool:()=>{calls++;throw Error('unexpected');},emit:line=>emitted.push(line)});
          assert.equal(refused.verdict,'STOP');assert.equal(calls,0);
        }

      });
      const manifest = JSON.parse(fs.readFileSync(path.join(snapshot.private.directory,'manifest.json')));
      const names = new Set([...manifest.security,...manifest.defaults,...manifest.extensions]
        .flatMap(o=>[o.owner,...(o.grants??[]).flatMap(g=>[g.grantor,g.grantee])]).filter(n=>n!=='PUBLIC'));
      const roleMap=Object.fromEntries([...names].map(n=>[n,n]));
      for(const mode of ['partial','interrupted','late-security','commit-ack-lost']) await harness.withDatabase(async(target,targetConfig)=>{
        let pins=snapshot.private;
        if(mode==='partial') {
          const dir=fs.mkdtempSync(path.join(root,'damaged-'));fs.chmodSync(dir,0o700);
          const bytes=fs.readFileSync(path.join(snapshot.private.directory,'source.dump'));
          fs.writeFileSync(path.join(dir,'source.dump'),bytes.subarray(0,Math.floor(bytes.length*0.8)),{mode:0o600});
          const m={...manifest,archiveSha256:hash(fs.readFileSync(path.join(dir,'source.dump')))};
          const file=write(dir,'manifest.json',m);
          pins={...pins,directory:dir,manifestSha256:hash(fs.readFileSync(file)),archiveSha256:m.archiveSha256};
        }
        const input={...envelope('copy'),target:{url:url(targetConfig),expected:expected(targetConfig),resourceId:'synthetic-resource'},
          snapshot:pins,roleMap,reference:reference(roleMap),ownerApprovedRoleMapping:true,ownerConfirmedIsolatedCopyTarget:true};
        const abort=new AbortController();let imports=0;
        const tool=(command,args,options)=>{
          if(args.includes('--single-transaction') && fs.readFileSync(options.env.PGSERVICEFILE,'utf8').includes('dbname='+targetConfig.database+'\n')) {
            imports++;
            if(mode==='late-security' || mode==='commit-ack-lost') {
              const security=args.find(a=>a.endsWith('mapped-security.sql')).slice(7);
              // Fault injection only: fail after all native/security work, or
              // commit then sever the backend before the normal success exit.
              fs.appendFileSync(security, mode==='late-security'
                ? "DO $$ BEGIN RAISE EXCEPTION 'late security fault'; END $$;\n"
                : 'COMMIT; SELECT pg_terminate_backend(pg_backend_pid());\n');
            }
            if(mode==='interrupted') {
              // Real backend transaction with a portable local client; cancel
              // only after CREATE succeeded, not after an assumed startup delay.
              const ready = path.join(root, nonce()+'.ready');
              const pgModule = createRequire(import.meta.url).resolve('pg');
              const script = `const {Client}=require(${JSON.stringify(pgModule)}); const fs=require('node:fs');
                (async()=>{const c=new Client(${JSON.stringify(targetConfig)});await c.connect();
                await c.query('BEGIN; CREATE TABLE public.interrupted_copy(id integer)');
                fs.writeFileSync(${JSON.stringify(ready)},'ready',{mode:0o600});
                await c.query('SELECT pg_sleep(30); COMMIT');await c.end();})().catch(()=>{process.exitCode=1});`;
              const child=spawn(process.execPath,['-e',script],options);
              const poll=setInterval(()=>{if(fs.existsSync(ready)){clearInterval(poll);abort.abort();}},5);
              child.once('close',()=>clearInterval(poll));return child;
            }
          }
          return fixtureTool(command,args,options);
        };
        const file=write(root,nonce()+'.json',input);
        const refused=await runRestore({inputPath:file,local:{config:targetConfig,assertTarget:harness.assertTarget},
          signal:abort.signal,tool,emit:line=>emitted.push(line)});
        assert.equal(refused.verdict,'STOP');assert.equal(refused.cleanupRequired,true);
        // A truncated archive now fails in the reference restore, before any
        // target import. The interruption probe still reaches the target once.
        assert.equal(imports,mode==='partial'?0:1);
        const remaining=(await target.query(`SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'`)).rows[0].n;
        if(mode==='commit-ack-lost') assert.ok(remaining>0,'committed data exists despite lost acknowledgement');
        else assert.equal(remaining,0);
        if(mode!=='partial') assert.equal(refused.code,'RESTORE_OUTCOME_UNKNOWN');
        t.diagnostic('atomic refusal: '+mode+'; outcome='+refused.code+'; objects='+remaining);
        let retries=0;
        const repeated=await runRestore({inputPath:file,local:{config:targetConfig,assertTarget:harness.assertTarget},
          tool:()=>{retries++;throw Error('no retry');},emit:line=>emitted.push(line)});
        assert.equal(repeated.verdict,'STOP');assert.equal(retries,0);
      });
    });
    assert.ok(emitted.every(line => !/synthetic-|postgresql:|dfs_ev_test_|18\.6/.test(line)));
  } finally {
    await harness.close(); fs.rmSync(root,{ recursive:true,force:true });
  }
});


test('314 current repository schema survives export restore and exact reconciliation', { timeout: 120_000 }, async (t) => {
  const harness = await createScratchHarness(process.env);
  const root = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'dfs314-schema-')));
  fs.chmodSync(root, 0o700);
  const signal = AbortSignal.timeout(120_000);
  try {
    await harness.withDatabase(async (source, sourceConfig) => {
      // schema.sql conditionally grants to these existing local fixture roles.
      // Establish the complete role fixture so verification work is independent
      // of which other DB cases have already run on the disposable cluster.
      await ensureLegacyPredictiveRoles(source);
      await ensureCorpusImporterRole(source);
      await source.query(fs.readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8'));
      const sourceInput = { ...envelope('source'), source: { url: url(sourceConfig),
        NEON_PROJECT_ID: 'synthetic-project', expected: expected(sourceConfig) },
        externalReferences: [], ownerConfirmedReferenceInventory: true };
      const snapshot = await runSource({ inputPath: write(root, 'source.json', sourceInput),
        local: { config: sourceConfig, assertTarget: harness.assertTarget }, signal, tool: fixtureTool, emit: () => {} });
      assert.equal(snapshot.verdict, 'PASS', snapshot.code);
      const manifest = JSON.parse(fs.readFileSync(path.join(snapshot.private.directory, 'manifest.json')));
      const roles = new Set([...manifest.security, ...manifest.defaults, ...manifest.extensions]
        .flatMap(o => [o.owner, ...(o.grants ?? []).flatMap(g => [g.grantor, g.grantee])]).filter(n => n !== 'PUBLIC'));
      await harness.withDatabase(async (_target, targetConfig) => {
        const input = { ...envelope('copy'), target: { url: url(targetConfig), expected: expected(targetConfig), resourceId: 'synthetic-resource' },
          snapshot: snapshot.private, roleMap: Object.fromEntries([...roles].map(n => [n, n])),
          reference: reference(Object.fromEntries([...roles].map(n => [n, n]))),
          ownerApprovedRoleMapping: true, ownerConfirmedIsolatedCopyTarget: true };
        const copy = await runRestore({ inputPath: write(root, 'copy.json', input),
          local: { config: targetConfig, assertTarget: harness.assertTarget }, signal, tool: fixtureTool, emit: () => {} });
        assert.equal(copy.verdict, 'PASS', copy.code);
        assert.deepEqual({...copy.counts,archiveBytes:0},{tables:64,sequences:5,rows:32,externalReferenceSets:0,archiveBytes:0});
        assert.deepEqual(snapshot.work,{processes:8,queries:144});
        assert.equal(copy.work.restore.securitySubmissions,2);
        assert.ok(copy.work.target.queries <= copy.counts.tables + copy.counts.sequences + roles.size + 20);
        assert.ok(copy.work.reference.queries <= copy.counts.tables + copy.counts.sequences + roles.size + 20);
        t.diagnostic(JSON.stringify({ fixture: 'current-repository-schema', source: snapshot.work, copy: copy.work,
          counts: copy.counts, timingsMs: copy.timingsMs }));
      });
    });
  } finally {
    await harness.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('314 non-superuser database owner restores the current schema with exact reference verification', {timeout:120_000}, async(t)=>{
  const harness=await createScratchHarness(process.env);
  const root=fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(),'dfs314-owner-')));fs.chmodSync(root,0o700);
  const owner='dfs314_owner_'+randomBytes(10).toString('hex');
  const signal=AbortSignal.timeout(120_000);let roleCreated=false;
  try {
    await harness.withDatabase(async(source,sourceConfig)=>{
      await source.query(`CREATE ROLE "${owner}" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD 'dfs_ev_test'`);
      roleCreated=true;
      try {
        // Pinned bootstrap ownership has no pg_shdepend ownership rows. Keep
        // this role out of the database/schema/table owner fallback paths.
        await source.query(`ALTER DATABASE "${sourceConfig.database}" OWNER TO "${owner}";
          CREATE SCHEMA pinned_fixture AUTHORIZATION "${owner}";
          CREATE EXTENSION pgcrypto;
          CREATE FUNCTION pinned_fixture.bootstrap_only() RETURNS integer LANGUAGE sql AS 'SELECT 42'`);
        assert.equal((await source.query('SELECT oid::integer FROM pg_roles WHERE rolname=current_user')).rows[0].oid,10);
        assert.equal((await source.query(`SELECT count(*)::integer AS n FROM pg_class c
          JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_'
          AND n.nspname<>'information_schema' AND c.relowner=10`)).rows[0].n,0);
        let inventorySubmissions=0;
        const pinned=await ownerInventory314({query:async(q)=>{
          inventorySubmissions++;return (await source.query(q)).rows[0].json_build_object;
        }});
        assert.equal(inventorySubmissions,1);
        assert.ok(pinned.distinctOwners.includes(sourceConfig.user));
        for(const [kind,identity] of [['extension','pgcrypto'],['extension','plpgsql'],
          ['function','pinned_fixture.bootstrap_only()']])
          assert.ok(pinned.objects.some(o=>o.kind===kind&&o.identity===identity&&o.owner===sourceConfig.user),
            'pinned owner object missing: '+kind+' '+identity);
        assert.equal((await source.query(`SELECT count(*)::integer AS n FROM pg_shdepend
          WHERE dbid=(SELECT oid FROM pg_database WHERE datname=current_database()) AND deptype='o' AND refobjid=10`)).rows[0].n,0);
        await source.query('DROP EXTENSION pgcrypto; DROP SCHEMA pinned_fixture CASCADE');
        t.diagnostic('pinned bootstrap owner: extension/function listed without tables; one inventory submission');
        await ensureLegacyPredictiveRoles(source);await ensureCorpusImporterRole(source);
        await source.query(`ALTER DATABASE "${sourceConfig.database}" OWNER TO "${owner}"; SET ROLE "${owner}"`);
        await source.query(fs.readFileSync(new URL('../../schema.sql',import.meta.url),'utf8'));
        await source.query('RESET ROLE');
        assert.equal((await source.query("SELECT relacl IS NULL AS default_acl FROM pg_class WHERE oid='public.creator_video_submissions_id_seq'::regclass")).rows[0].default_acl,true);
        const userConfig={...sourceConfig,user:owner};
        const registered=(config)=>{assert.equal(config.user,owner);harness.assertTarget({...config,user:sourceConfig.user});};
        const sourceInput={...envelope('source'),source:{url:url(userConfig),NEON_PROJECT_ID:'synthetic-project',expected:expected(userConfig)},
          externalReferences:[],ownerConfirmedReferenceInventory:true};
        const snapshot=await runSource({inputPath:write(root,'owner-source.json',sourceInput),
          local:{config:userConfig,assertTarget:registered},signal,tool:fixtureTool,emit:()=>{}});
        assert.equal(snapshot.verdict,'PASS',snapshot.code);
        const manifest=JSON.parse(fs.readFileSync(path.join(snapshot.private.directory,'manifest.json')));
        assert.ok(manifest.owners.distinctOwners.includes(owner));
        assert.ok(manifest.owners.schemaCreate.some(o=>o.tableOwner===owner&&o.schemaOwner==='pg_database_owner'&&o.canCreate));
        const names=new Set([...manifest.security,...manifest.defaults,...manifest.extensions]
          .flatMap(o=>[o.owner,...(o.grants??[]).flatMap(g=>[g.grantor,g.grantee])]).filter(n=>n!=='PUBLIC'));
        const map=Object.fromEntries([...names].map(n=>[n,n]));
        for(const name of names)if(![owner,'pg_database_owner',sourceConfig.user].includes(name))
          await source.query(`GRANT "${name.replaceAll('"','""')}" TO "${owner}"`);
        await harness.withDatabase(async(target,targetConfig)=>{
          await target.query(`ALTER DATABASE "${targetConfig.database}" OWNER TO "${owner}"; SET ROLE "${owner}"`);
          const privilege=(await target.query(`SELECT current_user AS name,rolsuper,
            (SELECT count(*)::integer FROM pg_roles r WHERE r.rolsuper AND pg_has_role(current_user,r.oid,'SET')) AS super_memberships
            FROM pg_roles WHERE rolname=current_user`)).rows[0];
          assert.equal(privilege.name,owner);assert.equal(privilege.rolsuper,false);assert.equal(privilege.super_memberships,0);
          await target.query('RESET ROLE');
          const config={...targetConfig,user:owner};
          const local={config,assertTarget:registered,settings:{maxConnections:100,workMemKb:4096}};
          // The registry guard still checks this independently registered target;
          // only the synthetic role differs from the shared fixture's login.
          const inspectInput={formatVersion:1,stage:'inspect-target',ownerApprovedExecution:true,
            ownerConfirmedUnsyncedPrivateStorage:true,commandSha256:inspectFingerprint314(),
            target:{url:url(config),expected:expected(config),resourceId:'synthetic-target'},pooler:{maxClientConn:400,
              defaultPoolSize:20,reservePoolSize:0,processes:1,maxDbConnections:20,
              transactionMode:true,providerReserve:5,ownerConfirmed:true}};
          const inspected=await runInspect314({inputPath:write(root,'inspect.json',inspectInput),local,signal,tool:fixtureTool,emit:()=>{}});
          assert.equal(inspected.verdict,'PASS',inspected.code);assert.equal(inspected.work.queries,1);
          const input={...envelope('copy'),target:inspectInput.target,snapshot:snapshot.private,roleMap:map,
            reference:reference(map),ownerApprovedRoleMapping:true,ownerConfirmedIsolatedCopyTarget:true};
          const copy=await runRestore({inputPath:write(root,'owner-copy.json',input),local,signal,tool:fixtureTool,emit:()=>{}});
          // Independent behavioral oracle: do not use SECURITY_SQL or its ACL
          // expansion here. Matching wrong catalog queries can hide lost rights.
          const sequenceRights=(await target.query(`SELECT
            has_sequence_privilege($1,'public.creator_video_submissions_id_seq','SELECT') AS select_right,
            has_sequence_privilege($1,'public.creator_video_submissions_id_seq','UPDATE') AS update_right,
            has_sequence_privilege($1,'public.creator_video_submissions_id_seq','USAGE') AS usage_right`,[owner])).rows[0];
          assert.deepEqual(sequenceRights,{select_right:true,update_right:true,usage_right:true},
            'NULL source ACL must restore owner SELECT, UPDATE and USAGE');
          if(copy.verdict!=='PASS') for(const file of fs.readdirSync(root,{recursive:true}).filter(f=>String(f).endsWith('.stderr'))) t.diagnostic(String(file)+': '+fs.readFileSync(path.join(root,file),'utf8'));
          assert.equal(copy.verdict,'PASS',copy.code);assert.equal(copy.private.target.role,owner);
          assert.equal(copy.private.reference.fixedPoint,true);assert.equal(copy.work.restore.securitySubmissions,2);
          const inv=await ownerInventory314({query:async(q)=>(await target.query(q)).rows.map(o=>o.json_build_object).join('\n')});
          assert.ok(inv.distinctOwners.includes(owner));assert.ok(inv.schemaCreate.every(o=>o.canCreate));
          // Existing object owner can temporarily lose CREATE: refuse before a
          // subsequent copy rather than discovering this late in a restore.
          await target.query('REVOKE CREATE ON SCHEMA public FROM pg_database_owner');
          await assert.rejects(ownerInventory314({query:async(q)=>(await target.query(q)).rows.map(o=>o.json_build_object).join('\n')}),e=>e.code==='OWNER_SCHEMA_CREATE');
          t.diagnostic(JSON.stringify({fixture:'current-schema-non-superuser-owner',superuser:false,superuserMemberships:0,
            tables:copy.counts.tables,sequences:copy.counts.sequences,fixedPoint:true,securitySubmissions:2,
            inspectSubmissions:1,copy:copy.work,timingsMs:copy.timingsMs}));
        });
      } finally {
        await source.query('RESET ROLE');
        // Leave no role-owned objects outside this registered scratch database.
        // The scratch owner closes/drops it before the role is removed below.
      }
    });
  } finally {
    if(roleCreated)await harness.withDatabase(async(admin)=>{await admin.query(`DROP ROLE "${owner}"`);});
    await harness.close();fs.rmSync(root,{recursive:true,force:true});
  }
});
