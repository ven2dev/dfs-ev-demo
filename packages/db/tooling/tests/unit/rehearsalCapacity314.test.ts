import { expect, it } from "vitest";
import { capacity314, type Capacity314Input } from "../../scripts/rehearsal/capacity";

const facts = { maxClientConn: 250, maxConnections: 100, aggregateServerConnections: 80,
  backendReserve: 20, ownerConfirmed: true };
it("keeps max=2, counts both runtime pools, rejects frontend200 and permits the proposed250", () => {
  expect(capacity314(facts)).toMatchObject({ verdict: "PASS", plannedClients: 170, poolMaximum: 2,
    planningAssumptions: { instances: 20, generations: 2, poolsPerInstance: 2 }, platformInstanceGuarantee: false });
  expect(capacity314({ ...facts, maxClientConn: 100 })).toMatchObject({ verdict: "STOP", clientHeadroomPass: false });
  expect(capacity314({ ...facts, maxClientConn: 200 })).toMatchObject({ verdict: "STOP", clientHeadroomPass: false });
  expect(capacity314({ ...facts, maxClientConn: 242 }).verdict).toBe("STOP");
  expect(capacity314({ ...facts, maxClientConn: 243 }).verdict).toBe("PASS");
  expect(capacity314({ ...facts, backendReserve: 21 })).toMatchObject({ verdict: "STOP", backendHeadroomPass: false });
});
it("blocks absent, unconfirmed, malformed or extra facts without guessing provider limits", () => {
  for (const key of ["maxClientConn", "maxConnections", "aggregateServerConnections", "backendReserve"] as const) {
    for (const value of [undefined, null, "200", -1, 1.5, Infinity, NaN]) {
      expect(capacity314({ ...facts, [key]: value } as Capacity314Input).verdict).toBe("BLOCKED");
    }
  }
  for (const input of [null, [], {}, { ...facts, ownerConfirmed: false }, { ...facts, ownerConfirmed: 1 },
    { ...facts, assumedVercelCeiling: 20 }]) expect(capacity314(input as Capacity314Input).verdict).toBe("BLOCKED");
});
