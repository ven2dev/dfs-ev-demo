import { ownerInventory314 } from './owner-inventory.mjs';
import { inspectLive314 } from './inspect-target.mjs';
import { restoreAtomic } from './atomic-restore.mjs';
// Reviewable owner commands only; importing makes no connection. Execution
// still requires the owner's separately approved hosted window and input.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { commandContext, serviceFiles, removeCredentialCopies, privateDirectory, privateFile,
  readInput, jsonWrite, check, text, exactKeys, endpoint, hash, freeBytes, LIMITS, Refusal } from './private-command.mjs';
import { targetVersion } from './contracts.mjs';
import { prepareReference, referenceEnvironment } from './reference-restore.mjs';
import { metadata, collect, schemaDigest, schemaText, archiveSequences, mappedSecurity, checkRoles,
  compareManifest, jsonRows, same, SESSION_SQL, RELATIONS_SQL } from './reconcile.mjs';

export function commandFingerprint() {
  const files = ['snapshot-command.mjs', 'private-command.mjs', 'reconcile.mjs','atomic-restore.mjs', 'reference-restore.mjs', 'contracts.mjs', 'copy-hash-spike.mjs','owner-inventory.mjs','inspect-target.mjs','settings-cost.ts'];
  return hash(files.map(name => name + '\0' + fs.readFileSync(new URL(name, import.meta.url), 'utf8')).join('\0'));
}
const common = ['formatVersion','stage','ownerApprovedExecution','ownerConfirmedUnsyncedPrivateStorage',
  'ownerConfirmedIdentityMapping','commandSha256','runNonce'];
export function validateEnvelope(input, stage) {
  check(input.formatVersion === 1 && input.stage === stage && input.ownerConfirmedIdentityMapping === true,
    'INPUT_STAGE');
  check(input.ownerApprovedExecution === true && input.ownerConfirmedUnsyncedPrivateStorage === true, 'OWNER_APPROVAL_REQUIRED');
  check(input.commandSha256 === commandFingerprint(), 'COMMAND_PIN');
  check(/^[a-f0-9]{32}$/.test(input.runNonce), 'RUN_NONCE');
}
function references(list) {
  check(Array.isArray(list), 'EXTERNAL_REFERENCE_INVENTORY');
  for (const ref of list) { exactKeys(ref, ['schema','table','column']); Object.values(ref).forEach(text); }
  check(new Set(list.map(ref => JSON.stringify(ref))).size === list.length, 'EXTERNAL_REFERENCE_INVENTORY');
  return list;
}
function validateSource(input, local) {
  exactKeys(input, [...common, 'source', 'externalReferences', 'ownerConfirmedReferenceInventory']);
  validateEnvelope(input, 'source');
  exactKeys(input.source, ['url','NEON_PROJECT_ID','expected']);
  check(input.source.NEON_PROJECT_ID === input.source.expected.projectId, 'PROJECT_MAPPING');
  check(input.ownerConfirmedReferenceInventory === true, 'EXTERNAL_REFERENCE_INVENTORY');
  return { connection: endpoint(input.source.url, input.source.expected, 'source', local),
    references: references(input.externalReferences) };
}
function validateRestore(input, local) {
  exactKeys(input, [...common, 'target', 'snapshot', 'roleMap', 'reference', 'ownerApprovedRoleMapping', 'ownerConfirmedIsolatedCopyTarget']);
  validateEnvelope(input, 'copy');
  check(input.ownerApprovedRoleMapping === true && input.ownerConfirmedIsolatedCopyTarget === true, 'TARGET_APPROVAL');
  exactKeys(input.target, ['url','expected','resourceId']); text(input.target.resourceId);
  exactKeys(input.snapshot, ['directory','manifestSha256','archiveSha256','schemaSha256']);
  check(input.roleMap && !Array.isArray(input.roleMap) && Object.keys(input.roleMap).length > 0, 'ROLE_MAPPING');
  Object.entries(input.roleMap).forEach(([a,b]) => { text(a); text(b); });
  referenceEnvironment(input.reference);
  return endpoint(input.target.url, input.target.expected, 'target', local);
}
function connected(meta, connection, readonly) {
  check(meta.database === connection.database && meta.role === connection.sqlRole && meta.inRecovery === false,
    'CONNECTED_IDENTITY');
  check(meta.readonly === (readonly ? 'on' : 'off'), 'CONNECTED_READ_ONLY');
  const version = targetVersion({ server_version_num: meta.versionNum, server_version: meta.version });
  check(version.verdict === 'PASS', 'TARGET_MAJOR_VERSION');
  check(meta.foreignTables === 0 && meta.largeObjects === 0, 'SOURCE_SCOPE_CHANGED');
  return version;
}
const serialization = meta => Object.fromEntries(['encoding','collate','ctype','localeProvider','locale','collationVersion']
  .map(key => [key,meta[key]]));
