# Small-copy and real-app Preview rehearsal (#314)

Checkpoint A, 2026-12-17; owner resolutions recorded 2026-12-18. This is an uncommitted feasibility record, not an owner
execution sheet. Source export capability already passed in the owner-run first
gate. No hosted operation is authorized by this document. The tooling branch
retains Neon's HTTP driver. The owner resolved the Secret binding-proof contract
and accepted the reviewer-run build pass. A is ready for review; the hosted
proof itself remains implementation and execution work for C/D.

## Design basis

**Pattern:** a small logical snapshot/restore with exact reconciliation, followed
by a separate synthetic qualification through the real application. Reuse the
reviewed owner-command pattern: one command per stage, private input, built-in
preflight, bounded work, sanitized receipt and cleanup of ledger-owned resources.
This follows the approved roadmap; A implements only offline contracts/spikes.

**Alternatives:** CDC adds change capture and reconciliation machinery unjustified
by the approximately 2 MiB source. Reverse-delta rollback adds unnecessary data
flows for the owner's collector-only rollback decision. A substitute SQL harness
or ordinary fixture-mode timing bypasses the actual cache/admission route. One
mergeable branch containing the pg restoration risks repeating pg-on-Neon
Production serving. All are rejected. Exact patch selection is also rejected:
request major 18 and verify it through SQL; patch differences are recorded.
Secret value readback is rejected because the provider does not expose saved
Secret values. The owner-approved replacement combines controlled writes,
nondecrypting metadata and protected runtime behavior, without weakening Secret
delivery or introducing a value-returning endpoint.

**Targets:** A copies 2,097,152 synthetic bytes five times, with one 32-chunk source
pass and one destination verification per round. Canonical framing preserves
8,192 SQL-text rows including 4,096 duplicates, nulls and cell boundaries. The
actual local route reaches pg plus four cache statements and one admission
statement before the synthetic odds response. These are deterministic work
proofs, not hosted latency acceptance. Stage 2 retains the full warm path's 90 ms
limit and p95 <=63 ms in every N/U round: cache statements 10 ms, admission 53 ms,
headroom 27 ms. C/D retain 20 leaders, three 1,000-sample rounds per mode, at least
two observed runtime owners, the real 250 ms polling and 45 s wait. No target is
relaxed by A; no local wall-clock assertion runs in CI.

**Requirement reasons:** the copy target and synthetic qualification target stay
isolated to keep Production rows out of Preview. Exact source pins prevent
measuring a different app/SQL/fixture revision. Private allowlisted receipts
prevent connection details, data, error messages and identities entering public
evidence. Cleanup uses owned IDs to avoid deleting unrelated resources. Exact
branch bindings prevent inheriting Neon or changing another branch's settings.
The app role stays separate from maintenance to prevent privileged credentials
entering deployed code. A non-18 SQL version stops before restore or seed and
requests cleanup to prevent incompatible imports. Same-major patch differences
are recorded privately, not refused. Unknown provider capabilities stop for
owner review to prevent undocumented fallbacks or weaker Preview protection.

**Assumptions:** Node 24.18.1; installed PostgreSQL 18.6 tools; source PostgreSQL
18.7; target major 18, PS-5 Single node, AWS us-east-1; Vercel iad1 only. The owner
confirmed 18.7 availability on 2026-12-11; provisioning requests major 18 and SQL
records the actual patch. Effective permissions, capacity, current prices and
quotas remain owner readiness inputs. A uses only synthetic data and loopback
PostgreSQL; no account capabilities or hosted latency have been tested.

## Branch and deployment contracts

| Branch | Contents and release rule |
| --- | --- |
| `feature/dfsEV-314-rehearsal-tooling` | Export/restore/verify owner tooling and eventually the protected upstream adapter; no pg restoration or runtime driver change. A normal PR may merge after separate approval. |
| `rehearsal/dfsEV-314-preview-only` | Tooling plus the reviewed revert of `304e1d601ab413517ab3ff624738686031e82030`. Local only in A; never merged. Eventual Preview publication needs fresh consent and verified branch bindings first. |

The rehearsal README says **NEVER MERGE — #314 Preview-only PlanetScale rehearsal**.
An optional draft PR is titled `draft(db): NEVER MERGE — Preview-only PlanetScale
rehearsal (#314)` with auto-merge off. #315 independently reverts the driver revert
on its cutover branch; it does not merge this rehearsal branch. Preserve
cross-spawn 7.1.2 and websocket-driver 0.8.3, and pass the critical production audit
before rehearsal publication so restoring the driver cannot remove #324's audit
fix. Full suite and CI gate rerun after every merge from main.

