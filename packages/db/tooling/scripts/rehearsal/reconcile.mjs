import { canonicalDigest } from './copy-hash-spike.mjs';
import { check, hash, ident, literal, LIMITS } from './private-command.mjs';

const userSchema = "n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'";
export const jsonRows = value => value.trim() ? value.trimEnd().split('\n').map(line => JSON.parse(line)) : [];
export const stable = value => Array.isArray(value) ? '[' + value.map(stable).join(',') + ']'
  : value && typeof value === 'object' ? '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}'
    : JSON.stringify(value);
export const same = (a, b, code) => check(stable(a) === stable(b), code);

export const METADATA_SQL = `SELECT json_build_object('database', current_database(), 'role', current_user,
  'version', current_setting('server_version'), 'versionNum', current_setting('server_version_num')::integer,
  'readonly', current_setting('transaction_read_only'), 'inRecovery', pg_is_in_recovery(),
  'bytes', pg_database_size(current_database()), 'encoding', pg_encoding_to_char(d.encoding),
  'collate', d.datcollate, 'ctype', d.datctype, 'localeProvider', d.datlocprovider,
  'locale', d.datlocale, 'collationVersion', d.datcollversion,
  'foreignTables', (SELECT count(*) FROM pg_foreign_table),
  'largeObjects', (SELECT count(*) FROM pg_largeobject_metadata))::text FROM pg_database d WHERE datname=current_database();`;

export const RELATIONS_SQL = `SELECT json_build_object('schema', n.nspname, 'name', c.relname,
  'identity', format('%I.%I', n.nspname, c.relname), 'kind', c.relkind,
  'columns', COALESCE((SELECT json_agg(a.attname ORDER BY a.attnum) FROM pg_attribute a
    WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped), '[]'::json))::text
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE ${userSchema}
  AND c.relkind IN ('r','p','m','S') ORDER BY n.nspname COLLATE "C", c.relname COLLATE "C";`;

// pg_dump/pg_restore's schema SQL covers every dumpable definition. This separate
// inventory covers what --no-owner/--no-acl intentionally delegates to the
// explicitly approved role map. Null ACLs are expanded, not treated as no grants.
export const SECURITY_SQL = `WITH objects AS (
  SELECT 'SCHEMA' AS kind, quote_ident(n.nspname) AS identity, n.nspowner AS owner,
    COALESCE(n.nspacl, acldefault('n', n.nspowner)) AS acl, NULL::text AS column_name
    FROM pg_namespace n WHERE ${userSchema}
  UNION ALL
  SELECT CASE WHEN c.relkind='S' THEN 'SEQUENCE' ELSE 'TABLE' END,
    format('%I.%I',n.nspname,c.relname), c.relowner,
    COALESCE(c.relacl, acldefault(CASE WHEN c.relkind='S' THEN 's'::"char" ELSE 'r'::"char" END,c.relowner)), NULL
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE ${userSchema} AND c.relkind IN ('r','p','v','m','S','f')
  UNION ALL
  SELECT 'COLUMN',format('%I.%I',n.nspname,c.relname),c.relowner,COALESCE(a.attacl,'{}'::aclitem[]),a.attname
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE ${userSchema} AND a.attnum>0 AND NOT a.attisdropped AND c.relkind IN ('r','p','v','m','f')
  UNION ALL
  SELECT 'ROUTINE',format('%I.%I(%s)',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)),p.proowner,
    COALESCE(p.proacl,acldefault('f',p.proowner)),NULL FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE ${userSchema} AND p.prokind<>'a'
  UNION ALL
  SELECT 'TYPE',format('%I.%I',n.nspname,t.typname),t.typowner,COALESCE(t.typacl,acldefault('T',t.typowner)),NULL
    FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace LEFT JOIN pg_class c ON c.oid=t.typrelid
    WHERE ${userSchema} AND (t.typtype IN ('e','d','r','m') OR (t.typtype='c' AND c.relkind='c'))
) SELECT json_build_object('kind',kind,'identity',identity,'owner',pg_get_userbyid(owner),'column',column_name,
 'grants',COALESCE((SELECT json_agg(json_build_object('grantor',pg_get_userbyid(a.grantor),
  'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END,
  'privilege',a.privilege_type,'grantable',a.is_grantable) ORDER BY a.grantor,a.grantee,a.privilege_type)
  FROM aclexplode(NULLIF(acl,'{}'::aclitem[])) a),'[]'::json))::text FROM objects ORDER BY kind COLLATE "C",identity COLLATE "C",column_name COLLATE "C";`;