async function tools(ctx) {
  for (const name of ['psql','pg_dump','pg_restore']) {
    const version = (await ctx.run(name, ['--version'])).toString('utf8');
    check(new RegExp('^' + name + ' \\(PostgreSQL\\) 18\\.6(?: |\\n|$)').test(version), 'CLIENT_VERSION');
  }
}
const dumpArgs = ['--no-password','--dbname=service=rehearsal','--format=custom','--lock-wait-timeout=30s'];
async function decode(ctx, archive, schemaOnly) {
  return (await ctx.run('pg_restore', ['--no-owner','--no-acl', ...(schemaOnly ? ['--schema-only'] : []),
    '--file=-', archive])).toString('utf8');
}
function createRun(root, stage, nonce) {
  // Durable, exclusive reservation: any STOP/uncertain stage is not resumable.
  // D consumes the private cleanupRequired receipt; no resource deletion here.
  jsonWrite(path.join(root, `${stage}-${nonce}.attempt.json`), { stage, nonce, startedAt: new Date().toISOString() });
  const dir = fs.mkdtempSync(path.join(root, `${stage}-`)); fs.chmodSync(dir, 0o700);
  return dir;
}
function stageReceipt(stage) { return { issue: 314, stage, verdict: 'STOP', code: 'PREFLIGHT', cleanupRequired: stage === 'copy' }; }
const codes = new Set(['INPUT_FIELDS','INPUT_JSON','INPUT_STAGE','OWNER_APPROVAL_REQUIRED','COMMAND_PIN','RUN_NONCE',
  'PRIVATE_DIRECTORY_SYMLINK','PRIVATE_DIRECTORY_PERMISSIONS','PRIVATE_STORAGE_LOCATION','PRIVATE_FILE_PERMISSIONS',
  'CONNECTION_INPUT','CONNECTION_OPTIONS','CONNECTION_IDENTITY','CONNECTION_PORT','LOCAL_TARGET','SOURCE_DIRECT_HOST',
  'TARGET_DIRECT_HOST','PROJECT_MAPPING','EXTERNAL_REFERENCE_INVENTORY','TARGET_APPROVAL','ROLE_MAPPING','CONNECTED_IDENTITY',
  'CONNECTED_READ_ONLY','TARGET_MAJOR_VERSION','SOURCE_SCOPE_CHANGED','CLIENT_VERSION','TOOL_UNCERTAIN','RESTORE_OUTCOME_UNKNOWN','TOOL_DIAGNOSTIC',
  'SQL_UNCERTAIN','SQL_DIAGNOSTIC','SQL_SESSION','LOCAL_FREE_SPACE','CANONICAL_SIZE_LIMIT','CANONICAL_ROW_LIMIT',
  'ARCHIVE_SEQUENCE_COVERAGE','SNAPSHOT_PIN','TARGET_NOT_EMPTY','SAME_TARGET','SERIALIZATION_MISMATCH',
  'SCHEMA_FORMAT','SCHEMA_MISMATCH','STRUCTURE_MISMATCH','FIXED_POINT_MISMATCH','RELATION_MISMATCH','ROW_MISMATCH','SEQUENCE_MISMATCH','EXTERNAL_REFERENCE_MISMATCH',
  'OWNER_SCHEMA_CREATE','OWNER_INVENTORY','TARGET_SETTINGS_MISMATCH','SECURITY_MISMATCH','SECURITY_OBJECT_MISSING','ACL_PRIVILEGE','DEFAULT_ACL_KIND','DEFAULT_ACL_GRANTOR']);
