import { describe, expect, it } from 'vitest';
import { publicReceipt, targetVersion } from '../../scripts/rehearsal/contracts.mjs';
import { canonicalDigest, runCopyHashSpike } from '../../scripts/rehearsal/copy-hash-spike.mjs';

describe('314 offline contracts', () => {
  it('accepts both major-18 boundaries and other patches, keeping exact versions private', () => {
    for (const [number, version] of [[180000, '18.0'], [180007, '18.7'], [180008, '18.8'], [189999, '18.9999']] as const) {
      const result = targetVersion({ server_version_num: number, server_version: version });
      expect(result.verdict).toBe('PASS');
      expect(result.private).toEqual({ serverVersionNum: number, serverVersion: version });
      expect(result.public).toEqual({ serverVersion: '18.x' });
    }
  });
  it('refuses non-18, malformed and missing SQL metadata, requiring cleanup', () => {
    for (const number of [179999, 190000, '180007', 180007.5, NaN, undefined]) {
      expect(targetVersion({ server_version_num: number, server_version: '18.7' }))
        .toEqual({ verdict: 'STOP', code: 'TARGET_MAJOR_VERSION', cleanupRequired: true });
    }
    expect(targetVersion({ server_version_num: 180007, server_version: '17.7' }).verdict).toBe('STOP');
  });
  it('public receipts cannot echo private versions, identities, messages or cause', () => {
    const receipt = publicReceipt({ stage: 'copy', verdict: 'STOP', code: 'TARGET_MAJOR_VERSION',
      serverVersion: '18.7', identity: 'synthetic-private-314', message: 'synthetic-private-314',
      cause: { credential: 'synthetic-private-314' }, counts: { 'synthetic-private-314': 1 } });
    expect(receipt).toEqual({ issue: 314, stage: 'copy', verdict: 'STOP', code: 'TARGET_MAJOR_VERSION' });
    expect(JSON.stringify(receipt)).not.toContain('synthetic-private-314');
    expect(() => publicReceipt({ stage: 'copy', verdict: 'STOP', code: 'synthetic-private-314' })).toThrow('RECEIPT_CODE');
  });
  it('preserves exact SQL text, duplicates, nulls and delimiter boundaries', () => {
    const samples = [['9007199254740993'], ['1.0000000000000000001'], ['\\x00ff'],
      ['2026-01-01 00:00:00+00'], ['{NULL,""}'], ['{"a": 1}'], [null], [''], ['a\n:b;']];
    expect(canonicalDigest(samples)).toEqual(canonicalDigest([...samples].reverse()));
    expect(canonicalDigest([samples[0], samples[0]]).rows).toBe(2);
    expect(canonicalDigest([samples[0]])).not.toEqual(canonicalDigest([samples[0], samples[0]]));
    expect(() => canonicalDigest([[9007199254740992]])).toThrow('CANONICAL_CELL_REQUIRES_SQL_TEXT');
  });
  it('copies and hashes 2 MiB with fixed work budgets and zero network access', async () => {
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = () => { calls++; throw new Error('SYNTHETIC_NETWORK_REFUSAL'); };
    try {
      const result = await runCopyHashSpike();
      expect(result.verdict).toBe('PASS'); expect(calls).toBe(0);
      expect(result.rounds).toHaveLength(5);
      expect(result.rounds.every(round => round.bytes === 2097152 && round.chunks === 32
        && round.sourcePasses === 1 && round.destinationPasses === 1)).toBe(true);
    } finally { globalThis.fetch = original; }
  });
});
