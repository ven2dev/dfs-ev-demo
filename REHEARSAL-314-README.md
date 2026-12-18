# NEVER MERGE — #314 Preview-only PlanetScale rehearsal

This local checkpoint-A branch is never merged and is not pushed in A.
The mergeable tooling branch remains driver-free. #315 independently re-lands
the driver by reverting 304e1d6 at cutover; it does not merge this branch.

Before any later publication, review the tooling and driver pins, preserve
cross-spawn 7.1.2 and websocket-driver 0.8.3, pass the critical production audit,
and create both application-role Preview bindings scoped to this exact branch.
The unpooled binding is direct, unread by app code, and cannot use maintenance
credentials. These gates prevent pg-on-Neon serving and privilege leakage.
Every push needs fresh owner consent. An optional PR stays draft, auto-merge off,
with title `draft(db): NEVER MERGE — Preview-only PlanetScale rehearsal (#314)`.
The current local route spike is not hosted Preview or latency qualification.
