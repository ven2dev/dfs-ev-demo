import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { serverConfig } from "./config.server";
import { PLAYER_PROP_MARKETS } from "./playerPropMarkets";
import type { Rehearsal314Policy } from "./rehearsal314Policy";

const boot = createHash("sha256").update(randomUUID()).digest("hex");
type Sample = { start: number; policy: Rehearsal314Policy; mode: "N" | "U";
  batches: number; sqlMs: number; upstream: number; paid: number; subjects: number;
  connections: number; cacheBatches: number; admissionBatches: number; catalogBatches: number; ordinal: number;
  beforeProvider?: { elapsedMs: number; batches: number; cacheBatches: number; admissionBatches: number; subjectKeys: number }; };
const requests = new AsyncLocalStorage<Sample>();
let ordinal = 0;
export const rehearsalSample = () => requests.getStore();
const equal = (a: string, b: string) => /^[0-9a-f]{64}$/.test(a) && /^[0-9a-f]{64}$/.test(b) &&
  timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
const mac = (key: string, text: string) => createHmac("sha256", Buffer.from(key, "hex")).update(text).digest("hex");

// The signature binds the exact URL, run, expiry and mode. No provider key or
// arbitrary fixture body can be supplied by a request. Platform protection is
// a separate owner readiness gate; this server check remains required as well.
export function authorizeRehearsal(request: NextRequest, policy = serverConfig.rehearsal314()) {
  const mode = request.headers.get("x-rehearsal-mode");
  const expires = request.headers.get("x-rehearsal-expires") ?? "";
  const now = Date.now(), until = Number(expires);
  if ((mode !== "N" && mode !== "U") || !/^\d{13}$/.test(expires) || until <= now ||
      until > now + 60_000 || now >= policy.expiresAt || until > policy.expiresAt ||
      !equal(request.headers.get("x-rehearsal-signature") ?? "",
        mac(policy.keyHex, [request.method, request.nextUrl.pathname + request.nextUrl.search, policy.run, mode, expires].join("\n")))) {
    throw new Error("Rehearsal authorization refused.");
  }
  return mode;
}
export async function withRehearsal314(request: NextRequest, run: () => Promise<Response>): Promise<Response> {
  const start = performance.now();
  // Ordinary traffic never changes its source or enters a synthetic context.
  try { if (serverConfig.odds().source !== "rehearsal") return run(); }
  catch { return run(); }
  let policy: Rehearsal314Policy, mode: "N" | "U";
  try { policy = serverConfig.rehearsal314(); mode = authorizeRehearsal(request, policy); }
  catch {
    return Response.json({ status: "rehearsal-refused" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  return requests.run({ start, policy, mode, batches: 0, sqlMs: 0, upstream: 0, paid: 0,
    subjects: 0, connections: 0, cacheBatches: 0, admissionBatches: 0, catalogBatches: 0, ordinal: ++ordinal }, async () => {
    const response = await run();
    // Early route refusals have no SSE body. Preserve their counts as well.
    if (!response.headers.get("content-type")?.startsWith("text/event-stream")) {
      response.headers.set("x-rehearsal-telemetry", JSON.stringify(rehearsalTelemetry()));
    }
    return response;
  });
}
export function rehearsalTelemetry() {
  const s = requests.getStore();
  if (!s) return undefined;
  return { mode: s.mode, boot, artifact: s.policy.artifact, region: "iad1", batches: s.batches,
    sqlMs: s.sqlMs, upstream: s.upstream, paid: s.paid, connections: s.connections,
    catalogBatches: s.catalogBatches, ordinal: s.ordinal, beforeProvider: s.beforeProvider ?? null };
}
// Counts only; SQL text, parameters, names and errors never enter telemetry.
export async function observeRehearsalSql<T>(text: string, run: () => Promise<T>): Promise<T> {
  const s = requests.getStore();
  if (!s) return run();
  s.batches++;
  if (/pg_attribute|pg_proc/.test(text)) s.catalogBatches++;
  else if (/live_prop_inputs_cache|event_market_odds_cache|claim_shared_odds_batch/.test(text)) s.cacheBatches++;
  if (text.includes("admit_paid_odds(")) s.admissionBatches++;
  const start = performance.now();
  try { return await run(); } finally { s.sqlMs += performance.now() - start; }
}
export const recordRehearsalSubjects = (keys: number) => { const s = requests.getStore(); if (s) s.subjects = keys; };
// Pool events count new frontend sockets without diagnostic SQL on the path.
// They do not purport to identify the transaction pooler's backend assignment.
export const recordRehearsalConnection = () => { const s = requests.getStore(); if (s) s.connections++; };
export function rehearsalVerifiedUser(token: string): { uid: string; exp: number } | null {
  const s = requests.getStore();
  if (!s) return null;
  const fields = token.split(".");
  if (s.mode !== "U" || fields.length !== 3 || !/^synthetic-[0-9]{1,5}$/.test(fields[0]) || !/^\d{10}$/.test(fields[1]) ||
      Number(fields[1]) * 1000 <= Date.now() || Number(fields[1]) * 1000 > s.policy.expiresAt ||
      !equal(fields[2], mac(s.policy.keyHex, [s.policy.run, fields[0], fields[1]].join("\n")))) return null;
  return { uid: fields[0], exp: Number(fields[1]) };
}
export const oddsTransportKey = () => {
  if (serverConfig.odds().source !== "rehearsal") return serverConfig.liveOdds().apiKey;
  if (!requests.getStore()) throw new Error("Rehearsal request context required.");
  return "synthetic-314";
};
export const interactiveQuotaReserve = () => requests.getStore() ? serverConfig.rehearsalQuotaReserve() : serverConfig.collectorHealth().quotaReserve;

// Response injection only. The caller retains its ordinary guarded fetch;
// this module cannot perform live transport or own provider locations.
export async function upstream314(input: string, init: RequestInit, expectedOrigin: string): Promise<Response | null> {
  if (serverConfig.odds().source !== "rehearsal") return null;
  const s = requests.getStore();
  if (!s || Date.now() >= s.policy.expiresAt) throw new Error("Rehearsal request context required.");
  init.signal?.throwIfAborted();
  const url = new URL(input);
  if (url.origin !== expectedOrigin) throw new Error("Rehearsal upstream refused.");
  s.upstream++;
  const json = (body: unknown) => Response.json(body, { headers: {
    "x-requests-remaining": "10000000", "x-requests-used": "1", "x-requests-last": "1" } });
  const event = (i: number) => ({ id: `rehearsal-314-${i}`, sport_key: "americanfootball_nfl",
    commence_time: s.policy.kickoff, home_team: "Philadelphia Eagles", away_team: "Dallas Cowboys" });
  if (url.pathname === "/v4/sports/americanfootball_nfl/events") {
    return json(Array.from({ length: 20 }, (_, i) => event(i)));
  }
  const match = /^\/v4\/sports\/americanfootball_nfl\/events\/rehearsal-314-(\d+)\/odds\/$/.exec(url.pathname);
  if (match && Number(match[1]) < 20) {
    const keys = (url.searchParams.get("markets") ?? "").split(",");
    if (!keys.length || keys.some(key => !PLAYER_PROP_MARKETS.some(m => m.key === key))) throw new Error("Rehearsal market refused.");
    s.paid++;
    s.beforeProvider ??= { elapsedMs: performance.now() - s.start, batches: s.batches,
      cacheBatches: s.cacheBatches, admissionBatches: s.admissionBatches, subjectKeys: s.subjects };
    return json({ ...event(Number(match[1])), bookmakers: Array.from({ length: 4 }, (_, book) => ({
      key: `synthetic-book-${book}`, markets: keys.map(key => ({ key, outcomes: Array.from({ length: 32 }, (_, i) =>
        PLAYER_PROP_MARKETS.find(m => m.key === key)?.outcomeShape === "yes-only" ?
          [{ name: "Yes", description: `Synthetic Player ${i}`, price: 2.1 }] :
          [{ name: "Over", description: `Synthetic Player ${i}`, price: 1.91, point: 100 + i },
           { name: "Under", description: `Synthetic Player ${i}`, price: 1.95, point: 100 + i }]).flat() })) })) });
  }
  if (url.pathname === "/v1/forecast") {
    return json({ hourly: { time: [s.policy.kickoff.slice(0, 13) + ":00"], temperature_2m: [62], wind_speed_10m: [8], precipitation: [0] } });
  }
  throw new Error("Rehearsal upstream refused.");
}

export const ATTEST_SQL_314 = `SELECT current_user = $1::name AS role_matches,
  EXISTS (SELECT FROM public.rehearsal_314_sentinel
    WHERE run = $2 AND encode(sha256(convert_to(nonce, 'UTF8')), 'hex') = $3) AS sentinel_matches`;
export async function attestRehearsal314(request: NextRequest): Promise<Response> {
  return withRehearsal314(request, async () => {
    const sample = requests.getStore();
    if (!sample) return Response.json({ status: "rehearsal-refused" }, { status: 403 });
    try {
      const { getSql } = await import("./db");
      const rows = await getSql().query(ATTEST_SQL_314,
        [sample.policy.applicationRole, sample.policy.run, sample.policy.sentinelHash]);
      const ok = rows.length === 1 && rows[0].role_matches === true && rows[0].sentinel_matches === true;
      return Response.json({ status: ok ? "ready" : "not-ready", roleMatches: ok,
        sentinelMatches: ok, telemetry: rehearsalTelemetry() }, { status: ok ? 200 : 503,
        headers: { "Cache-Control": "no-store" } });
    } catch { return Response.json({ status: "not-ready", roleMatches: false, sentinelMatches: false }, { status: 503 }); }
  });
}
