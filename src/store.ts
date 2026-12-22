/** Where a host keeps things, so that a restart doesn't lose them. */
import { Database } from 'bun:sqlite';

export interface Item { kind: string; id: string; value: unknown }
export interface Store {
  load(): Item[];
  /** All of it or none of it, and on disk before this returns (RELY-5). */
  commit(put: Item[], remove: Pick<Item, 'kind' | 'id'>[]): void;
  close(): void;
}

/** One file, and one process at a time. */
export class SqliteStore implements Store {
  readonly #db: Database;
  constructor(path: string) {
    this.#db = new Database(path, { create: true, strict: true });
    // secure_delete: what is erased is overwritten, not only forgotten
    for (const p of ['locking_mode = EXCLUSIVE', 'journal_mode = WAL', 'synchronous = FULL', 'secure_delete = ON']) this.#db.run(`PRAGMA ${p}`);
    this.#db.run('CREATE TABLE IF NOT EXISTS item (kind TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (kind, id)) WITHOUT ROWID');
  }
  load() { return (this.#db.query('SELECT kind, id, value FROM item ORDER BY kind, id').all() as { kind: string; id: string; value: string }[]).map((r) => ({ ...r, value: JSON.parse(r.value) })); }
  commit(put: Item[], remove: Pick<Item, 'kind' | 'id'>[]) {
    const add = this.#db.query('INSERT INTO item (kind, id, value) VALUES (?, ?, ?) ON CONFLICT (kind, id) DO UPDATE SET value = excluded.value'); const drop = this.#db.query('DELETE FROM item WHERE kind = ? AND id = ?');
    this.#db.transaction(() => { for (const i of remove) drop.run(i.kind, i.id); for (const i of put) add.run(i.kind, i.id, JSON.stringify(i.value)); }).immediate();
    // the log still has the old words until it is folded in
    if (remove.length) this.#db.run('PRAGMA wal_checkpoint(TRUNCATE)');
  }
  close() { this.#db.close(); }
}
