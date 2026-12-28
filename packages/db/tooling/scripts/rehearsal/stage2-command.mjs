// Real HTTP Stage 2 orchestration. D supplies lifecycle, caps and the verified
// qualification SQL/control-plane transports. Importing performs no I/O.
import { createHmac } from 'node:crypto';
import { check } from './private-command.mjs';
import { capacity314 } from './capacity.ts';
import { verifyBindingMetadata } from './binding-proof.mjs';
import { reset314Sql, reset314Statements, fixtureIdentity } from './qualification-fixture.mjs';

export const MATRIX314 = Object.freeze({ rounds: 3, leaders: 1000, concurrency: 20,
  modes: ['N','U'], hardMs: 90, p95Ms: 63, plannedWaves: 50, extraWaves: 5,
  applicationRequests: 6642, controlBatches: 337 });
const hex = (x, length) => typeof x === 'string' && new RegExp('^[0-9a-f]{' + length + '}$').test(x);
const mac = (key, value) => createHmac('sha256', Buffer.from(key,'hex')).update(value).digest('hex');
export function signedHeaders314(input, mode, route, index, now = Date.now()) {
  const expiry = String(Math.min(now + 60_000, input.expiresAt));
  const headers = { 'x-rehearsal-mode': mode, 'x-rehearsal-expires': expiry,
    'x-rehearsal-signature': mac(input.keyHex, ['GET',route,input.run,mode,expiry].join('\n')),
    'x-vercel-protection-bypass': input.protectionBypass };
  if (mode === 'U') {
    const uid = 'synthetic-' + index, exp = String(Math.floor(Number(expiry) / 1000));
    headers.authorization = 'Bearer ' + uid + '.' + exp + '.' + mac(input.keyHex, [input.run,uid,exp].join('\n'));
  }
  return headers;
}
export const streamPath314 = index => '/api/stream?' + new URLSearchParams({
  eventId: 'rehearsal-314-' + index, marketKey: 'player_pass_yds', playerName: 'Synthetic Player 0',
  bookmakerKey: 'synthetic-book-0', direction: 'over' });

