// Native COPY/DDL and mapped security share psql's one transaction. Importing
// performs no I/O. All scripts remain in the private stage directory.
import path from 'node:path';
import fs from 'node:fs';
import { privateWrite, Refusal } from './private-command.mjs';
import { securityScript } from './reconcile.mjs';

export async function restoreAtomic(ctx, archive, mapped, directory) {
  const native = path.join(directory, 'native-restore.sql');
  const security = path.join(directory, 'mapped-security.sql');
  await ctx.run('pg_restore', ['--no-owner','--no-acl','--file='+native,archive]);
  fs.chmodSync(native, 0o600);
  privateWrite(security, securityScript(mapped));
  try {
    await ctx.run('psql', ['-X','-q','--no-password','--dbname=service=rehearsal',
      '--set=ON_ERROR_STOP=1','--single-transaction','--file='+native,'--file='+security]);
  } catch {
    // A missing COMMIT acknowledgement cannot distinguish rollback from commit.
    // Never retry or claim success, even when a subsequent read looks complete.
    throw new Refusal('RESTORE_OUTCOME_UNKNOWN');
  }
  return {securitySubmissions:2};
}
