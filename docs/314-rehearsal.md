# Small-copy and real-app Preview rehearsal (#314)

Checkpoint A, 2026-12-17; owner resolutions and checkpoint B candidate recorded 2026-12-18. This is an implementation/feasibility record, not an owner
execution sheet. Source export capability already passed in the owner-run first
gate. No hosted operation is authorized by this document. The tooling branch
retains Neon's HTTP driver. The owner resolved the Secret binding-proof contract
and accepted the reviewer-run build pass. A is committed locally; B's commit is
owner-approved on 2026-12-21. The hosted
proof itself remains implementation and execution work for C/D.

## Design basis

**Pattern:** a small logical snapshot/restore with exact reconciliation, followed
by a separate synthetic qualification through the real application. Reuse the
reviewed owner-command pattern: one command per stage, private input, built-in
preflight, bounded work, sanitized receipt and cleanup of ledger-owned resources.
This follows the approved roadmap; A supplies offline contracts/spikes and B
supplies the logical snapshot/restore commands and local PostgreSQL proofs.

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
quotas remain owner readiness inputs. A/B use only synthetic data and loopback
PostgreSQL; no account capabilities or hosted latency have been tested.

### Checkpoint B verification basis (owner decision, 2026-12-18)

**Pattern:** reference restore plus fixed-point verification. Restore the same
archive into a registered disposable local PG18 reference, then compare the
copy target with that reference. The source's structural catalog is compared
with the reference independently of dump text. This accounts for PostgreSQL's
first-restore deparsing of expressions without rewriting SQL or ignoring any
constraint kind.

**Alternatives:** source/target schema-text equality falsely rejects the current
repository schema because the first restore can re-associate CHECK expression
trees. A regex SQL normalizer could conceal a changed expression. Ignoring
CHECK or NOT NULL constraints would omit actual integrity rules. All are
rejected; the existing current-schema test remains a required passing case.

**Exact comparison:** schema-only dumps from the target and reference use the
same pinned PostgreSQL clients. Only the positional outer restrict/unrestrict
framing and source-version banner are removed. Every SQL byte remains exact,
including function bodies, CHECK expressions and whitespace. The reviewed
provider-specific exception list is **empty**. The existing `--no-owner` /
`--no-acl` dump convention delegates ownership, grants and default grants to
the independent complete security inventory and approved role map; it does
not omit those checks.

**Structural comparison:** source to reference covers relations; column order,
type, nullability and default presence; every constraint's name, kind and
columns; index columns, uniqueness and method; function signatures and body
hashes; types, enums and domains; ownership, grants and default grants;
extensions; and sequence definitions/state. Duplicate-preserving row counts,
canonical SQL-text hashes and external-reference sets remain independently
verified. Source expressions are not rewritten to force a match.

**Fixed point:** dump the reference to a new archive, restore it into a second
scratch database and require identical schema dump text under the same framing
rule. A mismatch refuses before the copy target is imported. The reference
input names a registered localhost lane and an explicit map to existing local
roles. The command takes that lane's exclusive lease; test invocations already
hold the parent lease. Scratch databases and copied credentials are cleaned
up on exit to prevent retained data or overlapping local work.

**Targets and limits:** the synthetic fixture contains about 2 MiB of text,
4,101 rows, three tables and three sequences; the current-schema fixture has
64 tables, five sequences and 32 seeded rows, with all optional local fixture
roles established before loading the schema. Work counts are submitted SQL
**batches**, not individual SQL statements. Synthetic source: eight processes /
20 batches; target: six / 105; reference plus fixed point: seven / 104.
Current-schema source: eight / 143; target: six / 1,711; reference plus fixed
point: seven / 1,710. Tests assert these budgets. No wall-clock assertion runs
in CI. Commands retain the 900-second total bound, 30-second connection/lock
bounds, 2 GiB minimum free-space check, 3x-size plus 512 MiB reserve, 256 MiB
private-buffer limit and 250,000-row per-table ceiling; these bounds refuse
unexpected growth instead of exhausting owner storage or memory.

**Refusal evidence:** altered target CHECK expression; missing/extra constraint,
index, function, grant and extension; missing NOT NULL; changed function body;
missing table/row; sequence/default-grant drift; external-reference mismatch;
wrong pins/role mapping/target; truncated archive; interrupted restore; and
no-resume behavior are covered. A truncated archive now refuses in the local
reference, making zero target imports. An interrupted target import attempts
once, remains STOP and requests resource cleanup. Hosted deletion belongs to D.