// Select explicit numeric/hash fields only. Never copy a response's arbitrary
// properties into a receipt, even a private one consumed by later stages.
export function telemetry314(value) {
  check(value && ['N','U'].includes(value.mode) && hex(value.boot,64) && hex(value.artifact,40) && value.region === 'iad1', 'TELEMETRY_IDENTITY');
  const out = { mode: value.mode, boot: value.boot, artifact: value.artifact, region: value.region };
  for (const key of ['batches','upstream','paid','connections','catalogBatches','ordinal']) {
    check(Number.isSafeInteger(value[key]) && value[key] >= 0, 'TELEMETRY_COUNTS'); out[key] = value[key];
  }
  check(Number.isFinite(value.sqlMs) && value.sqlMs >= 0, 'TELEMETRY_COUNTS'); out.sqlMs = value.sqlMs;
  out.beforeProvider = null;
  if (value.beforeProvider !== null) {
    const p = value.beforeProvider;
    check(p && Number.isFinite(p.elapsedMs) && p.elapsedMs >= 0, 'TELEMETRY_COUNTS');
    out.beforeProvider = { elapsedMs: p.elapsedMs };
    for (const key of ['batches','cacheBatches','admissionBatches','subjectKeys']) {
      check(Number.isSafeInteger(p[key]) && p[key] >= 0, 'TELEMETRY_COUNTS'); out.beforeProvider[key] = p[key];
    }
  }
  return out;
}
/** @param {{url:string, headers:Record<string,string>, fetcher?:typeof fetch, signal?:AbortSignal}} options */
export async function httpAttempt314({ url, headers, fetcher = fetch, signal }) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 50_000);
  const start = performance.now();
  let reader;
  try {
    const response = await fetcher(url, { method: 'GET', headers, redirect: 'error', cache: 'no-store',
      signal: signal ? AbortSignal.any([signal,controller.signal]) : controller.signal });
    if (!response.ok) {
      let telemetry = null;
      try { telemetry = telemetry314(JSON.parse(response.headers.get('x-rehearsal-telemetry'))); } catch { /* refusal can precede ALS */ }
      return { outcome: response.status === 401 || response.status === 403 ? 'denied' : 'failed', status: response.status, telemetry, httpMs: performance.now()-start };
    }
    check(response.headers.get('content-type')?.startsWith('text/event-stream'), 'STREAM_FORMAT');
    reader = response.body.getReader();
    const decoder = new TextDecoder(); let buffer = '', bytes = 0, telemetry = null;
    while (true) {
      const read = await reader.read(); check(!read.done, 'STREAM_INCOMPLETE');
      bytes += read.value.byteLength; check(bytes <= 1024 * 1024, 'STREAM_SIZE');
      buffer += decoder.decode(read.value, { stream: true });
      let boundary;
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0,boundary); buffer = buffer.slice(boundary+2);
        check(frame.startsWith('data: '), 'STREAM_FORMAT'); const data = JSON.parse(frame.slice(6));
        if (data.type === 'rehearsal314') telemetry = telemetry314(data);
        if (['tick','stale','error','idle'].includes(data.type)) {
          return { outcome: data.type === 'tick' ? 'tick' : data.reason === 'subject-rate-limit' || data.reason === 'quota-floor' ? 'denied' : 'failed',
            status: response.status, telemetry, httpMs: performance.now()-start };
        }
      }
    }
  } finally { clearTimeout(timer); await reader?.cancel().catch(() => {}); controller.abort(); }
}
export function stage2Preflight314(input, now = Date.now()) {
  fixtureIdentity(input);
  check(hex(input.artifact,40) && hex(input.keyHex,64) && Number.isSafeInteger(input.expiresAt) && input.expiresAt > now,
    'STAGE2_INPUT');
  check(input.ownerApprovedExecution === true && input.ownerConfirmedIsolatedQualificationTarget === true &&
    input.protectionConfirmed === true && typeof input.protectionBypass === 'string' && input.protectionBypass.length > 0, 'STAGE2_APPROVAL');
  check(Array.isArray(input.deployments) && input.deployments.length === 2 &&
    new Set(input.deployments.map(x=>x.url)).size === 2, 'DEPLOYMENTS');
  for (const deployment of input.deployments) {
    const url = new URL(deployment.url);
    check(url.protocol === 'https:' && url.hostname.endsWith('.vercel.app') && url.pathname === '/' && !url.search &&
      !url.hash && !url.username && !url.password && !url.port && deployment.artifact === input.artifact && deployment.region === 'iad1', 'DEPLOYMENTS');
  }
  return capacity314(input.capacity);
}
const percentile = (values, fraction) => [...values].sort((a,b)=>a-b)[Math.ceil(values.length*fraction)-1];
const latency = rows => {
  const values = rows.flatMap(row => row.telemetry?.beforeProvider ? [row.telemetry.beforeProvider.elapsedMs] : []);
  return { count: values.length, p95Ms: values.length ? percentile(values,.95) : null,
    maxMs: values.length ? Math.max(...values) : null };
};
const eligibleWarm = row => row.outcome==='tick' && row.classification==='warm' && row.budgetPass;
const warmLatencyPass = rows => {
  const values = rows.filter(eligibleWarm).map(row=>row.telemetry.beforeProvider.elapsedMs);
  return !values.length || (Math.max(...values)<=MATRIX314.hardMs && percentile(values,.95)<=MATRIX314.p95Ms);
};
export function summarize314(attempts) {
  const rounds = [];
  for (let round=0; round<3; round++) for (const mode of MATRIX314.modes) {
    const all = attempts.filter(a=>a.kind==='matrix' && a.round===round && a.mode===mode);
    const warm = all.filter(eligibleWarm);
    const values = warm.map(a=>a.telemetry.beforeProvider.elapsedMs);
    const p95 = values.length ? percentile(values,.95) : null, max = values.length ? Math.max(...values) : null;
    rounds.push({ round, mode, attempts: all.length, warm: warm.length, p95Ms:p95, maxMs:max,
      pass: all.length>=1000 && all.length<=1100 && warm.length>=1000 &&
        all.every(a=>a.outcome==='tick' && a.budgetPass) && p95<=63 && max<=90 });
  }
  const owners = new Set(attempts.flatMap(a=>a.telemetry ? [a.telemetry.boot] : []));
  return { verdict: rounds.every(r=>r.pass) && owners.size>=2 ? 'PASS' : 'STOP', rounds,
    owners: owners.size, attempts: attempts.length, failures: attempts.filter(a=>a.outcome==='failed').length,
    denied: attempts.filter(a=>a.outcome==='denied').length, cold: attempts.filter(a=>a.classification==='cold').length,
    coldLatency: {
      // A new-instance request that opens a socket belongs to both explicit
      // populations; neither report removes it from the retained attempt log.
      newConnection: latency(attempts.filter(a=>a.telemetry?.connections>0)),
      newInstance: latency(attempts.filter(a=>a.newInstance)),
    } };
}

