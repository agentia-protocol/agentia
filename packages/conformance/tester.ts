/** What a check has to work with: calls whose every answer is held against the schemas, and visits that get tidied up. */
import { randomInt } from 'node:crypto';
import { HttpConnection, WebSocketConnection, type Connection, type Fetch } from 'visit/client';
import type { TestHome } from './home.ts';
import { faults, operations, vocabulary } from 'visit/schemas';
import type { Call, Event, MenuItem, Modules, Reply, Scene, Service, Visit, World } from 'visit/types';

/** Why a rule wasn't checked. Only the last two leave something unknown about the world. */
export type Gap =
  /** The world has nothing that the rule is about, so there is nothing to see. */
  | 'not_there'
  /** It takes an invitation, a key or room, and the tool had none. */
  | 'no_way_in'
  /** It may be there. The tool wasn't shown it, was told to leave it alone, or didn't wait long enough. */
  | 'not_seen';
export class Skip extends Error { constructor(why: string, readonly gap: Gap = 'not_seen') { super(why); } }
export class Broken extends Error {}
/** The issuer wouldn't give a token. */
export class NoToken extends Error {}
export interface Options {
  /** The tool itself, as the home this world was set up with. */
  home?: TestHome;
  /** Signs in as whoever runs the world. The secret is only ever sent to this issuer. */
  client?: { issuer: string; id: string; secret: string };
  /** Stops the host dead, and starts it again. Returns once it answers. */
  restart?: () => Promise<void>;
  /** How to get past the world's door: which way, and what to answer, by the name of each field. */
  door?: { way?: string; answers: Record<string, string> };
  /** A one-time invitation that nobody has used (SEAL-4). */
  once?: string;
  /** Instead of `fetch`, for an address that a stranger gave. */
  fetch?: Fetch;
  /** Only over HTTP. */
  httpOnly?: boolean;
  invitation?: string; /** Longest wait for a visit to time out. */ patienceSeconds?: number; /** False: never say anything to a resident. */ speak?: boolean }
export interface Me { visit: string; credential: string }
export interface Arrival { me: Me; visit: Visit; scene: Scene }
type Body = Record<string, unknown>;

const ANSWERS: Record<string, string> = { getWorld: 'core#World', createVisit: 'core#VisitCreated', getVisit: 'core#Visit', endVisit: 'core#Recap', getRecap: 'core#Recap', getScene: 'core#Scene', createAction: 'core#Action', getAction: 'core#Action', stopAction: 'core#Action',
  createLiveTicket: 'live#LiveTicket', createLiveSession: 'live#LiveSession',
  createRemoval: 'home#Removal', getDoor: 'door#Door', createKnock: 'door#KnockCreated', getKnock: 'door#Knock', createKnockAnswer: 'door#Knock',
  getHost: 'service#Host', getVisitRecord: 'service#VisitRecord', createInvitation: 'core#InvitationCreated', getInvitation: 'core#Invitation', revokeInvitation: 'core#Invitation', createInvitationKey: 'service#InvitationKeyCreated',
};
const LISTS: Record<string, string> = { listWorlds: 'core#WorldSummary', listEvents: 'core#Event', listVisits: 'core#Visit', listActions: 'core#Action', listInvitations: 'core#Invitation', listAuditRecords: 'service#AuditRecord' };