Before checkpoint C, merge the reviewed tooling branch into the rehearsal
branch **with a merge, not a rebase**: the local driver restoration was cut
from main. This keeps the reviewed tooling and driver histories together and
avoids qualifying a rehearsal tree that lacks B. The merge waits for B's
commit approval. Full suite and CI gate run on the composed tree; the branch
remains never-merge and requires separate consent plus bindings before push.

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

`node packages/db/tooling/scripts/rehearsal/copy-hash-spike.mjs` is A's directly runnable spike on
the tooling branch. It performs no SQL or hosted I/O and removes its owned temp
files in `finally`. Exact SQL text is framed without JavaScript numeric decoding;
B's candidate supplies the PostgreSQL type/collation/encoding manifest and stable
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
22-action count was provisional. The D dashboard amendment below replaces it
with 30 deliberate owner stages, including two separate database deletions.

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

B's candidate supplies real snapshot/restore/parity commands and local PostgreSQL type,
duplicate, sequence, schema, ACL and refusal proofs. C supplies protected Preview
mode, capacity planning and N/U qualification; D supplies dashboard checklists, Vercel cleanup and
the full offline owner flow. The owner approved B with a hard three-hour cap
and approved its commit on 2026-12-21. C was authorized on 2026-12-22 with a
five-active-hour cap; the 2026-12-23 owner correction raises its cumulative cap
to 360 active minutes and permits up to 60 additional minutes for those fixes.
C is accepted at tooling `85ad071` and rehearsal `3f5fcfd`. D1 is accepted and committed locally. D2 is authorized locally, including the
2026-12-29 correction extensions of at most 75 and then 30 additional active
minutes; D3/D4 remain unauthorized. D2 stops before commit for owner review.
The approved Secret proof must be implemented and tested in C/D before
hosted readiness is claimed. The source-pin/evidence files record A's
limited proof; no hosted success is inferred from synthetic tests.

B's local results and exact work budgets are recorded in
`docs/evidence/rehearsal-314/copy-restore.json`. Both the synthetic copy and the
current-schema round trip passed, including reference and fixed-point restores.
The full app, core DB and feature-store DB suites passed on Node 24.18.1, as did
plain lint, the CI gate, all three typechecks and the agent-run production build.
Lane-3 cleanup and its container, volume and network absence checks passed.
Hosted readiness is not claimed.

### D work-budget target: batch ownership and grant application

Owner finding, 2026-12-21: B's `applySecurity` in `reconcile.mjs` submitted
one SQL batch for each ownership/privilege operation. The current-schema proof
uses **1,711 total target batches**; at hosted round-trip latency this is roughly
two minutes, inside #315's write freeze. Local elapsed times do not qualify that
hosted cost.

D must submit the ownership, revoke, grant and default-grant statements in
batched form within the **same existing transaction**, preserving statement
order, role transitions and atomic refusal. This prevents per-object/grant
network round trips from extending the final-copy freeze. Apply a deterministic
budget: security-application batches are bounded by a small fixed constant,
independent of object/grant count; the total target budget is expressed as table
reads plus a small declared allowance for sequence/reference/catalog/control
work on the pinned fixture. Assert the bound, including increased grant/object
cardinality, rather than accepting a new per-grant allowance. Preserve all
structural, exact-schema, security and fixed-point refusal probes so batching
cannot conceal missing operations or weaken verification.

D records the resulting target-batch counts and requires measured **hosted
restore and verification time**, separately and in total, in the owner-run
rehearsal receipt handed to #315. If hosted execution is not yet authorized,
that measurement remains an explicit readiness/result gate; a localhost timing
is not substituted. B's recorded 1,711-batch result remains the baseline until
D's separately reviewed implementation.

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

## Checkpoint C contract (owner amendment, 2026-12-22)

**Pattern:** request-scoped dependency injection at the existing external-response
boundary, using Node AsyncLocalStorage to keep concurrent requests isolated. A
separate explicit rehearsal configuration selects synthetic upstream responses;
the existing stream/cache/admission/SQL algorithms remain the measured path.
The config boundary validates it once, including refusal caching. Production
cannot select rehearsal; ordinary Preview still refuses live mode. Only the
exact never-merge branch in protected Preview can use the request adapter.
An authenticated request binds its run, artifact and synthetic identity; no
caller-supplied response body, SQL or upstream URL is accepted.
The adapter supplies responses only; the original live fetches and provider
locations remain in the guarded transport. It has no network fallback, so a
rehearsal refusal cannot accidentally send a live provider request.

**Alternatives rejected:** global fetch replacement mixes concurrent identities
and risks outbound fallback. Ordinary fixture mode bypasses cache/admission.
An alternative benchmark route would qualify a substitute algorithm. The owner
approved the existing route plus a protected extension of database readiness.
Raw SQL/diagnostic telemetry is excluded to prevent data or credentials entering
HTTP responses. Synthetic token verification retains the verified UID/expiry
contract, but does not claim to measure Firebase key retrieval.

