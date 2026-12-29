# #314 dashboard checklist — D2 candidate

Planning only. No provisioning, account access, spending, push or hosted command
is authorized. Follow the reviewed 30-stage plan; one stage can contain several
clicks. The final one-command execution sheet is D4 work. Every uncertainty stops
forward work for owner review, to avoid wrong-target writes or abandoned billing.

## Owner stages in order

1. Review roadmap (completed).
2. Approve tooling and never-merge rehearsal branch names (completed).
3. Clear a local DB lane and avoid active timing windows before local proofs.
4. Review checkpoint A (completed).
5. Review checkpoint B (completed).
6. Review checkpoint C (completed).
7. Review D1; separately authorize/review each remaining D increment.
8. Review exact candidate trees, checks and public-text hygiene before publication.
9. Confirm the existing owner-run Production recovery prerequisite remains valid;
   no new Production read is authorized here.
10. Initialize private templates outside Git/synced folders, 0700 directory/0600 files.
11. Fill inputs privately: role mapping, limits, prices, expiry and capacity facts.
12. Run the final offline full-flow validator (later D work), with zero network calls.
13. Approve exact hosted commands, window and cost; proposed $10 is not approval.
14. Run source export and local reference/fixed point; retain private outputs.
15. Review every distinct source owner, including extension/database/schema owners.
    Confirm relation owners differing from schema owners have CREATE there and
    that mapped target roles can be assumed; no implicit superuser escalation.
16. In PlanetScale dashboard create the isolated copy target. First confirm
    **Single node, PS-5, EBS, us-east-1, major18 and $5/month**; HA is $15.
    If not Single node/$5, delete before changing settings and confirm absence.
    Set storage limit **10 GB or lowest accepted**, record it (default4096GB
    autoscaling is not a bounded choice). A higher minimum requires cost review.
    Privately record identity/creation time; earliest creation starts expiry.
17. Inspect limits first, then set/re-read max_client_conn400, default_pool_size20,
    reserve_pool_size0, one process, transaction mode, max_db_connections20,
    max_connections50 and work_mem4MB. Preserve observed min_pool_size0,
    server_lifetime3600s and idle timeout600s in the receipt. Confirm provider
    reserve P and 20 pooled+2 direct+2 control+1 admin+P≤50. Run the separately
    approved inspect-target command before any write. It reads live identity,
    major18, max_connections50 and work_mem4MB; patch differences are recorded
    privately. Missing facts, mismatch or uncertain SQL means delete and stop.
18. Create the separate synthetic qualification target with exactly stage16's
    checks and storage limit. Wrong selection means delete it before settings,
    clean up the copy target too and stop.
19. Repeat stage17 independently for qualification. Dashboard save success alone
    does not prove live SQL values. Nothing is restored, seeded or deployed yet.
20. Run reviewed atomic copy/verify: native DDL/data/security in one transaction.
    A SQL error rolls back; uncertain COMMIT stops without retry; owner deletes.
21. Prepare qualification schema/fixture/sentinel with the reviewed command.
22. Write exactly two branch-scoped Preview Secret bindings from the application
    role only, using a private input excluding maintenance credentials. Record
    keyed fingerprints, IDs/timestamps; all-branch Preview remains unchanged.
23. Review actual capacity, cost and expiry receipts. 170 planned clients require
    minimum243; observed400 gives42.5% use. Unproven remote completion blocks cost.
24. Give fresh exact-SHA push consent, then create at most two protected iad1
    deployments, counting automatic deployment. Rehearsal is never merged.
25. Run unchanged #220 full-pool gate plus up to400 admitted clients/one refusal
    and recovery, outside samples. Record the actual pooler error; do not guess.
26. Run Stage2 N/U once: ≤6642 application requests and337 logical controls,
    control session900s and approved expiry. Stop drains the current wave; no retry.
27. Clean up only the journal's two deployments/two exact-branch bindings. Verify
    complete listings/unchanged IDs and absence. UNKNOWN retains metadata for
    manual reconciliation; do not repeat an ambiguous operation.
28. Manually delete the copy DB. Confirm pending/live resources and retained paid
    artifacts, not just accepted deletion or failed connectivity.
29. Manually delete qualification; confirm **both** names absent and no chargeable
    descendants/retention. Revoke temporary Vercel authority and credential copies.
30. Review sanitized receipt and #315 handoff. Retain private dump/receipts through
    #315, then owner deletes. Uncertain cleanup remains an incident, not success.

## Owner observations and remaining gates

The owner saved max_db_connections20/max_connections50/work_mem4MB on PS-5
Single node PG18.7/aarch64/EBS/us-east-1 while retaining $5/month. Live SQL values
and provider reserve were not proven by that test. These are rehearsal proposals
and #315 review items, not approved Production settings. #315 also requires
owner-reaching collector-health and connection-use alerts.

Fixed conditional envelope: 43,600 instance-seconds, two two-hour databases,
two ten-minute builds, included10GB storage/egress per DB, 8GB Vercel transfer,
$1 ancillary allowance: upward-rounded **$8.45 against proposed $10**. Effective
rates/allowances, taxes/contract differences, build tails, storage minimum,
spend headroom and post-delete billing artifacts need owner confirmation.
completionBoundProven remains false: D3a first needs rehearsal-only termination
after the first terminal frame, no second tick/SQL and unchanged ordinary traffic.
No agent account access is implied by this checklist.