export const DEFAULT_ACL_SQL = `SELECT json_build_object('owner',pg_get_userbyid(d.defaclrole),
 'schema',n.nspname,'kind',d.defaclobjtype,'grants',COALESCE((SELECT json_agg(json_build_object(
 'grantor',pg_get_userbyid(a.grantor),'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END,
 'privilege',a.privilege_type,'grantable',a.is_grantable) ORDER BY a.grantor,a.grantee,a.privilege_type)
 FROM aclexplode(NULLIF(d.defaclacl,'{}'::aclitem[])) a),'[]'::json))::text FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
 ORDER BY d.defaclrole,d.defaclnamespace,d.defaclobjtype;`;

export const EXTENSIONS_SQL = `SELECT json_build_object('name',e.extname,'schema',n.nspname,
 'version',e.extversion,'owner',pg_get_userbyid(e.extowner))::text FROM pg_extension e
 JOIN pg_namespace n ON n.oid=e.extnamespace ORDER BY e.extname COLLATE "C";`;

export const SESSION_SQL = `SET LOCAL search_path=pg_catalog;
 SET LOCAL timezone='UTC'; SET LOCAL datestyle='ISO, YMD'; SET LOCAL intervalstyle='postgres';
 SET LOCAL extra_float_digits=3; SET LOCAL bytea_output='hex'; SET LOCAL client_encoding='UTF8';
 SET LOCAL row_security=off; SET LOCAL statement_timeout='30s'; SET LOCAL lock_timeout='30s';`;

// Source -> reference compares catalog structure, not deparsed expressions:
// PostgreSQL may re-associate CHECK expression trees on the first restore.
// Every constraint kind is retained (including PG18 NOT NULL/domain checks).
export const STRUCTURE_SQL = `WITH objects AS (
 SELECT 'relation' AS kind, format('%I.%I',n.nspname,c.relname) AS identity,
   jsonb_build_object('kind',c.relkind) AS definition
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE ${userSchema} AND c.relkind IN ('r','p','v','m','S','f','c')
 UNION ALL
 SELECT 'column',format('%I.%I.%I',n.nspname,c.relname,a.attname),
   jsonb_build_object('position',a.attnum,'type',format_type(a.atttypid,a.atttypmod),
     'notNull',a.attnotnull,'hasDefault',a.atthasdef,'identity',a.attidentity,'generated',a.attgenerated)
 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE ${userSchema} AND c.relkind IN ('r','p','v','m','f','c') AND a.attnum>0 AND NOT a.attisdropped
 UNION ALL
 SELECT 'constraint',format('%I.%s.%I',n.nspname,
     CASE WHEN x.conrelid=0 THEN 'DOMAIN:'||quote_ident(t.typname) ELSE 'RELATION:'||quote_ident(c.relname) END,x.conname),
   jsonb_build_object('kind',x.contype,'columns',(SELECT jsonb_agg(a.attname ORDER BY k.ord)
      FROM unnest(x.conkey) WITH ORDINALITY k(num,ord) LEFT JOIN pg_attribute a ON a.attrelid=x.conrelid AND a.attnum=k.num),
     'referencedRelation',CASE WHEN x.confrelid<>0 THEN x.confrelid::regclass::text END,
     'referencedColumns',(SELECT jsonb_agg(a.attname ORDER BY k.ord) FROM unnest(x.confkey) WITH ORDINALITY k(num,ord)
       LEFT JOIN pg_attribute a ON a.attrelid=x.confrelid AND a.attnum=k.num),
     'deferrable',x.condeferrable,'deferred',x.condeferred,'validated',x.convalidated)
 FROM pg_constraint x JOIN pg_namespace n ON n.oid=x.connamespace
 LEFT JOIN pg_class c ON c.oid=x.conrelid LEFT JOIN pg_type t ON t.oid=x.contypid WHERE ${userSchema}
 UNION ALL
 SELECT 'index',format('%I.%I',n.nspname,c.relname),jsonb_build_object('table',i.indrelid::regclass::text,
   'columns',(SELECT jsonb_agg(a.attname ORDER BY k.ord) FROM unnest(i.indkey) WITH ORDINALITY k(num,ord)
     LEFT JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.num),
   'keyColumns',i.indnkeyatts,'unique',i.indisunique,'method',am.amname,'nullsNotDistinct',i.indnullsnotdistinct)
 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_am am ON am.oid=c.relam WHERE ${userSchema}
 UNION ALL
 SELECT 'function',format('%I.%I(%s)',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)),
   jsonb_build_object('kind',p.prokind,'result',pg_get_function_result(p.oid),'language',l.lanname,
     'body',p.prosrc,'binary',p.probin,
     'sqlBody',CASE WHEN p.prosqlbody IS NOT NULL THEN pg_get_functiondef(p.oid) END)
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang WHERE ${userSchema}
 UNION ALL
 SELECT 'type',format('%I.%I',n.nspname,t.typname),jsonb_build_object('kind',t.typtype,
   'base',format_type(t.typbasetype,t.typtypmod),'notNull',t.typnotnull,'hasDefault',t.typdefaultbin IS NOT NULL,
   'enum',(SELECT jsonb_agg(e.enumlabel ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid=t.oid))
 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace LEFT JOIN pg_class c ON c.oid=t.typrelid
 WHERE ${userSchema} AND (t.typtype IN ('e','d','r','m','b') OR (t.typtype='c' AND c.relkind='c')) AND t.typelem=0
 UNION ALL
 SELECT 'sequence',format('%I.%I',n.nspname,c.relname),jsonb_build_object('type',format_type(s.seqtypid,NULL),
   'start',s.seqstart::text,'increment',s.seqincrement::text,'max',s.seqmax::text,'min',s.seqmin::text,
   'cache',s.seqcache::text,'cycle',s.seqcycle)
 FROM pg_sequence s JOIN pg_class c ON c.oid=s.seqrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE ${userSchema}
) SELECT json_build_object('kind',kind,'identity',identity,'definition',definition)::text FROM objects
 ORDER BY kind COLLATE "C",identity COLLATE "C";`;