**Capacity amendment:** Vercel publishes no guaranteed per-project instance
ceiling, so a verified instance ceiling is not an attainable readiness rule.
The hard frontend bound is the pooler's `max_client_conn`. Aggregate pooler
server connections plus backend reserves fit PostgreSQL `max_connections`.
Plan **20 instances x 2 overlapping generations x 2 pools per instance x
2 connections per pool + 10 reserve = 170**. The values 20 and 2 generations
are planning assumptions, not platform guarantees. A production build loads
separate copies of `db.ts`, `oddsCacheStartup.ts` and `paidOddsBoundary.ts` in
instrumentation and route bundles: startup checks rerun in the first route
requests, and each instance can own two pools. Counting both pools prevents
understating connection demand; no global shared pool is introduced.
Planned clients are at most 70% of `max_client_conn`: 100 and 200 refuse;
242 refuses and the minimum integer 243 passes. The owner-observed frontend limit is **400** (superseding proposed 250). The pool maximum remains **2**, unchanged.
The owner supplies typed,
observed `max_client_conn`, aggregate server connections, backend reserves and
`max_connections` before hosted approval. Missing facts block hosted approval,
not C implementation. Overload must refuse within the existing 2,000 ms
acquisition ceiling, make zero paid-provider sends, and recover when load falls;
this bounds damage when the planning assumptions are exceeded. Qualification
against the real pooler is outside timing samples and records its actual refusal
error privately, without assuming PostgreSQL SQLSTATE. #315 requires an
owner-reaching connection-use alert before cutover, sized for this two-pool
170-client plan and owner-observed 400-client frontend limit. D carries these same
numbers into readiness and the #315 handoff.

### D dashboard and accounting amendment (owner approved; recorded 2026-12-28)

PlanetScale database creation, configuration and deletion are owner dashboard
checklists. There is no PlanetScale API token, provisioning/deletion command or
PlanetScale resource journal. The revised draft counts **30 owner stages**, not
22: manual private edits, resource settings, reviews and two database deletions
are explicit. A stage can contain several dashboard clicks. The Vercel journal
is limited to two protected deployments and two exact-branch Secret bindings;
it never replaces or deletes shared Preview values. The final execution sheet
and commands remain later D work, with no hosted authority in D1 or D2.

Owner-observed PS-5 defaults: max_client_conn 400; default_pool_size 20;
min_pool_size 0; reserve_pool_size 0; server_lifetime 3600 s;
server_idle_timeout 600 s; transaction mode; one PgBouncer process; max_db_connections 0;
max_connections 25 (configurable range 25–50); work_mem 2 MB. Keep frontend
capacity **400**, above the **243** minimum for **170** planned clients at 70%.
The app's pool maximum stays 2. Proposed 250 is superseded, not a new target.

The owner tested PS-5 Single node, PG18.7, us-east-1, aarch64, EBS at $5/month:
**max_connections 50, max_db_connections 20, work_mem 4 MB** saved successfully
and the resource still showed Single node/$5. This proves dashboard acceptance,
not effective live SQL settings or provider reserve. The first check after each database is
created is its actual limits. Before any restore, seed or deployment the owner
sets and re-reads the settings. Later D commands will independently verify major
18 (180000–189999), target identity, max_connections and work_mem by SQL; the
D2 read-only inspect-target command verifies these SQL facts in one submission.
The owner records the pooler facts separately without exposing credentials. Exact
patch stays private; public output is 18.x. An incompatible or uncertain result
stops forward work and asks the owner to delete the targets, preventing an
underprovisioned or wrong-target run.

Server reservations are **20 pooled +2 direct restore/verify +2 readiness/control
+1 owner admin +P provider =25+P ≤50**. Provider share P remains UNKNOWN until
observed/confirmed; do not infer it from the configurable maximum. Both settings
and reserve are hosted approval gates. The pooler overload proof uses up to 400
admitted frontends plus one refusal attempt, outside timing and separate from
the held-backend test. Record the real pooler's refusal error and recovery;
do not assume PostgreSQL's error. These settings and the owner-reaching
connection-use alert are **#315 review items, not approved Production values**.

**Accounting:** own-command submissions have hard caps; PostgreSQL statement
logging locally provides grouping evidence, not wire-message counts. Native
pg_dump/restore work has recorded local log counts and a 900-second command
deadline, not a claimed proven hosted maximum. Stage 2 still has at most 337
logical controls. Known statement arrays use psql's escaped separator and one
buffer submission; no SQL parser or protocol observer is added. The local proof
observes exactly 337 control log records plus one work_mem setup record, with
333 grouped transactions (one warm-up and 332 resets). Every plan records
work_mem. Later D readiness/cleanup/account orchestration remains unimplemented.