function failure(error) { return error instanceof Refusal && codes.has(error.code) ? error.code : 'LOCAL_TOOL_OR_IO_FAILURE'; }
function emitReceipt(receipt, emit) {
  // Construct fixed public fields. Neither supplied keys nor exception messages
  // nor private identifiers/hashes are ever copied into this projection.
  const value = { issue: 314, stage: receipt.stage, verdict: receipt.verdict, code: receipt.code,
    cleanupRequired: receipt.cleanupRequired, elapsedMs: receipt.elapsedMs,
    ...(receipt.code === 'RESTORE_OUTCOME_UNKNOWN' ? {restoreOutcome:'UNKNOWN'} : {}) };
  if (receipt.verdict === 'PASS') {
    value.serverVersion = '18.x';
    value.counts = receipt.counts;
    value.timingsMs = receipt.timingsMs;
    value.work = receipt.work;
  }
  emit(JSON.stringify(value)); return value;
}

// The caller holds a REPEATABLE READ READ ONLY transaction. Reuse this exact
// verifier in local mutation proofs; no independent test-only parity algorithm.
export async function verifyCopy(sql, ctx, manifest, mapping, reference) {
  const actual = await collect(sql, manifest.externalReferences);
  compareManifest(manifest, actual, mapping);
  const snapshot = (await sql.query('SELECT pg_export_snapshot();')).trim();
  const targetSchema = await ctx.run('pg_dump', [...dumpArgs, '--format=plain','--schema-only','--no-owner','--no-acl','--snapshot=' + snapshot]);
  check(reference?.fixedPoint === true && reference.providerExceptions.length === 0
    && schemaText(targetSchema.toString('utf8')) === reference.schema, 'SCHEMA_MISMATCH');
  return actual;
}

