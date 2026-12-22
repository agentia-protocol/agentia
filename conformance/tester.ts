/** What a check has to work with: calls whose every answer is held against the schemas, and visits that get tidied up. */
import { HttpConnection, WebSocketConnection, type Connection } from '../src/client.ts';
import { faults, vocabulary } from '../src/schemas.ts';
import type { Call, Event, MenuItem, Modules, Reply, Scene, Visit, World } from '../src/types.ts';

export class Skip extends Error {}
export class Broken extends Error {}
export interface Options { invitation?: string; /** Longest wait for a visit to time out. */ patienceSeconds?: number; /** False: never say anything to a resident. */ speak?: boolean }
export interface Me { visit: string; credential: string }
export interface Arrival { me: Me; visit: Visit; scene: Scene }
type Body = Record<string, unknown>;

const ANSWERS: Record<string, string> = { getWorld: 'core#World', createVisit: 'core#VisitCreated', getVisit: 'core#Visit', endVisit: 'core#Recap', getRecap: 'core#Recap', getScene: 'core#Scene', createAction: 'core#Action', getAction: 'core#Action', stopAction: 'core#Action' };
const LISTS: Record<string, string> = { listWorlds: 'core#WorldSummary', listEvents: 'core#Event' };

export class Tester {
  /** What didn't match its schema (CONNECT-5). */
  readonly mismatches = new Set<string>();
  answers = 0;
  readonly #here: Me[] = [];
  constructor(readonly http: HttpConnection, readonly webSocketUrl: string | undefined, readonly world: World, readonly options: Options) {}

  expect(ok: unknown, otherwise: string): asserts ok { if (!ok) throw new Broken(otherwise); }
  skip(why: string): never { throw new Skip(why); }

  async call(c: Omit<Call, 'world'> & { world?: string }, over: Connection = this.http): Promise<Reply> {
    const call = { world: this.world.id, ...c };
    for (let tries = 0; ; tries++) {
      const r = await over.call(call);
      if (r.status === 429 && tries < 2 && (r.retryAfterSeconds ?? 1) <= 60) { await Bun.sleep((r.retryAfterSeconds ?? 1) * 1000); continue; }
      this.match(c.operation, r);
      return r;
    }
  }
  match(operation: string, r: Reply) {
    this.answers++;
    const note = (shape: string, v: unknown) => { for (const f of faults(shape, v)) this.mismatches.add(`${operation} ${r.status}: ${f.pointer} ${f.detail} (${shape})`); };
    if (r.status >= 400) note('core#Problem', r.body);
    else if (ANSWERS[operation]) note(ANSWERS[operation], r.body);
    else if (LISTS[operation]) { if (Array.isArray(r.body?.items)) for (const i of r.body.items) note(LISTS[operation], i); else this.mismatches.add(`${operation} ${r.status}: no list of items`); }
  }

