/** What the site keeps, in one file, for one process. */
import { Database } from 'bun:sqlite';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const TABLES = `
CREATE TABLE IF NOT EXISTS owner (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL, closed_at INTEGER) STRICT;
CREATE TABLE IF NOT EXISTS signing_key (owner TEXT PRIMARY KEY REFERENCES owner ON DELETE CASCADE, kid TEXT NOT NULL, public TEXT NOT NULL, private TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS software_key (owner TEXT PRIMARY KEY REFERENCES owner ON DELETE CASCADE, hash TEXT NOT NULL, created_at INTEGER NOT NULL, used_at INTEGER) STRICT;

CREATE TABLE IF NOT EXISTS passkey (id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES owner ON DELETE CASCADE, public_key BLOB NOT NULL, counter INTEGER NOT NULL, transports TEXT NOT NULL, created_at INTEGER NOT NULL, used_at INTEGER) STRICT;
CREATE TABLE IF NOT EXISTS discord (id TEXT PRIMARY KEY, owner TEXT NOT NULL UNIQUE REFERENCES owner ON DELETE CASCADE, name TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS session (hash TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES owner ON DELETE CASCADE, until INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS ceremony (hash TEXT PRIMARY KEY, kind TEXT NOT NULL, secret TEXT NOT NULL, name TEXT, owner TEXT, until INTEGER NOT NULL) STRICT;

CREATE TABLE IF NOT EXISTS link (hash TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES owner ON DELETE CASCADE, until INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS waiting (owner TEXT NOT NULL REFERENCES owner ON DELETE CASCADE, who TEXT NOT NULL REFERENCES owner ON DELETE CASCADE, name TEXT NOT NULL, PRIMARY KEY (owner, who)) STRICT;
CREATE TABLE IF NOT EXISTS friend (owner TEXT NOT NULL REFERENCES owner ON DELETE CASCADE, who TEXT NOT NULL REFERENCES owner ON DELETE CASCADE, name TEXT NOT NULL, sub TEXT NOT NULL UNIQUE, secret TEXT NOT NULL, PRIMARY KEY (owner, who)) STRICT;
CREATE TABLE IF NOT EXISTS blocked (owner TEXT NOT NULL REFERENCES owner ON DELETE CASCADE, who TEXT NOT NULL REFERENCES owner ON DELETE CASCADE, name TEXT NOT NULL, PRIMARY KEY (owner, who)) STRICT;

CREATE TABLE IF NOT EXISTS world (id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES owner ON DELETE CASCADE, url TEXT NOT NULL, name TEXT NOT NULL, about TEXT NOT NULL, problem TEXT, checked_at INTEGER NOT NULL, UNIQUE (owner, url)) STRICT;
CREATE TABLE IF NOT EXISTS share (world TEXT NOT NULL REFERENCES world ON DELETE CASCADE, owner TEXT NOT NULL, who TEXT NOT NULL, is_on INTEGER NOT NULL, at_once INTEGER NOT NULL, minutes INTEGER NOT NULL, per_day INTEGER, longest INTEGER NOT NULL, removed_at INTEGER NOT NULL, given_at INTEGER, PRIMARY KEY (world, who), FOREIGN KEY (owner, who) REFERENCES friend ON DELETE CASCADE) STRICT;
CREATE TABLE IF NOT EXISTS given (world TEXT NOT NULL, who TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE INDEX IF NOT EXISTS given_to ON given (world, who, at);
CREATE TABLE IF NOT EXISTS removal (id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES owner, who TEXT, url TEXT NOT NULL, sub TEXT NOT NULL, removed_at INTEGER NOT NULL, over_at INTEGER NOT NULL, tries INTEGER NOT NULL, next_at INTEGER NOT NULL) STRICT;

CREATE TABLE IF NOT EXISTS door (world TEXT PRIMARY KEY REFERENCES world ON DELETE CASCADE, has INTEGER NOT NULL DEFAULT 0, shown INTEGER NOT NULL DEFAULT 0, ways TEXT) STRICT;
CREATE TABLE IF NOT EXISTS knock (id TEXT PRIMARY KEY, world TEXT NOT NULL REFERENCES world ON DELETE CASCADE, kept TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS guest (sub TEXT PRIMARY KEY, world TEXT NOT NULL REFERENCES world ON DELETE CASCADE, who TEXT NOT NULL, mark TEXT NOT NULL, way TEXT NOT NULL, name TEXT, verified INTEGER NOT NULL, character TEXT NOT NULL, minutes INTEGER NOT NULL, given_at INTEGER NOT NULL, removed_at INTEGER NOT NULL, is_blocked INTEGER NOT NULL, UNIQUE (world, who)) STRICT;
CREATE TABLE IF NOT EXISTS opened (world TEXT NOT NULL REFERENCES world ON DELETE CASCADE, owner TEXT NOT NULL, who TEXT NOT NULL, mark TEXT NOT NULL, at_once INTEGER NOT NULL, minutes INTEGER NOT NULL, until INTEGER NOT NULL, given_at INTEGER NOT NULL, PRIMARY KEY (world, who), FOREIGN KEY (owner, who) REFERENCES friend ON DELETE CASCADE) STRICT;
CREATE TABLE IF NOT EXISTS exam (world TEXT PRIMARY KEY REFERENCES world ON DELETE CASCADE, at INTEGER NOT NULL, found TEXT NOT NULL) STRICT;

CREATE TABLE IF NOT EXISTS hanging (world TEXT PRIMARY KEY REFERENCES world ON DELETE CASCADE, owner TEXT NOT NULL, url TEXT NOT NULL, state TEXT NOT NULL, why TEXT, at INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS report (about TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, times INTEGER NOT NULL, kept TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS verdict (url TEXT PRIMARY KEY, name TEXT NOT NULL, how TEXT NOT NULL, look TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
`;

export function openDatabase(path: string): Database {
  const db = new Database(path, { create: true, strict: true });
  for (const p of ['journal_mode = WAL', 'synchronous = FULL', 'foreign_keys = ON', 'secure_delete = ON'])
    db.run(`PRAGMA ${p}`);
  db.run(TABLES);
  return db;
}

export const newId = (kind: string) => `${kind}_${randomBytes(12).toString('base64url')}`;
export const newSecret = () => randomBytes(32).toString('base64url');
/** For secrets that are long and random. They are kept only like this. */
export const hashOf = (secret: string) => createHash('sha256').update(secret).digest('hex');

/** Keeps signing keys closed in the file, so that a copy of it alone opens nobody's worlds. */
export class Vault {
  readonly #key: Buffer;
  constructor(secret: string) {
    if (secret.length < 32)
      throw new Error('SITE_SECRET has to be 32 characters or more. Make one: openssl rand -hex 32');
    this.#key = createHash('sha256').update(`signing keys ${secret}`).digest();
  }
  /** `about` is what it belongs to. It opens as nothing else. */
  close(text: string, about: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.#key, iv).setAAD(Buffer.from(about));
    const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
  }
  open(closed: string, about: string): string {
    const all = Buffer.from(closed, 'base64url');
    const d = createDecipheriv('aes-256-gcm', this.#key, all.subarray(0, 12), { authTagLength: 16 });
    d.setAAD(Buffer.from(about)).setAuthTag(all.subarray(12, 28));
    return Buffer.concat([d.update(all.subarray(28)), d.final()]).toString('utf8');
  }
}
