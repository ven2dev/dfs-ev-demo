// Checkpoint A: offline contracts only. Importing performs no I/O.
export const BRANCHES = Object.freeze({
  tooling: 'feature/dfsEV-314-rehearsal-tooling',
  rehearsal: 'rehearsal/dfsEV-314-preview-only',
  rehearsalMergeAllowed: false,
  rehearsalPushAllowedInA: false,
});

export const TARGET_VERSION_SQL = "SELECT current_setting('server_version_num')::integer AS server_version_num, current_setting('server_version') AS server_version";

// This consumes SQL metadata for one verified target. Call before restore/seed
// on BOTH targets; the owner command handles STOP -> ledger-owned cleanup.
export function targetVersion(metadata) {
  const number = metadata?.server_version_num;
  const version = metadata?.server_version;
  if (!Number.isInteger(number) || number < 180000 || number > 189999
    || typeof version !== 'string' || !/^18\.[0-9]+(?: \([^\r\n]*\))?$/.test(version)) {
    return { verdict: 'STOP', code: 'TARGET_MAJOR_VERSION', cleanupRequired: true };
  }
  return {
    verdict: 'PASS',
    private: { serverVersionNum: number, serverVersion: version },
    public: { serverVersion: '18.x' },
  };
}

// Definitions, not a hosted runner. B-D implement and test each transition.
export const STAGES = Object.freeze([
  'source', 'provision', 'copy', 'preview', 'stage2', 'cleanup',
]);

export function publicReceipt(receipt) {
  // Copy only explicit scalar categories; never spread private provider/SQL data.
  const result = { issue: 314 };
  if (!STAGES.includes(receipt?.stage)) throw new Error('RECEIPT_STAGE');
  result.stage = receipt.stage;
  if (!['PASS', 'STOP', 'BLOCKED'].includes(receipt.verdict)) throw new Error('RECEIPT_VERDICT');
  result.verdict = receipt.verdict;
  if (!['COMPLETE', 'TARGET_MAJOR_VERSION', 'PREFLIGHT', 'UNVERIFIED', 'FAILED'].includes(receipt.code)) {
    throw new Error('RECEIPT_CODE');
  }
  result.code = receipt.code;
  if (receipt.serverVersion === '18.x') result.serverVersion = '18.x';
  if (typeof receipt.cleanupVerified === 'boolean') result.cleanupVerified = receipt.cleanupVerified;
  // Count/timing fields are reserved for named numeric schemas in B-D. Arbitrary
  // nested maps could smuggle identifiers or messages into a public receipt.
  return result;
}