export async function metadata(sql) { return jsonRows(await sql.query(METADATA_SQL))[0]; }
export async function collect(sql, references) {
  const relations = jsonRows(await sql.query(RELATIONS_SQL));
  const security = jsonRows(await sql.query(SECURITY_SQL));
  const defaults = jsonRows(await sql.query(DEFAULT_ACL_SQL));
  const extensions = jsonRows(await sql.query(EXTENSIONS_SQL));
  const structure = jsonRows(await sql.query(STRUCTURE_SQL)).map(o => {
    if (o.kind !== 'function') return o;
    const { body, binary, sqlBody, ...definition } = o.definition;
    return { ...o, definition: { ...definition, bodySha256: hash(stable({ body, binary, sqlBody })) } };
  });
  const tables = [];
  let textBytes = 0;
  for (const relation of relations.filter(r => r.kind !== 'S')) {
    const columns = relation.columns.map(c => `${ident(c)}::text`);
    // ONLY avoids counting inherited/partition rows twice. Partition children
    // are independently inventoried; zero-column rows retain their multiplicity.
    const output = await sql.query(`SELECT json_build_array(${columns.join(',')})::text FROM ONLY ${relation.identity} LIMIT ${LIMITS.maxRowsPerTable + 1};`);
    textBytes += Buffer.byteLength(output);
    check(textBytes <= LIMITS.maxPrivateBytes, 'CANONICAL_SIZE_LIMIT');
    const rows = jsonRows(output);
    check(rows.length <= LIMITS.maxRowsPerTable, 'CANONICAL_ROW_LIMIT');
    tables.push({ identity: relation.identity, ...canonicalDigest(rows) });
  }
  const external = [];
  for (const ref of references) {
    const table = relations.find(r => r.schema === ref.schema && r.name === ref.table && r.kind === 'r');
    check(table && table.columns.includes(ref.column), 'EXTERNAL_REFERENCE_INVENTORY');
    const rows = jsonRows(await sql.query(`SELECT json_build_array(${ident(ref.column)}::text)::text FROM ONLY ${table.identity} LIMIT ${LIMITS.maxRowsPerTable + 1};`));
    check(rows.length <= LIMITS.maxRowsPerTable, 'CANONICAL_ROW_LIMIT');
    external.push({ ...ref, ...canonicalDigest(rows) });
  }
  const sequences = [];
  for (const sequence of relations.filter(r => r.kind === 'S')) {
    const state = jsonRows(await sql.query(`SELECT json_build_object('value',last_value::text,'called',is_called)::text FROM ${sequence.identity};`))[0];
    sequences.push({ identity: sequence.identity, ...state });
  }
  return { relations, structure, security, defaults, extensions, tables, sequences, external, textBytes };
}

