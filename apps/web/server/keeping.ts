/**
 * Looking after the Corridor and the registry: doors that people put up for their own worlds, with nobody to ask, and what others report. There is
 * only any of it if somebody looks at the reports.
 */
import type { Database } from 'bun:sqlite';
import type { Hanging } from 'visit-examples/corridor/doors';
import type { Report } from 'visit-examples/corridor/corridor';
import type { Registry, ReportOf } from 'visit/registry';
import { faults } from 'visit/schemas';
import type { Hung, Keeping as Shown, Reported } from '../src/snapshot.ts';
import type { Exams } from './exams.ts';
import type { openHall } from './hall.ts';
import { Refused, type Homes } from './homes.ts';

const DAY = 86_400_000;
/** Of one owner. */
const MOST = 3;
/** Waiting to be looked at. After that the oldest about a visitor goes first, because a door is still there to look at. */
const WAITING = 500;
/** What several people said of the same thing. */
const WORDS = 5;
const KEPT = 30 * DAY;

interface HangingRow {
  world: string;
  owner: string;
  url: string;
  state: 'checking' | 'up' | 'no';
  why: string | null;
  at: number;
}
interface VerdictRow {
  url: string;
  name: string;
  how: 'plain' | 'fine' | 'down';
  look: string;
  at: number;
}
interface ReportRow {
  about: string;
  kind: Reported['kind'];
  name: string;
  times: number;
  kept: string;
  at: number;
}

export interface KeepingOptions {
  db: Database;
  homes: Homes;
  now: () => number;
  log: (line: string) => void;
  /** The doors that whoever runs the site put up. */
  listed: Hanging[];
  keepers: string[] | 'everybody';
}

