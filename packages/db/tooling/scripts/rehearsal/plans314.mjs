// Fixed qualification plans, outside every HTTP timing sample. No data is
// returned to public receipts; only the reviewed buffer/temp counters survive.
import { check } from './private-command.mjs';
import { latestProviderQuotaSql } from '@dfs-ev/db/runtime';
import { guard314Sql } from './qualification-fixture.mjs';

const dimension = JSON.stringify([{ keys:['v2:anonymous-network:'+'a'.repeat(64)],
  report:'v2:anonymous-network:'+'a'.repeat(64), intervalMs:1, burst:1000, traffic:'anonymous' }]);
const admission = `SELECT * FROM public.admit_paid_odds('${dimension}'::jsonb,false,1000,1)`;
const quota = latestProviderQuotaSql;
const reporting = 'SELECT * FROM public.report_odds_subjects()';
const lockRead = `SELECT subject,tat FROM public.odds_subject_limits
  WHERE subject = ANY(ARRAY['v2:anonymous-network:${'a'.repeat(64)}']) ORDER BY subject FOR UPDATE`;
export const PLANS314 = Object.freeze([
  { name:'admission', sql:admission, shared:80 },
  { name:'quota', sql:quota, shared:16, index:'odds_admission_latest_quota' },
  { name:'reporting', sql:reporting, shared:1024 },
  { name:'subject-lock', sql:lockRead, shared:80, index:'odds_subject_limits_pkey' },
]);
export function planCounters314(raw, limit, requiredIndex, enforceBudget = true) {
  const decoded = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const plan = decoded?.[0]?.Plan;
  check(plan && typeof plan === 'object', 'PLAN_FORMAT');
  const counter = key => {
    const value=plan[key] ?? 0;
    check(Number.isSafeInteger(value) && value>=0,'PLAN_FORMAT'); return value;
  };
  const shared=counter('Shared Hit Blocks')+counter('Shared Read Blocks');
  const temp=counter('Temp Read Blocks')+counter('Temp Written Blocks');
  if (enforceBudget) check(shared<=limit && temp===0,'PLAN_BUDGET');
  const indexes=[];
  const visit = node => {
    if (['Index Scan','Index Only Scan','Bitmap Index Scan'].includes(node['Node Type'])) indexes.push(node['Index Name']);
    for (const child of node.Plans ?? []) visit(child);
  };
  visit(plan);
  check(!requiredIndex || indexes.includes(requiredIndex),'PLAN_INDEX');
  return {shared,temp,tempRead:counter('Temp Read Blocks'),tempWritten:counter('Temp Written Blocks'),...(requiredIndex ? {indexConfirmed:true} : {})};
}
export async function observePlans314(query, journal, fixture, { hosted = false } = {}) {
  await journal({state:'CONTROL_RESERVED',operation:'plan-warmup',batches:1});
  const statements=['BEGIN','SET LOCAL statement_timeout=30000',guard314Sql(fixture),admission,quota,reporting,
    'COMMIT', "SELECT current_setting('work_mem')"];
  const warmup=await query(statements.join(';\n')+';',statements);
  const workMem=String(warmup).trim().split('\n').at(-1);
  check(/^[0-9]+(?:B|kB|MB|GB)$/.test(workMem),'PLAN_WORK_MEM');
  const result=[];
  for(const plan of PLANS314){
    await journal({state:'CONTROL_RESERVED',operation:'explain-'+plan.name,batches:1});
    const raw=await query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '+plan.sql);
    // The reporting ceiling is a local/CI fixture assertion. Hosted reporting
    // observations flag review without throwing away the latency matrix.
    // Admission, quota, PK-index and format checks remain fail-stop everywhere.
    const counters = planCounters314(raw, plan.shared, plan.index, !(hosted && plan.name === 'reporting'));
    result.push({name:plan.name,workMem,...counters,budgetPass:counters.shared<=plan.shared && counters.temp===0});
  }
  return {batches:5,plans:result,ownerReviewRequired:result.some(plan=>!plan.budgetPass)};
}
