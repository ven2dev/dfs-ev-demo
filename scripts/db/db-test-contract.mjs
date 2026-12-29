// Reviewed required cases are static: deleting a test must not delete its gate.
export const LEASE_REQUIRED_CASES = Object.freeze([
  "bootstraps the full application schema twice on PostgreSQL 18",
  ...["cold", "stale"].flatMap((state) => [
    `25 independent clients acquire exactly one ${state}-row lease`,
    `observes all 24 contenders blocked behind a held ${state}-row acquisition transaction`,
  ]),
  "renewing an expired lease extends it and prevents competing takeover",
  "25 independent clients produce exactly one takeover of a forced expired lease",
  "characterization: an expired owner may renew before any takeover",
  "characterization: an expired owner may publish before any takeover",
  "a replaced owner cannot renew, write, or release the new owner's lease",
  "an expired owner's write committed first makes all blocked takeovers fail",
  "a takeover committed first makes the blocked former-owner write lose its lease",
  "25 database-backed consumers wait for one fetch and receive the same persisted payload",
]);

export const READINESS_REQUIRED_CASES = Object.freeze([
  "database readiness reports missing ledger without creating one on authentic current schema",
  "database readiness accepts migrated history and valid ahead history while preserving rows",
  "database readiness refuses behind, corrupt and missing-table states without repair",
  "database readiness reads are bounded, enforced read-only and reject view substitutes",
]);

export const CORPUS_REQUIRED_CASES = Object.freeze([
  "corpus schema stores only bounded metadata and keeps owner, API and derived statuses separate",
  "corpus owner events, imports and gate registrations are append-only while API rows are replace-or-delete",
  "corpus importer role has only local projection privileges and PUBLIC/runtime roles have none",
  "corpus importer publishes one atomic snapshot, appends only owner tails and reruns as a no-op",
  "corpus importer verifies the connected local role before loading any private source",
  "corpus importer fails on lock contention and rolls back a later publication error without partial rows",
  "corpus readiness reads one consistent local projection and keeps coverage dimensions separate",
  "corpus API expiry removes complete stale snapshots while preserving permanent owner history",
]);

export const PG_DRIVER_REQUIRED_CASES = Object.freeze([
  "pg309 real wire preserves decoding, public serialization and unnamed protocol",
  "pg309 real creator race returns one ID and rolls back a later statement failure",
  "pg309 real readiness skips absent ledger and detects DDL between its two batches",
  "pg309 real Repeatable Read snapshot is stable and writes are refused",
  "pg309 real backend timeouts fire on fresh and reused clients without local-setting leakage",
  "pg309 real cancellation discards its client and the server contains abandoned work",
  "pg309 twenty composed leaders span two bounded owners and overlapping generations",
]);

export const PG_ENTRY_REQUIRED_CASES = Object.freeze([
  "pg309 entry preserves creator and readiness rows with one bounded lazy owner",
  "pg309 entry composed leader and fresh hit preserve SQL and attribution budgets",
  "pg309 entry failed key stays in cooldown while eleven other markets publish empty slices",
  "pg309 entry publication failure is sanitized and cannot trigger a second paid send",
]);