### D1 historical local result (accepted; sequence correction below supersedes ACL conclusion)

Pattern: native logical restore followed by mapped security **inside the same
psql single transaction**. pg_restore renders private native DDL/COPY SQL;
psql executes that and the mapped security script with ON_ERROR_STOP. Ownership
and ACL/default-ACL application use two server DO statements regardless of
grant count. This follows PostgreSQL transaction semantics and preserves the
native COPY path. Reject separate data/security commits (late ACL failure
would leave data), a custom archive loader (semantic risk), and protocol parsing
(unnecessary maintenance and no hosted TLS proof).

`d1-proof.json` and its adjacent opt-in source record the local results. On the
64-table/5-sequence current-schema integration fixture, target wrappers drop
from **1,711 to 86** and reference wrappers to 85; source remains 143. The
deterministic target allowance is tables + sequences + mapped roles +20, with
security fixed at two submissions. Those wrapper counts exclude native restore
statements and are not all-in wire counts. One versus ten explicit grants on
the same objects produces two security statements in each case and exact ACL
parity. Local logs for the repeated restore/security timing fixture record
**5,167 baseline versus 569 candidate records**; collection plus source dump
records 287 separately.

Three interleaved native-restore-plus-security pairs, milliseconds: baseline
1,993/2,005/1,969; candidate 1,283/1,074/1,133. Each pair improves by more than
30%. Timing excludes source export and subsequent reconciliation; do not quote
it as end-to-end copy time. Removing 1,621 separate security submissions gives
an estimated delay reduction of 32.42/81.05/129.68 seconds at assumed
20/50/80 ms RTT respectively, not a hosted measurement. #315 still receives
measured hosted restore, verification and total time from a separately approved
run; no local timing substitutes for that gate.

Late security failure rolls back all native objects. Interrupted restore also
leaves zero objects. A deliberately lost acknowledgement after COMMIT reports
STOP with restore outcome **UNKNOWN**, even when eight restored objects remain;
it never infers success or permits retry. Same-archive local reference restore,
source/reference structural inventory, exact target/reference schema and second
scratch fixed point remain enforced. Existing negative probes still refuse
altered CHECK, missing/extra constraints, indexes, functions, grants/extensions,
NOT NULL, function body, row/table, sequence/default ACL and damaged archives.