The local restoration initially retained main's entire cross-spawn entry during
its sole lockfile conflict. The restored production dependency graph requires
removing that entry's `devOptional` flag. The owner approved that correction:
7.1.2, its resolved URL and integrity stay unchanged. Node 24.18.1 lockfile-only
npm reconciliation changed nothing else; the corrected production audit passed
with zero critical findings (eight moderate and one high remain).

Both `DATABASE_URL` and `DATABASE_URL_UNPOOLED` are Preview **Secret** records
scoped to the exact rehearsal Git branch, created before its first push. Both
use the qualification target's application role. The runtime URL uses the
transaction pooler; the unread unpooled value uses the direct endpoint solely to
prevent inherited Neon configuration. Maintenance credentials stay in the
owner's private restore/verify input. All-branch Preview values stay unchanged.
Before the first push/deployment, provenance plus nondecrypting metadata prove
both records against the approved mapping. After deployment and before the
Stage 2 matrix, protected behavior proves the running app role and qualification
sentinel, alongside current metadata and the pinned artifact/branch. Missing,
inherited, wrong-project/branch/target/role, pooled-direct, later-edited or
unverifiable bindings refuse the applicable stage. This ordering avoids
pretending runtime evidence exists before deployment. App code never reads the
unpooled value, preserving the approved runtime input surface.

## Private input, manifest and receipt definitions

These are schemas to implement and test in B-D, not a complete hosted runner.
No private template with real identifiers or values was created or read in A.

| Private section | Contract |
| --- | --- |
| Input envelope | Versioned schema, issue, exact tooling/rehearsal source pins, approved stage, run nonce, target mapping, fixed schedule, caps and owner approvals. Unknown/missing fields refuse rather than inheriting shell credentials. |
| Source | Owner-supplied Production unpooled connection, privately expected project/endpoint/database/role, source/archive mapping, source capability/recovery receipts, PG tool locations and source read-only limits. No agent Production access. |
| Targets | Separate copy and qualification resource/branch/endpoint identities; each maintenance credential private; separately identified application role; request major 18, zero replicas, approved cluster/region. |
| Preview preparation | A separate stage input containing Vercel project/team, exact rehearsal Git branch/SHA, qualification target application-role credential and expected pooled/direct endpoints, private fingerprint key, protection authority and capacity inputs. It excludes maintenance credentials so privileged access cannot enter Preview configuration. The command writes both Secret values itself and retains the keyed fingerprints, returned record IDs and timestamps privately. |
| Resource ledger | Only successful/uncertain create outcomes owned by this run, IDs, timestamps and deadlines, binding/deployment generations, revocation and absence observations; fsync before dependent work. Unknown creates reconcile before another create. |
| Snapshot manifest | One consistent source catalog/table snapshot, object/type/schema/ACL/ownership map, archive inventory, per-table row counts and duplicate-preserving canonical SQL-text hashes; sequences include `is_called`, without advancing them. Source identities, names, row data and hashes remain private. |
| Qualification manifest | Exact app, SQL, fixture, upstream adapter and candidate driver hashes; final pool plan, approved N/U modes, raw attempt/control/SQL counts, per-owner cold/warm classifications and target identity privately. |
| Private receipt | Exact SQL target version and patch, diagnostics/stdout/stderr, write-time keyed fingerprints and binding record IDs/timestamps, metadata freshness observations, protected role/sentinel attestations, all stage outcomes and cleanup evidence retained through #315, then owner deletes. No automatic resume after STOP. |
| Public receipt | Explicit issue/stage/verdict/code enums, only `18.x` for version, cleanup boolean. Named numeric count/timing schemas come in B-D; arbitrary nested objects are dropped so they cannot smuggle data. |

Private directories 0700 and files 0600, ownership/symlink/link checks,
unsynced/outside-repository storage, a clean child environment and service/pass
files follow the reviewed export pattern. This prevents shell/argument/log
credential leakage. Export keeps 30 s connect/lock and 900 s total bounds, with
at least 2 GiB free and the 3x-size plus 512 MiB reserve check. No old #300 dollar,
time or invocation limit is silently adopted; D computes an envelope for this
actual app plan and returns it for approval before creating resources.

`TARGET_VERSION_SQL` reads both server version settings. `targetVersion()` accepts
integer `server_version_num` in **180000–189999**, stores the exact version only
in its private projection and exposes **18.x** publicly. The future stage calls
it separately on both targets before restore or seed. Non-18/malformed metadata
returns STOP with cleanup required; B/D implement and test the actual cleanup
transition. This pure helper does not itself connect or delete anything.