export async function runSource({ inputPath, local, signal, tool, space = freeBytes,
  emit = line => { process.stdout.write(line + '\n'); } }) {
  const start = performance.now(), receipt = stageReceipt('source');
  let dir, ctx, sql;
  try {
    check(process.versions.node === '24.18.1', 'CLIENT_VERSION');
    const input = readInput(inputPath), root = path.dirname(inputPath);
    const options = validateSource(input, local);
    check(space(root) >= LIMITS.minimumFreeBytes, 'LOCAL_FREE_SPACE');
    dir = createRun(root, 'source', input.runNonce);
    const env = serviceFiles(options.connection, dir, { readonly: true, local: Boolean(local) });
    ctx = commandContext(dir, env, { signal, tool }); await tools(ctx); sql = await ctx.sql();
    await sql.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n' + SESSION_SQL);
    const meta = await metadata(sql); connected(meta, options.connection, true);
    check(space(root) >= Math.max(LIMITS.minimumFreeBytes, meta.bytes * LIMITS.sizeMultiplier + LIMITS.reserveBytes), 'LOCAL_FREE_SPACE');
    const owners = await ownerInventory314(sql);
    const relations = jsonRows(await sql.query(RELATIONS_SQL));
    for (const relation of relations.filter(r => ['r','p','m'].includes(r.kind))) {
      await sql.query(`LOCK TABLE ${relation.identity} IN ACCESS SHARE MODE;`);
    }
    const snapshot = (await sql.query('SELECT pg_export_snapshot();')).trim();
    check(/^[0-9A-F]+-[0-9A-F]+-[0-9]+$/.test(snapshot), 'SQL_SESSION');
    const archive = path.join(dir, 'source.dump');
    const dumpStart = performance.now();
    await ctx.run('pg_dump', [...dumpArgs, '--snapshot=' + snapshot, '--file=' + archive]);
    fs.chmodSync(archive, 0o600);
    const dumpMs = Math.round(performance.now() - dumpStart);
    const verificationStart = performance.now();
    const inventory = await collect(sql, options.references);
    const listing = (await ctx.run('pg_restore', ['--list',archive])).toString('utf8');
    const decoded = await decode(ctx, archive, false);
    inventory.sequences = archiveSequences(decoded, inventory.sequences);
    const schema = await decode(ctx, archive, true);
    const schemaPath = path.join(dir, 'schema.sql');
    fs.writeFileSync(schemaPath, schema, { flag: 'wx', mode: 0o600 });
    check(listing.includes('TABLE DATA') || inventory.tables.length === 0, 'SOURCE_SCOPE_CHANGED');
    const manifest = { formatVersion: 1, issue: 314, commandSha256: commandFingerprint(),
      source: input.source.expected, sourceVersion: { number: meta.versionNum, patch: meta.version },
      snapshot, owners, serialization: serialization(meta), externalReferences: options.references, ...inventory,
      archiveSha256: hash(privateFile(archive)), schemaSha256: schemaDigest(schema),
      sequenceProvenance: 'archive setval; sequence allocation is not MVCC/frozen' };
    jsonWrite(path.join(dir, 'manifest.json'), manifest);
    await sql.query('COMMIT;');
    receipt.work = ctx.metrics();
    receipt.verdict = 'PASS'; receipt.code = 'COMPLETE';
    receipt.counts = { tables: inventory.tables.length, sequences: inventory.sequences.length,
      rows: inventory.tables.reduce((a,t) => a+t.rows,0), externalReferenceSets: inventory.external.length,
      archiveBytes: fs.statSync(archive).size };
    receipt.timingsMs = { export: dumpMs, verify: Math.round(performance.now() - verificationStart) };
    receipt.private = { directory: dir, manifestSha256: hash(privateFile(path.join(dir,'manifest.json'))),
      archiveSha256: manifest.archiveSha256, schemaSha256: manifest.schemaSha256 };
  } catch (error) { receipt.code = failure(error); }
  finally {
    try { await sql?.close(); } catch { receipt.verdict = 'STOP'; receipt.code = 'SQL_UNCERTAIN'; }
    ctx?.close();
    try { if (dir) removeCredentialCopies(dir); } catch { receipt.verdict = 'STOP'; receipt.code = 'LOCAL_TOOL_OR_IO_FAILURE'; }
    receipt.elapsedMs = Math.round(performance.now() - start);
    try { if (dir) jsonWrite(path.join(dir,'receipt.json'), receipt); }
    catch { receipt.verdict = 'STOP'; receipt.code = 'LOCAL_TOOL_OR_IO_FAILURE'; }
  }
  emitReceipt(receipt, emit); return receipt;
}

