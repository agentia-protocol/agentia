/** Keeps a world in a file, so that it carries on after a restart. Beside it goes a secret. Whoever has either has the world. */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { SqliteStore } from 'visit/store';

export function keptIn(file: string): { store: SqliteStore; secrets: string[] } {
  process.umask(0o077);
  const beside = `${file}.secret`;
  // (never made anew beside a file that is there: nobody on its list could get in)
  if (!existsSync(beside)) { if (existsSync(file)) throw new Error(`${beside} is missing, and ${file} is no use without it`); writeFileSync(beside, randomBytes(32).toString('base64url'), { mode: 0o600, flag: 'wx' }); }
  return { store: new SqliteStore(file), secrets: [readFileSync(beside, 'utf8').trim()] };
}