## Reusable code inventory

| Existing code | Reuse and boundary |
| --- | --- |
| Reviewed owner export command (retained outside tracked source) | Adapt private-file checks, explicit tools, clean environments, verified TLS/channel binding, bounded source session, space checks, archive coverage and fixed receipts in B. Preserve the historical command unchanged. Source integrity is privately reviewed. |
| Archived #300 owner runner/controller | Reuse reviewed patterns for pinned inputs, private receipts, fsync ledger and fail-stop cleanup. Do not reuse its matrix, timing algorithm, credentials or approvals as real-app qualification. |
| `packages/db/tooling/scripts/db-catalog.mjs`, `compare-db-catalog.mjs` | Reuse catalog/type/schema comparison primitives; B separately proves complete object/ACL/row/sequence coverage, rather than treating table counts as parity. |
| `packages/db/tooling/tests/{target,migrated,templates}.m*` and `scripts/db/` | Guarded local lane/template lifecycle; the spike used it and closed every pool. Hosted inputs are outside TEST_DATABASE_URL. |
| `packages/db/proposals/221_shared_odds_cache.sql`, `223_paid_leader_gcra.sql` | Pinned reviewed proposals only on synthetic qualification/local fixtures, outside immutable migration history. Source copy schema/provenance needs the separate #95/#101 map. |
| Existing app stream/config/cache/admission/SQL path | Local test retains real algorithms and pg transport; upstream fetch responses alone are synthetic. C adds the protected Preview seam without weakening current fixture/live policy. |

## A spikes and reproduction

`node packages/db/tooling/scripts/rehearsal/copy-hash-spike.mjs` is the only new directly runnable spike on
the tooling branch. It performs no SQL or hosted I/O and removes its owned temp
files in `finally`. Exact SQL text is framed without JavaScript numeric decoding;
B still supplies the PostgreSQL type/collation/encoding manifest and stable
session serialization. Sorting 8,192 small rows in memory is a 2 MiB feasibility
proof, not a general unbounded export algorithm. No source archive is used.

The actual-route proof is retained as three `.txt` source artifacts in
`docs/evidence/rehearsal-314/`. After owner lane clearance, copy them to the
corresponding test/config/runner locations on the local rehearsal branch,
start the approved loopback DB lane with the repository lifecycle, and run its
runner using that lane's synthetic TEST_DATABASE_URL. Close the lane afterward.
The recorded proof used lane-3 and the baseline migrations plus the two proposals.
These artifacts are not imported by tooling and cannot pull pg into its app.

The route proof passed 2/2: two startup statements outside the warm trace, four
cache plus one admission statement before odds, 12 total leader statements,
four fresh-route statements, one odds response across the two routes, zero
unknown upstream/SDK calls, balanced checkouts/releases and closed pools.
Local forwarded headers remain untrusted and actual Preview+live is refused.
The test selects synthetic Production identity **inside a localhost process** to
reach the existing trusted-header path. It is not Preview qualification or a
hosted speed claim; C's protected Preview adapter remains unimplemented.

## Offline provider feasibility (official documentation, checked 2026-12-17)

Only public documentation was read. No provider CLI/account/API request was made.
The following are candidate owner-command operations for B-D, not commands to run.

| Operation | Documented primitive and remaining limit |
| --- | --- |
| Provision | PlanetScale `POST /v1/organizations/{org}/databases`: PostgreSQL `major_version: "18"`, `replicas: 0` for non-HA, explicit cluster/region. PostgreSQL minor selection is not documented; the approved SQL major gate resolves that issue. Exact PS-5 slug/permissions/quotes remain owner readiness inputs. |
| Roles | PlanetScale role create/get/list/delete on the database branch, direct vs bouncer connection details. Effective #101 application/maintenance privileges and private role mapping require B proof. No assumption that `pscale connect` supports PostgreSQL. |
| Bindings | Vercel `POST /v10/projects/{project}/env` supports exact `gitBranch` and Preview target. Nondecrypting listing identifies both records and scope; Secret values are not retrievable after saving. The approved provenance + metadata + protected behavior contract below replaces readback. Actual account permissions and endpoint implementation remain C/D proofs. |
| Deploy | Vercel create deployment supports pinned Git SHA; latest-commit drift is disallowed. Preview target and iad1 placement need candidate config/response verification, with no Production target or project-wide region edit. Two deployment IDs alone do not prove two runtime owners. |
| Cleanup | Delete run-owned PlanetScale databases and Vercel deployments/binding IDs; GET/list absence checks distinguish deleted from unavailable/unverifiable. Partial/uncertain results never count as verified cleanup. |

