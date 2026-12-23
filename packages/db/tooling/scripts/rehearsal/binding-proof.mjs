// C's binding proof; D supplies the supported provider transport/lifecycle.
// There is deliberately no decryption or account call merely on import.
import { createHmac } from 'node:crypto';
import { BRANCHES } from './contracts.mjs';
import { check, exactKeys, text } from './private-command.mjs';
const keys = ['DATABASE_URL', 'DATABASE_URL_UNPOOLED'];
const fingerprint = (key, name, value) => createHmac('sha256', Buffer.from(key, 'hex')).update(name + '\0' + value).digest('hex');
const timestamp = value => {
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  check(Number.isSafeInteger(parsed) && parsed > 0, 'BINDING_METADATA');
  return parsed;
};
const metadata = record => {
  // API legacy "sensitive" is Secret under the Config/Secret model. Reject
  // encrypted/config/plain rather than treating encryption as Secret proof.
  check(record && record.type === 'sensitive' && (!record.visibility || record.visibility === 'secret') &&
    record.gitBranch === BRANCHES.rehearsal && Array.isArray(record.target) &&
    record.target.length === 1 && record.target[0] === 'preview' &&
    typeof record.id === 'string' && record.id && timestamp(record.updatedAt) >= timestamp(record.createdAt), 'BINDING_METADATA');
  return { key: record.key, type: 'sensitive', gitBranch: record.gitBranch, target: ['preview'],
    id: record.id, createdAt: timestamp(record.createdAt), updatedAt: timestamp(record.updatedAt) };
};
export function bindingInput(input) {
  exactKeys(input, ['applicationRole', 'loginRole', 'database', 'pooled', 'direct', 'password', 'fingerprintKeyHex']);
  for (const key of ['applicationRole', 'loginRole', 'database', 'password']) text(input[key]);
  check(/^[a-z_][a-z0-9_]{0,62}$/.test(input.applicationRole) &&
    input.loginRole.split('.')[0] === input.applicationRole && /^[0-9a-f]{64}$/.test(input.fingerprintKeyHex), 'BINDING_APP_ROLE');
  const values = {};
  for (const [index, endpoint] of [input.pooled, input.direct].entries()) {
    exactKeys(endpoint, ['host', 'port']);
    check(typeof endpoint.host === 'string' && /^[a-z0-9.-]+\.horizon\.psdb\.cloud$/.test(endpoint.host) &&
      !endpoint.host.includes('..') && [5432, 6432].includes(endpoint.port), 'BINDING_ENDPOINT');
    const url = new URL('postgresql://placeholder');
    url.hostname = endpoint.host; url.port = String(endpoint.port);
    url.username = input.loginRole; url.password = input.password;
    url.pathname = '/' + encodeURIComponent(input.database); url.search = 'sslmode=require';
    values[keys[index]] = url.href;
  }
  check(input.pooled.host !== input.direct.host || input.pooled.port !== input.direct.port, 'BINDING_ENDPOINT');
  return values;
}
export function verifyBindingMetadata(proof, records) {
  check(Array.isArray(proof) && proof.length === 2 && Array.isArray(records), 'BINDING_PROVENANCE');
  for (const key of keys) {
    const expected = proof.find(p => p.key === key);
    const matches = records.filter(r => r.key === key && r.gitBranch === BRANCHES.rehearsal);
    check(expected && /^[0-9a-f]{64}$/.test(expected.fingerprint) && matches.length === 1, 'BINDING_PROVENANCE');
    check(JSON.stringify(metadata(matches[0])) === JSON.stringify(metadata(expected)), 'BINDING_CHANGED');
  }
  return { verdict: 'PASS', bindings: 2, decryptedReads: 0 };
}
export async function writeBindingProof(input, provider, journal) {
  const values = bindingInput(input), proof = [];
  // Refuse overwrite, including an ambiguous previous create. All-branch values
  // are neither modified nor taken as evidence of exact-branch delivery.
  const prior = await provider.list();
  check(!prior.some(r => keys.includes(r.key) && r.gitBranch === BRANCHES.rehearsal), 'BINDING_ALREADY_EXISTS');
  for (const key of keys) {
    await journal({ state: 'WRITE_INTENT', key }); // fsync before possible write
    const created = await provider.create({ key, value: values[key], type: 'sensitive',
      target: ['preview'], gitBranch: BRANCHES.rehearsal });
    check(created?.key === key, 'BINDING_WRITE');
    const entry = { ...metadata(created), fingerprint: fingerprint(input.fingerprintKeyHex, key, values[key]) };
    proof.push(entry); await journal({ state: 'WRITTEN', proof: [...proof] });
  }
  verifyBindingMetadata(proof, await provider.list());
  return proof;
}
