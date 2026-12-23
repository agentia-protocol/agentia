/**
 * Everybody's homes: who is friends with whom, what they share, and the passes that follow from it. It keeps the promises in
 * modules/home.md as examples/home does, and it remembers them: a removal that a world hasn't confirmed is still being tried
 * after a restart.
 */
import type { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { calculateJwkThumbprint, exportJWK, generateKeyPair, importJWK, SignJWT, type JWK } from 'jose';
import { homeAddress, PASS_SECONDS } from 'visit/home';
import { plain } from 'visit/host';
import { faults } from 'visit/schemas';
import type { World } from 'visit/types';
import type { Limits, MyWorld, Snapshot } from '../src/snapshot.ts';
import { hashOf, newId, newSecret, type Vault } from './db.ts';
import { Unreachable, type Reach } from 'visit/reach';

const DAY = 86_400_000;
const LINK_LASTS = 7 * DAY;
const MOST = { friends: 200, worlds: 50, links: 20 };
/** Passes and clocks: what is left after the longest visit. */
const MARGIN = (PASS_SECONDS + 60) * 1000;

/** Something the person can be told. */
export class Refused extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly more: object = {},
  ) {
    super(message);
  }
}

export function goodName(name: unknown, most: number): string {
  const n = typeof name === 'string' ? name.normalize('NFC').trim() : '';
  if (!n || n.length > most || !plain(n)) throw new Refused(`A name is up to ${most} ordinary characters on one line.`);
  return n;
}

interface ShareRow {
  world: string;
  owner: string;
  who: string;
  is_on: number;
  at_once: number;
  minutes: number;
  per_day: number | null;
  longest: number;
  removed_at: number;
  given_at: number | null;
}
/** A friend who got past a door. It gives what a share does, for as long as that way in is as it was. */
interface OpenedRow {
  world: string;
  owner: string;
  who: string;
  mark: string;
  at_once: number;
  minutes: number;
  until: number;
  given_at: number;
}
interface FriendRow {
  owner: string;
  who: string;
  name: string;
  sub: string;
  secret: string;
}
export interface WorldRow {
  id: string;
  owner: string;
  url: string;
  name: string;
  about: string;
  problem: string | null;
  checked_at: number;
}
interface RemovalRow {
  id: string;
  owner: string;
  who: string | null;
  url: string;
  sub: string;
  removed_at: number;
  over_at: number;
  tries: number;
}

export interface HomesOptions {
  db: Database;
  vault: Vault;
  /** Where the site is, as others reach it. */
  origin: string;
  reach: Reach;
  now?: () => number;
  /** Before a world is forgotten, so that whoever came by its door is shown out too. */
  onDrop?: (world: WorldRow) => void;
}

