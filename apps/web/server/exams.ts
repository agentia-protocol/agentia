/**
 * Holds a world against the rules, with the testing tool (packages/conformance). Only for its owner, when they ask: it arrives
 * about seventy times as "Checker", signs passes that are wrong on purpose, and says nothing to anybody. One at a time.
 */
import type { Database } from 'bun:sqlite';
import { examine } from 'visit-conformance/examine';
import type { TestHome } from 'visit-conformance/home';
import type { Exam } from '../src/snapshot.ts';
import { newId } from './db.ts';
import { Refused, type Homes } from './homes.ts';
import type { Fetch } from 'visit/reach';

const LONGEST = 10 * 60_000;
const MOST_WAITING = 20;

export class Exams {
  readonly #line: string[] = [];
  #busy = false;
  #stopped = false;
  constructor(
    readonly o: {
      db: Database;
      homes: Homes;
      tidy: (world: string, since: number) => Promise<void>;
      get: Fetch;
      now: () => number;
      log: (line: string) => void;
      /** What came of it can be read now. */
      done: (world: string) => Promise<void>;
    },
  ) {}

  /** Puts it in line. What comes of it is on the page when it is done. */
  begin(owner: string, id: string): void {
    const w = this.o.homes.world(owner, id);
    if (w.problem) throw new Refused('That world has to take this home’s word first. Check it again.');
    if (this.#line.includes(id)) return;
    if (this.#line.length >= MOST_WAITING)
      throw new Refused('A lot of worlds are being checked. Try again later.', 429);
    this.#line.push(id);
    if (this.#busy) return;
    this.#busy = true;
    void this.#work().finally(() => (this.#busy = false));
  }
  async #work(): Promise<void> {
    for (let id = this.#line[0]; id && !this.#stopped; id = this.#line[0]) {
      const since = this.o.now();
      const found = await this.#one(id).catch((e: Error): Exam['found'] => {
        this.o.log(`checking a world broke: ${e.stack ?? e.message}`);
        return { problem: 'It broke halfway. Try again in a moment.' };
      });
      await this.o.tidy(id, since).catch(() => {});
      this.#line.shift();
      // (it may have been removed meanwhile)
      if (found && !this.#stopped)
        this.o.db
          .query(
            'INSERT INTO exam (world, at, found) SELECT id, ?, ? FROM world WHERE id = ? ON CONFLICT (world) DO UPDATE SET at = excluded.at, found = excluded.found',
          )
          .run(this.o.now(), JSON.stringify(found), id);
      if (!this.#stopped)
        await this.o.done(id).catch((e: Error) => this.o.log(`after a check: ${e.stack ?? e.message}`));
    }
  }
  async #one(id: string): Promise<Exam['found'] | undefined> {
    const w = this.o.db.query('SELECT owner, url FROM world WHERE id = ?').get(id) as {
      owner: string;
      url: string;
    } | null;
    if (!w) return undefined;
    const at = w.url.match(/^(.+)\/v1\/worlds\/([^/]+)$/);
    if (!at) return { problem: 'Its address isn’t one the full check knows how to read.' };
    const { homes, get } = this.o;
    const address = homes.addressOf(w.owner);
    const home: TestHome = {
      address,
      stop: async () => {},
      sign: (aud, { claims = {}, ...how } = {}) => {
        const iat = this.o.now() / 1000;
        const pass = {
          iss: address,
          aud,
          iat,
          exp: iat + 240,
          jti: newId('pas'),
          client_id: address,
          sub: 'own_checker',
          scope: 'visits:create',
          owner: 'The full check',
          character: { id: 'char_checker', name: 'Checker' },
          ...claims,
        };
        return homes.signAnything(
          w.owner,
          Object.fromEntries(Object.entries(pass).filter(([, v]) => v !== undefined)),
          how,
        );
      },
    };
    const until = AbortSignal.timeout(LONGEST);
    const work = examine(at[1]!, decodeURIComponent(at[2]!), {
      home,
      level: 'basic',
      speak: false,
      httpOnly: true,
      // every call of this check ends when the time for all of it does
      fetch: (url, init = {}) =>
        get(url, { ...init, signal: init.signal ? AbortSignal.any([init.signal, until]) : until }),
    }).then(
      ({ reach, results, review }): Exam['found'] => {
        const of = (outcome: string) => results.filter((r) => r.outcome === outcome);
        const say = ({ rule, note = '' }: (typeof results)[number]) => ({
          rule: rule.id,
          text: rule.text.replaceAll('`', ''),
          note: note.slice(0, 300),
        });
        return {
          reach,
          passed: of('passed').length,
          failed: of('failed').map(say),
          notChecked: results.filter((r) => r.gap && r.gap !== 'not_there').map(say),
          notThere: results.filter((r) => r.gap === 'not_there').length,
          forAPerson: review.length,
        };
      },
      (e: Error): Exam['found'] => ({ problem: `It couldn’t be checked: ${e.message.slice(0, 200)}` }),
    );
    return Promise.race([
      work,
      new Promise<Exam['found']>((ok) => {
        const timer = setTimeout(() => ok({ problem: 'It took too long, so the check was stopped.' }), LONGEST + 5000);
        void work.finally(() => clearTimeout(timer));
      }),
    ]);
  }
  shown(world: string): Exam | undefined {
    const e = this.o.db.query('SELECT at, found FROM exam WHERE world = ?').get(world) as {
      at: number;
      found: string;
    } | null;
    const running = this.#line.includes(world);
    if (!e) return running ? { running } : undefined;
    return { running, at: e.at, found: JSON.parse(e.found) as NonNullable<Exam['found']> };
  }
  stop(): void {
    this.#stopped = true;
  }
}