/** A stack trace, a path on the host's own disk, a query, or where a program broke. */
const INSIDES = /\bat [\w.<>$ ]+ \(?[^\s()]+:\d+:\d+|Traceback \(most recent|node_modules|(?:^|[\s"'(=])\/(?:usr|home|Users|var|opt|srv|app|root|etc|tmp)\/|\b[A-Z]:\\\\|\bSELECT\b.+\bFROM\b|\bINSERT INTO\b|\bDELETE FROM\b|\bUPDATE\b.+\bSET\b|\bSQLITE_|\b(?:Type|Reference|Syntax|Null\w*)Error:|Exception in thread/;

export class Tester {
  /** What didn't match its schema (CONNECT-5). */
  readonly mismatches = new Set<string>();
  /** Statuses a call's page doesn't list (ERROR-1), and the slowest answer (RELY-2). */
  readonly unlisted = new Set<string>();
  /** Errors that show how the host is built (ERROR-2). */
  readonly leaks = new Set<string>();
  slowest = { seconds: 0, operation: '' };
  answers = 0;
  offersWebSocket = false;
  /** It was let in at least once. */
  inside = false;
  /** How to hang up each live connection. */
  readonly lines = new Set<() => void>();
  readonly #invited: string[] = [];
  readonly #tokens = new Map<string, string>();
  readonly #here: Me[] = [];
  /** What each arrival came with, so that the same one sent again comes with the same. */
  readonly #came = new Map<string, string>();
  #doorKey?: string;
  constructor(readonly http: HttpConnection, readonly webSocketUrl: string | undefined, readonly world: World, readonly options: Options, readonly service?: Service) {}

  expect(ok: unknown, otherwise: string): asserts ok { if (!ok) throw new Broken(otherwise); }
  skip(why: string, gap?: Gap): never { throw new Skip(why, gap); }

  async call(c: Omit<Call, 'world'> & { world?: string }, over: Connection = this.http): Promise<Reply> {
    const call = { world: this.world.id, ...c };
    for (let tries = 0; ; tries++) {
      const from = performance.now(); const r = await over.call(call); const seconds = (performance.now() - from) / 1000;
      if (seconds > this.slowest.seconds) this.slowest = { seconds, operation: c.operation };
      if (r.status === 429 && tries < 2 && (r.retryAfterSeconds ?? 1) <= 60) { await Bun.sleep((r.retryAfterSeconds ?? 1) * 1000); continue; }
      this.match(c.operation, r);
      return r;
    }
  }
  match(operation: string, r: Reply) {
    this.answers++;
    if (!operations.find((o) => o.id === operation)?.statuses.includes(r.status)) this.unlisted.add(`${operation} answered ${r.status}`);
    const note = (shape: string, v: unknown) => { for (const f of faults(shape, v)) this.mismatches.add(`${operation} ${r.status}: ${f.pointer} ${f.detail} (${shape})`); };
    const said = r.status >= 400 ? JSON.stringify([r.body?.title, r.body?.detail, r.body?.errors]) : ''; const leak = INSIDES.exec(said); if (leak) this.leaks.add(`${operation} ${r.status} says “${said.slice(Math.max(0, leak.index - 20), leak.index + 80)}”`);
    if (r.status >= 400) note('core#Problem', r.body);
    else if (operation === 'createKnock' && r.status === 200) note('door#KnockSettled', r.body);
    else if (r.status === 204) return;
    else if (ANSWERS[operation]) note(ANSWERS[operation], r.body);
    else if (LISTS[operation]) { if (Array.isArray(r.body?.items)) for (const i of r.body.items) note(LISTS[operation], i); else this.mismatches.add(`${operation} ${r.status}: no list of items`); }
  }

  /** Every module the world has, as a visitor would ask for them. */
  allModules(): Modules { return Object.fromEntries(Object.entries(this.world.modules).map(([id, m]) => [id, { version: m.version }])); }
  /** Nothing it was given gets it in. */
  get locked() { return this.world.access === 'invitation' && !this.options.invitation && !this.#comesBy(); }
  #comesBy() { const { modules, access } = this.world; if (access !== 'invitation' || this.options.invitation) return undefined; return modules.home && this.options.home ? 'home' : modules.door && this.options.door ? 'door' : undefined; }
  /** What to arrive with: the invitation, or a new pass, or an entry from the door. */
  async wayIn(name = 'Checker', idempotencyKey?: string): Promise<string | undefined> {
    const by = this.#comesBy(); if (!by) return this.options.invitation;
    const had = idempotencyKey && this.#came.get(idempotencyKey); if (had) return had;
    const got = by === 'home' ? await this.options.home!.sign(this.world.url, { claims: { character: { id: `char_${Bun.hash(name).toString(36)}`, name } } }) : (await this.throughDoor(name)).entry!;
    if (idempotencyKey) this.#came.set(idempotencyKey, got); return got;
  }
  /** Knocks, and gives the answers it was given. */
  async throughDoor(name: string): Promise<{ id: string; status: string; entry?: string; key?: string; entryExpiresAt?: string }> {
    const { door } = this.options; if (!door) this.skip("it wasn't told how to get past the door (see VISIT_DOOR)", 'no_way_in');
    const r = await this.call({ operation: 'createKnock', body: { character: { name }, ...(door.way ? { wayId: door.way } : {}) }, ...(this.#doorKey ? { credential: this.#doorKey } : {}) }); if (r.status === 200) this.skip(`it was turned away at the door: ${r.body.knock?.message ?? r.body.knock?.status}`, 'no_way_in'); this.expect(r.status === 201, `knocking answered ${say(r)}`);
    const k = await this.answerDoor(r.body.knock, r.body.knockToken); if (k.status !== 'open') this.skip(`couldn't get past the door: ${k.message ?? k.ask?.text ?? k.status}`, 'no_way_in'); this.#doorKey = k.key; return k;
  }
  /** As far as the answers go, or as many steps as it is told. */
  async answerDoor(k: any, token: string, steps = 10): Promise<any> {
    const { answers } = this.options.door!;
    for (let n = 0; n < steps && k.status === 'waiting'; n++) {
      const fields: { name: string }[] = k.ask.form === 'fields' ? k.ask.fields : []; if (!fields.length || k.ask.problem || !fields.every((f) => answers[f.name] !== undefined)) return k;
      const r = await this.call({ operation: 'createKnockAnswer', knock: k.id, credential: token, body: { askId: k.ask.id, fields: Object.fromEntries(fields.map((f) => [f.name, answers[f.name]!])) } }); this.expect(r.status === 200, `answering at the door answered ${say(r)}`); k = r.body;
    }
    return k;
  }
  async tryArriving(more: Body = {}, idempotencyKey?: string, over?: Connection, invitation?: string, file?: Uint8Array) {
    invitation ??= await this.wayIn((more.character as { name?: string } | undefined)?.name, idempotencyKey);
    return this.call({ operation: 'createVisit', ...(file ? { file } : {}), ...(invitation ? { credential: invitation } : {}), ...(idempotencyKey ? { idempotencyKey } : {}), body: { agent: { mind: 'script', detail: 'full' }, character: { name: 'Checker' }, modules: this.allModules(), ...more } }, over).then((r) => { this.remember(r); return r; });
  }
  remember(r: Reply) { if (r.status === 201 && r.body?.visit?.id && r.body.accessToken) { this.inside = true; this.#here.push({ visit: r.body.visit.id, credential: r.body.accessToken }); } }
  async arrive(more: Body = {}): Promise<Arrival> {
    const r = await this.tryArriving(more);
    if (['world_closed', 'world_full', 'mind_not_allowed', 'module_required'].includes(r.body?.code)) this.skip(`couldn't get in: ${r.body.code}`, 'no_way_in');
    this.expect(r.status === 201 && r.body?.visit?.id && r.body.accessToken && r.body.scene, `arriving answered ${say(r)}`);
    return { me: { visit: r.body.visit.id, credential: r.body.accessToken }, visit: r.body.visit, scene: r.body.scene };
  }
  /** Somebody who can only watch, if this world lets anyone be that. */
  async watch(): Promise<Arrival> {
    if (!this.needs().length) this.skip('this world needs no module, so nobody is audience', 'not_there');
    const r = await this.tryArriving({ modules: { core: { version: '1.0' } } });
    if (r.body?.code === 'module_required') this.skip('this world turns people away instead of letting them watch', 'not_there');
    this.expect(r.status === 201, `arriving answered ${say(r)}`);
    return { me: { visit: r.body.visit.id, credential: r.body.accessToken }, visit: r.body.visit, scene: r.body.scene };
  }
  needs() { return Object.entries(this.world.modules).filter(([id, m]) => id !== 'core' && m.required).map(([id]) => id); }
  act(me: Me, body: Body, idempotencyKey?: string, over?: Connection) { return this.call({ operation: 'createAction', ...me, body, ...(idempotencyKey ? { idempotencyKey } : {}) }, over); }

  /** Things to do that say they can't destroy anything or reach outside the world, and that cost nobody an answer. */
  harmless(s: Scene): MenuItem[] { return s.menu.items.filter((i) => i.action && i.hints?.destructiveHint === false && i.hints.openWorldHint === false && !['say', 'keep', 'try'].includes(first(i.action.verb))); }
  speaks(why = 'it was told not to speak') {
    if (!this.world.modules.speech) this.skip("this world doesn't have speech", 'not_there');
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
    // the scene before the events: whatever happens between the two is then in both, and not lost. But it would also hide a place to follow from that is
    // too late, so look again until nothing did
    const sofar = () => this.events(a.me, a.scene.lastEventId); let was = await sofar(); let halfway = await this.scene(a.me); let before = await sofar();
    for (let i = 0; i < 5 && before.length !== was.length; i++) { was = before; halfway = await this.scene(a.me); before = await sofar(); }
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
    if (!this.webSocketUrl) { if (this.options.httpOnly && this.offersWebSocket) this.skip('it was told to keep to HTTP'); this.skip("this host doesn't offer WebSocket", 'not_there'); }
    return WebSocketConnection.open(this.webSocketUrl);
  }
  /** An access token with these scopes, straight from the issuer it was told to trust. */
  async token(scopes: string[], resource = this.http.url): Promise<string> {
    const { client } = this.options; if (!client) this.skip('it was given no way to sign in', 'no_way_in');
    const want = `${scopes.join(' ')}\n${resource}`; const had = this.#tokens.get(want); if (had) return had;
    const about: any = await (await fetch(`${client.issuer}/.well-known/oauth-authorization-server`, { signal: AbortSignal.timeout(10_000) })).json();
    if (about.issuer !== client.issuer || new URL(about.token_endpoint).origin !== new URL(client.issuer).origin) throw new Error("the issuer's own description doesn't match it");
    const r = await fetch(about.token_endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { Authorization: `Basic ${btoa(`${encodeURIComponent(client.id)}:${encodeURIComponent(client.secret)}`)}` }, body: new URLSearchParams({ grant_type: 'client_credentials', scope: scopes.join(' '), resource }) });
    const got: any = await r.json(); if (!r.ok || !got.access_token) throw new NoToken(got.error ?? String(r.status));
    this.#tokens.set(want, got.access_token);
    return got.access_token;
  }
  async invite(token: string): Promise<{ id: string; key: string; requestId: string }> {
    const r = await this.call({ operation: 'createInvitation', credential: token, idempotencyKey: longKey(), body: { owner: 'Checker' } });
    this.expect(r.status === 201 && r.body.key, `inviting somebody answered ${say(r)}`);
    this.#invited.push(r.body.invitation.id);
    return { id: r.body.invitation.id, key: r.body.key, requestId: r.requestId };
  }
  /** Every item of a list, a few at a time. */
  async all(c: Omit<Call, 'world'>, limit: number, pages = 200): Promise<any[]> {
    const got: any[] = [];
    for (let cursor: string | undefined, n = 0; n < pages; n++) {
      const r: Reply = await this.call({ ...c, limit, ...(cursor ? { cursor } : {}) });
      this.expect(r.status === 200, `${c.operation} answered ${say(r)}`); this.expect(r.body.items.length <= limit, `${c.operation} gave ${r.body.items.length} when asked for ${limit}`);
      got.push(...r.body.items); cursor = r.body.nextCursor;
      if (!cursor) break;
    }
    return got;
  }
  /** Hangs up, leaves everything it arrived in, and takes back every invitation. */
  async tidy() {
    for (const end of this.lines) end(); this.lines.clear();
    if (this.#invited.length) { const token = await this.token(['invitations:write']).catch(() => undefined); for (const invitation of this.#invited.splice(0)) await this.http.call({ operation: 'revokeInvitation', world: this.world.id, invitation, credential: token }).catch(() => {}); }
    for (const me of this.#here.splice(0)) await this.http.call({ operation: 'endVisit', world: this.world.id, ...me }).catch(() => {}); }
}

export const first = (w: string | string[]) => (Array.isArray(w) ? w[0]! : w);
export const say = (r: Reply) => `${r.status}${r.body?.code ? ` ${r.body.code}` : ''}`;
export const longKey = () => `check-${crypto.randomUUID()}`;
/** A made-up word, for finding again what this run said. */
export const letters = (n: number) => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz'[randomInt(26)]).join('');
export const moduleOf = (verb: string) => vocabulary.verbs[verb]?.module;
