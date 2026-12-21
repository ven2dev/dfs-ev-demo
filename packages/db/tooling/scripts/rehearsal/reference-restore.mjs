// The same archive is restored twice on the registered disposable localhost
// PG18 lane. No provider exception is approved: the exception list is empty.
import fs from 'node:fs';
import path from 'node:path';
import { createScratchHarness } from '../../tests/scratch.mjs';
import { startDatabaseTestRun } from '../../tests/startup.mts';
import { parseTestDatabaseUrl } from '../../tests/target.mts';
import { check, exactKeys, text, commandContext, serviceFiles, removeCredentialCopies, hash } from './private-command.mjs';
import { metadata, collect, compareManifest, mappedSecurity, checkRoles, applySecurity, schemaText, SESSION_SQL, same } from './reconcile.mjs';

export function referenceEnvironment(input) {
  exactKeys(input, ['lane','testDatabaseUrl','roleMap']);
  text(input.lane); text(input.testDatabaseUrl);
  check(input.roleMap && !Array.isArray(input.roleMap) && Object.keys(input.roleMap).length > 0, 'ROLE_MAPPING');
  Object.entries(input.roleMap).forEach(([a,b]) => { text(a); text(b); });
  // Reuse the strict registered lane/throwaway URL guard. Ambient credentials
  // are never inherited; no arbitrary localhost database can be selected.
  parseTestDatabaseUrl(input.testDatabaseUrl, input.lane);
  return { DB_TEST_LANE: input.lane, TEST_DATABASE_URL: input.testDatabaseUrl };
}

export async function prepareReference({ input, manifest, archive, directory, signal, tool, leaseHeld = false }) {
  const environment = referenceEnvironment(input), mapped = mappedSecurity(manifest, input.roleMap);
  let lease, harness;
  const work = { processes: 0, queries: 0 };
  const contexts = [];
  const withContext = async (config, stage, run) => {
    harness.assertTarget(config);
    const dir = fs.mkdtempSync(path.join(directory, stage + '-')); fs.chmodSync(dir, 0o700);
    const ctx = commandContext(dir, serviceFiles({ ...config, sqlRole: config.user }, dir, { readonly: false, local: true }), { signal, tool });
    contexts.push(ctx);
    let sql;
    try { sql = await ctx.sql(); return await run(sql, ctx, dir); }
    finally { try { await sql?.close(); } finally { ctx.close(); removeCredentialCopies(dir); } }
  };
  const dump = async ctx => (await ctx.run('pg_dump', ['--no-password','--dbname=service=rehearsal',
    '--format=plain','--schema-only','--no-owner','--no-acl','--lock-wait-timeout=30s'])).toString('utf8');
  const restore = (ctx, file) => ctx.run('pg_restore', ['--no-password','--dbname=service=rehearsal',
    '--single-transaction','--exit-on-error','--no-owner','--no-acl',file]);
  try {
    // Local tests already hold the parent's lease. Hosted owner execution takes
    // the existing exclusive lane lease so a reference cannot race another run.
    if (!leaseHeld) lease = await startDatabaseTestRun(environment);
    if (lease) signal = signal ? AbortSignal.any([signal, lease.failureSignal]) : lease.failureSignal;
    harness = await createScratchHarness(environment);
    const result = await harness.withDatabase(async (_client, config) => withContext(config, 'reference', async (sql, ctx, dir) => {
      const meta = await metadata(sql);
      check(meta.versionNum >= 180000 && meta.versionNum <= 189999, 'TARGET_MAJOR_VERSION');
      same(manifest.serialization, Object.fromEntries(Object.keys(manifest.serialization).map(k => [k,meta[k]])), 'SERIALIZATION_MISMATCH');
      await checkRoles(sql, mapped);
      await restore(ctx, archive);
      await sql.query('BEGIN;' + SESSION_SQL);
      await applySecurity(sql, mapped);
      await sql.query('COMMIT;');
      await sql.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;' + SESSION_SQL);
      const actual = await collect(sql, manifest.externalReferences);
      compareManifest(manifest, actual, input.roleMap);
      const schema = schemaText(await dump(ctx));
      const referenceArchive = path.join(dir, 'reference.dump');
      await ctx.run('pg_dump', ['--no-password','--dbname=service=rehearsal','--format=custom',
        '--no-owner','--no-acl','--lock-wait-timeout=30s','--file=' + referenceArchive]);
      fs.chmodSync(referenceArchive, 0o600);
      await sql.query('COMMIT;');
      await harness.withDatabase(async (_second, secondConfig) => withContext(secondConfig, 'fixed-point', async (secondSql, secondCtx) => {
        const secondMeta = await metadata(secondSql);
        check(secondMeta.versionNum >= 180000 && secondMeta.versionNum <= 189999, 'TARGET_MAJOR_VERSION');
        await restore(secondCtx, referenceArchive);
        check(schemaText(await dump(secondCtx)) === schema, 'FIXED_POINT_MISMATCH');
      }));
      return { schema, schemaSha256: hash(schema), fixedPoint: true,
        providerExceptions: [], exactPatch: meta.version, structureObjects: actual.structure.length };
    }));
    for (const ctx of contexts) { const measured = ctx.metrics(); work.processes += measured.processes; work.queries += measured.queries; }
    return { ...result, work };
  } finally {
    try { await harness?.close(); } finally { await lease?.close(); }
  }
}