export class Homes {
  readonly #db: Database;
  readonly #o: Required<HomesOptions>;
  readonly #trying = new Set<string>();
  constructor(o: HomesOptions) {
    homeAddress(`${o.origin}/h/x`);
    this.#o = { now: Date.now, onDrop: () => {}, ...o };
    this.#db = o.db;
  }
  #all<T>(sql: string, ...values: (string | number | null)[]): T[] {
    return this.#db.query(sql).all(...values) as T[];
  }
  #one<T>(sql: string, ...values: (string | number | null)[]): T | undefined {
    return (this.#db.query(sql).get(...values) as T | null) ?? undefined;
  }
  #run(sql: string, ...values: (string | number | null)[]): number {
    return this.#db.query(sql).run(...values).changes;
  }
  /** All of it or none of it. */
  #together<T>(work: () => T): T {
    return this.#db.transaction(work).immediate();
  }

  // --- owners
  addressOf(owner: string): string {
    return `${this.#o.origin}/h/${owner}`;
  }
  async addOwner(name: string): Promise<string> {
    const id = newId('hom');
    const key = await this.#makeKey(id);
    this.#together(() => {
      this.#run('INSERT INTO owner (id, name, created_at) VALUES (?, ?, ?)', id, goodName(name, 80), this.#o.now());
      key();
    });
    return id;
  }
  async #makeKey(owner: string): Promise<() => void> {
    const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true });
    const jwk = await exportJWK(publicKey);
    const kid = await calculateJwkThumbprint(jwk);
    const seen = JSON.stringify({ ...jwk, kid, alg: 'ES256', use: 'sig' });
    const closed = this.#o.vault.close(JSON.stringify(await exportJWK(privateKey)), owner);
    return () =>
      this.#run(
        'INSERT INTO signing_key (owner, kid, public, private) VALUES (?, ?, ?, ?) ON CONFLICT (owner) DO UPDATE SET kid = excluded.kid, public = excluded.public, private = excluded.private',
        owner,
        kid,
        seen,
        closed,
      );
  }
  /** For when a key may have been seen. The old one is dead at a world as soon as it looks again (HOME-10). */
  async replaceKey(owner: string): Promise<void> {
    (await this.#makeKey(owner))();
  }
  keys(owner: string): { keys: JWK[] } | undefined {
    const k = this.#one<{ public: string }>('SELECT public FROM signing_key WHERE owner = ?', owner);
    return k && { keys: [JSON.parse(k.public) as JWK] };
  }
  #nameOf(owner: string): string | undefined {
    return this.#one<{ name: string }>('SELECT name FROM owner WHERE id = ? AND closed_at IS NULL', owner)?.name;
  }
  rename(owner: string, name: unknown): void {
    this.#run('UPDATE owner SET name = ? WHERE id = ?', goodName(name, 80), owner);
  }
  /**
   * Everything about somebody goes now, except what it takes to show others out of their worlds: an address, a key, and who has
   * to leave. That goes when it is done.
   */
  close(owner: string): void {
    this.#together(() => {
      for (const f of this.#all<FriendRow>('SELECT * FROM friend WHERE owner = ?', owner)) this.#part(owner, f.who);
      for (const w of this.#all<WorldRow>('SELECT * FROM world WHERE owner = ?', owner)) this.#o.onDrop(w);
      for (const t of ['software_key', 'passkey', 'discord', 'session', 'link', 'waiting', 'blocked', 'world'])
        this.#run(`DELETE FROM ${t} WHERE owner = ?`, owner);
      for (const t of ['waiting', 'blocked']) this.#run(`DELETE FROM ${t} WHERE who = ?`, owner);
      this.#run('DELETE FROM ceremony WHERE owner = ?', owner);
      this.#run('DELETE FROM given WHERE who = ?', owner);
      this.#run('UPDATE removal SET who = NULL WHERE who = ?', owner);
      this.#run("UPDATE owner SET name = '', closed_at = ? WHERE id = ?", this.#o.now(), owner);
    });
    this.#forgetClosed();
  }
  #forgetClosed() {
    this.#run('DELETE FROM owner WHERE closed_at IS NOT NULL AND id NOT IN (SELECT owner FROM removal)');
  }

  // --- the key for an owner's software
  /** In place of the one before. It is only ever shown this once. */
  newSoftwareKey(owner: string): string {
    const key = newSecret();
    this.#run(
      'INSERT INTO software_key (owner, hash, created_at) VALUES (?, ?, ?) ON CONFLICT (owner) DO UPDATE SET hash = excluded.hash, created_at = excluded.created_at, used_at = NULL',
      owner,
      hashOf(key),
      this.#o.now(),
    );
    return key;
  }
  dropSoftwareKey(owner: string): void {
    this.#run('DELETE FROM software_key WHERE owner = ?', owner);
  }
  isSoftware(owner: string, key: string): boolean {
    return (
      this.#run('UPDATE software_key SET used_at = ? WHERE owner = ? AND hash = ?', this.#o.now(), owner, hashOf(key)) >
      0
    );
  }

  // --- friends
  /** A link for one person, that works once, for a week. */
  addFriend(owner: string): string {
    const now = this.#o.now();
    this.#run('DELETE FROM link WHERE until <= ?', now);
    const { n } = this.#one<{ n: number }>('SELECT count(*) AS n FROM link WHERE owner = ?', owner)!;
    if (n >= MOST.links) throw new Refused('You have a lot of links out already. They run out after a week.', 429);
    const secret = newSecret();
    this.#run('INSERT INTO link (hash, owner, until) VALUES (?, ?, ?)', hashOf(secret), owner, now + LINK_LASTS);
    return secret;
  }
  dropLinks(owner: string): void {
    this.#run('DELETE FROM link WHERE owner = ?', owner);
  }
  #linkFrom(secret: string): { id: string; name: string } {
    const found = this.#one<{ id: string; name: string }>(
      'SELECT o.id, o.name FROM link l JOIN owner o ON o.id = l.owner WHERE l.hash = ? AND l.until > ? AND o.closed_at IS NULL',
      hashOf(secret),
      this.#o.now(),
    );
    if (!found) throw new Refused('That link was used, or has run out. Ask for a new one.', 404);
    return found;
  }
  /** Whose link it is. Whoever has it may know. */
  lookAtLink(secret: string): { name: string } {
    return { name: this.#linkFrom(secret).name };
  }
  /** Yes, from whoever was sent it. The one who sent it still has to say that it is them. */
  accept(owner: string, secret: string): void {
    this.#together(() => {
      const from = this.#linkFrom(secret);
      if (from.id === owner) throw new Refused('That is your own link. Send it to a friend.');
      const apart = this.#one(
        'SELECT 1 FROM blocked WHERE (owner = ?1 AND who = ?2) OR (owner = ?2 AND who = ?1)',
        owner,
        from.id,
      );
      // (being blocked looks the same as a link that is used up)
      if (apart) throw new Refused('That link was used, or has run out. Ask for a new one.', 404);
      if (this.#one('SELECT 1 FROM friend WHERE owner = ? AND who = ?', owner, from.id))
        throw new Refused('You are friends already.');
      this.#run('DELETE FROM link WHERE hash = ?', hashOf(secret));
      this.#run(
        'INSERT INTO waiting (owner, who, name) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET name = excluded.name',
        from.id,
        owner,
        this.#nameOf(owner)!,
      );
    });
  }
  confirm(owner: string, who: string): void {
    this.#together(() => {
      const w = this.#one<{ name: string }>('SELECT name FROM waiting WHERE owner = ? AND who = ?', owner, who);
      if (!w) throw new Refused('Nobody is waiting with that name any more.', 404);
      for (const id of [owner, who])
        if (this.#one<{ n: number }>('SELECT count(*) AS n FROM friend WHERE owner = ?', id)!.n >= MOST.friends)
          throw new Refused(`One of you has ${MOST.friends} friends already, and that is the most there can be.`);
      this.#run('DELETE FROM waiting WHERE (owner = ?1 AND who = ?2) OR (owner = ?2 AND who = ?1)', owner, who);
      // the ids are made up for the two of them, so that nobody else's world can compare (HOME-12)
      const know = (a: string, b: string, name: string) =>
        this.#run(
          'INSERT OR IGNORE INTO friend (owner, who, name, sub, secret) VALUES (?, ?, ?, ?, ?)',
          a,
          b,
          name,
          newId('own'),
          newSecret(),
        );
      // by the name that was looked at, and not one they may have changed to since
      know(owner, who, w.name);
      know(who, owner, this.#nameOf(owner)!);
    });
  }
  decline(owner: string, who: string): void {
    this.#run('DELETE FROM waiting WHERE owner = ? AND who = ?', owner, who);
  }
  #friend(owner: string, who: string): FriendRow {
    const f = this.#one<FriendRow>('SELECT * FROM friend WHERE owner = ? AND who = ?', owner, who);
    if (!f) throw new Refused('That isn’t a friend of yours.', 404);
    return f;
  }
  /** Goes along with a friend's new name. Until then, worlds keep showing the one that was confirmed. */
  acceptName(owner: string, who: string): void {
    this.#friend(owner, who);
    this.#run('UPDATE friend SET name = ? WHERE owner = ? AND who = ?', this.#nameOf(who)!, owner, who);
  }
  #part(a: string, b: string): void {
    for (const [owner, who] of [
      [a, b],
      [b, a],
    ] as const) {
      const f = this.#one<FriendRow>('SELECT * FROM friend WHERE owner = ? AND who = ?', owner, who);
      if (!f) continue;
      for (const s of this.#all<ShareRow>('SELECT * FROM share WHERE owner = ? AND who = ? AND is_on = 1', owner, who))
        this.#stop(s, f);
      for (const p of this.#all<OpenedRow>('SELECT * FROM opened WHERE owner = ? AND who = ?', owner, who))
        this.shut(p.world, p.who);
      this.#run('DELETE FROM friend WHERE owner = ? AND who = ?', owner, who);
    }
  }
  /** Over, for both, and in every world. */
  unfriend(owner: string, who: string): void {
    this.#friend(owner, who);
    this.#together(() => this.#part(owner, who));
  }
  /** The same, and they can't ask again. */
  block(owner: string, who: string): void {
    const name =
      this.#one<{ name: string }>('SELECT name FROM waiting WHERE owner = ? AND who = ?', owner, who)?.name ??
      this.#friend(owner, who).name;
    this.#together(() => {
      this.#part(owner, who);
      this.#run('DELETE FROM waiting WHERE (owner = ?1 AND who = ?2) OR (owner = ?2 AND who = ?1)', owner, who);
      this.#run('INSERT OR IGNORE INTO blocked (owner, who, name) VALUES (?, ?, ?)', owner, who, name);
    });
  }
  unblock(owner: string, who: string): void {
    this.#run('DELETE FROM blocked WHERE owner = ? AND who = ?', owner, who);
  }

  // --- worlds
  /** Finds the world at an address, and keeps it. It can be shared once it takes this home's word. */
  async addWorld(owner: string, address: unknown): Promise<void> {
    if (this.#one<{ n: number }>('SELECT count(*) AS n FROM world WHERE owner = ?', owner)!.n >= MOST.worlds)
      throw new Refused(`${MOST.worlds} worlds is the most there can be.`);
    const world = await this.#find(address);
    const problem = await this.#wrongWith(owner, world);
    if (!this.#nameOf(owner)) return;
    this.#keepWorld(owner, world, problem);
  }
  async checkWorld(owner: string, id: string): Promise<void> {
    const w = this.#world(owner, id);
    let problem: string | null;
    let found: Found | undefined;
    try {
      found = await this.#find(w.url);
      problem = await this.#wrongWith(owner, found);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      problem = e.message;
    }
    if (found) this.#keepWorld(owner, found, problem);
    else this.#run('UPDATE world SET problem = ?, checked_at = ? WHERE id = ?', problem, this.#o.now(), id);
  }
  #keepWorld(owner: string, { world, url }: Found, problem: string | null) {
    const { name, description } = world;
    this.#run(
      'INSERT INTO world (id, owner, url, name, about, problem, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (owner, url) DO UPDATE SET name = excluded.name, about = excluded.about, problem = excluded.problem, checked_at = excluded.checked_at',
      newId('wld'),
      owner,
      url,
      name,
      description,
      problem,
      this.#o.now(),
    );
    this.#run(
      'INSERT INTO door (world, has) SELECT id, ? FROM world WHERE owner = ? AND url = ? ON CONFLICT (world) DO UPDATE SET has = excluded.has',
      Number(!!world.modules.door),
      owner,
      url,
    );
  }
  /** One of an owner's own worlds. */
  world(owner: string, id: string): WorldRow {
    return this.#world(owner, id);
  }
  worldAt(owner: string, url: string): WorldRow | undefined {
    return this.#one<WorldRow>('SELECT * FROM world WHERE owner = ? AND url = ?', owner, url);
  }
  #world(owner: string, id: string): WorldRow {
    const w = this.#one<WorldRow>('SELECT * FROM world WHERE owner = ? AND id = ?', owner, id);
    if (!w) throw new Refused('That isn’t one of your worlds.', 404);
    return w;
  }
  async #find(address: unknown): Promise<Found> {
    const typed = typeof address === 'string' ? address.trim() : '';
    const given = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`;
    if (!typed || typed.length > 2000 || !URL.canParse(given)) throw new Refused('That isn’t an address.');
    if (new URL(given).username || new URL(given).password)
      throw new Refused('An address can’t have a password in it.');
    const ask = async (url: string) => {
      try {
        return await this.#o.reach(url);
      } catch (e) {
        if (!(e instanceof Unreachable)) throw e;
        const help = e.why === 'silent' ? ' Is it running, and can the internet see it?' : '';
        throw new Refused(`${e.message}${help}`);
      }
    };
    let url = given.replace(/\/+$/, '');
    if (!/\/v1\/worlds\/[^/?#]+$/.test(url)) {
      // the front door: it says where its worlds are
      const at = new URL(given);
      const r = await ask(`${at.origin}/.well-known/visit`);
      const versions = (r.body as { versions?: { version?: unknown; url?: unknown }[] } | undefined)?.versions;
      const v1 = Array.isArray(versions) ? versions.find((v) => v?.version === '1')?.url : undefined;
      if (r.status !== 200 || typeof v1 !== 'string' || !URL.canParse(v1))
        throw new Refused('Something answers there, but it isn’t a world.');
      if (new URL(v1).origin !== at.origin) throw new Refused(elsewhere(new URL(v1).origin, at.origin));
      const list = await ask(`${v1.replace(/\/+$/, '')}/worlds`);
      const items = (list.body as { items?: { id?: unknown; name?: unknown }[] } | undefined)?.items;
      const worlds = (Array.isArray(items) ? items : []).filter((w) => !faults('core#Id', w?.id).length).slice(0, 50);
      const choices = worlds.map((w) => ({
        url: `${v1.replace(/\/+$/, '')}/worlds/${encodeURIComponent(String(w.id))}`,
        name: String(w.name).slice(0, 80),
      }));
      if (!choices.length)
        throw new Refused('There are no worlds listed there. If yours isn’t listed, give its full address.');
      if (choices.length > 1)
        throw new Refused('There is more than one world there. Which is yours?', 409, { choices });
      url = choices[0]!.url;
    }
    const r = await ask(url);
    if (r.status !== 200 || faults('core#World', r.body).length)
      throw new Refused('Something answers there, but it isn’t a world.');
    const world = r.body as World;
    // whose world it is follows from where it answers, and not from what it says (WORLD-8)
    if (world.url !== url) throw new Refused(elsewhere(world.url, url));
    const date = Date.parse(String(r.headers.date));
    return { url, world, clock: Number.isNaN(date) ? 0 : date - this.#o.now() };
  }
  /** What stands between this world and being shared, or nothing. */
  async #wrongWith(owner: string, { url, world, clock }: Found): Promise<string | null> {
    if (!world.modules.home) return `It doesn’t let friends in yet. ${BELOW}`;
    if (Math.abs(clock) > 30_000)
      return 'Its clock is wrong, so it would refuse every pass. Set the clock, and check again.';
    // A removal of nobody. Only a world that takes this home's word says yes to it, so nobody can claim someone else's.
    const answer = await this.#remove(owner, url, newId('own'), this.#o.now()).catch(() => undefined);
    if (answer === 200) return null;
    if (answer === 401 || answer === 403) return `It takes somebody else’s word for who may come in. ${BELOW}`;
    return 'It didn’t answer properly. Check again in a moment.';
  }
  dropWorld(owner: string, id: string): void {
    const w = this.#world(owner, id);
    this.#together(() => {
      this.#o.onDrop(w);
      for (const s of this.#all<ShareRow>('SELECT * FROM share WHERE world = ? AND is_on = 1', id))
        this.#stop(s, this.#friend(owner, s.who));
      this.#run('DELETE FROM given WHERE world = ?', id);
      this.#run('DELETE FROM world WHERE id = ?', id);
    });
  }

  // --- sharing
  share(owner: string, world: string, who: string, limits: Limits): void {
    this.#friend(owner, who);
    if (this.#world(owner, world).problem) throw new Refused('That world can’t be shared yet. Check it first.');
    const { atOnce, visitMinutes, visitsPerDay } = limits ?? {};
    const whole = (n: unknown, most: number) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= most;
    if (!whole(atOnce, 1000) || !whole(visitMinutes, 10_080) || (visitsPerDay !== null && !whole(visitsPerDay, 10_000)))
      throw new Refused('Those limits make no sense.');
    this.#run(
      `INSERT INTO share (world, owner, who, is_on, at_once, minutes, per_day, longest, removed_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?, 0)
       ON CONFLICT (world, who) DO UPDATE SET is_on = 1, at_once = excluded.at_once, minutes = excluded.minutes, per_day = excluded.per_day, longest = max(longest, excluded.longest)`,
      world,
      owner,
      who,
      atOnce,
      visitMinutes,
      visitsPerDay,
      visitMinutes,
    );
  }
  /** No more passes from this moment. The world is told, until it confirms. */
  stop(owner: string, world: string, who: string): void {
    const friend = this.#friend(owner, who);
    const s = this.#one<ShareRow>(
      'SELECT * FROM share WHERE owner = ? AND world = ? AND who = ? AND is_on = 1',
      owner,
      world,
      who,
    );
    this.#together(() => {
      if (s) this.#stop(s, friend);
      this.shut(world, who);
    });
  }
  #stop(s: ShareRow, friend: FriendRow): void {
    const now = this.#o.now();
    // never before a pass that was given, whatever the clock has done since
    const at = Math.max(now, s.given_at ?? 0);
    const { url } = this.#one<WorldRow>('SELECT * FROM world WHERE id = ?', s.world)!;
    this.#run('UPDATE share SET is_on = 0, removed_at = ? WHERE world = ? AND who = ?', at, s.world, s.who);
    this.showOut({ owner: s.owner, who: s.who, url, sub: friend.sub, at, minutes: s.longest });
  }
  /** Tells a world that somebody has to leave, until it confirms. `minutes`: how long the longest of their visits could be. */
  showOut(o: { owner: string; who: string | null; url: string; sub: string; at: number; minutes: number }): void {
    this.#run(
      'INSERT INTO removal (id, owner, who, url, sub, removed_at, over_at, tries, next_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0)',
      newId('rem'),
      o.owner,
      o.who,
      o.url,
      o.sub,
      o.at,
      o.at + o.minutes * 60_000 + MARGIN,
    );
  }
  /** A friend who got past a world's door has to do it again. They stay if the world is shared with them as well. */
  shut(world: string, who: string): void {
    const p = this.#one<OpenedRow>('SELECT * FROM opened WHERE world = ? AND who = ?', world, who);
    if (!p) return;
    this.#run('DELETE FROM opened WHERE world = ? AND who = ?', world, who);
    if (this.#one('SELECT 1 FROM share WHERE world = ? AND who = ? AND is_on = 1', world, who)) return;
    const { url } = this.#one<WorldRow>('SELECT * FROM world WHERE id = ?', world)!;
    const at = Math.max(this.#o.now(), p.given_at);
    this.showOut({ owner: p.owner, who, url, sub: this.#friend(p.owner, who).sub, at, minutes: p.minutes });
  }
  async #remove(owner: string, url: string, sub: string, removedAt: number): Promise<number> {
    // each token works once, so a new one each time
    const token = await this.#sign(owner, url, sub, 'visits:end', this.#o.now(), 60);
    const r = await this.#o.reach(`${url}/removals`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: { subject: sub, removedAt: new Date(removedAt).toISOString() },
    });
    return r.status === 200 && faults('home#Removal', r.body).length ? 502 : r.status;
  }
  /** Tells worlds who has to leave, further and further apart if they don't answer (HOME-13). Call it every second or so. */
  async tick(): Promise<void> {
    const now = this.#o.now();
    this.#run('DELETE FROM removal WHERE over_at <= ?', now);
    this.#run('DELETE FROM given WHERE at <= ?', now - DAY);
    for (const t of ['session', 'ceremony', 'link']) this.#run(`DELETE FROM ${t} WHERE until <= ?`, now);
    this.#forgetClosed();
    const due = this.#all<RemovalRow>('SELECT * FROM removal WHERE next_at <= ? ORDER BY next_at LIMIT 50', now);
    await Promise.all(
      due.map(async (r) => {
        if (this.#trying.has(r.id)) return;
        this.#trying.add(r.id);
        try {
          const status = await this.#remove(r.owner, r.url, r.sub, r.removed_at).catch(() => 0);
          if (status === 200) this.#run('DELETE FROM removal WHERE id = ?', r.id);
          else
            this.#run(
              'UPDATE removal SET tries = tries + 1, next_at = ? WHERE id = ?',
              this.#o.now() + Math.min(1000 * 2 ** Math.min(r.tries, 10), 60_000),
              r.id,
            );
        } finally {
          this.#trying.delete(r.id);
        }
      }),
    );
    this.#forgetClosed();
  }

  // --- what an owner's software may ask
  sharedWith(owner: string) {
    return this.#all<{ url: string; world: string; name: string; at_once: number; minutes: number }>(
      `SELECT w.url, w.name AS world, mine.name, s.at_once, s.minutes FROM share s JOIN world w ON w.id = s.world
       JOIN friend mine ON mine.owner = s.who AND mine.who = s.owner WHERE s.who = ? AND s.is_on = 1 ORDER BY mine.name, w.name`,
      owner,
    );
  }
  /**
   * A pass for this owner's character, from the home of whoever shared the world. Nothing: nobody has. `wait`: that is all
   * for today.
   */
  async passFor(
    owner: string,
    url: string,
    character: string,
  ): Promise<{ pass: string; expiresAt: string } | { wait: number } | undefined> {
    const now = this.#o.now();
    const found = this.#together(() => {
      const s = this.#one<ShareRow>(
        'SELECT s.* FROM share s JOIN world w ON w.id = s.world WHERE s.who = ? AND w.url = ? AND s.is_on = 1',
        owner,
        url,
      );
      if (!s) return undefined;
      const today = this.#all<{ at: number }>(
        'SELECT at FROM given WHERE world = ? AND who = ? AND at > ? ORDER BY at DESC LIMIT ?',
        s.world,
        s.who,
        now - DAY,
        s.per_day ?? 0,
      );
      if (s.per_day !== null && today.length >= s.per_day)
        return { wait: Math.max(1, Math.ceil((today.at(-1)!.at + DAY - now) / 1000)) };
      // always after the last removal, and in the same step as the look at the share: stopping now refuses this one
      const at = Math.max(now, s.removed_at + 1);
      if (s.per_day !== null) this.#run('INSERT INTO given (world, who, at) VALUES (?, ?, ?)', s.world, s.who, now);
      this.#run('UPDATE share SET given_at = ? WHERE world = ? AND who = ?', at, s.world, s.who);
      return { s, at, friend: this.#friend(s.owner, s.who) };
    });
    if (!found) return this.#passByDoor(owner, url, character);
    if (found.wait !== undefined) return { wait: found.wait };
    const { s, at, friend } = found;
    return this.#friendPass(url, friend, character, at, s);
  }
  /** The same, for a friend who got past the world's door. */
  async #passByDoor(who: string, url: string, character: string) {
    const now = this.#o.now();
    const found = this.#together(() => {
      const p = this.#one<OpenedRow>(
        'SELECT p.* FROM opened p JOIN world w ON w.id = p.world WHERE p.who = ? AND w.url = ? AND p.until > ?',
        who,
        url,
        now,
      );
      if (!p) return undefined;
      const at = Math.max(now, p.given_at);
      this.#run('UPDATE opened SET given_at = ? WHERE world = ? AND who = ?', at, p.world, who);
      return { p, at, friend: this.#friend(p.owner, who) };
    });
    return found && this.#friendPass(url, found.friend, character, found.at, found.p);
  }
  async #friendPass(
    url: string,
    friend: FriendRow,
    character: string,
    at: number,
    limits: { at_once: number; minutes: number },
  ) {
    const id = createHash('sha256')
      .update(JSON.stringify([friend.secret, character]))
      .digest('base64url')
      .slice(0, 16);
    const pass = await this.#sign(friend.owner, url, friend.sub, 'visits:create', at, PASS_SECONDS, {
      owner: friend.name,
      character: { id: `char_${id}`, name: character },
      limits: { atOnce: limits.at_once, visitMinutes: limits.minutes },
    });
    return { pass, expiresAt: new Date(at + PASS_SECONDS * 1000).toISOString() };
  }
  /** A pass for somebody who came by the door, and is nobody's friend here. */
  async guestPass(owner: string, url: string, sub: string, at: number, more: object): Promise<string> {
    return this.#sign(owner, url, sub, 'visits:create', at, PASS_SECONDS, more);
  }
  /** Whatever it is told to say, for holding a world against the rules: some of it has to be wrong. */
  async signAnything(owner: string, claims: Record<string, unknown>, { typ = 'at+jwt', forged = false } = {}) {
    const { kid, key } = await this.#key(owner);
    const other = forged ? (await generateKeyPair('ES256')).privateKey : key;
    return new SignJWT(claims).setProtectedHeader({ alg: 'ES256', typ, kid }).sign(other);
  }
  async #key(owner: string) {
    const k = this.#one<{ kid: string; private: string }>(
      'SELECT kid, private FROM signing_key WHERE owner = ?',
      owner,
    );
    if (!k) throw new Error('that home has no key');
    return { kid: k.kid, key: await importJWK(JSON.parse(this.#o.vault.open(k.private, owner)) as JWK, 'ES256') };
  }
  /** HOME-11: one scope, and one world. */
  async #sign(
    owner: string,
    aud: string,
    sub: string,
    scope: 'visits:create' | 'visits:end',
    at: number,
    seconds: number,
    more: object = {},
  ) {
    const { kid, key } = await this.#key(owner);
    const iss = this.addressOf(owner);
    const iat = at / 1000;
    return new SignJWT({ iss, aud, iat, exp: iat + seconds, jti: newId('pas'), client_id: iss, sub, scope, ...more })
      .setProtectedHeader({ alg: 'ES256', typ: 'at+jwt', kid })
      .sign(key);
  }

  /** Everything one owner's page shows. */
  snapshot(owner: string): Omit<Snapshot, 'worlds' | 'openings'> & { worlds: Omit<MyWorld, 'door' | 'exam'>[] } {
    const software = this.#one<{ created_at: number; used_at: number | null }>(
      'SELECT created_at, used_at FROM software_key WHERE owner = ?',
      owner,
    );
    const pending = new Set(
      this.#all<{ who: string; url: string }>(
        'SELECT who, url FROM removal WHERE owner = ? AND who IS NOT NULL',
        owner,
      ).map((r) => `${r.who} ${r.url}`),
    );
    const shares = this.#all<ShareRow>('SELECT * FROM share WHERE owner = ?', owner);
    return {
      id: owner,
      name: this.#nameOf(owner) ?? '',
      home: this.addressOf(owner),
      links: this.#one<{ n: number }>(
        'SELECT count(*) AS n FROM link WHERE owner = ? AND until > ?',
        owner,
        this.#o.now(),
      )!.n,
      waiting: this.#all('SELECT who AS id, name FROM waiting WHERE owner = ? ORDER BY name', owner),
      friends: this.#all<{ id: string; name: string; now: string }>(
        'SELECT f.who AS id, f.name, o.name AS now FROM friend f JOIN owner o ON o.id = f.who WHERE f.owner = ? ORDER BY f.name',
        owner,
      ).map(({ id, name, now }) => ({ id, name, ...(now === name ? {} : { nowCalled: now }) })),
      blocked: this.#all('SELECT who AS id, name FROM blocked WHERE owner = ? ORDER BY name', owner),
      worlds: this.#all<WorldRow>('SELECT * FROM world WHERE owner = ? ORDER BY name', owner).map((w) => ({
        id: w.id,
        url: w.url,
        name: w.name,
        about: w.about,
        ...(w.problem ? { problem: w.problem, needsHome: w.problem.endsWith(BELOW) } : {}),
        checkedAt: w.checked_at,
        shares: shares
          .filter((s) => s.world === w.id)
          .map((s) => ({
            friend: s.who,
            state: s.is_on ? 'sharing' : pending.has(`${s.who} ${w.url}`) ? 'stopping' : 'stopped',
            limits: { atOnce: s.at_once, visitMinutes: s.minutes, visitsPerDay: s.per_day },
            ...(s.given_at ? { lastPassAt: s.given_at } : {}),
          })),
      })),
      sharedWithYou: this.sharedWith(owner).map((s) => ({
        url: s.url,
        world: s.world,
        owner: s.name,
        limits: { atOnce: s.at_once, visitMinutes: s.minutes },
      })),
      ...(software
        ? { software: { createdAt: software.created_at, ...(software.used_at ? { usedAt: software.used_at } : {}) } }
        : {}),
    };
  }
}

interface Found {
  url: string;
  world: World;
  /** How far its clock is ahead, in milliseconds. */
  clock: number;
}
const elsewhere = (says: string, given: string) =>
  `It says its address is ${says.slice(0, 200)}, and you gave ${given.slice(0, 200)}. If the first is right, add that one. If not, set its public address, and start it again.`;
/** The end of whatever is put right by giving a world its owner's home. */
const BELOW = 'Give it the address below, and start it again.';