// Hooks are the same in local synthetic command tests and D's owner runner.
// journal fsyncs before each control/wave and after every result. A failed wave
// drains all 20 in-flight requests. Only a warm-count deficit permits bounded
// extra waves; failed attempts and latency misses never trigger retries.
export async function stage2Matrix314(input, { journal, metadata, attest, readiness, query, attempt = httpAttempt314, now = Date.now }) {
  const capacity = stage2Preflight314(input,now());
  if (capacity.verdict !== 'PASS') return { verdict: capacity.verdict, code: capacity.code, attempts: 0 };
  verifyBindingMetadata(input.bindingProof,await metadata());
  for (const deployment of input.deployments) {
    const result = await attest(deployment);
    check(result.roleMatches === true && result.sentinelMatches === true && result.artifact === input.artifact, 'BINDING_BEHAVIOR');
  }
  // Includes actual pooler refusal semantics and all observed backends; owner
  // facts alone cannot assert these runtime checks. D wires the qualified probe.
  const ready = await readiness();
  check(ready?.verdict === 'PASS' && ready.actualPoolerRefusalObserved === true &&
    ready.allObservedBackendsVerified === true && ready.whitespaceOptionsAccepted === true, 'POOL_READINESS');
  const attempts = [], seen = new Set(); let sequence=0;
  const checkClock = () => check(now() < input.expiresAt, 'STAGE2_EXPIRED');
  const wave = async (mode, round, waveIndex, kind) => {
    checkClock();
    await journal({ state:'CONTROL_RESERVED', sequence:sequence++, operation:'targeted-reset', batches:1 });
    await query(reset314Sql(input),reset314Statements(input));
    const planned = Array.from({length:20},(_,i)=>({ sequence:sequence++, kind, mode, round, wave:waveIndex,
      deployment:i%2, index:round*1000+waveIndex*20+i }));
    await journal({state:'WAVE_RESERVED', attempts:planned});
    const results = await Promise.all(planned.map(async row => {
      const route = streamPath314(row.index%20);
      const started=performance.now();
      try {
        checkClock(); const result = await attempt({url:new URL(route,input.deployments[row.deployment].url).href,
          headers:signedHeaders314(input,mode,route,row.index,now())});
        check(['tick','failed','denied'].includes(result.outcome) && Number.isSafeInteger(result.status) &&
          Number.isFinite(result.httpMs) && result.httpMs>=0,'ATTEMPT_RESULT');
        return { ...row, outcome:result.outcome,status:result.status,httpMs:result.httpMs,
          telemetry:result.telemetry===null ? null : telemetry314(result.telemetry) };
      } catch { return {...row,outcome:'failed',status:0,telemetry:null,httpMs:performance.now()-started}; }
    }));
    // Snapshot boot identities before consuming the wave: every concurrent
    // request reaching a previously unseen runtime is conservatively cold.
    const newBoots = new Set(results.flatMap(row=>row.telemetry && !seen.has(row.telemetry.boot) ? [row.telemetry.boot] : []));
    // Concurrent requests can each own one startup check. Judge the complete
    // first wave per runtime, so a 1+1 split has the same two-batch ceiling as 2.
    const waveCatalog = new Map();
    for (const { telemetry: t } of results) if (t) {
      waveCatalog.set(t.boot, (waveCatalog.get(t.boot) ?? 0) + t.catalogBatches);
    }
    for (const row of results) {
      const t = row.telemetry;
      row.newInstance = Boolean(t && newBoots.has(t.boot));
      row.classification = t && (row.newInstance || t.connections>0 || t.catalogBatches>0) ? 'cold' : 'warm';
      const catalogPass = Boolean(t && t.catalogBatches<=2 && (newBoots.has(t.boot)
        ? waveCatalog.get(t.boot)<=2 : waveCatalog.get(t.boot)===0));
      if (t) seen.add(t.boot);
      const p=t?.beforeProvider;
      row.budgetPass = Boolean(t && t.artifact===input.artifact && t.mode===mode && t.region==='iad1' &&
        t.paid===1 && t.batches===12+t.catalogBatches && catalogPass &&
        p && p.cacheBatches===4 && p.admissionBatches===1 && p.subjectKeys===(mode==='N'?2:4));
      attempts.push(row); await journal({state:'ATTEMPT_RESULT',attempt:row});
    }
    return results.every(r=>r.outcome==='tick' && r.budgetPass);
  };
  for (const mode of MATRIX314.modes) if (!await wave(mode,0,0,'warmup')) {
    return { ...summarize314(attempts), verdict:'STOP', code:'WARMUP_FAILED' };
  }
  for (let round=0; round<MATRIX314.rounds; round++) {
    const order = round%2 ? ['U','N'] : ['N','U'];
    const rows = mode => attempts.filter(a=>a.kind==='matrix' && a.round===round && a.mode===mode);
    for (let w=0; w<MATRIX314.plannedWaves; w++) for (const mode of order) {
      if (!await wave(mode,round,w,'matrix')) return {...summarize314(attempts),verdict:'STOP',code:'WAVE_FAILED'};
    }
    // Check latency before adding any waves. Extra warm observations cannot
    // dilute a failed p95 or hide a slow sample from the planned population.
    if (!order.every(mode=>warmLatencyPass(rows(mode)))) return {...summarize314(attempts),verdict:'STOP',code:'WARM_LATENCY'};
    for (let extra=0; extra<MATRIX314.extraWaves; extra++) {
      const short = order.filter(mode=>rows(mode).filter(eligibleWarm).length<MATRIX314.leaders);
      if (!short.length) break;
      for (const mode of short) {
        if (!await wave(mode,round,MATRIX314.plannedWaves+extra,'matrix')) return {...summarize314(attempts),verdict:'STOP',code:'WAVE_FAILED'};
        if (!warmLatencyPass(rows(mode))) return {...summarize314(attempts),verdict:'STOP',code:'WARM_LATENCY'};
      }
    }
    if (order.some(mode=>rows(mode).filter(eligibleWarm).length<MATRIX314.leaders)) {
      return {...summarize314(attempts),verdict:'STOP',code:'WARM_SHORTFALL'};
    }
  }
  return {...summarize314(attempts),code:'MATRIX_COMPLETE'};
}
