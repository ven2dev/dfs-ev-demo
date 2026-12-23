import { expect, it, vi } from "vitest";
import { bindingInput, writeBindingProof, verifyBindingMetadata } from "../../scripts/rehearsal/binding-proof.mjs";
import { BRANCHES } from "../../scripts/rehearsal/contracts.mjs";
const input = () => ({ applicationRole: "app", loginRole: "app.synthetic", database: "synthetic",
  password: "synthetic-private-password", fingerprintKeyHex: "ab".repeat(32),
  pooled: { host: "synthetic.horizon.psdb.cloud", port: 6432 }, direct: { host: "synthetic.horizon.psdb.cloud", port: 5432 } });
const provider = () => {
  const records: Record<string, unknown>[] = [{ key: "DATABASE_URL", type: "sensitive", target: ["preview"] }];
  return { records, list: vi.fn(async () => records), create: vi.fn(async (value: Record<string, unknown>) => {
    const record = { ...value, value: undefined, id: "synthetic-" + records.length, createdAt: 1000, updatedAt: 1000 };
    records.push(record); return record;
  }) };
};
it("writes only two exact-branch app-role Secrets; intent precedes each write; no decryption", async () => {
  const p = provider(), journal = vi.fn(async () => {});
  const proof = await writeBindingProof(input(), p, journal);
  expect(p.list).toHaveBeenCalledTimes(2); expect(p.create).toHaveBeenCalledTimes(2);
  expect(journal.mock.calls).toHaveLength(4);
  expect(journal.mock.invocationCallOrder[0]).toBeLessThan(p.create.mock.invocationCallOrder[0]);
  expect(journal.mock.invocationCallOrder[2]).toBeLessThan(p.create.mock.invocationCallOrder[1]);
  expect(p.create.mock.calls.every(([x]) => x.gitBranch === BRANCHES.rehearsal && x.type === "sensitive")).toBe(true);
  expect(JSON.stringify(proof)).not.toContain("synthetic-private-password");
  expect(proof.every((p: { fingerprint: string }) => /^[a-f0-9]{64}$/.test(p.fingerprint))).toBe(true);
  expect(p.records[0]).not.toHaveProperty("gitBranch");
  expect(verifyBindingMetadata(proof, p.records)).toEqual({ verdict: "PASS", bindings: 2, decryptedReads: 0 });
  expect(verifyBindingMetadata(proof, p.records.map(r => ({ ...r, createdAt: "1000", updatedAt: "1000" })))).toMatchObject({ verdict: "PASS" });
});
it("refuses maintenance/unknown input before write, and ambiguous existing records are never retried", async () => {
  for (const change of [{ loginRole: "owner.synthetic" }, { maintenanceUrl: "synthetic" }, { fingerprintKeyHex: null },
    { pooled: { host: "source.neon.tech", port: 6432 } }, { direct: input().pooled }]) {
    expect(() => bindingInput({ ...input(), ...change })).toThrow();
  }
  const p = provider(); p.records.push({ key: "DATABASE_URL", gitBranch: BRANCHES.rehearsal });
  await expect(writeBindingProof(input(), p, async () => {})).rejects.toThrow("BINDING_ALREADY_EXISTS");
  expect(p.create).not.toHaveBeenCalled();
});
it("refuses inherited/missing/duplicate/edited/changed-type/changed-scope records", async () => {
  const p = provider(), proof = await writeBindingProof(input(), p, async () => {});
  for (const patch of [{ id: "other" }, { createdAt: 1001 }, { updatedAt: 1001 }, { type: "encrypted" },
    { visibility: "config" }, { target: ["production"] }, { target: ["preview", "production"] },
    { gitBranch: undefined }, { gitBranch: BRANCHES.tooling }]) {
    const records = p.records.map((r, i) => i === 1 ? { ...r, ...patch } : r);
    expect(() => verifyBindingMetadata(proof, records)).toThrow();
  }
  expect(() => verifyBindingMetadata(proof, p.records.slice(0, 2))).toThrow();
  expect(() => verifyBindingMetadata(proof, [...p.records, p.records[1]])).toThrow();
});