// Remove only pg_dump's version banner and randomized psql guard tokens. Do not
// rewrite identifiers, function bodies, SQL literals, ACLs or schema semantics.
export function schemaText(value) {
  const lines = value.split('\n');
  check(lines.slice(0,4).join('\n') === '--\n-- PostgreSQL database dump\n--\n'
    && lines[4]?.startsWith('\\restrict ') && lines[5] === ''
    && lines[6]?.startsWith('-- Dumped from database version '), 'SCHEMA_FORMAT');
  const token = lines[4].slice('\\restrict '.length);
  check(/^[A-Za-z0-9]+$/.test(token) && lines.at(-3) === `\\unrestrict ${token}`
    && lines.at(-2) === '' && lines.at(-1) === '', 'SCHEMA_FORMAT');
  // Positional framing removal only. Every SQL byte, including comments/body
  // lines that resemble a banner, remains untouched; no SQL normalizer exists.
  return [...lines.slice(0,4), ...lines.slice(7,-3)].join('\n');
}
export const schemaDigest = value => hash(schemaText(value));

export function archiveSequences(decoded, expected) {
  const states = [];
  const pattern = /^SELECT pg_catalog\.setval\('((?:[^']|'')*)', (-?[0-9]+), (true|false)\);$/gm;
  for (const match of decoded.matchAll(pattern)) states.push({ identity: match[1].replaceAll("''", "'"),
    value: match[2], called: match[3] === 'true' });
  check(states.length === expected.length && new Set(states.map(s => s.identity)).size === states.length,
    'ARCHIVE_SEQUENCE_COVERAGE');
  check(expected.every(s => states.some(a => a.identity === s.identity)), 'ARCHIVE_SEQUENCE_COVERAGE');
  return states.sort((a,b) => a.identity.localeCompare(b.identity, 'en'));
}

function role(name, mapping) {
  if (name === 'PUBLIC') return name;
  check(Object.hasOwn(mapping, name), 'ROLE_MAPPING');
  return mapping[name];
}
export function mappedSecurity(manifest, mapping) {
  const grants = list => [...new Map(list.map(g => {
    const mapped = { ...g, grantor: role(g.grantor, mapping), grantee: role(g.grantee, mapping) };
    return [stable(mapped), mapped];
  })).values()].sort((a,b) => stable(a).localeCompare(stable(b), 'en'));
  return {
    security: manifest.security.map(o => ({ ...o, owner: role(o.owner, mapping), grants: grants(o.grants) })),
    defaults: manifest.defaults.map(o => ({ ...o, owner: role(o.owner, mapping), grants: grants(o.grants) }))
      .sort((a,b) => stable(a).localeCompare(stable(b), 'en')),
    extensions: manifest.extensions.map(o => ({ ...o, owner: role(o.owner, mapping) })),
  };
}

export async function checkRoles(sql, mapped) {
  const names = new Set();
  // Extension owners are compared, not altered or assumed by this script.
  for (const o of [...mapped.security, ...mapped.defaults]) {
    names.add(o.owner);
    for (const g of o.grants ?? []) { names.add(g.grantor); if (g.grantee !== 'PUBLIC') names.add(g.grantee); }
  }
  for (const name of names) {
    const rows = jsonRows(await sql.query(`SELECT json_build_object('exists',EXISTS(SELECT FROM pg_roles WHERE rolname=${literal(name)}),
      'canSet',CASE WHEN EXISTS(SELECT FROM pg_roles WHERE rolname=${literal(name)}) THEN pg_has_role(current_user,${literal(name)},'SET') ELSE false END)::text;`));
    check(rows[0]?.exists && rows[0]?.canSet, 'ROLE_MAPPING');
  }
}