export async function runRestore({ inputPath, local, signal, tool, space = freeBytes,
  emit = line => { process.stdout.write(line + '\n'); } }) {
  const start = performance.now(), receipt = stageReceipt('copy');
  let dir, ctx, sql;
  try {
    check(process.versions.node === '24.18.1', 'CLIENT_VERSION');
    const input = readInput(inputPath), root = path.dirname(inputPath);
    const connection = validateRestore(input, local);
    privateDirectory(input.snapshot.directory);
    const manifestBytes = privateFile(path.join(input.snapshot.directory,'manifest.json'));
    check(hash(manifestBytes) === input.snapshot.manifestSha256, 'SNAPSHOT_PIN');
    const manifest = JSON.parse(manifestBytes);
    check(manifest.formatVersion === 1 && manifest.issue === 314 && manifest.commandSha256 === commandFingerprint(), 'SNAPSHOT_PIN');
    const archive = path.join(input.snapshot.directory,'source.dump');
    check(hash(privateFile(archive)) === input.snapshot.archiveSha256 && manifest.archiveSha256 === input.snapshot.archiveSha256,
      'SNAPSHOT_PIN');
    check(manifest.schemaSha256 === input.snapshot.schemaSha256, 'SNAPSHOT_PIN');
    check(connection.host !== manifest.source.host || connection.database !== manifest.source.database, 'SAME_TARGET');
    const mapped = mappedSecurity(manifest, input.roleMap);
    check(space(root) >= LIMITS.minimumFreeBytes, 'LOCAL_FREE_SPACE');
    dir = createRun(root, 'copy', input.runNonce);
    ctx = commandContext(dir, serviceFiles(connection, dir, { readonly: false, local: Boolean(local) }), { signal, tool });
    await tools(ctx); sql = await ctx.sql();
    const meta = await metadata(sql); connected(meta, connection, false);
    // Local fixtures inject trusted settings separately; no JSON flag bypasses
    // the live hosted check immediately before any reference/target write.
    if (!local || local.settings) await inspectLive314(sql, connection, local?.settings);
    same(manifest.serialization, serialization(meta), 'SERIALIZATION_MISMATCH');
    const empty = jsonRows(await sql.query(`SELECT json_build_object('count',(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema') + (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema') + (SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
      WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema') + (SELECT count(*) FROM pg_default_acl))::text;`))[0];
    check(empty.count === 0, 'TARGET_NOT_EMPTY');
    await checkRoles(sql, mapped);
    // Establish independent local evidence before mutating the copy target.
    const reference = await prepareReference({ input: input.reference, manifest, archive, directory: dir,
      signal: ctx.signal, tool, leaseHeld: Boolean(local) });
    const restoreStart = performance.now();
    // One worker and one transaction; no --clean, --create or retry. A partial
    // or timed-out operation remains STOP even if the client cannot see rollback.
    const restoreWork = await restoreAtomic(ctx, archive, mapped, dir);
    const restoreMs = Math.round(performance.now() - restoreStart);
    const verifyStart = performance.now();
    await sql.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n' + SESSION_SQL);
    const actual = await verifyCopy(sql, ctx, manifest, input.roleMap, reference);
    await sql.query('COMMIT;');
    jsonWrite(path.join(dir,'target-manifest.json'), { ...actual, version: meta.version });
    receipt.work = { target: ctx.metrics(), reference: reference.work, restore: restoreWork };
    receipt.verdict = 'PASS'; receipt.code = 'COMPLETE'; receipt.cleanupRequired = false;
    receipt.counts = { tables: actual.tables.length, sequences: actual.sequences.length,
      rows: actual.tables.reduce((a,t) => a+t.rows,0), externalReferenceSets: actual.external.length,
      archiveBytes: fs.statSync(archive).size };
    receipt.timingsMs = { restore: restoreMs, verify: Math.round(performance.now() - verifyStart) };
    receipt.private = { target: input.target.expected, targetResourceId: input.target.resourceId,
      exactServerVersion: meta.version, sourceManifest: input.snapshot.manifestSha256 };
    receipt.private.reference = reference;
  } catch (error) { receipt.code = failure(error); }
  finally {
    try { await sql?.close(); } catch { receipt.verdict = 'STOP'; receipt.code = 'SQL_UNCERTAIN'; }
    ctx?.close();
    try { if (dir) removeCredentialCopies(dir); } catch { receipt.verdict = 'STOP'; receipt.code = 'LOCAL_TOOL_OR_IO_FAILURE'; }
    receipt.elapsedMs = Math.round(performance.now() - start);
    try { if (dir) jsonWrite(path.join(dir,'receipt.json'), receipt); }
    catch { receipt.verdict = 'STOP'; receipt.code = 'LOCAL_TOOL_OR_IO_FAILURE'; }
  }
  emitReceipt(receipt, emit); return receipt;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const [stage, flag, inputPath, ...extra] = process.argv.slice(2);
  if (!['source','copy'].includes(stage) || flag !== '--input' || !inputPath || extra.length) {
    process.stdout.write('Usage: snapshot-command.mjs source|copy --input PRIVATE_JSON\n'); process.exitCode = 1;
  } else {
    const stop = new AbortController();
    for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => stop.abort());
    const result = await (stage === 'source' ? runSource : runRestore)({ inputPath, signal: stop.signal });
    process.exitCode = result.verdict === 'PASS' ? 0 : 1;
  }
}