export class Keeping {
  readonly #o: KeepingOptions;
  /** All three need this to be made first. */
  hall!: ReturnType<typeof openHall>;
  exams!: Exams;
  registry!: Registry;
  /** Somebody looks at reports. */
  readonly on: boolean;
  constructor(o: KeepingOptions) {
    this.#o = o;
    const { keepers, db } = o;
    const there = keepers === 'everybody' ? [] : keepers.filter((k) => o.homes.keys(k));
    if (keepers !== 'everybody')
      for (const k of keepers) if (!there.includes(k)) o.log(`SITE_KEEPERS: there is no account ${k}`);
    this.on = keepers === 'everybody' || there.length > 0;
    db.run(
      "UPDATE hanging SET state = 'no', why = 'The site was restarted in the middle of it. Try again.' WHERE state = 'checking'",
    );
  }
  #all<T>(sql: string, ...values: (string | number | null)[]): T[] {
    return this.#o.db.query(sql).all(...values) as T[];
  }
  #run(sql: string, ...values: (string | number | null)[]) {
    this.#o.db.query(sql).run(...values);
  }
  #verdict(url: string): VerdictRow | undefined {
    return this.#all<VerdictRow>('SELECT * FROM verdict WHERE url = ?', url)[0];
  }
  isKeeper(owner: string): boolean {
    return this.on && (this.#o.keepers === 'everybody' || this.#o.keepers.includes(owner));
  }

  /** Every door to put up when the site starts. */
  doors(): Hanging[] {
    const down = new Set(this.#all<VerdictRow>("SELECT * FROM verdict WHERE how = 'down'").map((v) => v.url));
    const own = this.on ? this.#all<HangingRow>("SELECT * FROM hanging WHERE state = 'up'") : [];
    const listed = new Set(this.#o.listed.map((h) => h.url));
    return [
      ...this.#o.listed,
      ...own.filter((h) => !listed.has(h.url)).map((h) => ({ url: h.url, general: true })),
    ].filter((h) => !down.has(h.url));
  }
  /** Once the hall is there: since when each is up, and which are to be plain. */
  begin(hall: Keeping['hall'], exams: Exams, registry: Registry): void {
    this.hall = hall;
    this.exams = exams;
    this.registry = registry;
    const listed = new Set(this.#o.listed.map((h) => h.url));
    const own = this.#all<HangingRow>("SELECT * FROM hanging WHERE state = 'up'").filter((h) => !listed.has(h.url));
    hall.doors.restore(own.map((h) => [h.url, h.at]));
    for (const v of this.#all<VerdictRow>("SELECT * FROM verdict WHERE how = 'plain'")) hall.doors.plainly(v.url, true);
  }

  // --- somebody's own door
  /** Nobody is asked. The world has to be theirs, be for everybody, and keep the rules. */
  async hang(owner: string, id: string): Promise<void> {
    const { homes, now } = this.#o;
    if (!this.on)
      throw new Refused('Nobody looks after the Corridor here, so only whoever runs this site can put up a door.');
    homes.world(owner, id);
    // whose it is may have changed since it was added
    await homes.checkWorld(owner, id);
    const w = homes.world(owner, id);
    if (w.problem) throw new Refused('That world has to take this home’s word first. Check it again.');
    if (this.#verdict(w.url)?.how === 'down')
      throw new Refused('Whoever looks after the Corridor took that door down.');
    const others = this.#all<HangingRow>(
      "SELECT * FROM hanging WHERE owner = ? AND world != ? AND state != 'no'",
      owner,
      id,
    );
    if (others.length >= MOST) throw new Refused(`${MOST} doors is the most you can have in the Corridor.`);
    const own = this.#all<HangingRow>('SELECT * FROM hanging WHERE url = ?', w.url);
    if (own.some((h) => h.world === id && h.state !== 'no')) return;
    if (this.#o.listed.some((h) => h.url === w.url)) throw new Refused('It has a door there already.');
    const why = await this.hall.doors.wrongWith({ url: w.url, general: true });
    if (why) throw new Refused(why);
    // it takes this owner's word now, so a door that somebody else put up for it is from before
    for (const h of own) if (h.world !== id) this.#remove(h);
    const last = this.exams.shown(id);
    const passed = last?.found && 'passed' in last.found && !last.found.failed.length && now() - last.at! < DAY;
    if (!passed) this.exams.begin(owner, id);
    this.#run(
      "INSERT INTO hanging (world, owner, url, state, at) SELECT id, owner, url, 'checking', ? FROM world WHERE id = ? ON CONFLICT (world) DO UPDATE SET state = 'checking', why = NULL, at = excluded.at",
      now(),
      id,
    );
    if (passed) await this.examined(id);
  }
  /** The full check of a world is over. If somebody is waiting for its door, up it goes, or not. */
  async examined(id: string): Promise<void> {
    const waiting = () => this.#all<HangingRow>("SELECT * FROM hanging WHERE world = ? AND state = 'checking'", id)[0];
    const h = waiting();
    if (!h) return;
    const found = this.exams.shown(id)?.found;
    let why: string | undefined;
    if (!found || 'problem' in found) why = found?.problem ?? 'It couldn’t be checked. Try again.';
    else if (found.failed.length) why = 'It breaks a rule. See below which, and try again when that is put right.';
    else if (this.#verdict(h.url)?.how === 'down') why = 'Whoever looks after the Corridor took that door down.';
    else why = await this.hall.doors.put({ url: h.url, general: true });
    // (taken back meanwhile)
    if (!waiting()) {
      if (!why) this.hall.doors.drop(h.url);
      return;
    }
    this.#run(
      'UPDATE hanging SET state = ?, why = ?, at = ? WHERE world = ?',
      why ? 'no' : 'up',
      why ?? null,
      this.#o.now(),
      id,
    );
  }
  takeBack(owner: string, id: string): void {
    this.#o.homes.world(owner, id);
    this.dropped({ id });
  }
  /** The world is gone from the site, so its door goes too. */
  dropped({ id }: { id: string }): void {
    for (const h of this.#all<HangingRow>('SELECT * FROM hanging WHERE world = ?', id)) this.#remove(h);
  }
  #remove(h: HangingRow) {
    this.#run('DELETE FROM hanging WHERE world = ?', h.world);
    if (h.state === 'up' && !this.#o.listed.some((l) => l.url === h.url)) this.hall.doors.drop(h.url);
  }
  shown(id: string): Hung | undefined {
    const h = this.#all<HangingRow>('SELECT * FROM hanging WHERE world = ?', id)[0];
    if (!h) return undefined;
    const how = this.#verdict(h.url)?.how;
    if (how === 'down') return { state: 'down' };
    if (h.state === 'up' && !this.hall.doors.up().some((d) => d.url === h.url)) return { state: 'away' };
    return { state: h.state, ...(h.why ? { why: h.why } : {}), ...(how === 'plain' ? { plain: true } : {}) };
  }

  // --- reports
  /** A door is plain from now on, until somebody has looked at it. One that was found to be fine stays as it is while it looks the same. */
  report(r: Report): void {
    this.#write(
      r.kind,
      r.kind === 'door' ? r.url : r.id,
      r.name,
      r.words,
      r.kind === 'visitor' ? { lines: r.lines, ...(r.look ? { look: r.look } : {}) } : {},
    );
    if (r.kind !== 'door') return;
    const look = this.hall.doors.markOf(r.url);
    const v = this.#verdict(r.url);
    if (!v || (v.how === 'fine' && v.look !== look)) this.#judge(r.url, r.name, 'plain');
  }
  /** Of a world in the registry. It stays listed until somebody has looked. */
  reportListing({ listing, reason, text }: ReportOf): void {
    const { name, description } = listing.world!;
    const words = [reason.replaceAll('_', ' '), text].filter(Boolean).join(': ');
    this.#write('listing', listing.id, name, words, { url: listing.url, look: description });
  }
  #write(
    kind: Reported['kind'],
    about: string,
    name: string,
    words: string | undefined,
    more: Partial<Reported['kept']>,
  ) {
    const old = this.#all<ReportRow>('SELECT * FROM report WHERE about = ?', about)[0];
    const said = old ? (JSON.parse(old.kept) as Reported['kept']) : { words: [] };
    if (words && said.words.length < WORDS) said.words.push(words);
    Object.assign(said, more);
    this.#run(
      'INSERT INTO report (about, kind, name, times, kept, at) VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT (about) DO UPDATE SET name = excluded.name, times = times + 1, kept = excluded.kept, at = excluded.at',
      about,
      kind,
      name,
      JSON.stringify(said),
      this.#o.now(),
    );
    this.#run(
      "DELETE FROM report WHERE about IN (SELECT about FROM report ORDER BY kind != 'visitor' DESC, at DESC LIMIT -1 OFFSET ?)",
      WAITING,
    );
  }
  #judge(url: string, name: string, how: VerdictRow['how']) {
    this.#run(
      'INSERT INTO verdict (url, name, how, look, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (url) DO UPDATE SET name = excluded.name, how = excluded.how, look = excluded.look, at = excluded.at',
      url,
      name,
      how,
      this.hall.doors.markOf(url),
      this.#o.now(),
    );
    this.hall.doors.plainly(url, how === 'plain');
    if (how === 'down') this.hall.doors.drop(url);
  }
  #keeper(owner: string) {
    if (!this.isKeeper(owner)) throw new Refused('That is for whoever looks after this site.', 403);
  }
  /** What a reported door would look like, for whoever has to decide about it. */
  see(owner: string, url: string) {
    this.#keeper(owner);
    const look = this.hall.lookAsItSays(url);
    if (!look) throw new Refused('That door isn’t up now, so there is nothing to see.', 404);
    return { look };
  }
  decide(owner: string, about: string, what: string): void {
    this.#keeper(owner);
    const r = this.#all<ReportRow>('SELECT * FROM report WHERE about = ?', about)[0];
    if (!r) throw new Refused('Somebody has dealt with that already.', 404);
    if (r.kind === 'door' && (what === 'fine' || what === 'plain' || what === 'down')) this.#judge(about, r.name, what);
    else if (r.kind === 'visitor' && what === 'out') this.hall.showOut(about);
    else if (r.kind === 'listing' && what === 'down')
      this.registry.remove((JSON.parse(r.kept) as Reported['kept']).url!);
    else if (r.kind === 'door' || what !== 'fine') throw new Refused('Something is missing.');
    this.#run('DELETE FROM report WHERE about = ?', about);
  }
  /** A door is as it was before anybody said anything. */
  async undo(owner: string, url: string): Promise<void> {
    this.#keeper(owner);
    const v = this.#verdict(url);
    if (!v) return;
    this.#run('DELETE FROM verdict WHERE url = ?', url);
    this.hall.doors.plainly(url, false);
    if (v.how !== 'down') return;
    const own = this.#all<HangingRow>("SELECT * FROM hanging WHERE url = ? AND state = 'up'", url)[0];
    const back = this.#o.listed.find((h) => h.url === url) ?? (own ? { url, general: true } : undefined);
    if (!back) return;
    this.hall.doors.add(back);
    if (own) this.hall.doors.restore([[url, own.at]]);
    void this.hall.lookAgain().catch(() => {});
  }
  /** Takes a world out of the registry, and keeps it out, whether or not anybody has reported it. */
  unlist(owner: string, url: string): void {
    this.#keeper(owner);
    if (faults('core#WorldUrl', url).length) throw new Refused('That isn’t the full address of a world.');
    this.registry.remove(url);
    for (const r of this.#all<ReportRow>("SELECT * FROM report WHERE kind = 'listing'"))
      if ((JSON.parse(r.kept) as Reported['kept']).url === url)
        this.#run('DELETE FROM report WHERE about = ?', r.about);
  }
  /** It may be listed again, and is looked at now. */
  relist(owner: string, url: string): void {
    this.#keeper(owner);
    if (!this.registry.removed().includes(url)) return;
    this.registry.allow(url);
    this.registry.look(url);
  }
  forKeeper(owner: string): Shown | undefined {
    if (!this.isKeeper(owner)) return undefined;
    return {
      reports: this.#all<ReportRow>('SELECT * FROM report ORDER BY at DESC LIMIT 100').map(({ kept, ...r }) => ({
        ...r,
        kept: JSON.parse(kept) as Reported['kept'],
        ...(r.kind === 'visitor' ? { here: this.hall.isHere(r.about) } : {}),
      })),
      waiting: this.#all<{ n: number }>('SELECT count(*) AS n FROM report')[0]!.n,
      set: this.#all<VerdictRow>(
        "SELECT * FROM verdict WHERE how != 'fine' AND url NOT IN (SELECT about FROM report) ORDER BY at DESC LIMIT 100",
      ).flatMap((v) => (v.how === 'fine' ? [] : [{ url: v.url, name: v.name, how: v.how }])),
      unlisted: this.registry.removed().slice(-100).reverse(),
    };
  }
  tick(): void {
    this.#run('DELETE FROM report WHERE at < ?', this.#o.now() - KEPT);
  }
}
