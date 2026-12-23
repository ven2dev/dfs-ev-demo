// Owner-observed provider limits, never inferred from request traffic.
export interface Capacity314Input {
  maxClientConn?: number;
  maxConnections?: number;
  aggregateServerConnections?: number;
  backendReserve?: number;
  ownerConfirmed: boolean;
}
export const PLANNING_314 = Object.freeze({ instances: 20, generations: 2, poolsPerInstance: 2, pool: 2, clientReserve: 10, fraction: 0.7 });
export function capacity314(input: Capacity314Input) {
  const plannedClients = PLANNING_314.instances * PLANNING_314.generations *
    PLANNING_314.poolsPerInstance * PLANNING_314.pool + PLANNING_314.clientReserve;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { verdict: "BLOCKED" as const, code: "CAPACITY_FACTS_MISSING", plannedClients, poolMaximum: 2 };
  }
  const facts = [input.maxClientConn, input.maxConnections, input.aggregateServerConnections, input.backendReserve];
  if (input.ownerConfirmed !== true || Object.keys(input).some(k => !["maxClientConn", "maxConnections", "aggregateServerConnections", "backendReserve", "ownerConfirmed"].includes(k)) ||
      facts.some(n => !Number.isSafeInteger(n) || n! < 0) ||
      !input.maxClientConn || !input.maxConnections || !input.aggregateServerConnections) {
    return { verdict: "BLOCKED" as const, code: "CAPACITY_FACTS_MISSING", plannedClients, poolMaximum: 2 };
  }
  const frontend = plannedClients <= input.maxClientConn * PLANNING_314.fraction;
  const backend = input.aggregateServerConnections! + input.backendReserve! <= input.maxConnections;
  return { verdict: frontend && backend ? "PASS" as const : "STOP" as const,
    code: frontend && backend ? "CAPACITY_READY" : "CAPACITY_EXCEEDED", plannedClients, poolMaximum: 2,
    clientHeadroomPass: frontend, backendHeadroomPass: backend,
    planningAssumptions: { instances: PLANNING_314.instances, generations: PLANNING_314.generations,
      poolsPerInstance: PLANNING_314.poolsPerInstance }, platformInstanceGuarantee: false };
}
