// Direct owner columns include pinned roles, whose pg_shdepend rows are omitted.
// The dependency union retains other owned kinds; all identities stay private.
import {check} from './private-command.mjs';
const userSchema="n.nspname !~ '^pg_' AND n.nspname<>'information_schema'";
export const OWNERS_SQL314 = `WITH owners(classid,objid,objsubid,owner) AS (
 SELECT 'pg_class'::regclass,c.oid,0,c.relowner FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE ${userSchema}
 UNION SELECT 'pg_proc'::regclass,p.oid,0,p.proowner FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE ${userSchema}
 UNION SELECT 'pg_type'::regclass,t.oid,0,t.typowner FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE ${userSchema}
 UNION SELECT 'pg_namespace'::regclass,n.oid,0,n.nspowner FROM pg_namespace n WHERE ${userSchema}
 UNION SELECT 'pg_extension'::regclass,oid,0,extowner FROM pg_extension
 UNION SELECT 'pg_language'::regclass,oid,0,lanowner FROM pg_language
 UNION SELECT 'pg_conversion'::regclass,c.oid,0,c.conowner FROM pg_conversion c JOIN pg_namespace n ON n.oid=c.connamespace WHERE ${userSchema}
 UNION SELECT 'pg_operator'::regclass,o.oid,0,o.oprowner FROM pg_operator o JOIN pg_namespace n ON n.oid=o.oprnamespace WHERE ${userSchema}
 UNION SELECT 'pg_opclass'::regclass,o.oid,0,o.opcowner FROM pg_opclass o JOIN pg_namespace n ON n.oid=o.opcnamespace WHERE ${userSchema}
 UNION SELECT 'pg_opfamily'::regclass,o.oid,0,o.opfowner FROM pg_opfamily o JOIN pg_namespace n ON n.oid=o.opfnamespace WHERE ${userSchema}
 UNION SELECT 'pg_collation'::regclass,c.oid,0,c.collowner FROM pg_collation c JOIN pg_namespace n ON n.oid=c.collnamespace WHERE ${userSchema}
 UNION SELECT 'pg_ts_config'::regclass,c.oid,0,c.cfgowner FROM pg_ts_config c JOIN pg_namespace n ON n.oid=c.cfgnamespace WHERE ${userSchema}
 UNION SELECT 'pg_ts_dict'::regclass,d.oid,0,d.dictowner FROM pg_ts_dict d JOIN pg_namespace n ON n.oid=d.dictnamespace WHERE ${userSchema}
 UNION SELECT 'pg_foreign_data_wrapper'::regclass,oid,0,fdwowner FROM pg_foreign_data_wrapper
 UNION SELECT 'pg_foreign_server'::regclass,oid,0,srvowner FROM pg_foreign_server
 UNION SELECT 'pg_event_trigger'::regclass,oid,0,evtowner FROM pg_event_trigger
 UNION SELECT 'pg_publication'::regclass,oid,0,pubowner FROM pg_publication
 UNION SELECT 'pg_subscription'::regclass,oid,0,subowner FROM pg_subscription
 UNION SELECT 'pg_statistic_ext'::regclass,s.oid,0,s.stxowner FROM pg_statistic_ext s JOIN pg_namespace n ON n.oid=s.stxnamespace WHERE ${userSchema}
 UNION SELECT 'pg_default_acl'::regclass,oid,0,defaclrole FROM pg_default_acl
 UNION SELECT 'pg_largeobject_metadata'::regclass,oid,0,lomowner FROM pg_largeobject_metadata
 UNION SELECT classid,objid,objsubid,refobjid FROM pg_shdepend
   WHERE dbid=(SELECT oid FROM pg_database WHERE datname=current_database()) AND deptype='o'
) SELECT json_build_object(
 'objects',COALESCE((SELECT json_agg(json_build_object('kind',o.type,'identity',o.identity,
   'owner',pg_get_userbyid(d.owner)) ORDER BY o.type,o.identity)
   FROM owners d CROSS JOIN LATERAL pg_identify_object(d.classid,d.objid,d.objsubid) o),'[]'::json),
 'databaseOwner',(SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname=current_database()),
 'schemaCreate',COALESCE((SELECT json_agg(json_build_object('schema',n.nspname,'table',c.relname,
   'tableOwner',pg_get_userbyid(c.relowner),'schemaOwner',pg_get_userbyid(n.nspowner),
   'canCreate',has_schema_privilege(c.relowner,n.oid,'CREATE')) ORDER BY n.nspname,c.relname)
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_'
     AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','S','f')
     AND c.relowner<>n.nspowner),'[]'::json))::text;`;
export async function ownerInventory314(sql) {
  const value=JSON.parse((await sql.query(OWNERS_SQL314)).trim());
  check(Array.isArray(value.objects)&&Array.isArray(value.schemaCreate)&&typeof value.databaseOwner==='string','OWNER_INVENTORY');
  check(value.schemaCreate.every(o=>o.canCreate===true),'OWNER_SCHEMA_CREATE');
  return {...value,distinctOwners:[...new Set([value.databaseOwner,...value.objects.map(o=>o.owner),
    ...value.schemaCreate.flatMap(o=>[o.schemaOwner,o.tableOwner])])].sort()};
}