const granteeSql = name => name === 'PUBLIC' ? 'PUBLIC' : ident(name);
const privilege = value => { check(/^[A-Z ]+$/.test(value), 'ACL_PRIVILEGE'); return value; };
const targetObject = o => o.kind === 'COLUMN' ? `TABLE ${o.identity}` : `${o.kind} ${o.identity}`;
// Two server submissions regardless of object/grant count. PostgreSQL executes
// dynamic DDL inside the surrounding native restore transaction; no SQL parser
// or protocol observer is involved.
export function securityScript(expected) {
  const execute = command => `EXECUTE ${literal(command)};`;
  const block = body => `DO ${literal(body)};\n`;
  const order = ['SCHEMA','TYPE','ROUTINE','TABLE','SEQUENCE'];
  const owners = expected.security.filter(o => o.kind !== 'COLUMN')
    .sort((a,b) => order.indexOf(a.kind)-order.indexOf(b.kind))
    .map(o => execute(`ALTER ${o.kind} ${o.identity} OWNER TO ${ident(o.owner)}`));
  const commands = [];
  for (const o of expected.security) {
    const suffix = o.column ? ` (${ident(o.column)})` : '';
    commands.push(`SELECT value INTO obj FROM jsonb_array_elements(actual) WHERE value->>'kind'=${literal(o.kind)}
      AND value->>'identity'=${literal(o.identity)} AND (value->>'column') IS NOT DISTINCT FROM ${o.column === null ? 'NULL' : literal(o.column)};
      IF obj IS NULL THEN RAISE EXCEPTION 'SECURITY_OBJECT_MISSING'; END IF;`,
    execute(`SET LOCAL ROLE ${ident(o.owner)}`),
    `FOR who IN SELECT DISTINCT name FROM (SELECT 'PUBLIC' AS name UNION ALL
       SELECT value->>'grantee' FROM jsonb_array_elements(obj->'grants')) names LOOP
       EXECUTE ${literal(`REVOKE ALL PRIVILEGES${suffix} ON ${targetObject(o)} FROM `)} || CASE WHEN who='PUBLIC' THEN 'PUBLIC' ELSE quote_ident(who) END;
     END LOOP;`, execute('RESET ROLE'));
    const ordered = [...o.grants].sort((a,b) => Number(b.grantor === o.owner)-Number(a.grantor === o.owner));
    for (const g of ordered) commands.push(execute(`SET LOCAL ROLE ${ident(g.grantor)}`),
      execute(`GRANT ${privilege(g.privilege)}${suffix} ON ${targetObject(o)} TO ${granteeSql(g.grantee)}${g.grantable ? ' WITH GRANT OPTION' : ''}`), execute('RESET ROLE'));
  }
  const objectKinds = { r:'TABLES', S:'SEQUENCES', f:'FUNCTIONS', T:'TYPES', n:'SCHEMAS' };
  for (const o of expected.defaults) {
    check(objectKinds[o.kind], 'DEFAULT_ACL_KIND');
    const prefix = `ALTER DEFAULT PRIVILEGES FOR ROLE ${ident(o.owner)}${o.schema ? ' IN SCHEMA '+ident(o.schema) : ''}`;
    commands.push(execute(`${prefix} REVOKE ALL ON ${objectKinds[o.kind]} FROM PUBLIC`));
    for (const g of o.grants) {
      check(g.grantor === o.owner, 'DEFAULT_ACL_GRANTOR');
      commands.push(execute(`${prefix} GRANT ${privilege(g.privilege)} ON ${objectKinds[o.kind]} TO ${granteeSql(g.grantee)}${g.grantable ? ' WITH GRANT OPTION' : ''}`));
    }
  }
  return block(`BEGIN ${owners.join('\n')} END`)
    + block(`DECLARE actual jsonb; obj jsonb; who text; BEGIN
      SELECT jsonb_agg(value::jsonb) INTO actual FROM (${SECURITY_SQL.slice(0,-1)}) inventory(value);
      ${commands.join('\n')} END`);
}
export async function applySecurity(sql, expected) {
  await sql.query(securityScript(expected));
}

export function compareManifest(expected, actual, mapping) {
  same(expected.relations, actual.relations, 'RELATION_MISMATCH');
  same(expected.tables, actual.tables, 'ROW_MISMATCH');
  same(expected.sequences, actual.sequences, 'SEQUENCE_MISMATCH');
  same(expected.external, actual.external, 'EXTERNAL_REFERENCE_MISMATCH');
  const projected = mappedSecurity(expected, mapping);
  // Identity mapping canonicalizes grant order independently of role OIDs.
  const observedRoles = Object.fromEntries([...new Set([...actual.security, ...actual.defaults, ...actual.extensions]
    .flatMap(o => [o.owner, ...(o.grants ?? []).flatMap(g => [g.grantor, g.grantee])]))].map(name => [name,name]));
  same(projected, mappedSecurity(actual, observedRoles), 'SECURITY_MISMATCH');
  same(expected.structure, actual.structure, 'STRUCTURE_MISMATCH');
}
