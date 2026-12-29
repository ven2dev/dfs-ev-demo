import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { MAX_TICKS, POLL_INTERVAL_MS } from "./streamConfig";
import type { rehearsalTelemetry } from "./rehearsal314.server";

const fetchSlateEventsMock = vi.fn();
const getVenueForTeamMock = vi.fn();
const getNflverseTeamAbbreviationMock = vi.fn();
const getRealRecentGameStatsMock = vi.fn();
const getSharedLivePropInputsMock = vi.fn();
const createPaidRefreshRequestMock = vi.fn(() => ({ resolveSubject: vi.fn(async () => null) }));
vi.mock("./paidOddsBoundary", () => ({ createPaidRefreshRequest: createPaidRefreshRequestMock }));

vi.mock("./oddsApi", () => ({
  DEFAULT_SPORT_KEY: "americanfootball_nfl",
  fetchSlateEvents: fetchSlateEventsMock,
}));

vi.mock("./nflStadiums", () => ({
  getVenueForTeam: getVenueForTeamMock,
  getNflverseTeamAbbreviation: getNflverseTeamAbbreviationMock,
}));

vi.mock("./playerStatsRepo", () => ({
  getRealRecentGameStats: getRealRecentGameStatsMock,
}));

vi.mock("./livePropCacheRepo", () => ({
  getSharedLivePropInputs: getSharedLivePropInputsMock,
}));

let { GET } = await import("@/app/api/stream/route");

const requestFor = (searchParams: Record<string, string>, headers: HeadersInit = {}) =>
  ({
    nextUrl: new URL(`https://example.test/api/stream?${new URLSearchParams(searchParams)}`),
    headers: new Headers(headers),
  }) as NextRequest;

