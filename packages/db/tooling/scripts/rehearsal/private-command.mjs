// Owner-command primitives. Importing this module performs no I/O.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const BIN = '/opt/homebrew/opt/postgresql@18/bin';
export const LIMITS = Object.freeze({ connectSeconds: 30, lockSeconds: 30, totalSeconds: 900,
  minimumFreeBytes: 2 * 1024 ** 3, sizeMultiplier: 3, reserveBytes: 512 * 1024 ** 2,
  maxPrivateBytes: 256 * 1024 ** 2, maxRowsPerTable: 250_000 });
export const BASE_ENV = Object.freeze({ PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' });
export class Refusal extends Error { constructor(code) { super(code); this.code = code; } }
export const check = (ok, code) => { if (!ok) throw new Refusal(code); };
export const hash = value => createHash('sha256').update(value).digest('hex');
export const ident = value => '"' + value.replaceAll('"', '""') + '"';
export const literal = value => "'" + value.replaceAll("'", "''") + "'";
export const text = value => {
  check(typeof value === 'string' && value.length > 0 && value === value.trim()
    && !/[\x00-\x1f\x7f]/.test(value) && !value.includes('REPLACE_WITH'), 'INPUT_FIELDS');
  return value;
};
export const exactKeys = (object, keys) => check(object && typeof object === 'object'
  && !Array.isArray(object) && Object.keys(object).length === keys.length
  && keys.every(key => Object.hasOwn(object, key)), 'INPUT_FIELDS');

const repository = fs.realpathSync(fileURLToPath(new URL('../../../../../', import.meta.url)));
export function privateDirectory(root) {
  check(path.isAbsolute(root) && fs.realpathSync(root) === root, 'PRIVATE_DIRECTORY_SYMLINK');
  const s = fs.lstatSync(root), rel = path.relative(repository, root);
  check(s.isDirectory() && s.uid === process.getuid() && (s.mode & 0o777) === 0o700,
    'PRIVATE_DIRECTORY_PERMISSIONS');
  check(rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel), 'PRIVATE_STORAGE_LOCATION');
  check(!/(?:^|\/)(?:Library\/CloudStorage|Library\/Mobile Documents|Dropbox|OneDrive|Google Drive|\.git)(?:\/|$)/i.test(root),
    'PRIVATE_STORAGE_LOCATION');
}
export function privateFile(file, max = LIMITS.maxPrivateBytes) {
  privateDirectory(path.dirname(file));
  const s = fs.lstatSync(file);
  check(s.isFile() && !s.isSymbolicLink() && s.nlink === 1 && s.uid === process.getuid()
    && (s.mode & 0o777) === 0o600 && s.size <= max, 'PRIVATE_FILE_PERMISSIONS');
  return fs.readFileSync(file);
}
export function readInput(file) {
  const bytes = privateFile(file, 64 * 1024);
  let value;
  try { value = JSON.parse(bytes); } catch { throw new Refusal('INPUT_JSON'); }
  check(value.ownerConfirmedUnsyncedPrivateStorage === true && value.ownerApprovedExecution === true,
    'OWNER_APPROVAL_REQUIRED');
  return value;
}
export function privateWrite(file, value) {
  const fd = fs.openSync(file, 'wx', 0o600);
  try { fs.writeFileSync(fd, value); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
export const jsonWrite = (file, value) => privateWrite(file, JSON.stringify(value, null, 2) + '\n');
export const freeBytes = root => { const s = fs.statfsSync(root); return s.bavail * s.bsize; };

// A local proof must supply the repository scratch registry's assertion. The CLI
// never supplies it. No input flag can enable loopback or bypass target checks.
export function endpoint(urlText, expected, kind, local) {
  exactKeys(expected, ['host', 'database', 'role', 'endpointId', 'projectId']);
  Object.values(expected).forEach(text);
  let url;
  try { url = new URL(text(urlText)); } catch { throw new Refusal('CONNECTION_INPUT'); }
  check(['postgres:', 'postgresql:'].includes(url.protocol) && !url.hash, 'CONNECTION_INPUT');
  for (const [key, value] of url.searchParams) {
    check(['sslmode', 'channel_binding', 'connect_timeout'].includes(key)
      && url.searchParams.getAll(key).length === 1, 'CONNECTION_OPTIONS');
    if (key === 'sslmode') check(['require', 'verify-full'].includes(value), 'CONNECTION_OPTIONS');
    if (key === 'channel_binding') check(['require', 'prefer'].includes(value), 'CONNECTION_OPTIONS');
    if (key === 'connect_timeout') check(/^\d+$/.test(value), 'CONNECTION_OPTIONS');
  }
  let result;
  try { result = { host: url.hostname, port: Number(url.port || 5432),
    database: text(decodeURIComponent(url.pathname.slice(1))),
    user: text(decodeURIComponent(url.username)), password: text(decodeURIComponent(url.password)) }; }
  catch { throw new Refusal('CONNECTION_INPUT'); }
  check(result.host === expected.host && result.database === expected.database
    && result.user === (kind === 'target' && !local ? `${expected.role}.${expected.endpointId}` : expected.role),
    'CONNECTION_IDENTITY');
  check(!result.database.includes('/') && !/[\r\n=]/.test(result.host + result.database + result.user), 'CONNECTION_INPUT');
  if (local) {
    local.assertTarget({ ...local.config, ...result });
    check(['127.0.0.1', 'localhost', '::1'].includes(result.host), 'LOCAL_TARGET');
  } else {
    check(result.port === 5432, 'CONNECTION_PORT');
    if (kind === 'source') check(/^ep-[a-z0-9-]+(?:\.c-[0-9]+)?\.us-west-2\.aws\.neon\.tech$/.test(result.host)
      && !result.host.includes('-pooler') && result.host.split('.')[0] === expected.endpointId, 'SOURCE_DIRECT_HOST');
    else check(/^[a-z0-9-]+\.horizon\.psdb\.cloud$/.test(result.host)
      && !result.user.includes('|'), 'TARGET_DIRECT_HOST');
  }
  return { ...result, sqlRole: expected.role };
}

const passField = value => String(value).replaceAll('\\', '\\\\').replaceAll(':', '\\:');
// pg_service.conf is INI, not conninfo: quotes would become literal bytes.
const serviceField = value => { check(!/[\r\n\x00]/.test(String(value)), 'CONNECTION_INPUT'); return String(value); };
export function serviceFiles(connection, dir, { readonly, local = false }) {
  const pass = path.join(dir, 'pgpass'), service = path.join(dir, 'pg_service.conf');
  privateWrite(pass, [connection.host, connection.port, connection.database, connection.user, connection.password]
    .map(passField).join(':') + '\n');
  privateWrite(service, '[rehearsal]\n' + Object.entries({ host: connection.host, port: connection.port,
    dbname: connection.database, user: connection.user, sslmode: local ? 'disable' : 'verify-full',
    ...(local ? {} : { sslrootcert: 'system', channel_binding: readonly ? 'require' : 'prefer',
      ...(readonly ? {} : { sslnegotiation: 'direct' }) }),
    gssencmode: 'disable', sslcertmode: 'disable', connect_timeout: LIMITS.connectSeconds,
    application_name: 'dfs_ev_314_copy', options: `-c default_transaction_read_only=${readonly ? 'on' : 'off'} -c search_path=pg_catalog -c statement_timeout=30000 -c lock_timeout=30000 -c row_security=off`,
  }).map(([key, value]) => `${key}=${serviceField(value)}`).join('\n') + '\n');
  return { ...BASE_ENV, PGSERVICEFILE: service, PGSERVICE: 'rehearsal', PGPASSFILE: pass,
    PGSYSCONFDIR: dir, TMPDIR: dir };
}
export function removeCredentialCopies(dir) {
  for (const name of ['pgpass', 'pg_service.conf']) {
    const file = path.join(dir, name);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
}

export function commandContext(dir, env, { signal, tool = spawn } = {}) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), LIMITS.totalSeconds * 1000);
  const combined = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
  let count = 0, processes = 0, queries = 0;
  const start = (name, args, stdio) => {
    combined.throwIfAborted();
    processes++;
    return tool(path.join(BIN, name), args, { env, cwd: dir, stdio, signal: combined, killSignal: 'SIGKILL' });
  };
  return {
    signal: combined,
    metrics: () => ({ processes, queries }),
    close: () => clearTimeout(timer),
    async run(name, args) {
      const n = ++count;
      const out = path.join(dir, `tool-${n}.stdout`), err = path.join(dir, `tool-${n}.stderr`);
      const a = fs.openSync(out, 'wx', 0o600), b = fs.openSync(err, 'wx', 0o600);
      try {
        await new Promise((resolve, reject) => {
          const child = start(name, args, ['ignore', a, b]);
          let failed = false;
          child.on('error', () => { failed = true; });
          child.on('close', code => !failed && code === 0 ? resolve() : reject(new Refusal('TOOL_UNCERTAIN')));
        });
        check(fs.statSync(err).size === 0, 'TOOL_DIAGNOSTIC');
        return privateFile(out);
      } finally { fs.closeSync(a); fs.closeSync(b); }
    },
    async sql() {
      const err = path.join(dir, 'session.stderr');
      const fd = fs.openSync(err, 'wx', 0o600);
      const child = start('psql', ['-X', '-qAt', '--no-password', '--dbname=service=rehearsal', '--set=ON_ERROR_STOP=1'], ['pipe', 'pipe', fd]);
      const log = fs.openSync(path.join(dir, 'session.stdout'), 'wx', 0o600);
      const exited = new Promise(resolve => child.once('close', resolve));
      let pending, buffered = '', failed = false;
      const fail = () => { failed = true; pending?.reject(new Refusal('SQL_UNCERTAIN')); pending = undefined; };
      child.on('error', fail); child.on('close', fail); child.stdin.on('error', fail);
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', bytes => {
        fs.writeSync(log, bytes);
        buffered += bytes.toString('utf8');
        if (Buffer.byteLength(buffered) > LIMITS.maxPrivateBytes) { fail(); child.kill('SIGKILL'); return; }
        if (pending) {
          const end = buffered.indexOf(pending.marker + '\n');
          if (end >= 0) {
            const current = pending; pending = undefined;
            const value = buffered.slice(0, end); buffered = buffered.slice(end + current.marker.length + 1);
            current.resolve(value);
          }
        }
      });
      return {
        async query(sql) {
          check(!failed && !pending, 'SQL_SESSION'); combined.throwIfAborted();
          queries++;
          const marker = 'DONE_' + randomBytes(16).toString('hex');
          const result = await new Promise((resolve, reject) => {
            pending = { marker, resolve, reject };
            // Caller-supplied statement boundaries only; no SQL parser. psql's
            // escaped separator buffers each known statement and \g submits
            // the complete control once, including DO bodies and SQL literals.
            const command=Array.isArray(sql) ? sql.map(statement=>statement.trimEnd().replace(/;$/, ''))
              .join('\n\\;\n')+'\n\\g' : sql;
            child.stdin.write(command + '\n\\echo ' + marker + '\n');
          });
          check(fs.statSync(err).size === 0, 'SQL_DIAGNOSTIC');
          return result;
        },
        async close() {
          if (child.exitCode === null && !failed) {
            child.stdin.end('\\q\n');
          } else if (child.exitCode === null) child.kill('SIGKILL');
          await exited;
          fs.closeSync(fd); fs.closeSync(log);
        },
      };
    },
  };
}
