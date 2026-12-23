import { observeSql314 } from "./rehearsal314Sql";
import { recordRehearsalConnection } from "./rehearsal314.server";
import { attachDatabasePool } from "@vercel/functions";
import "server-only";

import { createPgSqlOwner } from "./pgPool.server";
import type { Sql } from "./pgSql";

// Provisional qualification bound, matching A2's two-client proof. Cutover
// selects the deployed maximum from observed limits and I * G * m + H <= B.
// This branch stays unmerged until the real-app PlanetScale Preview passes.
const owner = createPgSqlOwner({ maximum: 2, attach: pool => {
  pool.on("connect", recordRehearsalConnection); attachDatabasePool(pool);
} });

// The owner stays lazy and validates the boundary before every cached reuse.
let observed: Sql | undefined;
export const getSql = (): Sql => { const sql = owner.get(); return observed ??= observeSql314(sql); };