### Owner-approved binding-proof contract (2026-12-18)

**Pattern:** controlled write provenance plus control-plane metadata and a
protected data-plane attestation. The owner approved this change to A's contract
because Secret readback cannot prove the promised binding identity.

1. **Write provenance:** Preview preparation writes both exact-branch Secret
   values itself from the qualification target's application-role credential,
   validating the pooled/direct endpoint mapping privately. Its stage input
   excludes the maintenance credential. Private keyed fingerprints are recorded
   at write time, binding the intended values to the writes without logging them.
2. **Metadata:** nondecrypting env listing proves both records have type
   **Secret**, target **Preview**, and `gitBranch` exactly equal to the rehearsal
   branch. IDs and timestamps match those returned by the writes, with no later
   edits. Missing or edited records refuse rather than treating supplied input
   as evidence of deployed state.
3. **Behavior:** after deployment, the existing protected `/api/health/database`
   path, or an extension reviewed in C, attests with booleans/hashes only that
   `current_user` equals the application role and a sentinel nonce seeded only
   in the qualification target is present. This proves the pooled binding's
   effective role and target before any Stage 2 matrix. Qualification setup owns
   sentinel seeding with its separate setup input; that credential is not passed
   into Preview preparation. Responses return no role, nonce, URL or other value.
4. **Unread direct binding:** `DATABASE_URL_UNPOOLED` is covered by write
   provenance plus metadata. App code does not read it. This records the
   deliberately narrower proof without expanding the runtime input surface.

No Config downgrade, app read of the unpooled URL or value-returning endpoint is
permitted: those alternatives would weaken secret handling or expose credentials.
Keyed fingerprints, keys, provider IDs/timestamps and raw attestations stay
private; public receipts remain allowlisted and value-free. These are A contract
requirements, not a claim that C/D or hosted verification has run. The existing
22-action flow still has 18 outstanding slots; integrate these checks into its
existing setup/Preview/Stage 2 commands and review the executable count in D.

Official sources:

- [PlanetScale create database](https://planetscale.com/docs/api/reference/create_database)
- [PlanetScale roles](https://planetscale.com/docs/cli/role)
- [PlanetScale delete database](https://planetscale.com/docs/api/reference/delete_database)
- [Vercel create environment variables](https://vercel.com/docs/rest-api/projects/create-one-or-more-environment-variables)
- [Vercel list environment variables](https://vercel.com/docs/rest-api/projects/retrieve-the-environment-variables-of-a-project-by-id-or-name)
- [Vercel variable read endpoint](https://vercel.com/docs/rest-api/projects/retrieve-the-decrypted-value-of-an-environment-variable-of-a-project-by-id)
- [Vercel Secret semantics](https://vercel.com/docs/environment-variables/sensitive-environment-variables)
- [Vercel Config and Secret change](https://vercel.com/changelog/environment-variables-now-use-config-and-secret-types)
- [Vercel create deployment](https://vercel.com/docs/rest-api/deployments/create-a-new-deployment)
- [Vercel get deployment](https://vercel.com/docs/rest-api/deployments/get-a-deployment-by-id-or-url)
- [Vercel delete deployment](https://vercel.com/docs/rest-api/deployments/delete-a-deployment)

## Remaining checkpoints and handoff

B supplies real snapshot/restore/parity commands and local PostgreSQL type,
duplicate, sequence, schema, ACL and refusal proofs. C supplies protected Preview
mode, capacity planning and N/U qualification; D supplies provision/cleanup and
the full offline owner flow. B starts only after a refreshed A+B estimate is
reviewed. The approved Secret proof must be implemented and tested in C/D before
hosted readiness is claimed. The source-pin/evidence files record A's
limited proof; no hosted success is inferred from synthetic tests.

## Checkpoint A validation record

The tooling full suite passed: 984 browser and 1,070 Node tests, with one opt-in
live test skipped. CI gate passed 63/63; root, DB and domain typechecks and lint
passed. The owner reports the reviewer ran `npm run build` in this tooling
worktree on Node 24.18.1 and it passed. Record that as **reviewer-run**, superseding
the agent's local worker-permission failure; no build or configuration changes
were made. The separate review records logs, focused checks and scan coverage.

#315 re-lands the driver at cutover. Its entry conditions include a demonstrated
collector-health path promptly reaching the owner for ongoing unhealthy states,
even without a newly unhealthy code. The prior collector 200/recovery receipt
is not alert-delivery proof. Logical-error recovery and PITR <=15-minute-loss
verification remain the #62 go-live gate; cutover only verifies backups enabled.
