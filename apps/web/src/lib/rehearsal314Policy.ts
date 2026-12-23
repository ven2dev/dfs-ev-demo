import "server-only";

export const REHEARSAL_BRANCH = "rehearsal/dfsEV-314-preview-only";
export type Rehearsal314Policy = Readonly<{
  run: string; artifact: string; keyHex: string; sentinelHash: string;
  applicationRole: string; kickoff: string; expiresAt: number;
}>;
// Pure parser: importing executable definitions reads no supplied inputs.
export function parseRehearsal314(raw: string | undefined): Rehearsal314Policy | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).sort().join(",") !== "applicationRole,artifact,expiresAt,keyHex,kickoff,run,sentinelHash" ||
      typeof value.run !== "string" || !/^[0-9a-f]{32}$/.test(value.run) ||
      typeof value.artifact !== "string" || !/^[0-9a-f]{40}$/.test(value.artifact) ||
      typeof value.keyHex !== "string" || !/^[0-9a-f]{64}$/.test(value.keyHex) ||
      typeof value.sentinelHash !== "string" || !/^[0-9a-f]{64}$/.test(value.sentinelHash) ||
      typeof value.applicationRole !== "string" || !/^[a-z_][a-z0-9_]{0,62}$/.test(value.applicationRole) ||
      typeof value.kickoff !== "string" || !Number.isFinite(Date.parse(value.kickoff)) ||
      !Number.isSafeInteger(value.expiresAt) || value.expiresAt <= 0) {
    throw new Error("Rehearsal configuration invalid.");
  }
  return Object.freeze(value);
}