Reporting uses the unchanged 100,000/20,000/10,000 fixture. Actual local shared
blocks are **821** at both settings (reviewer's prior run: 822). At **2 MB**,
temp reads/writes are **625/626**, so the zero-temp target fails as expected;
at **4 MB** both are zero. Three timings are 74.903/85.333/72.256 ms at 2 MB
and 66.126/65.988/65.104 ms at 4 MB. The spill evidence stays retained and the
1,024-shared/zero-temp limits are unchanged. No hosted readiness is claimed.

D2 supersedes the proposed $5 cap with a **conditional $8.45 envelope against a
proposed $10 cap**, with no spending approval. Remote stream completion remains
unproven and blocks that envelope; see the D2 cost contract below. D3/D4 still
need separate owner authorization.

### C SQL-batch budgets (set before implementation)

A batch means one own-command query/control submission, not each statement
inside it. Local statement logs demonstrate grouping; they are not a wire-message
counter or a proven hosted round-trip maximum. No C setup/reset operation is per-row or per-grant.
These budgets preserve the existing hot path; D's security batching is separate.

| Operation | Budget and reason |
| --- | --- |
| Protected role/sentinel attestation | One read-only SELECT batch; current role and nonce digest are checked together. Zero SQL on authentication/config refusal. |
| Qualification seed | One bounded transaction with set-based inserts for 10,000 HMAC subjects, 100,000 reporting buckets, 240 resource outcomes and synthetic history; constant submitted batches independent of row count. Exact fixture SQL/hashes are pinned before hosted execution. |
| Targeted wave reset | One guarded batch, scoped to the qualification sentinel and current wave's synthetic keys; no whole-source/copy-target reset. Outside sample clock. |
| Runtime warm startup | At most two existing capability/catalog batches in each runtime's first observed wave, summed across requests; zero catalog work in later waves. |
| Stream leader through synthetic odds callback | Existing event telemetry/history work plus four cache batches and one admission batch. App request entry is the clock origin; request setup is not subtracted. Assert five cache/admission batches, two/four physical subject keys for N/U. |
| Completed leader / fresh hit | Existing 12 / 4 total application batches on the pinned stream fixture; no telemetry SQL added. Changed upstream fixture cardinality does not add query batches. |
| Buffer/plan observation | One combined fixed-function warm-up batch, then four EXPLAIN batches (admission, quota, reporting and the admission PK lock read), outside samples; preserve 80/16/1,024 shared-block limits and zero temp. Check the actual quota/PK index nodes as well. The seed includes 10,000 synthetic quota observations and ANALYZE in its one submission so a one-row quota table cannot conceal a missing index. The fixed warm-up prevents first-use function compilation from being mislabeled warm work; submitted batches are independent of object/grant/row count. |
| Pool readiness/overload | Bounded by selected pool maximum 2 plus a fixed probe allowance; held clients and each probe are counted, outside samples. Observe actual pooler refusal and recovery before approving a matrix. |
| Binding provenance/metadata | Zero SQL, two exact-branch Secret writes plus a complete metadata listing. No decryption/readback. |

C's deterministic tests assert implemented budgets; any unimplemented hosted
operation remains BLOCKED rather than inferred to pass. Stage 2 preserves modes
N/U, three rounds with at least 1,000 eligible warm leaders per mode, 20-request interleaved waves, two actual
runtime boot identities on two protected deployments of the same artifact in
iad1, 90 ms hard target and p95 <=63 ms in each round. Every attempt is retained;
no retry, resume or outlier removal. D provides the separately approved execution
caps and resource lifecycle, so C cannot itself authorize hosted resources.

### Reporting fixture correction (owner approved, 2026-12-22)

The 1,024-shared-block / zero-temp reporting assertion is proven for **100,000
stored buckets, of which 20,000 are within 24 hours and 10,000 within one hour**.
C matches `paidOddsAdmission.test.ts`'s insert order and counter variation, with
0–9 × 13-hour offsets and v2 subject keys. Before observing plans the composed
proof asserts all three row counts. Changing only the interval or reversing
row order is not an equivalent fixture and can change page work. The tooling-owned market
snapshot is checked for exact parity with the pinned application registry in
the composed proof; DB tooling does not import its app consumer. The existing
DB-test ambient-secret guard refuses the rehearsal config, including blank
values, so adding this input cannot let private bindings into disposable suites.

Retained failed dense-window observation: C's initial seed put all 100,000 rows
within ten minutes and measured **2,166 shared blocks / 3,776 temp blocks**,
against the unchanged limits. That workload is not claimed to meet the ceiling.
The reporting SQL and fixture remain unchanged. D1 separately observes both
2 MB and 4 MB work_mem below, without changing the assertions. Local/CI plan
assertions still refuse any miss. Hosted reporting observations retain the
counters and require owner review on a miss while completing/retaining the
latency samples. Admission, quota and subject-lock misses still stop the hosted
run, preventing an invalid measured path from being qualified. A successful
latency matrix plus reporting miss returns REVIEW, not an unqualified PASS.


### C Stage 2 command contract (execution still awaits D)

C implements the Stage 2 owner command and offline preflight; it does not
provision, seed, deploy or clean up resources. D1 is accepted; D2 is local-only
candidate work. Later D increments supply the remaining lifecycle commands and
the full execution sheet. The
dashboard amendment below supersedes the historical 22-action count. No hosted invocation
is authorized by the example below.

After D and separate hosted approval, the Stage 2 action is one owner command:

```sh
node packages/db/tooling/scripts/rehearsal/stage2-owner.mjs --input PRIVATE_JSON
```

Its full offline preflight is the same command with `--validate` before
`--input`. That mode performs zero HTTP, SQL, journal or resource operations.
The owner copies `stage2-input.example.json` from the command directory into
unsynced private storage outside the repository (directory 700, file 600),
fills it privately and retains the private outputs through #315. The published
example contains placeholders and false approvals, so it refuses execution.
No credential, raw receipt or filled input belongs in Git.

The input binds the reviewed command fingerprint, exact rehearsal artifact,
two distinct protected iad1 deployment URLs, run/nonce, application role,
fixture kickoff, absolute expiry, signing/protection material, application-role
direct SQL connection, and the two Preview branch-binding write receipts.
The unpooled app-role value is covered by write provenance and unchanged Secret
metadata; app code never reads it. Both metadata records are compared without
decrypting values. A protected health attestation on each deployment checks
current_user and the target-only sentinel in one SELECT before control SQL
opens. A changed/missing/wrong-branch binding, role, sentinel or artifact refuses
before timing samples. Maintenance credentials are excluded from Stage 2 input.

The example shows owner-observed `max_client_conn` 400 with owner confirmation false
and the other observed limits unset. It remains BLOCKED with zero calls until
the owner confirms the actual limits. The proposal is not an observed fact. The pinned pool-readiness receipt also
comes from the later
approved lifecycle step: the unchanged #220 full-pool timeout gate, observed
actual pooler refusal/recovery, every observed backend checked, and acceptance
of the whitespace startup options. It binds the same run/artifact/target/app
role and expiry; an owner assertion alone cannot replace that receipt.

Reservations are fsynced before work: at most **6,642 application HTTP requests**
(6,000 planned matrix requests, up to 600 extra requests, 40 warmups and two
protected attestations), **337 SQL control batches** (up to 332 targeted resets,
one plan warmup and four EXPLAINs), and **one
nondecrypting metadata HTTP request**. D includes that extra metadata call,
seeding, readiness and behavioral traffic in its complete resource envelope.
There are no retries, resume or discarded samples. All in-flight wave attempts
drain and every outcome is retained. Only warm eligible leaders qualify the
unchanged 90 ms / p95 <=63 ms targets, including every warm leader beyond 1,000.

#### Cold-sample amendment (owner approved, 2026-12-23)

The prior no-replacement rule is amended only for successful cold observations:
recycled connections (the existing 60-second maximum lifetime) and new instances
are expected. Their samples remain in the journal, classified cold, and do not
stop a successful request whose other budgets pass. Each newly observed runtime
may contribute 0, 1 or 2 existing catalog batches per request in its first
observed wave, with a combined maximum of two across that runtime's requests.
The two independent route startup checks can split as 1+1 or appear as 2 on
one request; judging the full wave handles either production bundle schedule.
A combined total of three or more (including 2+1 or 2+2), any catalog work after
that first wave, or unrelated extra work refuses. Every request in that first
observed concurrent wave for a runtime remains conservatively cold, including
requests reporting zero catalog batches. All other work budgets are unchanged.
New-connection and new-instance populations each report
count, p95 and max of the same request-entry-to-provider latency for owner
review. A request can belong to both populations; neither report removes it.

After the 50 planned waves per round/mode, only a deficit below 1,000 eligible
warm samples permits extra 20-request waves, up to five per mode/round. Both
short modes keep the round's alternating N/U order. Latency is checked before
any extra wave and after each extra wave against all warm observations retained
for that round/mode. A hard or p95 miss cannot be diluted by adding samples.
If five extra waves still leave a deficit, the command stops. Failed, denied or
over-budget attempts always stop after the in-flight wave drains; they never
trigger another wave. These bounds prevent both selective latency sampling and
unbounded attempts/cost. No measured application algorithm or pool policy changes.

Each fetch is bounded (50 seconds for SSE, 30 seconds for protected reads,
1 MiB response limit); SQL statements/locks have 30-second limits and the direct
control connection allows 30 seconds for establishment. The inherited owner
command context bounds control SQL to 900 seconds from opening. This is a
safety ceiling on the finite, at-most-332-wave command. The enlarged schedule
fits a modeled 844-second envelope: 30 seconds to establish the control session,
five plan batches at their full 30-second limits, plus 332 waves at two seconds
all-in (reset, parallel HTTP drain and private journal I/O), leaving 56 seconds.
The synthetic maximum-wave test advances that complete budget and passes without
changing the 900-second ceiling. The available wave allowance after the fixed
180 seconds is 720 / 332 = about 2.17 seconds per wave. This is a deterministic
schedule/budget proof, not an observed hosted duration or a guarantee that each
50-second-bounded HTTP operation will fit. Actual slow/cold traffic can exhaust
the session; it then stops without retry or deadline extension. D's execution
envelope must still fit this ceiling and the approved expiry. It does not interrupt a request at the 90 ms qualification threshold.
On STOP the owner preserves the receipt/journal and follows D's cleanup flow;
no second session is attempted. A reporting miss preserves latency samples and
returns REVIEW; other plan/admission/quota/subject-lock misses remain STOP.

Only fixed codes, booleans and counts are printed. Detailed samples, counters,
provenance and the fsynced journal stay private. Temporary credential copies
are removed at command exit. The command returns zero only on PASS; REVIEW,
BLOCKED and STOP require owner review and never authorize a merge or cutover.


### D2 settings, cost, lifecycle and security correction (2026-12-29 candidate)

The tracked [dashboard checklist](314-dashboard-checklist.md) records 30 owner
stages and the two manual resource lifecycles. No PlanetScale API/token is used.
For each target, confirm Single node/$5 before changing settings; a different
selection is deleted immediately. Set storage to 10 GB or the lowest accepted
limit, recording any higher minimum for cost review. Owner-observed dashboard
saves do not substitute for live SQL verification. Read-only `inspect-target.mjs`
checks current database/role, PG major 18, not-in-recovery, max_connections 50 and
work_mem 4096 kB in exactly **one** SQL submission, before any restore or seeding.
Exact version/identity remain private; stdout permits only version **18.x**,
fixed verdict/code, cleanup boolean and submission count. A mismatch stops and
requests owner deletion. Trusted local fixture limits are test-code injection;
owner JSON cannot enable them. Full hosted orchestration is later D work.

Synthetic templates beside the commands are `inspect-target-input.example.json`
and `settings-cost-input.example.json`. Copy only into owner-controlled unsynced
storage outside Git, directory 0700/file 0600; fill privately after review. The
inspect example has false approvals and no real endpoint or credential; running
it refuses before transport. When separately authorized, the read-only command is
`node packages/db/tooling/scripts/rehearsal/inspect-target.mjs --input PRIVATE_JSON`.
The cost example is input to the pure `cost314` contract, not a new executable
hosted runner. `settings314` refuses missing owner confirmation/provider reserve.
The server budget remains **20 pooled +2 direct +2 control +1 admin +P ≤50**;
170 planned clients/400 frontend slots (minimum 243), pool maximum 2. Settings
and the owner-reaching connection-use alert remain #315 review items, not
approved Production values.

Source snapshot now uses one additional fixed inventory submission, listing
every distinct object-owning role plus database/schema owners. A differing
relation owner without schema CREATE refuses, preventing late non-superuser
ownership-transfer failure. Source controls are **21 synthetic /144 current
schema**. Target current-schema controls stay 86 (non-superuser proof 87),
reference 85; security stays **two submissions**, independent of grant count.
Extension-only owners do not require SET membership because that stage does not
alter them; exact extension owner comparison remains enforced.

**Owner-inventory correction:** PostgreSQL omits ownership dependencies on the
pinned bootstrap role, so pg_shdepend alone could omit its extensions/functions
and even omit that role when it owned no tables. The one-submission inventory
now reads owner columns directly for user-schema relations (including indexes
and sequences), routines/aggregates, types, schemas, conversions, operators,
operator classes/families, collations, text-search configurations/dictionaries,
extended statistics, plus extensions (including plpgsql), languages, foreign
wrappers/servers, event triggers, publications/subscriptions, default ACLs and
large-object metadata. It unions ownership dependencies for other owned kinds
and records the database owner separately. Namespaced direct rows use the same
user-schema boundary as the copy/security inventory; internal system definitions
are not part of the logical copy. This avoids relying on missing dependency rows
without adding object-count-dependent submissions. A real PG18 regression makes
the bootstrap role own pgcrypto/plpgsql and a user-schema function, but no user
relations, with a different database/schema owner. The role and all three objects
are listed even though there are zero pg_shdepend ownership rows for that role.
The regression asserts exactly one inventory submission. Source totals remain
**21/144**. Role mapping is unaffected: it is derived from
`manifest.security/defaults/extensions`, not this owner-review inventory.

**Correction to B/C/D1 security-parity evidence:** SECURITY_SQL previously used
`acldefault('S', owner)` for a sequence with NULL ACL. Uppercase S denotes foreign
servers (USAGE only); sequences require lowercase **s** (SELECT, UPDATE, USAGE).
`relkind='S'` remains correct and unchanged. Source and target shared the wrong
query, so matching inventories falsely passed this default-owner-rights case.
Historical parity results do not establish those rights. D2 corrects the default
code and independently checks `has_sequence_privilege` for all three privileges
on the non-superuser restored sequence, after asserting the source ACL is NULL.
This oracle does not call SECURITY_SQL. Temporarily reinstating uppercase S fails
with SELECT=false, UPDATE=false, USAGE=true; lowercase passes all three current
integration cases. All existing exact reference/fixed-point and negative probes
remain. The earlier failed non-superuser result is retained in private local
review evidence rather than replaced by a passing claim about the old code.

**Fixed cost contract:** reviewed quantities cannot be understated in JSON:
20×900 matrix seconds +20×800 failed-wave tail seconds +12×800 readiness seconds
= **43,600 instance-seconds**, 4 GB/2 vCPU; two databases for two hours each;
10 GB storage/10 GB egress per database; two ten-minute builds; 8 GB Vercel
transfer/origin; $1 ancillary allowance. Rates carried from the reviewed draft
produce upward-rounded rows $0.030 databases +$2.100 builds +$0.514 memory
+$3.101 CPU +$0.018 requests +$1.680 transfer +$1.000 ancillary = **$8.443**, rounded
up to **$8.45**. This is conditional, not a confirmed bill or spending authority.
Effective rates, allowances, isolated traffic, resource expiry and build tails
need evidence. A changed workload requires review, not smaller asserted numbers.

`completionBoundProven` is fixed **false**. No supportsCancellation setting exists
in the repository, and the stream can schedule 90-second ticks up to 20. Client
HTTP cancellation does not prove remote completion. Even all other confirmations
cannot make D2's cost contract PASS; it reports BLOCKED/COST_PROOF_MISSING (or
STOP/COST_CAP for an insufficient cap). **D3a's first plan item**, requiring new
authorization, closes authorized rehearsal streams after the first terminal
frame and proves no second tick/SQL, with ordinary traffic unchanged. That proof
also prevents hidden background SQL from contaminating latency samples. D2 makes
no stream or measured-route change. Full app/DB suites and build wait for D4.

