/**
 * The doors of everybody's worlds (modules/door.md). An owner says on the page what it takes to get in. A world passes each
 * knock on to its owner's home, which is here, and gets a pass for whoever comes through. A friend can get past a door in their
 * own browser, and then their character has what it needs.
 */
import type { Database } from 'bun:sqlite';
import { createHmac } from 'node:crypto';
import {
  approval,
  code,
  discord,
  Doors,
  elsewhere,
  password,
  question,
  signIn,
  type Admission,
  type Kept,
  type Lock,
  type Way,
} from 'visit/door';
import { PASS_SECONDS } from 'visit/home';
import type { Call, Reply } from 'visit/types';
import type { DoorShown, LockShown, Opening, WayShown } from '../src/snapshot.ts';
import { newId, newSecret, type Vault } from './db.ts';
import { goodName, Refused, type Homes, type WorldRow } from './homes.ts';
import type { Fetch } from 'visit/reach';
import type { DiscordApp } from './signin.ts';

const DAY = 86_400_000;
const LASTS = 30 * DAY;
const MOST = { ways: 10, locks: 5, accounts: 100, answers: 20, allowed: 200, guests: 1000 };

/** What is kept of a lock, closed. The page is shown less of it. */
type Stored =
  | { kind: 'code'; code: string }
  | { kind: 'password'; accounts: { name: string; hash: string }[] }
  | { kind: 'question'; question: string; answers: string[] }
  | { kind: 'discord'; server: string; serverName: string; roles: string[] }
  | {
      kind: 'sign_in';
      issuer: string;
      name: string;
      clientId: string;
      clientSecret: string;
      emails: string[];
      domains: string[];
    }
  | { kind: 'approval' }
  | { kind: 'elsewhere'; url: string; text: string; learns: string[]; secret: string };
interface StoredWay {
  id: string;
  locks: Stored[];
  atOnce: number;
  visitMinutes: number;
}
interface DoorRow {
  world: string;
  has: number;
  shown: number;
  ways: string | null;
}
interface GuestRow {
  sub: string;
  world: string;
  mark: string;
  way: string;
  name: string | null;
  verified: number;
  character: string;
  minutes: number;
  given_at: number;
  removed_at: number;
  is_blocked: number;
}

export interface SiteDoorsOptions {
  db: Database;
  vault: Vault;
  homes: Homes;
  secret: string;
  origin: string;
  /** For addresses that owners typed in. */
  get: Fetch;
  discord?: DiscordApp;
  /** Who is signed in in this browser. */
  who: (req: Request) => string | undefined;
  now: () => number;
  log: (line: string) => void;
}

const line = (v: unknown, most: number, what: string): string => {
  const s = typeof v === 'string' ? v.normalize('NFC').trim() : '';
  if (!s || s.length > most || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(s))
    throw new Refused(`${what} is needed, on one line, and up to ${most} letters long.`);
  return s;
};
const lines = (v: unknown, most: number, what: string): string[] => {
  if (!Array.isArray(v) || v.length > most) throw new Refused(`${what}: up to ${most}.`);
  return [...new Set(v.map((x) => line(x, 200, what)))];
};
const whole = (n: unknown, most: number): n is number =>
  Number.isInteger(n) && (n as number) >= 1 && (n as number) <= most;

