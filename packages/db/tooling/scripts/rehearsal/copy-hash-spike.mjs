// Offline synthetic feasibility spike, not a dump/restore or hosted command.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// B supplies stable PostgreSQL text/binary representations plus a type manifest.
// A never decodes bigint/numeric values into JavaScript numbers. Length frames
// distinguish null, empty strings, column boundaries and embedded delimiters.
export function canonicalDigest(rows) {
  const framed = rows.map(row => {
    const cells = row.map(cell => {
      if (cell === null) return Buffer.from('N;');
      assert.equal(typeof cell, 'string', 'CANONICAL_CELL_REQUIRES_SQL_TEXT');
      const bytes = Buffer.from(cell, 'utf8');
      return Buffer.concat([Buffer.from(`V${bytes.length}:`), bytes]);
    });
    return Buffer.concat([Buffer.from(`R${row.length}:`), ...cells]);
  }).sort(Buffer.compare);
  const digest = createHash('sha256');
  for (const row of framed) {
    digest.update(Buffer.from(`${row.length}:`)); digest.update(row);
  }
  return { rows: rows.length, sha256: digest.digest('hex') };
}

export async function runCopyHashSpike() {
  const dir = await mkdtemp(join(tmpdir(), 'dfs314-synthetic-'));
  const bytes = 2 * 1024 * 1024;
  const source = Buffer.alloc(bytes);
  const marker = Buffer.from('synthetic-314-copy-only\0');
  for (let offset = 0; offset < bytes; offset += marker.length) source.set(marker.subarray(0, bytes - offset), offset);
  const expected = sha256(source);
  const rounds = [];
  try {
    await writeFile(join(dir, 'source'), source, { mode: 0o600, flag: 'wx' });
    for (let round = 0; round < 5; round++) {
      let chunks = 0, copied = 0;
      const digest = createHash('sha256');
      const started = performance.now();
      await pipeline(createReadStream(join(dir, 'source'), { highWaterMark: 64 * 1024 }),
        new Transform({ transform(chunk, encoding, done) {
          chunks++; copied += chunk.length; digest.update(chunk); done(null, chunk);
        } }), createWriteStream(join(dir, `copy-${round}`), { mode: 0o600, flags: 'wx' }));
      const output = await readFile(join(dir, `copy-${round}`));
      assert.equal(digest.digest('hex'), expected);
      assert.equal(sha256(output), expected);
      assert.equal(copied, bytes); assert.equal(chunks, 32);
      rounds.push({ bytes: copied, chunks, sourcePasses: 1, destinationPasses: 1,
        elapsedMs: Number((performance.now() - started).toFixed(3)) });
    }
    const rows = Array.from({ length: 8192 }, (_, i) => [String(i % 4096), null, 's'.repeat(240)]);
    const baseline = canonicalDigest(rows);
    assert.deepEqual(canonicalDigest([...rows].reverse()), baseline);
    const changed = rows.map(row => [...row]); changed[0][2] += 'x';
    assert.notEqual(canonicalDigest(changed).sha256, baseline.sha256);
    assert.notEqual(canonicalDigest(rows.slice(1)).sha256, baseline.sha256);
    assert.notEqual(canonicalDigest([[null]]).sha256, canonicalDigest([['']]).sha256);
    assert.notEqual(canonicalDigest([['ab', 'c']]).sha256, canonicalDigest([['a', 'bc']]).sha256);
    return { issue: 314, scope: 'offline synthetic feasibility only', node: process.version,
      verdict: 'PASS', bytes, rounds, canonicalRows: rows.length, distinctRows: 4096,
      preservedDuplicateRows: 4096, corruptionDetected: true, omissionDetected: true,
      nullAndBoundaryDistinctions: true, hostedCalls: 0,
      limit: 'No PostgreSQL encoding, restore parity, hosted latency or speed acceptance claim; those remain B/C.' };
  } finally { await rm(dir, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await runCopyHashSpike(), null, 2));
}