**Vercel-only journal:** four slots, two deployments and the two exact-branch
Secret bindings. Durable INTENT precedes a write; DELETE_INTENT precedes deletion.
Only known metadata is persisted, never provider-returned Secret values. Final
JSONL without newline refuses with JOURNAL_TRUNCATED; malformed complete JSON
uses JOURNAL_JSON. Per-operation exclusive writer locks refuse concurrent writers;
byte comparison refuses stale handles before any provider deletion. A lock left
by a crashed process is not stolen. Pending intents on reopen stop forward work
and automated cleanup for owner reconciliation, preventing duplicate operations.
UNKNOWN retains the last known ID/metadata, including after reopen, so the owner
can locate an ambiguous resource. If created() rejects provider metadata, it
first durably records UNKNOWN, retaining only the returned ID if it passes the
text validator; a missing/invalid ID leaves UNKNOWN without an ID. No other
unvalidated provider field is stored. It then throws JOURNAL_METADATA. Both the
same handle and a reopened handle refuse later forward work and automated
cleanup, so rejection cannot hide a possibly created resource or permit the next
creation. Probes cover mismatched updatedAt, missing ID and invalid-text ID, and
prove provider values/diagnostics never reach disk. A failed append poisons that handle.
An uncertain journal still records the result of a creation already in flight,
but starts no new work and performs no cleanup. Complete
listings and unchanged exact metadata are checked before deleting any resource;
delete failures or missing absence proof remain UNKNOWN without retry. Unrelated
resources and shared Preview bindings are outside cleanup scope. The owner
manually deletes both databases and confirms no pending/live or retained paid
artifacts; no unreachable URL is treated as deletion proof.