export class SiteDoors {
  readonly #o: SiteDoorsOptions;
  readonly #db: Database;
  readonly doors: Doors;
  readonly #made = new Map<string, { from: string; ways: Way[] }>();
  constructor(o: SiteDoorsOptions) {
    this.#o = o;
    this.#db = o.db;
    this.doors = new Doors({
      secret: `doors ${o.secret}`,
      now: o.now,
      log: o.log,
      ways: (world) => this.#ways(world),
      admit: (a) => this.#admit(a),
      opened: (k) => this.#opened(k),
      mayUse: (k, req) => o.who(req) === k.tag,
      store: {
        all: () =>
          this.#all<{ id: string; kept: string }>('SELECT id, kept FROM knock').flatMap(({ id, kept }) => {
            try {
              return [JSON.parse(o.vault.open(kept, id)) as Kept];
            } catch {
              return [];
            }
          }),
        // (a world may be gone since)
        set: (k) =>
          this.#run(
            'INSERT INTO knock (id, world, kept) SELECT ?1, id, ?3 FROM world WHERE id = ?2 ON CONFLICT (id) DO UPDATE SET kept = excluded.kept',
            k.id,
            k.world,
            o.vault.close(JSON.stringify(k), k.id),
          ),
        delete: (id) => this.#run('DELETE FROM knock WHERE id = ?', id),
      },
    });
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
  #row(world: string): DoorRow {
    return this.#one<DoorRow>('SELECT * FROM door WHERE world = ?', world) ?? { world, has: 0, shown: 0, ways: null };
  }
  #stored({ world, ways }: DoorRow): StoredWay[] {
    return ways ? (JSON.parse(this.#o.vault.open(ways, `door ${world}`)) as StoredWay[]) : [];
  }
  #ways(world: string): Way[] {
    const row = this.#row(world);
    if (!row.ways) return [];
    const had = this.#made.get(world);
    if (had?.from === row.ways) return had.ways;
    const ways = this.#stored(row).map((w) => this.#way(w));
    this.#made.set(world, { from: row.ways, ways });
    return ways;
  }
  #way({ id, locks, atOnce, visitMinutes }: StoredWay): Way {
    return { id, locks: locks.map((l) => this.#lock(l)), limits: { atOnce, visitMinutes } };
  }
  /** What a kept lock is, at work. Whatever is wrong with it is said by whoever makes it. */
  #lock(l: Stored): Lock {
    const { get } = this.#o;
    switch (l.kind) {
      case 'code':
        return code(l);
      case 'password':
        return password(l);
      case 'question':
        return question(l);
      case 'approval':
        return approval();
      case 'elsewhere':
        return elsewhere({ ...l, kind: 'elsewhere', get });
      case 'sign_in': {
        const { emails, domains, ...rest } = l;
        return signIn({ ...rest, get, ...(emails.length || domains.length ? { allow: { emails, domains } } : {}) });
      }
      case 'discord': {
        const { discord: app } = this.#o;
        if (!app) throw new Refused('Discord isn’t set up on this site.');
        return discord({
          ...l,
          clientId: app.clientId,
          clientSecret: app.clientSecret,
          ...(app.api ? { api: app.api } : {}),
        });
      }
    }
  }

  // --- what an owner sets
  async save(owner: string, world: string, shown: unknown, said: unknown): Promise<void> {
    const w = this.#o.homes.world(owner, world);
    if (!Array.isArray(said) || said.length > MOST.ways) throw new Refused(`${MOST.ways} ways in is the most.`);
    const before = this.#stored(this.#row(world));
    const ways: StoredWay[] = [];
    for (const x of said as Partial<WayShown>[]) {
      const had = before.find((b) => b.id === x?.id);
      if (!Array.isArray(x?.locks) || x.locks.length > MOST.locks)
        throw new Refused(`${MOST.locks} things to get past is the most, on one way in.`);
      if (!whole(x.atOnce, 1000) || !whole(x.visitMinutes, 10_080)) throw new Refused('Those limits make no sense.');
      const locks: Stored[] = [];
      for (const l of x.locks) locks.push(await this.#take(l, had?.locks ?? []));
      ways.push({ id: had?.id ?? newId('way'), locks, atOnce: x.atOnce, visitMinutes: x.visitMinutes });
    }
    let marks: Set<string>;
    try {
      marks = new Set(ways.map((y) => this.doors.mark(world, this.#way(y))));
    } catch (e) {
      throw e instanceof Refused ? e : new Refused(`${(e as Error).message}.`);
    }
    const closed = ways.length ? this.#o.vault.close(JSON.stringify(ways), `door ${world}`) : null;
    this.#db
      .transaction(() => {
        this.#run(
          'INSERT INTO door (world, shown, ways) VALUES (?, ?, ?) ON CONFLICT (world) DO UPDATE SET shown = excluded.shown, ways = excluded.ways',
          world,
          Number(shown === true),
          closed,
        );
        // DOOR-6: whoever came by a way that is gone, or has another lock, has to get past it again
        this.#clear(w, (mark) => !marks.has(mark));
      })
      .immediate();
  }
  /** One lock, as the page sent it. What the page was never shown is taken from what was there. */
  async #take(l: LockShown, before: Stored[]): Promise<Stored> {
    const had = <K extends Stored['kind']>(kind: K) =>
      before.find((b) => b.kind === kind) as Extract<Stored, { kind: K }> | undefined;
    switch (l?.kind) {
      case 'code':
        return { kind: 'code', code: line(l.code, 100, 'A code') };
      case 'approval':
        return { kind: 'approval' };
      case 'question': {
        const answers = lines(l.answers, MOST.answers, 'Answers');
        if (!answers.length) throw new Refused('A question needs an answer.');
        return { kind: 'question', question: line(l.question, 300, 'A question'), answers };
      }
      case 'password': {
        if (!Array.isArray(l.accounts) || !l.accounts.length || l.accounts.length > MOST.accounts)
          throw new Refused(`Between 1 and ${MOST.accounts} names can have a password.`);
        const accounts: { name: string; hash: string }[] = [];
        for (const a of l.accounts) {
          const name = goodName(a?.name, 80);
          if (accounts.some((x) => x.name === name)) throw new Refused(`${name} is there twice.`);
          const old = had('password')?.accounts.find((x) => x.name === name);
          if (!a.password && !old) throw new Refused(`${name} needs a password.`);
          if (a.password && (typeof a.password !== 'string' || a.password.length < 8 || a.password.length > 200))
            throw new Refused('A password has at least 8 characters.');
          accounts.push({ name, hash: a.password ? await Bun.password.hash(a.password) : old!.hash });
        }
        return { kind: 'password', accounts };
      }
      case 'discord': {
        const [server, roles] = [line(l.server, 25, 'The server’s id'), lines(l.roles, 20, 'Roles')];
        if (![server, ...roles].every((id) => /^\d{5,25}$/.test(id)))
          throw new Refused('A Discord id is a long number. Turn on Developer Mode in Discord to copy it.');
        return { kind: 'discord', server, serverName: goodName(l.serverName, 100), roles };
      }
      case 'sign_in': {
        const issuer = this.#address(l.issuer);
        const clientId = line(l.clientId, 300, 'The client id');
        const old = had('sign_in');
        // a secret only ever goes back to where it was for
        const kept = old?.issuer === issuer && old.clientId === clientId ? old.clientSecret : undefined;
        const clientSecret = l.clientSecret ? line(l.clientSecret, 500, 'The client secret') : kept;
        if (!clientSecret) throw new Refused('The client secret is needed.');
        const [emails, domains] = [
          lines(l.emails, MOST.allowed, 'Email addresses'),
          lines(l.domains, MOST.allowed, 'Domains'),
        ];
        return { kind: 'sign_in', issuer, name: goodName(l.name, 60), clientId, clientSecret, emails, domains };
      }
      case 'elsewhere': {
        const url = this.#address(l.url);
        const old = had('elsewhere');
        const secret = old?.url === url ? old.secret : newSecret();
        const learns = lines(l.learns, 10, 'What it learns');
        return { kind: 'elsewhere', url, text: line(l.text, 200, 'What it takes'), learns, secret };
      }
    }
    throw new Refused('That isn’t something a door can ask for.');
  }
  #address(v: unknown): string {
    const url = line(v, 500, 'An address');
    if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) throw new Refused('That isn’t an address.');
    return url;
  }
  decide(owner: string, world: string, knock: string, yes: boolean): Promise<boolean> {
    this.#o.homes.world(owner, world);
    return this.doors.decide(world, knock, yes);
  }
  /** The full check knocks as well, and nobody has to say yes to that. */
  async tidy(world: string, since: number): Promise<void> {
    for (const w of this.doors.waiting(world))
      if (w.character === 'Checker' && w.createdAt >= since) await this.doors.decide(world, w.id, false);
  }
  /** Out, and not in again, for as long as the door can tell that it is them. */
  removeGuest(owner: string, world: string, sub: string): void {
    const w = this.#o.homes.world(owner, world);
    const g = this.#one<GuestRow>('SELECT * FROM guest WHERE world = ? AND sub = ?', world, sub);
    if (!g) throw new Refused('Nobody like that came by the door.', 404);
    this.#db
      .transaction(() => {
        this.#showOut(w, g);
        this.#run('UPDATE guest SET is_blocked = 1 WHERE sub = ?', sub);
      })
      .immediate();
  }
  allowGuest(owner: string, world: string, sub: string): void {
    this.#o.homes.world(owner, world);
    this.#run('UPDATE guest SET is_blocked = 0 WHERE world = ? AND sub = ?', world, sub);
  }
  #showOut(w: WorldRow, g: GuestRow): void {
    const at = Math.max(this.#o.now(), g.given_at);
    this.#run('UPDATE guest SET removed_at = ? WHERE sub = ?', at, g.sub);
    // nobody is inside who came so long ago
    if (g.given_at + g.minutes * 60_000 + 2 * PASS_SECONDS * 1000 > this.#o.now())
      this.#o.homes.showOut({ owner: w.owner, who: null, url: w.url, sub: g.sub, at, minutes: g.minutes });
  }
  /** Shows out whoever came by a way that is over. */
  #clear(w: WorldRow, over: (mark: string) => boolean): void {
    for (const g of this.#all<GuestRow>('SELECT * FROM guest WHERE world = ?', w.id))
      if (over(g.mark)) {
        this.#showOut(w, g);
        if (!g.is_blocked) this.#run('DELETE FROM guest WHERE sub = ?', g.sub);
      }
    for (const p of this.#all<{ who: string; mark: string }>('SELECT who, mark FROM opened WHERE world = ?', w.id))
      if (over(p.mark)) this.#o.homes.shut(w.id, p.who);
  }
  /** Before a world is forgotten. */
  dropped(w: WorldRow): void {
    this.#clear(w, () => true);
    this.#made.delete(w.id);
  }

  // --- whoever comes
  /** A pass for somebody who got through. They get an id that says nothing, and is only for this world. */
  async #admit(a: Admission): Promise<{ entry: string; expiresAt: number } | undefined> {
    const w = this.#one<WorldRow>('SELECT * FROM world WHERE id = ?', a.world);
    if (!w || w.problem) return undefined;
    const who = createHmac('sha256', this.#o.secret)
      .update(`guest ${JSON.stringify([w.id, a.subject])}`)
      .digest('hex');
    const { atOnce = 1, visitMinutes = 60 } = a.limits;
    const now = this.#o.now();
    const g = this.#one<GuestRow>(
      `INSERT INTO guest (sub, world, who, mark, way, name, verified, character, minutes, given_at, removed_at, is_blocked) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)
       ON CONFLICT (world, who) DO UPDATE SET mark = excluded.mark, way = excluded.way, name = excluded.name, verified = excluded.verified, character = excluded.character, minutes = max(minutes, excluded.minutes), given_at = max(excluded.given_at, removed_at + 1) RETURNING *`,
      newId('gst'),
      w.id,
      who,
      a.mark,
      a.wayId,
      a.name ?? a.owner ?? null,
      Number(a.name !== undefined),
      a.character,
      visitMinutes,
      now,
    )!;
    if (g.is_blocked) return undefined;
    const id = createHmac('sha256', this.#o.secret)
      .update(`character ${g.sub} ${a.character}`)
      .digest('base64url')
      .slice(0, 16);
    const entry = await this.#o.homes.guestPass(w.owner, w.url, g.sub, g.given_at, {
      owner: a.name ?? a.owner ?? 'Somebody',
      ...(a.name === undefined ? { ownerVerified: false } : {}),
      character: { id: `char_${id}`, name: a.character },
      limits: { atOnce, visitMinutes },
    });
    return { entry, expiresAt: g.given_at + PASS_SECONDS * 1000 };
  }
  /** What a world passes on, from its own door. */
  answer(owner: string, c: Call, worldUrl: string | undefined): Promise<Omit<Reply, 'requestId'>> | undefined {
    if (c.knock) {
      const place = this.doors.placeOf(c.knock);
      const w = place && this.#one<WorldRow>('SELECT * FROM world WHERE id = ? AND owner = ?', place.world, owner);
      return w && place && this.doors.call(place, c);
    }
    const w = worldUrl === undefined ? undefined : this.#o.homes.worldAt(owner, worldUrl);
    return w && !w.problem ? this.doors.call(this.#place(w), c) : undefined;
  }
  #place(w: WorldRow) {
    return { world: w.id, url: w.url, name: w.name, origin: this.#o.origin };
  }

  // --- a friend, in their own browser
  /** Worlds that friends let them see, with something to get past first. */
  openings(who: string): Opening[] {
    const now = this.#o.now();
    return this.#all<
      WorldRow & { friend: string; until: number | null; minutes: number | null; at_once: number | null }
    >(
      `SELECT w.*, mine.name AS friend, p.until, p.minutes, p.at_once FROM door d JOIN world w ON w.id = d.world
       JOIN friend mine ON mine.owner = ?1 AND mine.who = w.owner LEFT JOIN opened p ON p.world = w.id AND p.who = ?1
       WHERE d.shown = 1 AND d.ways IS NOT NULL AND w.problem IS NULL AND NOT EXISTS (SELECT 1 FROM share s WHERE s.world = w.id AND s.who = ?1 AND s.is_on = 1)
       ORDER BY mine.name, w.name`,
      who,
    ).map((w) => {
      const open = w.until !== null && w.until > now;
      return {
        id: w.id,
        url: w.url,
        world: w.name,
        owner: w.friend,
        locked: !open,
        takes: this.#ways(w.id).map((y) => y.locks.map((l) => l.text).join(', and ') || 'Nothing'),
        ...(open ? { limits: { atOnce: w.at_once!, visitMinutes: w.minutes! } } : {}),
      };
    });
  }
  /** The page where a friend can get past a door, or nothing if it opened at once. */
  async open(who: string, name: string, world: string): Promise<string | undefined> {
    if (!this.openings(who).some((x) => x.id === world)) throw new Refused('Nobody has shown you that world.', 404);
    const w = this.#one<WorldRow>('SELECT * FROM world WHERE id = ?', world)!;
    const { knock } = await this.doors.knock(this.#place(w), { character: { name } }, { tag: who, from: who });
    return knock.status === 'open' ? undefined : this.doors.pageOf(knock);
  }
  #opened(k: Kept): void {
    const w = this.#one<WorldRow>('SELECT * FROM world WHERE id = ?', k.world);
    const way = this.#ways(k.world).find((x) => x.id === k.wayId);
    // (they may have stopped being friends while they were at the door)
    if (!w || !way || !this.#one('SELECT 1 FROM friend WHERE owner = ? AND who = ?', w.owner, k.tag!)) return;
    const now = this.#o.now();
    this.#run(
      `INSERT INTO opened (world, owner, who, mark, at_once, minutes, until, given_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (world, who) DO UPDATE SET mark = excluded.mark, at_once = excluded.at_once, minutes = excluded.minutes, until = excluded.until`,
      w.id,
      w.owner,
      k.tag!,
      k.mark,
      way.limits?.atOnce ?? 1,
      way.limits?.visitMinutes ?? 60,
      now + LASTS,
      now + 1,
    );
  }

  /** What an owner's page shows of one door. Secrets that others gave aren't shown again. */
  shown(world: string): DoorShown {
    const row = this.#row(world);
    const ways = this.#stored(row);
    const say = new Map(this.#ways(world).map((w) => [w.id, w.locks.map((l) => l.text).join(', and ')]));
    return {
      has: !!row.has,
      shown: !!row.shown,
      ways: ways.map((w) => ({ ...w, locks: w.locks.map(seen) })),
      asking: this.doors.waiting(world).map(({ id, character, owner, saying, name, createdAt }) => ({
        id,
        character,
        ...(owner ? { owner } : {}),
        ...(saying ? { saying } : {}),
        ...(name ? { name } : {}),
        at: createdAt,
      })),
      guests: this.#all<GuestRow>('SELECT * FROM guest WHERE world = ? ORDER BY given_at DESC LIMIT 100', world).map(
        (g) => ({
          id: g.sub,
          character: g.character,
          ...(g.name ? { name: g.name, verified: !!g.verified } : {}),
          way: say.get(g.way) || 'the open way in',
          at: g.given_at,
          blocked: !!g.is_blocked,
        }),
      ),
    };
  }
  tick(): void {
    this.doors.tick();
    const now = this.#o.now();
    this.#run('DELETE FROM opened WHERE until <= ?', now);
    this.#run('DELETE FROM guest WHERE is_blocked = 0 AND given_at < ?', now - LASTS - 8 * DAY);
    for (const { world } of this.#all<{ world: string }>(
      'SELECT world FROM guest GROUP BY world HAVING count(*) > ?',
      MOST.guests + 100,
    ))
      this.#run(
        'DELETE FROM guest WHERE world = ?1 AND is_blocked = 0 AND sub NOT IN (SELECT sub FROM guest WHERE world = ?1 ORDER BY given_at DESC LIMIT ?2)',
        world,
        MOST.guests,
      );
  }
}

function seen(l: Stored): LockShown {
  if (l.kind === 'password') return { kind: l.kind, accounts: l.accounts.map(({ name }) => ({ name })) };
  if (l.kind === 'sign_in') {
    const { clientSecret: _, ...rest } = l;
    return rest;
  }
  return l;
}
