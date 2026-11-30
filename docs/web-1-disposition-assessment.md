# WEB-1 project intake: overview and app disposition

2026-11-30. Repo basis: `main` at `ad2b2cc` (merge of #312).

This is an assessment only. It does not change code, the database, authentication
or git history. Use it before you accept further web issues.

## 1. Roadmap artifact access

**The Claude Code roadmap artifact was not accessible in this workspace, so the
roadmap could not be reviewed.**

What was checked:

- `README.md` says: "See `CLAUDE.md` for the full project brief and roadmap."
  `.gitignore` excludes `CLAUDE.md` under `# Claude`. No `CLAUDE.md` exists in
  this worktree or in the main local checkout.
- No local `.claude/` directory exists, and the Claude Code project memory for this
  repo is empty.
- No Claude Docs artifact link or id was provided. Claude Docs can only open a doc
  from its link, so it was not opened.

Advice from this check:

- This assessment does not name MVP phases, phase order, phase completion or a
  phase-based percentage, because no available source defines them.
- The requester's figure of **about 34–40% complete is unverified**. Neither the
  repo nor an accessible artifact confirms it. Record it as the requester's
  estimate.
- Remaining phase detail is left for a later turn, after someone provides
  `CLAUDE.md` or a link to the artifact.

## 2. Findings: current disposition

Stated MVP (from the requester): DFS EV and Player Prop Analysis on the web.
The README describes the app as a "DFS/prop-betting analytics demo — real-time UI
over a real EV pipeline (historical hit rate + real odds/weather vs. mocked
coverage data)."

The status labels below come from the repo only. "On `main`" means the code is
merged. It does not mean that an MVP phase is complete.

### On `main` (repo evidence)

| Area | Evidence |
| --- | --- |
| Next.js web app with a single analysis page | `apps/web/src/app/page.tsx`, using slate browser, player props card, analysis, hit-rate, market-consensus, observed-movement and freshness components in `apps/web/src/components/` |
| Slate and prop APIs | `api/slate/route.ts`, `api/slate/[eventId]/props/route.ts` |
| Live odds stream (SSE) | `api/stream/route.ts`; #299 merged in `68dd11e` |
| User features: watchlist, goal, matchup config, account, user data | matching `api/*/route.ts` and `app/account/page.tsx` |
| Internal creator submission tool | `app/admin/creator-submissions/page.tsx`, `api/creator-submissions/route.ts` |
| Scheduled odds collection and player-stat sync | `api/cron/collect-odds`, `api/cron/sync-player-stats` |
| Health endpoints | `api/health/database`, `odds-collector`, `odds-subjects` |
| Paid-provider boundary and rate limits | #222 (`f31a250`) and #223 (`0b15f80`) merged |
| Rollout preparation (log-only/enforce modes) | #224 merged (`d949fbb`) |
| pg driver adapter behind `getSql()` | #309 merged (`ad2b2cc`); `docs/pg-driver-adapter.md` |

### In progress or not yet proven (repo evidence)

- **Database cutover.** `apps/web/src/lib/db.ts` says the pool limit is
  "provisional" and that hosted latency is proved "during the real-app PlanetScale
  Preview cutover rehearsal". `docs/pg-driver-adapter.md` and
  `docs/224-roadmap.md` say the same. So the cutover is not complete.
- **Authentication in a hosted environment.** Firebase ID-token code is present
  (`apps/web/src/lib/apiAuth.ts`, `components/AuthStatus.tsx`).
  `docs/299-roadmap.md` says that "Mock auth cannot prove real Firebase
  certificate-fetch/verification" and that "Hosted/full-path proof remains a
  separate activation qualification." The requester states that there is no
  valid authentication in place. Treat authentication as not working.
- **Retention.** `docs/224-roadmap.md` names retention as blocking issue #311.
- **Coverage data is mocked.** `apps/web/src/lib/mockCoverage.ts` labels it
  "sample data" in the UI.

### Not yet started

The repo cannot show which MVP work has not started, and the roadmap was not
available. This list is left open for a later turn.

## 3. Constraints later web issues must respect

These are facts. A later web issue that ignores them should not be accepted.

| Constraint | Source |
| --- | --- |
| Next.js (16.4.6, with breaking changes; see `AGENTS.md`), TypeScript, Node (24.x per `package.json` `engines`) | repo |
| Python 3.14 | requester. The repo has no Python runtime contract; the only `.py` files are two evidence scripts under `docs/evidence/feature-store-138/`. |
| Neon (via Vercel) is the current database, and a **migration to PlanetScale is in progress** | requester; repo confirms that the cutover rehearsal is still pending (section 2) |
| **No valid authentication** is in place | requester; consistent with the "mock auth" and pending hosted-proof notes in `docs/299-roadmap.md` |
| **No rebase** on the repo | requester; repo history integrates `main` with merge commits, and Dependabot sets `rebase-strategy: disabled` |
| Design basis, spike-before-approval and measurable targets for any read/write path, job or query | `AGENTS.md` |

## 4. Scope suggestions

These are recommendations only. They are not findings, and they have not been
applied to any issue. Each one names the kind of acceptance criteria it would
change on later issues.

| # | Suggestion | Changes acceptance criteria for |
| --- | --- | --- |
| S1 | A web issue whose behavior needs a signed-in user (watchlist, goal, account, user data, admin tool, paid-leader identity) should be accepted only on mock/emulator auth evidence, with an explicit note that hosted auth is unproven. Or hold it until valid auth exists. | auth-dependent work |
| S2 | Do not accept "works for real users" or "per-user data is protected" as met while auth is not valid. | auth-dependent work |
| S3 | A web issue that touches a database read/write path should state which database its targets are measured on (Neon today or the PlanetScale Preview). It should not claim hosted latency until the cutover rehearsal has passed. | migration-dependent work |
| S4 | Avoid new schema or connection-handling work on the web side that assumes either provider until the cutover settles. Or make that dependency an explicit gate in the issue. | migration-dependent work |
| S5 | Do not write acceptance criteria that cite an MVP phase, a phase order or a completion percentage until the roadmap artifact has been reviewed. The 34–40% figure stays the requester's estimate. | phase-gated work |
| S6 | Issues that replace mocked coverage data with real data should wait for the roadmap to place that work. | phase-gated work |
| S7 | Acceptance criteria must not require a rebase or history rewrite. Branches integrate `main` by merging. | all later web issues |

## 5. Proposed issues

Proposed issues are in `docs/discover/issues.md`. That folder is gitignored
("local discovery notes"), so the file is not tracked. They wait for owner review
and have not been filed as tracked issues.

## 6. Left for a later turn

- Review the roadmap artifact (`CLAUDE.md` or a Claude Docs link) once it is
  provided. Then fill in the phases and the not-yet-started work, and recheck the
  34–40% estimate.