export const NODE_REQUIRED_CASES = Object.freeze({
  "packages/db/tooling/tests/rehearsal.integration.check.mjs": Object.freeze([
    "314 real PG18 source and restore preserve complete synthetic copy",
    "314 current repository schema survives export restore and exact reconciliation",
    "314 non-superuser database owner restores the current schema with exact reference verification",
  ]),
  "packages/db/tooling/tests/target.check.mjs": Object.freeze([
    "accepts only explicit loopback test connections",
    "rejects missing, external, production, ambiguous, and overridden targets without exposing the URL",
    "rejects application credentials and ambient pg configuration",
  ]),
  "packages/db/tooling/tests/bootstrap-unit.check.mjs": Object.freeze([
    "primary migration bootstrap refuses unsafe targets and remote credentials before database access",
  ]),
  "tests/db/report-unit.check.mjs": Object.freeze([
    "Node DB report requires each named case in its original file and a complete successful summary",
    "actual Node reports refuse zero, filtered, missing, skipped, todo and failed cases",
    "Vitest DB report preserves all required lease cases and refuses missing, skipped, todo or failed results",
    "Vitest DB report requires the readiness cases independently of the existing 13 lease cases",
    "Vitest DB report requires every corpus schema case independently of the other DB suites",
    "pg driver DB report refuses missing skipped failed or relocated proof cases",
    "pg entry DB report requires every real entry proof in its original file",
  ]),
  "packages/db/tooling/tests/readiness-manifest-unit.check.mjs": Object.freeze([
    "readiness generation binds the explicit minimum to validated migration and table contracts",
    "readiness artifact checks reject missing or stale runtime manifests without rewriting them",
  ]),
  "packages/db/tooling/tests/catalog-unit.check.mjs": Object.freeze([
    "catalog requires explicit credentials, environment and matching expected target",
    "catalog rejects pooled, non-Neon and URL overrides without reflecting credentials",
    "catalog test mode retains the existing strict disposable guard",
    "catalog fingerprint canonicalizes object keys without discarding semantic differences",
    "snapshot destinations must be outside the repo, including symlinked parents",
    "CLI refuses malformed configuration without printing parser errors or URL values",
    "catalog comparison reports every missing, unexpected and changed definition",
  ]),
  "packages/db/tooling/tests/contracts-unit.check.mjs": Object.freeze([
    "contracts bind every immutable prefix, ledger DDL and inventory query and omit environment metadata",
    "contract drift check reports all changed, missing and unexpected artifacts without writing",
    "contract CLI refuses missing or remote targets and unsupported options without connecting or leaking values",
    "regeneration refuses catalog classes that lack complete definition coverage",
  ]),
  "packages/db/tooling/tests/migrations-unit.check.mjs": Object.freeze([
    "candidate artifacts preserve the authentic historical boundary and all schema comments",
    "manifest rejects edited bytes, missing files, extra fields and unsupported runner versions",
    "migration files refuse gaps, down files, CRLF, empty content and symlinked SQL",
    "SQL cannot end the runner transaction even behind comments and quoted statements",
    "ledger validation refuses holes, checksum mismatches, empty history and unknown provenance",
    "manual status requires explicit matching targets and up requires approval before any connection",
    "manifest generation never rewrites known migration checksums",
  ]),
  "packages/db/tooling/tests/plans-unit.check.mjs": Object.freeze([
    "planning context freezes validated source and refuses edited bytes, contracts and forged contexts",
    "fingerprints bind facts while remaining independent of object key order and their own stored value",
    "plan requires private output, explicit matching target and read-only command options",
    "up cannot bypass fingerprint approval, scratch registration or pending owner evidence",
  ]),
  "packages/db/tooling/tests/catalog.integration.check.mjs": Object.freeze([
    "empty export creates neither application objects nor migration ledger",
    "exports authentic eight-table pre-41 and seventeen-table current candidates",
    "exports preserve synthetic rows and exclude row values and sequence progress",
    "database enforces read-only export and failed exports roll back their session",
    "catalog refuses an unexpected connected database before catalog access",
    "collector refuses noncanonical and shadow search paths before inventory without changing transaction boundaries",
    "extension inventory covers members by exact dependency ownership and retains unrelated objects",
  ]),
  "packages/db/tooling/tests/contracts.integration.check.mjs": Object.freeze([
    "both generated contracts match independent historical fixtures without a ledger",
    "full verifier reports every real column, key, check, FK, index, sequence and unexpected-object mismatch without repair",
    "unenforced foreign keys and disabled internal enforcement triggers are detected independently of validation",
    "a naturally failed concurrent unique-index build exposes invalidity to the verifier",
    "failed upgrade verification preserves the committed baseline, seeded rows and original ledger",
    "extra ledger objects and removed ledger constraints fail even when ledger rows remain valid",
    "fresh scratch databases reproduce contracts while ignoring owner roles, OIDs and sequence progress",
    "contract generation refuses unsupported managed objects and cleans up its scratch databases",
    "an extension can be explicitly contracted without its members hiding application drift",
  ]),
  "packages/db/tooling/tests/migrations.integration.check.mjs": Object.freeze([
    "empty installation matches the authentic current catalog and reruns preserve ledger and relational rows",
    "read-only status creates no ledger and unversioned application schemas cannot be adopted",
    "recorded baseline upgrades preserve seeded relationships and working sequence defaults",
    "PostgreSQL rejects writes inside status and failed status restores the session",
    "second migration invalid SQL rolls back the successful first file and its ledger insert",
    "deep catalog mismatch rolls back all application DDL and ledger writes without an inner commit",
    "held transaction lock fails promptly and concurrent runners cannot double-apply",
    "empty, partial, hole, checksum and unknown-runner ledgers fail without repair",
    "scratch target guards refuse primary, external, overridden and released database names",
  ]),
  "packages/db/tooling/tests/plans.integration.check.mjs": Object.freeze([
    "read-only plans are deterministic, create no ledger and fresh approvals install then no-op",
    "verified seeded current adoption changes only ledger metadata and never replays application SQL",
    "verified seeded pre-41 adoption records its baseline and executes additions while preserving rows and sequences",
    "approved recorded-baseline upgrades preserve existing ledger rows and execute only the pending file",
    "ambiguous unversioned catalogs never guess the latest version or adopt",
    "partial or mismatched unversioned schemas expose every candidate difference and refuse approved adoption without repair",
    "schema, history, source checksums and target changes invalidate approval before any mutation",
    "invalid SQL after verified baseline adoption rolls back ledger creation and preserves the authentic schema",
    "failed final verification rolls back adoption and upgrade with nothing leaked to a second connection",
    "pre-existing empty, partial, hole, checksum and unknown-runner ledgers are refused rather than adopted",
    "valid ledger rows with catalog drift produce a readable non-executable plan",
    "incomplete or rewritten ledger results cannot commit after otherwise valid migration SQL",
    "plan is enforced read-only and restores the session after a PostgreSQL write refusal",
    "up takes the lock before reading history and concurrent adoption cannot double-apply",
    "missing approval and unregistered, primary or remote mutation targets fail before a transaction",
    "owner plan CLI writes a private exclusive artifact outside Git without changing the shared database",
  ]),
});