  /** Every module the world has, as a visitor would ask for them. */
  allModules(): Modules { return Object.fromEntries(Object.entries(this.world.modules).map(([id, m]) => [id, { version: m.version }])); }
  tryArriving(more: Body = {}, idempotencyKey?: string, over?: Connection, invitation = this.options.invitation) {
    return this.call({ operation: 'createVisit', ...(invitation ? { credential: invitation } : {}), ...(idempotencyKey ? { idempotencyKey } : {}), body: { agent: { mind: 'script', detail: 'full' }, character: { name: 'Checker' }, modules: this.allModules(), ...more } }, over).then((r) => { this.remember(r); return r; });
  }
  remember(r: Reply) { if (r.status === 201 && r.body?.visit?.id && r.body.accessToken) this.#here.push({ visit: r.body.visit.id, credential: r.body.accessToken }); }
  async arrive(more: Body = {}): Promise<Arrival> {
    const r = await this.tryArriving(more);
    if (['world_closed', 'world_full', 'mind_not_allowed', 'module_required'].includes(r.body?.code)) this.skip(`couldn't get in: ${r.body.code}`);
    this.expect(r.status === 201 && r.body?.visit?.id && r.body.accessToken && r.body.scene, `arriving answered ${say(r)}`);
    return { me: { visit: r.body.visit.id, credential: r.body.accessToken }, visit: r.body.visit, scene: r.body.scene };
  }
  /** Somebody who can only watch, if this world lets anyone be that. */
  async watch(): Promise<Arrival> {
    if (!this.needs().length) this.skip('this world needs no module, so nobody is audience');
    const r = await this.tryArriving({ modules: { core: { version: '1.0' } } });
    if (r.body?.code === 'module_required') this.skip('this world turns people away instead of letting them watch');
    this.expect(r.status === 201, `arriving answered ${say(r)}`);
    return { me: { visit: r.body.visit.id, credential: r.body.accessToken }, visit: r.body.visit, scene: r.body.scene };
  }
  needs() { return Object.entries(this.world.modules).filter(([id, m]) => id !== 'core' && m.required).map(([id]) => id); }
  act(me: Me, body: Body, idempotencyKey?: string, over?: Connection) { return this.call({ operation: 'createAction', ...me, body, ...(idempotencyKey ? { idempotencyKey } : {}) }, over); }

  /** Things to do that say they can't destroy anything or reach outside the world, and that cost nobody an answer. */
  harmless(s: Scene): MenuItem[] { return s.menu.items.filter((i) => i.action && i.hints?.destructiveHint === false && i.hints.openWorldHint === false && !['say', 'keep', 'try'].includes(first(i.action.verb))); }
  speaks(why = 'it was told not to speak') {
    if (!this.world.modules.speech) this.skip("this world doesn't have speech");
    if (this.options.speak === false) this.skip(why);
  }
  async events(me: Me, cursor: string, limit = 100): Promise<Event[]> {
    const all: Event[] = [];
    for (let c: string | undefined = cursor, n = 0; c !== undefined && n < 50; n++) {
      const r: Reply = await this.call({ operation: 'listEvents', ...me, cursor: c, limit });
      this.expect(r.status === 200 && Array.isArray(r.body?.items), `reading events after ${c} answered ${say(r)}`);
      all.push(...r.body.items); c = r.body.nextCursor;
    }
    return all;
  }
  /** Follows until there are `n` events, or it has been quiet for too long. */
  async hear(me: Me, cursor: string, n: number, over: Connection = this.http): Promise<Event[]> {
    const got: Event[] = []; let enough = () => {}; const found = new Promise<void>((ok) => { enough = ok; });
    const f = await over.follow({ operation: 'listEvents', world: this.world.id, ...me, cursor }, (e) => { got.push(e); if (got.length >= n) enough(); });
    this.expect(f.reply.status === 200, `following events answered ${say(f.reply)}`);
    if (n) await Promise.race([found, f.done.catch(() => {}), Bun.sleep(4000)]);
    f.stop();
    for (const e of got) for (const x of faults('core#Event', e)) this.mismatches.add(`followed event: ${x.pointer} ${x.detail} (core#Event)`);
    return got;
  }
  /** A visit in which a few things happened, if anything can. */
  async lively(): Promise<Arrival & { halfway: Scene; before: Event[]; events: Event[] }> {
    const a = await this.arrive();
    if (a.visit.role === 'audience') this.skip('only watching is possible');
    const some = async (n: number) => { for (let i = 0; i < n; i++) { const s = await this.scene(a.me); const item = this.harmless(s)[i]; if (item) await this.act(a.me, { menuId: s.menu.id, item: item.number }); } };
    const talk = async (text: string) => { if (this.world.modules.speech && this.options.speak !== false) await this.act(a.me, { verb: 'say', arguments: { text } }); };
    await talk('Hello.'); await some(1);
    const before = await this.events(a.me, a.scene.lastEventId); const halfway = await this.scene(a.me);
    await some(3); await talk('What is there to do here?');
    // somebody else's coming and going is an event too
    const other = await this.arrive({ character: { name: 'Second checker' } }).catch(() => undefined);
    if (other) await this.call({ operation: 'endVisit', ...other.me });
    await Bun.sleep(300);
    const events = await this.events(a.me, a.scene.lastEventId);
    if (events.length < 2) this.skip('too little happened to tell');
    return { ...a, halfway, before, events };
  }
  async scene(me: Me, over?: Connection): Promise<Scene> {
    const r = await this.call({ operation: 'getScene', ...me }, over);
    this.expect(r.status === 200, `looking around answered ${say(r)}`);
    return r.body;
  }
  async webSocket(): Promise<WebSocketConnection> {
    if (!this.webSocketUrl) this.skip("this host doesn't offer WebSocket");
    return WebSocketConnection.open(this.webSocketUrl);
  }
  /** Leaves everything it arrived in. */
  async tidy() { for (const me of this.#here.splice(0)) await this.http.call({ operation: 'endVisit', world: this.world.id, ...me }).catch(() => {}); }
}

export const first = (w: string | string[]) => (Array.isArray(w) ? w[0]! : w);
export const say = (r: Reply) => `${r.status}${r.body?.code ? ` ${r.body.code}` : ''}`;
export const longKey = () => `check-${crypto.randomUUID()}`;
export const moduleOf = (verb: string) => vocabulary.verbs[verb]?.module;
