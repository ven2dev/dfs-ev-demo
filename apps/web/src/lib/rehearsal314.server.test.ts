import { createHmac } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { parseRehearsal314, REHEARSAL_BRANCH } from "./rehearsal314Policy";
import { createServerConfig, serverInputDefinitions, type ServerInputName } from "./config.server";

const query = vi.hoisted(() => vi.fn());
vi.mock("./db", () => ({ getSql: () => ({ query }) }));
const policy = () => ({ run: "ab".repeat(16), artifact: "cd".repeat(20), keyHex: "ef".repeat(32),
  sentinelHash: "12".repeat(32), applicationRole: "app", kickoff: "2030-01-06T18:00:00Z", expiresAt: Date.now() + 300_000 });
const environment = () => ({ VERCEL: "1", VERCEL_ENV: "preview", VERCEL_REGION: "iad1",
  VERCEL_GIT_COMMIT_REF: REHEARSAL_BRANCH, VERCEL_GIT_COMMIT_SHA: policy().artifact,
  ODDS_DATA_SOURCE: "rehearsal", ODDS_SUBJECT_MODE: "log-only", REHEARSAL_314_CONFIG: JSON.stringify(policy()) });
const signature = (key: string, value: string) => createHmac("sha256", Buffer.from(key, "hex")).update(value).digest("hex");
function request(path = "/api/stream", mode = "N", extra: Record<string, string> = {}) {
  const p = policy(), expiry = String(Date.now() + 30_000);
  return new NextRequest("https://synthetic.invalid" + path, { headers: { "x-rehearsal-mode": mode,
    "x-rehearsal-expires": expiry, "x-rehearsal-signature": signature(p.keyHex,
      ["GET", path, p.run, mode, expiry].join("\n")), ...extra } });
}
beforeEach(() => { vi.resetModules(); for (const [k, v] of Object.entries(environment())) vi.stubEnv(k, v); query.mockReset(); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("only permits the exact Preview branch/artifact/region; Production and ordinary Preview retain refusal", () => {
  const base = environment();
  expect(createServerConfig(k => base[k as keyof typeof base]).odds()).toEqual({ source: "rehearsal" });
  for (const patch of [{ VERCEL_ENV: "production" }, { VERCEL: "0" }, { VERCEL_ENV: "development" },
    { VERCEL_GIT_COMMIT_REF: "feature/other" }, { VERCEL_GIT_COMMIT_SHA: "34".repeat(20) },
    { VERCEL_REGION: "pdx1" }, { ODDS_SUBJECT_MODE: "enforce" }, { REHEARSAL_314_CONFIG: "" }]) {
    const values = { ...base, ...patch }, config = createServerConfig(k => values[k as keyof typeof values]);
    expect(() => config.odds()).toThrow(); expect(() => config.odds()).toThrow();
  }
  expect(() => createServerConfig(k => ({ VERCEL_ENV: "preview", ODDS_DATA_SOURCE: "live" })[k as "VERCEL_ENV"]).odds()).toThrow();
  expect(() => createServerConfig(k => base[k as keyof typeof base]).collector()).toThrow();
  expect(() => createServerConfig(k => base[k as keyof typeof base]).liveOdds()).toThrow();
});
it("rejects malformed, coercible or extra policy fields without echoing them", () => {
  for (const patch of [{ run: 11111111111111111111111111111111 }, { applicationRole: 123 },
    { keyHex: "synthetic-private-marker" }, { kickoff: "bad" }, { expiresAt: "123" }, { extra: "secret" }]) {
    expect(() => parseRehearsal314(JSON.stringify({ ...policy(), ...patch }))).toThrow("Rehearsal configuration invalid.");
  }
});
it("reads and parses each rehearsal input once and caches successful policies and refusals", () => {
  const values = environment(), read = vi.fn((k: ServerInputName) => values[k as keyof typeof values]);
  const parse = vi.spyOn(serverInputDefinitions.REHEARSAL_314_CONFIG, "parse");
  const config = createServerConfig(read), first = config.rehearsal314();
  expect(config.rehearsal314()).toBe(first);
  expect(config.odds()).toEqual({ source: "rehearsal" });
  expect(parse).toHaveBeenCalledTimes(1);
  for (const key of Object.keys(values)) expect(read.mock.calls.filter(([name]) => name === key)).toHaveLength(1);
  const bad = { ...values, REHEARSAL_314_CONFIG: "synthetic-invalid" };
  const refusedRead = vi.fn((k: ServerInputName) => bad[k as keyof typeof bad]);
  const refused = createServerConfig(refusedRead);
  let firstError: unknown;
  try { refused.rehearsal314(); } catch (error) { firstError = error; }
  expect(firstError).toBeInstanceOf(Error);
  bad.REHEARSAL_314_CONFIG = values.REHEARSAL_314_CONFIG;
  try { refused.rehearsal314(); throw new Error("Expected refusal"); }
  catch (error) { expect(error).toBe(firstError); }
  expect(refusedRead).toHaveBeenCalledTimes(1);
  expect(parse).toHaveBeenCalledTimes(2);
});
it("binds URL/mode/run/expiry and returns a value-free403 before SQL or upstream on refusal", async () => {
  const m = await import("./rehearsal314.server"), run = vi.fn(async () => Response.json({ ok: true }));
  for (const extra of [{ "x-rehearsal-mode": "X" }, { "x-rehearsal-signature": "synthetic-secret" },
    { "x-rehearsal-expires": String(Date.now() - 1) }, { "x-rehearsal-expires": String(Date.now() + 120_000) }] as Record<string, string>[]) {
    const result = await m.withRehearsal314(request("/api/stream?x=1", "N", extra), run);
    expect(result.status).toBe(403); expect(await result.text()).toBe('{"status":"rehearsal-refused"}');
  }
  const altered = request("/api/stream?x=1");
  const swapped = new NextRequest("https://synthetic.invalid/api/stream?x=2", { headers: altered.headers });
  expect((await m.withRehearsal314(swapped, run)).status).toBe(403);
  expect(run).not.toHaveBeenCalled(); expect(query).not.toHaveBeenCalled();
});
it("isolates concurrent contexts and refuses every unbound upstream without a network fallback", async () => {
  const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("synthetic-private"));
  const m = await import("./rehearsal314.server");
  const results = await Promise.all(["N", "U"].map(mode => m.withRehearsal314(request("/api/stream", mode), async () => {
    await Promise.resolve();
    await m.observeRehearsalSql("SELECT * FROM live_prop_inputs_cache", async () => []);
    await expect(m.upstream314("https://api.the-odds-api.com/unbound", {}, "https://api.the-odds-api.com")).rejects.toThrow("Rehearsal upstream refused.");
    await expect(m.upstream314("https://unbound.invalid/v4/sports/americanfootball_nfl/events", {}, "https://api.the-odds-api.com")).rejects.toThrow("Rehearsal upstream refused.");
    const events = await m.upstream314("https://api.the-odds-api.com/v4/sports/americanfootball_nfl/events", {}, "https://api.the-odds-api.com");
    expect(await events!.json()).toHaveLength(20);
    return Response.json(m.rehearsalTelemetry());
  })));
  expect((await results[0].json())).toMatchObject({ mode: "N", batches: 1, upstream: 2 });
  expect((await results[1].json())).toMatchObject({ mode: "U", batches: 1, upstream: 2 });
  expect(m.rehearsalTelemetry()).toBeUndefined();
  await expect(m.upstream314("https://api.the-odds-api.com/v4/sports/americanfootball_nfl/events", {}, "https://api.the-odds-api.com")).rejects.toThrow();
  expect(network).not.toHaveBeenCalled();
});
it("leaves ordinary live transport at the caller without issuing a network call", async () => {
  vi.stubEnv("VERCEL_ENV", "production"); vi.stubEnv("ODDS_DATA_SOURCE", "live");
  vi.stubEnv("ODDS_API_KEY", "synthetic-live-key");
  const network = vi.spyOn(globalThis, "fetch");
  const { upstream314 } = await import("./rehearsal314.server");
  expect(await upstream314("https://synthetic.invalid/", {}, "https://synthetic.invalid")).toBeNull();
  expect(network).not.toHaveBeenCalled();
});
it("retains synthetic verified UID/expiry and rejects malformed/expired tokens", async () => {
  const m = await import("./rehearsal314.server"), p = policy(), exp = String(Math.floor((Date.now() + 60_000) / 1000));
  const token = "synthetic-7." + exp + "." + signature(p.keyHex, [p.run, "synthetic-7", exp].join("\n"));
  await m.withRehearsal314(request("/api/stream", "U"), async () => {
    expect(m.rehearsalVerifiedUser(token)).toEqual({ uid: "synthetic-7", exp: Number(exp) });
    expect(m.rehearsalVerifiedUser(token + "bad")).toBeNull();
    expect(m.rehearsalVerifiedUser("synthetic-7.1000000000." + "12".repeat(32))).toBeNull();
    return new Response();
  });
  await m.withRehearsal314(request(), async () => { expect(m.rehearsalVerifiedUser(token)).toBeNull(); return new Response(); });
});
it("attests role and target sentinel with exactly one SELECT and no value-returning diagnostics", async () => {
  query.mockResolvedValue([{ role_matches: true, sentinel_matches: true }]);
  const { attestRehearsal314 } = await import("./rehearsal314.server");
  const result = await attestRehearsal314(request("/api/health/database?rehearsal314=attest"));
  expect(result.status).toBe(200); expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0][0]).toMatch(/^SELECT current_user/);
  const body = await result.text(); expect(body).toContain('"roleMatches":true');
  for (const field of [policy().keyHex, policy().applicationRole, policy().run, "nonce", "DATABASE_URL_UNPOOLED"]) {
    expect(body).not.toContain('"' + field + '"');
  }
  for (const rows of [[{ role_matches: false, sentinel_matches: true }], [{ role_matches: true, sentinel_matches: false }], []]) {
    query.mockResolvedValueOnce(rows); expect((await attestRehearsal314(request())).status).toBe(503);
  }
  query.mockRejectedValueOnce(new Error("synthetic-private-message"));
  expect(await (await attestRehearsal314(request())).text()).not.toContain("synthetic-private-message");
  query.mockClear();
  expect((await attestRehearsal314(request("/api/health/database", "N", { "x-rehearsal-signature": "bad" }))).status).toBe(403);
  expect(query).not.toHaveBeenCalled();
});