const refuse = () => { throw new Error("DB test contract failed: required cases must execute and pass; skipped/todo or missing cases are failures."); };

export function validateNodeDbReport(report, required = NODE_REQUIRED_CASES) {
  const count = Object.values(required).reduce((sum, names) => sum + names.length, 0);
  const counts = report?.summary?.counts;
  if (!count || report?.formatVersion !== 1 || report?.summary?.success !== true ||
      !Number.isInteger(counts?.tests) || counts.tests < count || counts.passed !== counts.tests ||
      ["failed", "cancelled", "skipped", "todo"].some((key) => counts[key] !== 0) ||
      !Array.isArray(report.assertions) || report.assertions.some((row) => row.status !== "passed")) refuse();
  for (const [file, names] of Object.entries(required)) {
    for (const name of names) {
      const matches = report.assertions.filter((row) => row.file === file && row.name === name && row.nesting === 0);
      if (matches.length !== 1) refuse();
    }
  }
  return count;
}

export function validateLeaseDbReport(report, required = LEASE_REQUIRED_CASES) {
  const assertions = report?.testResults?.flatMap((file) => file.assertionResults);
  if (!required.length || report?.success !== true || !Array.isArray(assertions) ||
      !Number.isInteger(report.numPassedTests) || report.numPassedTests < required.length ||
      report.numPassedTests !== assertions.length || assertions.some((test) => test.status !== "passed")) refuse();
  for (const name of required) if (assertions.filter((test) => test.fullName === name).length !== 1) refuse();
  return required.length;
}

export const validateReadinessDbReport = (report) => validateLeaseDbReport(report, READINESS_REQUIRED_CASES);
export const validateCorpusDbReport = (report) => validateLeaseDbReport(report, CORPUS_REQUIRED_CASES);

export const validatePgDriverDbReport = (report) => {
  validateLeaseDbReport(report, PG_DRIVER_REQUIRED_CASES);
  const files = report.testResults.filter(file => file.name?.replaceAll("\\", "/").endsWith("/tests/db/pgDriver309.test.ts"));
  if (files.length !== 1 || files[0].assertionResults.length !== PG_DRIVER_REQUIRED_CASES.length ||
      PG_DRIVER_REQUIRED_CASES.some(name => files[0].assertionResults.filter(test => test.fullName === name && test.status === "passed").length !== 1)) refuse();
  return PG_DRIVER_REQUIRED_CASES.length;
};

export const validatePgEntryDbReport = (report) => {
  validateLeaseDbReport(report, PG_ENTRY_REQUIRED_CASES);
  const files = report.testResults.filter(file => file.name?.replaceAll("\\", "/").endsWith("/tests/db/pgDriver309Entry.test.ts"));
  if (files.length !== 1 || files[0].assertionResults.length !== PG_ENTRY_REQUIRED_CASES.length ||
      PG_ENTRY_REQUIRED_CASES.some(name => files[0].assertionResults.filter(test => test.fullName === name && test.status === "passed").length !== 1)) refuse();
  return PG_ENTRY_REQUIRED_CASES.length;
};