### D3a Part 1: rehearsal stream completion (local candidate, 2026-12-29)

**Pattern:** server-authorized, single-response SSE lifecycle. After the first
tick finishes emitting its existing telemetry and terminal frame, the route
checks its authenticated asynchronous rehearsal context, closes the response
unless the client already cancelled, and returns before scheduling a timer.
The check is after emission: no pre-frame work or serialization changes are
introduced. This change exists only on the never-merge rehearsal branch.

**Alternatives:** relying on client cancellation does not prove server work has
ended, and lowering the ordinary polling cap would change product traffic.
Selecting termination from a raw header or query parameter would let untrusted
requests change the lifecycle. All are rejected. The existing authorization
wrapper remains the only source of rehearsal context; invalid signatures still
receive 403 before route work. No supportsCancellation setting is added.

**Targets and local proof:** fake timers exercise both N/U modes and tick,
stale and error frames. Every authorized stream reaches EOF without client
cancellation. Its terminal bytes match the ordinary serializer (with the
existing rehearsal data-source label), and telemetry bytes match the unchanged
count-only serializer. Advancing 21 poll intervals performs zero additional
dependency calls, SQL submissions, upstream calls or timers. Cancellation
before inputs complete and after enqueue cannot throw from close or leave
scheduled work. Ordinary live tick/stale/error and fixture streams retain
90-second polling, 20 attempts and the existing idle frame, including with
forged rehearsal headers/query values. Removing the explicit close is a
required negative proof: the EOF assertions fail. SQL and upstream boundaries
are synthetic in these lifecycle tests; no database fixture is used.

**Requirement reasons and remaining evidence:** server-side authorization
prevents ordinary traffic from selecting synthetic behavior; no second timer
prevents hidden SQL/upstream work from contaminating latency samples. The
cancellation guard prevents closing an already-cancelled controller. Local EOF
establishes only this route's lifecycle, so **completionBoundProven remains
false** and the proposed cost envelope remains blocked. Hosted qualification
still needs correlated deployment invocation/usage evidence: normal EOF ends
the invocation without a second tick or later SQL/upstream work, and a failed
or disconnected in-flight wave ends within the reviewed 800-second tail bound.
The owner must also confirm the deployed duration/resource settings and billed
duration/CPU/memory quantities fit the fixed cost contract. A local route test
cannot establish Vercel billing cessation. These are evidence requirements for
later approval, not authorization for hosted work. Part 2, D3b and D4 have not
started.