beforeEach(async () => {
  vi.resetModules();
  ({ GET } = await import("@/app/api/stream/route"));
  vi.stubEnv("ODDS_DATA_SOURCE", "live");
  vi.stubEnv("ODDS_API_KEY", "test-key");
  fetchSlateEventsMock.mockResolvedValue({
    data: [
      {
        id: "evt-1",
        sportKey: "americanfootball_nfl",
        homeTeam: "Philadelphia Eagles",
        awayTeam: "Dallas Cowboys",
        commenceTime: "2026-10-05T17:00:00Z",
      },
    ],
    capturedAt: "2026-10-05T12:00:00.000Z",
    quota: { remaining: 500, used: 0, last: 0 },
  });
  getVenueForTeamMock.mockReturnValue({ lat: 39.9008, lon: -75.1675 });
  getNflverseTeamAbbreviationMock.mockImplementation((team: string) =>
    team === "Philadelphia Eagles" ? "PHI" : "DAL"
  );
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("GET /api/stream market capability validation", () => {
  it.each([
    ["sportKey", "basketball_nba"],
    ["sportKey", "../../other?apiKey=other#"],
    ["sportKey", ""],
    ["eventId", "../other"],
    ["eventId", "evt?markets=h2h#"],
    ["eventId", "%2e%2e"],
    ["eventId", "evt\n"],
  ])("rejects unsafe %s=%j before any upstream or database access", async (key, value) => {
    const response = await GET(requestFor({
      eventId: "evt-1",
      marketKey: "player_pass_yds",
      playerName: "Jalen Hurts",
      bookmakerKey: "draftkings",
      direction: "over",
      [key]: value,
    }));
    expect(response.status).toBe(400);
    expect(fetchSlateEventsMock).not.toHaveBeenCalled();
    expect(getSharedLivePropInputsMock).not.toHaveBeenCalled();
    expect(getRealRecentGameStatsMock).not.toHaveBeenCalled();
  });

  it("rejects a browse-only market before opening a live stream", async () => {
    const response = await GET(
      requestFor({
        eventId: "evt-1",
        marketKey: "player_anytime_td",
        playerName: "Jalen Hurts",
        bookmakerKey: "draftkings",
        direction: "over",
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      success: false,
      reason: 'Market "player_anytime_td" is browse-only and cannot be watched',
    });
  });

  it("rejects an invalid direction", async () => {
    const response = await GET(
      requestFor({
        eventId: "evt-1",
        marketKey: "player_pass_yds",
        playerName: "Jalen Hurts",
        bookmakerKey: "draftkings",
        direction: "yes",
      })
    );

    expect(response.status).toBe(400);
  });

  it("resolves an unseen player within the selected event and market safety scope", async () => {
    getRealRecentGameStatsMock.mockResolvedValue(null);

    const response = await GET(
      requestFor({
        eventId: "evt-1",
        marketKey: "player_pass_yds",
        playerName: "J. Hurts",
        bookmakerKey: "draftkings",
        direction: "over",
      })
    );

    expect(response.status).toBe(422);
    expect(getRealRecentGameStatsMock).toHaveBeenCalledWith(
      "J. Hurts",
      "passing_yards",
      {
        season: 2026,
        eventTeams: ["PHI", "DAL"],
        marketKey: "player_pass_yds",
      }
    );
  });

  it("returns 503 when roster or crosswalk persistence is unavailable", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    getRealRecentGameStatsMock.mockRejectedValue(new Error("database unavailable"));

    const response = await GET(
      requestFor({
        eventId: "evt-1",
        marketKey: "player_pass_yds",
        playerName: "Jalen Hurts",
        bookmakerKey: "draftkings",
        direction: "over",
      })
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      success: false,
      reason: "Historical stats are temporarily unavailable",
    });
    expect(consoleError).toHaveBeenCalled();
  });
});

describe("GET /api/stream consensus devig ticks", () => {
  const openStream = async (direction: "over" | "under" = "over", sampleWindow: 3 | 5 | 7 = 3) => {
    const response = await GET(
      requestFor({
        eventId: "evt-1",
        marketKey: "player_pass_yds",
        playerName: "Jalen Hurts",
        bookmakerKey: "draftkings",
        direction,
        sampleWindow: String(sampleWindow),
      })
    );
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Expected an SSE response body");
    const { value } = await reader.read();
    await reader.cancel();
    const event = new TextDecoder().decode(value);
    return JSON.parse(event.replace(/^data: /, "").trim());
  };

  beforeEach(() => {
    getRealRecentGameStatsMock.mockResolvedValue([240, 260, 280]);
    getSharedLivePropInputsMock.mockResolvedValue({
      oddsByBookmaker: [
        {
          bookmakerKey: "draftkings",
          overPrice: 1.8,
          underPrice: 2,
          point: 250.5,
        },
        {
          bookmakerKey: "fanduel",
          overPrice: 1.9,
          underPrice: 2.1,
          point: 250.5,
        },
        {
          bookmakerKey: "betmgm",
          overPrice: 1.91,
          underPrice: 1.91,
          point: 250.5,
        },
        {
          bookmakerKey: "other-line",
          overPrice: 1.2,
          underPrice: 5,
          point: 251.5,
        },
      ],
      weather: { temperatureF: 65, windSpeedMph: 5, precipitationMm: 0 },
    });
  });

  it("creates a fresh lazy authenticated paid context per tick without the network-only restriction", async () => {
    vi.useFakeTimers();
    const request = requestFor({ eventId: "evt-1", marketKey: "player_pass_yds",
      playerName: "Jalen Hurts", bookmakerKey: "draftkings", direction: "over", sampleWindow: "3",
    }, { Authorization: "Bearer synthetic" });
    const response = await GET(request);
    const reader = response.body!.getReader();
    await reader.read();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    await reader.read();
    await reader.cancel();
    expect(createPaidRefreshRequestMock.mock.calls).toEqual([[request], [request]]);
    const first = createPaidRefreshRequestMock.mock.results[0].value;
    const second = createPaidRefreshRequestMock.mock.results[1].value;
    expect(first).not.toBe(second);
    expect(getSharedLivePropInputsMock.mock.calls[0][1].paidRequest).toBe(first);
    expect(getSharedLivePropInputsMock.mock.calls[1][1].paidRequest).toBe(second);
    expect(first.resolveSubject).not.toHaveBeenCalled();expect(second.resolveSubject).not.toHaveBeenCalled();
    expect(request.headers.get("authorization")).toBe("Bearer synthetic");
  });

  it("emits a normal tick when the cache says the data is still inside its caller TTL", async () => {
    getSharedLivePropInputsMock.mockResolvedValue({
      oddsByBookmaker: [{ bookmakerKey: "draftkings", overPrice: 1.8, underPrice: 2, point: 250.5 }],
      weather: { temperatureF: 65, windSpeedMph: 5, precipitationMm: 0 },
      oddsObservation: { origin: "cache", status: "fresh", capturedAt: "2026-10-05T12:00:00.000Z",
        observationId: "prior", persisted: true, quota: { remaining: null, used: null, last: null } },
    });
    const tick = await openStream();
    expect(tick.type).toBe("tick");
    expect(tick.oddsStatus).toBe("fresh");
  });

  it("preserves stale odds status and its capture time in the stream payload", async () => {
    getSharedLivePropInputsMock.mockResolvedValue({
      oddsByBookmaker: [{ bookmakerKey: "draftkings", overPrice: 1.8, underPrice: 2, point: 250.5 }],
      weather: { temperatureF: 65, windSpeedMph: 5, precipitationMm: 0 },
      oddsObservation: { origin: "cache", status: "stale", capturedAt: "2026-10-05T12:00:00.000Z",
        observationId: "prior", persisted: true, quota: { remaining: null, used: null, last: null } },
    });
    const tick = await openStream();
    expect(tick.type).toBe("stale");
    expect(tick.oddsStatus).toBe("stale");
    expect(tick.oddsCapturedAt).toBe("2026-10-05T12:00:00.000Z");
    expect(tick.line).toBe(250.5);
  });

  it("uses exact-line multi-book median probability and exposes its provenance", async () => {
    const tick = await openStream("over");

    expect(tick.type).toBe("tick");
    expect(tick.dataSource).toBe("live");
    expect(tick.line).toBe(250.5);
    expect(tick.quote).toEqual({ bookmakerKey: "draftkings", price: 1.8 });
    expect(getSharedLivePropInputsMock).toHaveBeenCalledTimes(1);
    expect(tick.evScore.impliedProb).toBeCloseTo(0.525, 12);
    expect(tick.marketConsensus).toEqual({
      method: "exact-line-median",
      version: 1,
      contributingBookCount: 3,
    });
  });

  it.each([3, 5, 7] as const)("reports actual games counted rather than the requested %i-game maximum", async (window) => {
    getRealRecentGameStatsMock.mockResolvedValue([240, 260]);
    const tick = await openStream("over", window);
    expect(tick.sampleWindow).toBe(window);
    expect(tick.sampleSize).toBe(2);
    expect(tick.stages.baseRate).toBe(0.5);
    expect(getRealRecentGameStatsMock).toHaveBeenCalledTimes(1);
    expect(getSharedLivePropInputsMock).toHaveBeenCalledTimes(1);
  });

  it("derives the Under consensus as the complement of Over", async () => {
    const tick = await openStream("under");

    expect(tick.type).toBe("tick");
    expect(tick.evScore.impliedProb).toBeCloseTo(0.475, 12);
    expect(tick.quote).toEqual({ bookmakerKey: "draftkings", price: 2 });
    expect(tick.marketConsensus.contributingBookCount).toBe(3);
  });

  it("flags an unavailable quota-floor refresh without sending a fresh tick", async () => {
    const { InteractiveQuotaUnavailable } = await import("./providerQuota");
    getSharedLivePropInputsMock.mockRejectedValueOnce(new InteractiveQuotaUnavailable());
    expect(await openStream()).toMatchObject({ type: "error", oddsStatus: "unavailable", reason: "quota-floor" });
    expect(getSharedLivePropInputsMock).toHaveBeenCalledOnce();
  });

  it("never sends a driver failure or credential marker through the SSE error payload", async () => {
    getSharedLivePropInputsMock.mockRejectedValueOnce(new Error("synthetic-server-marker-99-stream"));
    await expect(openStream()).resolves.toEqual({ type: "error", message: "Application dependency unavailable." });
    expect(getSharedLivePropInputsMock).toHaveBeenCalledOnce();
  });

  it("reuses the existing per-tick error shape when the selected quote is invalid", async () => {
    getSharedLivePropInputsMock.mockResolvedValue({
      oddsByBookmaker: [
        {
          bookmakerKey: "draftkings",
          overPrice: 1,
          underPrice: 2,
          point: 250.5,
        },
        {
          bookmakerKey: "fanduel",
          overPrice: 1.9,
          underPrice: 1.9,
          point: 250.5,
        },
      ],
      weather: { temperatureF: 65, windSpeedMph: 5, precipitationMm: 0 },
    });

    await expect(openStream()).resolves.toEqual({
      type: "error",
      message:
        'Bookmaker "draftkings" no longer offers a valid two-way quote for this prop',
    });
  });

  it("reuses the existing per-tick error shape when no valid cohort quote remains", async () => {
    getSharedLivePropInputsMock.mockResolvedValue({
      oddsByBookmaker: [
        {
          bookmakerKey: "draftkings",
          overPrice: 1,
          underPrice: 2,
          point: 250.5,
        },
        {
          bookmakerKey: "fanduel",
          overPrice: Number.NaN,
          underPrice: 1.9,
          point: 250.5,
        },
      ],
      weather: { temperatureF: 65, windSpeedMph: 5, precipitationMm: 0 },
    });

    await expect(openStream()).resolves.toEqual({
      type: "error",
      message: "No valid two-way market quotes remain at line 250.5",
    });
  });
});

describe("GET /api/stream fixture ticks", () => {
  beforeEach(() => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("ODDS_DATA_SOURCE", "fixture");
  });

  it("runs the signed-out EV path without live roster, provider, weather, or cache access", async () => {
    const { getFixtureSlateEvents } = await import("./oddsFixtures");
    const eventId = getFixtureSlateEvents("americanfootball_nfl", new Date())[0].id;
    const response = await GET(
      requestFor({
        eventId,
        marketKey: "player_pass_yds",
        playerName: "Avery Stone",
        bookmakerKey: "fixture-northstar",
        direction: "over",
        sampleWindow: "5",
      })
    );
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Expected an SSE response body");
    const { value } = await reader.read();
    await reader.cancel();
    const tick = JSON.parse(new TextDecoder().decode(value).replace(/^data: /, "").trim());

    expect(response.status).toBe(200);
    expect(tick).toMatchObject({
      type: "tick",
      dataSource: "fixture",
      line: 244.5,
      marketConsensus: {
        method: "exact-line-median",
        version: 1,
        contributingBookCount: 3,
      },
    });
    expect(fetchSlateEventsMock).not.toHaveBeenCalled();
    expect(getVenueForTeamMock).not.toHaveBeenCalled();
    expect(getNflverseTeamAbbreviationMock).not.toHaveBeenCalled();
    expect(getRealRecentGameStatsMock).not.toHaveBeenCalled();
    expect(getSharedLivePropInputsMock).not.toHaveBeenCalled();
  });

  it("advances fixture prices deterministically across scheduled SSE ticks", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-03T12:00:00.000Z"));
    const { getFixtureSlateEvents } = await import("./oddsFixtures");
    const eventId = getFixtureSlateEvents("americanfootball_nfl", new Date())[0].id;
    const response = await GET(
      requestFor({
        eventId,
        marketKey: "player_pass_yds",
        playerName: "Avery Stone",
        bookmakerKey: "fixture-northstar",
        direction: "over",
      })
    );
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Expected an SSE response body");
    const first = await reader.read();
    const nextRead = reader.read();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    const second = await nextRead;
    await reader.cancel();
    const decode = (value: Uint8Array | undefined) =>
      JSON.parse(new TextDecoder().decode(value).replace(/^data: /, "").trim());
    const firstTick = decode(first.value);
    const secondTick = decode(second.value);

    expect(secondTick.timestamp - firstTick.timestamp).toBe(POLL_INTERVAL_MS);
    expect(secondTick.evScore.impliedProb).not.toBe(firstTick.evScore.impliedProb);
    expect(getSharedLivePropInputsMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/stream authorized rehearsal completion (#314 D3a)", () => {
  const cases = (["N", "U"] as const).flatMap(mode =>
    (["tick", "stale", "error"] as const).map(terminal => ({ mode, terminal })));
  type Terminal = (typeof cases)[number]["terminal"];
  const params = { eventId: "evt-1", marketKey: "player_pass_yds", playerName: "Jalen Hurts",
    bookmakerKey: "draftkings", direction: "over", sampleWindow: "3" };
  const sql = vi.fn(async () => []);
  const upstream = vi.fn(async () => undefined);
  let telemetry: ReturnType<typeof rehearsalTelemetry>;
  let terminal: Terminal;
  let waitForInputs: Promise<void> | undefined;

  async function signedRequest(mode: "N" | "U", authorized = true) {
    const policy = { run: "ab".repeat(16), artifact: "cd".repeat(20), keyHex: "ef".repeat(32),
      sentinelHash: "12".repeat(32), applicationRole: "app", kickoff: "2030-01-06T18:00:00Z",
      expiresAt: Date.now() + 3_600_000 };
    vi.resetModules();
    for (const [key, value] of Object.entries({ VERCEL: "1", VERCEL_ENV: "preview", VERCEL_REGION: "iad1",
      VERCEL_GIT_COMMIT_REF: "rehearsal/dfsEV-314-preview-only", VERCEL_GIT_COMMIT_SHA: policy.artifact,
      ODDS_DATA_SOURCE: "rehearsal", ODDS_SUBJECT_MODE: "log-only", REHEARSAL_314_CONFIG: JSON.stringify(policy) })) {
      vi.stubEnv(key, value);
    }
    ({ GET } = await import("@/app/api/stream/route"));
    const path = "/api/stream?" + new URLSearchParams(params);
    const expires = String(Date.now() + 30_000);
    const signature = createHmac("sha256", Buffer.from(policy.keyHex, "hex"))
      .update(["GET", path, policy.run, mode, expires].join("\n")).digest("hex");
    return new NextRequest("https://example.test" + path, { headers: {
      "x-rehearsal-mode": mode, "x-rehearsal-expires": expires,
      "x-rehearsal-signature": authorized ? signature : "00".repeat(32),
    } });
  }

  const decode = (value: Uint8Array | undefined) => new TextDecoder().decode(value);
  const frame = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;
  const counts = () => [fetchSlateEventsMock.mock.calls.length, getRealRecentGameStatsMock.mock.calls.length,
    getSharedLivePropInputsMock.mock.calls.length, createPaidRefreshRequestMock.mock.calls.length,
    sql.mock.calls.length, upstream.mock.calls.length];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-03T12:00:00.000Z"));
    terminal = "tick"; waitForInputs = undefined; telemetry = undefined;
    sql.mockClear(); upstream.mockClear();
    getRealRecentGameStatsMock.mockResolvedValue([240, 260, 280]);
    getSharedLivePropInputsMock.mockImplementation(async () => {
      await waitForInputs;
      const m = await import("./rehearsal314.server");
      await m.observeRehearsalSql("SELECT * FROM live_prop_inputs_cache", sql);
      await upstream();
      await m.upstream314("https://api.the-odds-api.com/v4/sports/americanfootball_nfl/events", {},
        "https://api.the-odds-api.com");
      telemetry = m.rehearsalTelemetry();
      if (terminal === "error") throw new Error("synthetic-private-driver-detail");
      return {
        oddsByBookmaker: [{ bookmakerKey: "draftkings", overPrice: 1.8, underPrice: 2, point: 250.5 }],
        weather: { temperatureF: 65, windSpeedMph: 5, precipitationMm: 0 },
        oddsObservation: { origin: "cache", status: terminal === "stale" ? "stale" : "fresh",
          capturedAt: "2026-10-03T12:00:00.000Z" },
      };
    });
  });

  it.each(cases)("$mode $terminal preserves both frame bytes, reaches EOF and schedules no work", async scenario => {
    terminal = scenario.terminal;
    // The ordinary path is the serialization oracle; retain rehearsal's existing source label.
    const ordinary = await GET(requestFor(params));
    const ordinaryReader = ordinary.body!.getReader();
    const expectedTerminal = new TextEncoder().encode(decode((await ordinaryReader.read()).value)
      .replace('"dataSource":"live"', '"dataSource":"rehearsal"'));
    await ordinaryReader.cancel();
    expect(vi.getTimerCount()).toBe(0);
    const before = counts();
    const request = await signedRequest(scenario.mode);
    const schedule = vi.spyOn(globalThis, "setTimeout");
    const response = await GET(request);
    const reader = response.body!.getReader();
    try {
      expect(response.status).toBe(200);
      const observedTelemetry = (await reader.read()).value;
      const observedTerminal = (await reader.read()).value;
      expect(telemetry).toMatchObject({ mode: scenario.mode, batches: 1, upstream: 1 });
      expect(observedTelemetry).toEqual(new TextEncoder().encode(frame({ type: "rehearsal314", ...telemetry })));
      expect(observedTerminal).toEqual(expectedTerminal);
      expect(JSON.parse(decode(observedTerminal).slice(6).trim()).type).toBe(scenario.terminal);
      const eof = vi.fn();
      const done = reader.read().then(eof);
      await vi.advanceTimersByTimeAsync(0);
      expect(eof).toHaveBeenCalledExactlyOnceWith({ value: undefined, done: true });
      await done;
      const afterFrame = counts();
      expect(afterFrame.map((n, i) => n - before[i])).toEqual([1, 1, 1, 1, 1, 1]);
      expect(schedule).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * (MAX_TICKS + 1));
      expect(counts()).toEqual(afterFrame);
      expect(vi.getTimerCount()).toBe(0);
      expect(schedule).not.toHaveBeenCalled();
    } finally { await reader.cancel(); schedule.mockRestore(); }
  });

  for (const when of ["before inputs", "after enqueue"] as const) {
    it.each(cases)(`$mode $terminal handles cancellation ${when} racing with close`, async scenario => {
      terminal = scenario.terminal;
      let release!: () => void;
      waitForInputs = new Promise<void>(resolve => { release = resolve; });
      const response = await GET(await signedRequest(scenario.mode));
      const reader = response.body!.getReader();
      // A start() rejection after cancel can be consumed by the stream itself;
      // inspect close() too so a thrown close cannot hide behind reader.closed.
      const close = vi.spyOn(ReadableStreamDefaultController.prototype, "close");
      try {
        if (when === "before inputs") {
          await reader.cancel();
          release();
        } else {
          const cancellation = reader.read().then(() => reader.cancel());
          release();
          await cancellation;
        }
        await reader.closed;
        await vi.advanceTimersByTimeAsync(0);
        const afterClose = counts();
        expect(afterClose).toEqual([1, 1, 1, 1, 1, 1]);
        await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * (MAX_TICKS + 1));
        expect(counts()).toEqual(afterClose);
        expect(vi.getTimerCount()).toBe(0);
        expect(close.mock.results.every(result => result.type === "return")).toBe(true);
        if (when === "before inputs") expect(close).not.toHaveBeenCalled();
      } finally { close.mockRestore(); }
    });
  }

  it.each(["N", "U"] as const)("refuses unauthorized %s before stream work", async mode => {
    const response = await GET(await signedRequest(mode, false));
    expect(response.status).toBe(403);
    expect(await response.text()).toBe('{"status":"rehearsal-refused"}');
    expect(counts()).toEqual([0, 0, 0, 0, 0, 0]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["tick", "stale", "error", "fixture"] as const)("ordinary %s retains 90-second polling and the 20-tick cap", async kind => {
    terminal = kind === "fixture" ? "tick" : kind;
    let query = params;
    if (kind === "fixture") {
      vi.stubEnv("VERCEL_ENV", "preview"); vi.stubEnv("ODDS_DATA_SOURCE", "fixture");
      const { getFixtureSlateEvents } = await import("./oddsFixtures");
      query = { ...params, eventId: getFixtureSlateEvents("americanfootball_nfl", new Date())[0].id,
        playerName: "Avery Stone", bookmakerKey: "fixture-northstar" };
    }
    // Raw rehearsal indicators cannot turn ordinary traffic into a one-frame run.
    const response = await GET(requestFor({ ...query, rehearsal314: "true" }, {
      "x-rehearsal-mode": "N", "x-rehearsal-signature": "forged",
    }));
    const reader = response.body!.getReader();
    try {
      const first = JSON.parse(decode((await reader.read()).value).slice(6).trim());
      expect(first.type).toBe(kind === "fixture" ? "tick" : kind);
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
      if (kind !== "fixture") expect(getSharedLivePropInputsMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      const second = JSON.parse(decode((await reader.read()).value).slice(6).trim());
      expect(second.type).toBe(first.type);
      if (kind === "tick" || kind === "stale" || kind === "fixture") {
        expect(second.timestamp - first.timestamp).toBe(90_000);
      }
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * (MAX_TICKS + 1));
      for (let i = 2; i < MAX_TICKS; i++) {
        expect(JSON.parse(decode((await reader.read()).value).slice(6).trim()).type).toBe(first.type);
      }
      expect(JSON.parse(decode((await reader.read()).value).slice(6).trim()).type).toBe("idle");
      expect(vi.getTimerCount()).toBe(0);
      expect(getSharedLivePropInputsMock).toHaveBeenCalledTimes(kind === "fixture" ? 0 : MAX_TICKS);
      expect(sql).toHaveBeenCalledTimes(kind === "fixture" ? 0 : MAX_TICKS);
      expect(upstream).toHaveBeenCalledTimes(kind === "fixture" ? 0 : MAX_TICKS);
    } finally { await reader.cancel(); }
  });
});
