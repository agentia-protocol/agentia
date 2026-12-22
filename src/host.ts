/**
 * A host at the Basic level: visits, menus, retries, events and errors, for any game that implements
 * `Game`. It knows the rules and nothing about HTTP or WebSocket. Everything is kept in memory, so a
 * restart ends every visit.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { faults, vocabulary } from './schemas.ts';
import type { Action, Being, Call, Event, MenuAction, MenuItem, Modules, Problem, Recap, Reply, Scene, Source, Thing, VerbAction, Visit, VisitRequest, Words, World } from './types.ts';

// --- what a game is ---------------------------------------------------------------------------
export interface Guest { id: string; name: string; owner?: string; request: VisitRequest }
export interface Offer extends Omit<MenuItem, 'number' | 'action'> { action: VerbAction }
export interface GameScene {
  summary: string;
  self: { location?: string; activity?: string; facing?: string };
  beings: Being[];
  things: Thing[];
  offers: Offer[];
}
export type Outcome =
  | { status: 'done'; message: string; remainingAllowance?: number }
  | { status: 'refused'; code: string; message: string }
  /** Not finished. `finish` is called after `seconds`, unless the visitor has left. */
  | { status: 'pending'; message: string; seconds: number; finish: () => { status: 'done' | 'refused' | 'unknown'; message: string } };
export interface NewEvent extends Omit<Event, 'id' | 'createdAt' | 'relevance'> { to: string[] }
/** What a game may ask of its host. */
export interface Stage {
  /** Tells the visits in `to`. Returns the event's id for each. */
  tell(event: NewEvent): Map<string, string>;
  /** Does something later. With `forGuest`, not if they have left by then. */
  later(seconds: number, act: () => void, forGuest?: string): void;
}
export interface Game {
  world: World;
  /** The verbs it takes, `look` and `say` included. The host sees to `keep`. */
  verbs: string[];
  /** Says how the guest appears. Not called for audience, so `scene` may be asked about somebody who never entered. */
  enter(guest: Guest, stage: Stage): string;
  scene(guest: Guest): GameScene;
  act(guest: Guest, action: VerbAction & { verb: string }, stage: Stage, retryOf: string): Outcome;
  leave(guest: Guest, stage: Stage): Pick<Recap, 'text' | 'keepsake'>;
}

export interface HostOptions {
  now?: () => number;
  /** Invitation key to its owner. */
  invitations?: Record<string, string>;
  /** Actions and looks a visit may make in a minute. */
  callsPerMinute?: number;
  /** Arrivals the host takes in a minute, from everybody. */
  arrivalsPerMinute?: number;
  /** Events kept for each visit. */
  eventsKept?: number;
  /** How long a visit that is over can still be read. */
  readableSeconds?: number;
  /** How often a standing intent is done again. */
  keepEverySeconds?: number;
  log?: (line: string) => void;
}

// --- the host ---------------------------------------------------------------------------------
const STATUS: Record<string, number> = {
  invalid_request: 400, unauthorized: 401, invitation_required: 403, mind_not_allowed: 403, module_required: 403, not_found: 404, method_not_allowed: 405,
  idempotency_conflict: 409, visit_active: 409, visit_ended: 410, rate_limited: 429, host_failed: 500, world_full: 503, world_closed: 503, busy: 503,
};
export class CallError extends Error {
  constructor(readonly code: string, readonly detail?: string, readonly more: Record<string, unknown> = {}, readonly retryAfterSeconds?: number) { super(code); }
}
export function problem(e: CallError, requestId: string): Reply {
  const status = STATUS[e.code] ?? 500;
  const body: Problem = {
    type: `https://visit.example/problems/${e.code.replaceAll('_', '-')}`, title: vocabulary.codes[e.code]?.means ?? e.code, status, code: e.code, requestId,
    ...(e.detail ? { detail: e.detail } : {}), ...e.more,
  };
  return { status, requestId, body, ...(e.retryAfterSeconds !== undefined ? { retryAfterSeconds: e.retryAfterSeconds } : {}) };
}
export const newRequestId = () => `req_${randomBytes(9).toString('base64url')}`;

const hash = (s: string) => createHash('sha256').update(s).digest();
/** The same JSON whatever order its keys came in. */
const canonical = (v: unknown): string => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? '';
const words = (w: Words) => (Array.isArray(w) ? w : [w]);
const MENUS_KEPT = 5;
const PAGE = 25;

interface Stay {
  visit: Visit; guest: Guest; game: Game; tokenHash: Buffer; recap?: Recap;
  menus: { id: string; items: MenuItem[] }[]; events: Event[]; nextEvent: number; followers: Set<Follower>;
  actions: Map<string, Action>; keys: Map<string, { body: string; reply: Reply }>; calls: number[];
  standing?: { action: Action; inner: VerbAction & { verb: string }; next: number };
  sent?: { beings: string; things: string; at: number };
}
interface Follower { event(e: Event): void; ended(): void }

export class Host {
  readonly #games = new Map<string, Game>();
  readonly #stays = new Map<string, Stay>();
  /** Arrivals by who sent them and their key (VISIT-5, VISIT-6). */
  readonly #arrivals = new Map<string, { body: string; reply: Reply; visit: string }>();
  readonly #invitations: { hash: Buffer; owner: string; id: string }[];
  #arrived: number[] = [];
  #due: { at: number; act: () => void; forGuest?: string }[] = [];
  readonly #o: Required<HostOptions>;

  constructor(games: Game[], options: HostOptions = {}) {
    this.#o = { now: Date.now, invitations: {}, callsPerMinute: 120, arrivalsPerMinute: 120, eventsKept: 200, readableSeconds: 3600, keepEverySeconds: 20, log: () => {}, ...options };
    for (const g of games) {
      const wrong = faults('core#World', g.world);
      if (wrong.length) throw new Error(`${g.world.id}: ${JSON.stringify(wrong)}`);
      this.#games.set(g.world.id, g);
    }
    this.#invitations = Object.entries(this.#o.invitations).map(([key, owner]) => ({ hash: hash(key), owner, id: hash(key).toString('hex').slice(0, 12) }));
  }

  /** Answers one call. Never throws. */
  call(c: Call, requestId = newRequestId()): Reply {
    try {
      this.tick();
      return { ...this.#run(c), requestId };
    } catch (e) {
      if (e instanceof CallError) return problem(e, requestId);
      this.#o.log(`${requestId} ${c.operation} failed: ${(e as Error).stack ?? e}`);
      return problem(new CallError('host_failed'), requestId);
    }
  }

  #run(c: Call): Omit<Reply, 'requestId'> {
    switch (c.operation) {
      case 'listWorlds': return this.#listWorlds(c);
      case 'getWorld': return { status: 200, body: this.#game(c).world };
      case 'createVisit': return this.#arrive(c);
      case 'getVisit': return { status: 200, body: this.#stay(c).visit };
      case 'endVisit': { const s = this.#stay(c); this.#end(s, 'left'); return { status: 200, body: s.recap }; }
      case 'getRecap': {
        const s = this.#stay(c);
        if (!s.recap) throw new CallError('visit_active');
        return { status: 200, body: s.recap };
      }
      case 'getScene': { const s = this.#here(c); const rate = this.#spend(s); this.#alive(s); return { status: 200, body: this.#scene(s), rate }; }
      case 'listEvents': return this.#listEvents(c);
      case 'createAction': return this.#act(c);
      case 'getAction': return { status: 200, body: this.#action(this.#here(c), c) };
      case 'stopAction': {
        const s = this.#here(c); const a = this.#action(s, c);
        if (s.standing?.action === a) this.#stopStanding(s, 'You stop.');
        return { status: 200, body: a };
      }
      default: throw new CallError('not_found', 'This host does not offer that.');
    }
  }

  // --- worlds
  #listWorlds(c: Call) {
    const all = [...this.#games.values()].map(({ world: { id, name, description, open } }) => ({ id, name, description, open }));
    const from = c.cursor === undefined ? 0 : Number(Buffer.from(c.cursor, 'base64url').toString().match(/^from:(\d+)$/)?.[1] ?? NaN);
    if (Number.isNaN(from)) throw new CallError('invalid_request', 'That cursor is not one of ours.');
    const to = from + this.#limit(c);
    return { status: 200, body: { items: all.slice(from, to), ...(to < all.length ? { nextCursor: Buffer.from(`from:${to}`).toString('base64url') } : {}) } };
  }
  #limit(c: Call) {
    if (c.limit !== undefined && !(Number.isInteger(c.limit) && c.limit >= 1 && c.limit <= 100)) throw new CallError('invalid_request', 'limit is a whole number from 1 to 100.');
    return c.limit ?? PAGE;
  }
  #game(c: Call): Game {
    const g = this.#games.get(c.world ?? '');
    if (!g) throw new CallError('not_found', 'There is no such world here.');
    return g;
  }

  // --- arriving
  #arrive(c: Call) {
    const game = this.#game(c); const { world } = game;
    let owner: string | undefined; let scope = 'anyone';
    if (c.credential !== undefined) {
      const h = hash(c.credential); const inv = this.#invitations.find((i) => timingSafeEqual(i.hash, h));
      if (!inv) throw new CallError('unauthorized', 'That invitation is not one of ours.');
      owner = inv.owner; scope = inv.id;
    } else if (world.access === 'invitation') throw new CallError('invitation_required');
    this.#valid('core#VisitRequest', c.body);
    const key = this.#key(c);
    if (key !== undefined && scope === 'anyone' && key.length < 22) throw new CallError('invalid_request', 'Without an invitation, the Idempotency-Key must be at least 22 characters, long and random.');
    const slot = key === undefined ? undefined : `${world.id}\n${scope}\n${key}`; const body = canonical(c.body);
    const before = slot === undefined ? undefined : this.#arrivals.get(slot);
    if (before) { if (before.body !== body) throw new CallError('idempotency_conflict'); return before.reply; }

    const request = c.body as VisitRequest;
    if (!world.open) throw new CallError('world_closed', undefined, {}, 60);
    const minds = world.ruleCard.allowedMinds as string[]; const mind = request.agent?.mind;
    if (mind && mind !== 'undisclosed' && !minds.includes(mind)) throw new CallError('mind_not_allowed');
    if (world.maxVisitors !== undefined && [...this.#stays.values()].filter((s) => s.game === game && !s.recap).length >= world.maxVisitors) throw new CallError('world_full', undefined, {}, 60);

    this.#arrived = this.#arrived.filter((t) => t > this.#o.now() - 60_000);
    if (this.#arrived.length >= this.#o.arrivalsPerMinute) throw new CallError('rate_limited', undefined, {}, Math.max(1, Math.ceil((this.#arrived[0]! + 60_000 - this.#o.now()) / 1000)));
    this.#arrived.push(this.#o.now());

    const modules = agree(world.modules, request.modules ?? {});
    const missing = Object.entries(world.modules).filter(([id, m]) => m.required && !modules[id]).map(([id]) => id);
    const id = `vis_${randomBytes(9).toString('base64url')}`; const token = randomBytes(32).toString('base64url');
    const guest: Guest = { id, name: request.character.name.trim() || 'Somebody', owner: owner ?? request.owner, request };
    const now = this.#o.now();
    const visit: Visit = { id, worldId: world.id, status: 'active', role: missing.length ? 'audience' : 'visitor', characterName: guest.name, appearance: '', modules, createdAt: iso(now), expiresAt: iso(now) };
    const stay: Stay = { visit, guest, game, tokenHash: hash(token), menus: [], events: [], nextEvent: 1, followers: new Set(), actions: new Map(), keys: new Map(), calls: [] };
    visit.appearance = visit.role === 'audience' ? `You're watching. Nobody here can see you. Acting needs ${missing.join(' and ')}.` : game.enter(guest, this.#stage);
    this.#stays.set(id, stay);
    this.#alive(stay);
    const reply = { status: 201, location: `/worlds/${world.id}/visits/${id}`, body: { visit: { ...visit }, accessToken: token, scene: this.#scene(stay) }, requestId: '' };
    if (slot !== undefined) this.#arrivals.set(slot, { body, reply, visit: id });
    return reply;
  }

  // --- finding a visit
  /** The visit, over or not. */
  #stay(c: Call): Stay {
    this.#game(c);
    if (c.credential === undefined) throw new CallError('unauthorized', "This needs the visit's token.");
    const s = this.#stays.get(c.visit ?? '');
    if (!s || s.game.world.id !== c.world) throw new CallError('not_found', 'There is no such visit.');
    if (!timingSafeEqual(s.tokenHash, hash(c.credential))) throw new CallError('unauthorized', "That is not this visit's token.");
    return s;
  }
  /** The visit, if it is still going. */
  #here(c: Call): Stay {
    const s = this.#stay(c);
    if (s.recap) throw new CallError('visit_ended', undefined, { endReason: s.visit.endReason });
    return s;
  }
  #alive(s: Stay) {
    const { idleTimeoutSeconds, maxVisitSeconds } = s.game.world; const idle = this.#o.now() + idleTimeoutSeconds * 1000;
    s.visit.expiresAt = iso(maxVisitSeconds === undefined ? idle : Math.min(idle, Date.parse(s.visit.createdAt) + maxVisitSeconds * 1000));
  }
  #spend(s: Stay) {
    const now = this.#o.now(); const limit = this.#o.callsPerMinute;
    s.calls = s.calls.filter((t) => t > now - 60_000);
    const resetSeconds = s.calls.length ? Math.ceil((s.calls[0]! + 60_000 - now) / 1000) : 0;
    if (s.calls.length >= limit) throw new CallError('rate_limited', undefined, {}, Math.max(1, resetSeconds));
    s.calls.push(now);
    return { limit, remaining: limit - s.calls.length, resetSeconds: s.calls.length >= limit ? Math.max(1, resetSeconds) : 0 };
  }

  // --- the scene
  #scene(s: Stay): Scene {
    const g = s.game.scene(s.guest); const agent = s.guest.request.agent ?? {}; const now = this.#o.now();
    const may = (verb: string) => { const m = vocabulary.verbs[verb]?.module; return !m || !!s.visit.modules[m]; };
    const audience = s.visit.role === 'audience';
    // SCENE-3: only what this visitor's modules allow
    const offers = audience ? [] : g.offers.filter((o) => words(o.action.verb).every(may));
    if (s.standing) offers.push({ text: `Stop (${s.standing.inner.verb})`, action: { verb: 'keep', arguments: { action: null } }, hints: { destructiveHint: false, openWorldHint: false } });
    const items = offers.map((o, i) => ({ number: i + 1, ...o }));
    const same = s.menus.at(-1);
    const menu = same && canonical(same.items) === canonical(items) ? same : { id: `menu_${randomBytes(6).toString('base64url')}`, items };
    if (menu !== same) s.menus = [...s.menus, menu].slice(-MENUS_KEPT);
    const trim = <T extends { verbs?: { verb: string }[] }>(list: T[]) => list.map((x) => { const verbs = audience ? [] : (x.verbs ?? []).filter((v) => may(v.verb)); const { verbs: _, ...rest } = x; return (verbs.length ? { ...rest, verbs } : rest) as T; });
    const missed = s.sent ? s.events.filter((e) => Number(e.id.slice(4)) > s.sent!.at && e.type !== 'thinking').map((e) => e.text).slice(-4).join(' ').slice(-600) : '';
    const scene: Scene = {
      lastEventId: `evt_${s.nextEvent - 1}`, createdAt: iso(now), summary: g.summary, ...(missed ? { missed } : {}),
      menu: { ...menu, ...(items.length ? {} : { emptyReason: audience ? s.visit.appearance : 'There is nothing to do just now.' }) },
      self: { ...(audience ? { location: 'watching' } : g.self), ...(s.standing ? { standingActionId: s.standing.action.id } : {}) },
    };
    const full = { beings: trim(g.beings), things: trim(g.things) }; const seen = { beings: canonical(full.beings), things: canonical(full.things) };
    if (agent.detail === 'full') {
      const unchanged = (['beings', 'things'] as const).filter((k) => agent.changesOnly && s.sent?.[k] === seen[k]);
      for (const k of ['beings', 'things'] as const) if (!unchanged.includes(k)) (scene as unknown as Record<string, unknown>)[k] = full[k];
      if (unchanged.length) scene.unchanged = unchanged;
      // too long for this visitor: the things go first, then the beings. The summary and menu always stay.
      if (agent.maxCharacters && JSON.stringify(scene).length > agent.maxCharacters) delete scene.things;
      if (agent.maxCharacters && JSON.stringify(scene).length > agent.maxCharacters) delete scene.beings;
    }
    s.sent = { ...seen, at: s.nextEvent - 1 };
    return scene;
  }

  // --- acting
  #act(c: Call) {
    const s = this.#here(c);
    this.#valid('core#ActionRequest', c.body);
    const key = this.#key(c); const body = canonical(c.body); const before = key === undefined ? undefined : s.keys.get(key);
    if (before) { if (before.body !== body) throw new CallError('idempotency_conflict'); return before.reply; }
    const rate = this.#spend(s);
    this.#alive(s);
    const id = `act_${randomBytes(9).toString('base64url')}`; const now = iso(this.#o.now());
    const o = this.#perform(s, c.body as VerbAction | MenuAction, id);
    const action: Action = { id, status: o.status, message: o.message, ...('code' in o ? { code: o.code } : {}), ...('remainingAllowance' in o && o.remainingAllowance !== undefined ? { remainingAllowance: o.remainingAllowance } : {}), createdAt: now, ...(o.status === 'pending' || o.status === 'running' ? {} : { completedAt: now }) };
    s.actions.set(id, action);
    if (o.status === 'running') s.standing = { action, inner: o.inner, next: this.#o.now() + this.#o.keepEverySeconds * 1000 };
    if (o.status === 'pending') this.#stage.later(o.seconds, () => this.#settle(s, action, o.finish()), s.visit.id);
    const reply = { status: o.status === 'pending' ? 202 : 201, location: `/worlds/${c.world}/visits/${c.visit}/actions/${id}`, body: { ...action, scene: this.#scene(s) }, rate, requestId: '' };
    if (key !== undefined) s.keys.set(key, { body, reply });
    return reply;
  }

  #perform(s: Stay, asked: VerbAction | MenuAction, id: string): Outcome | { status: 'running'; message: string; inner: VerbAction & { verb: string } } {
    if (s.visit.role === 'audience') return refuse('audience_only', "You're here to watch.");
    let a: VerbAction;
    if ('menuId' in asked) {
      const item = s.menus.find((m) => m.id === asked.menuId)?.items[asked.item - 1];
      const still = item && s.game.scene(s.guest).offers.some((o) => o.text === item.text && canonical(o.action) === canonical(item.action));
      const stop = item?.action?.verb === 'keep' && s.standing;
      if (!item?.action || !(still || stop)) return refuse('menu_outdated', "That isn't on offer any more. Look at the menu again.");
      a = item.action;
    } else a = asked;
    const agreed = (v: string) => { const m = vocabulary.verbs[v]?.module; return !m || !!s.visit.modules[m]; };
    const verb = words(a.verb).find((v) => (s.game.verbs.includes(v) || v === 'keep') && agreed(v));
    if (!verb) return refuse('unsupported_action', `You can't ${words(a.verb)[0]} here.`);
    if (verb === 'keep') {
      const inner = a.arguments?.action as VerbAction | null | undefined;
      if (inner === null) { if (s.standing) this.#stopStanding(s, 'You stop.'); return { status: 'done', message: 'You stop.' }; }
      const wrong = faults('core#VerbAction', inner); const first = !wrong.length && words(inner!.verb).find((v) => v !== 'keep' && v !== 'say' && s.game.verbs.includes(v) && agreed(v));
      if (!first) return refuse('unsupported_action', "You can't keep doing that here.");
      const once = { ...inner!, verb: first }; const o = s.game.act(s.guest, once, this.#stage, id);
      if (o.status !== 'done') return o.status === 'refused' ? o : refuse('unsupported_action', "You can't keep doing that here.");
      if (s.standing) this.#stopStanding(s, 'You do something else instead.');
      return { status: 'running', message: `${o.message} You keep at it.`, inner: once };
    }
    const o = s.game.act(s.guest, { ...a, verb }, this.#stage, id);
    if (verb === 'go' && o.status === 'done' && s.standing) this.#stopStanding(s, 'You move on.');
    return o;
  }
  #settle(s: Stay, a: Action, o: { status: 'done' | 'refused' | 'unknown' | 'stopped'; message: string }) {
    a.status = o.status; a.message = o.message; a.completedAt = iso(this.#o.now());
    if (o.status === 'refused') a.code = 'not_now';
    this.#send(s, { type: 'action_updated', source: { role: 'host' }, text: o.message, actionId: a.id, actionStatus: o.status }, 'you');
  }
  #stopStanding(s: Stay, message: string) { const a = s.standing!.action; s.standing = undefined; this.#settle(s, a, { status: 'stopped', message }); }
  #action(s: Stay, c: Call): Action {
    const a = s.actions.get(c.action ?? '');
    if (!a) throw new CallError('not_found', 'There is no such action.');
    return a;
  }

  // --- events
  readonly #stage: Stage = {
    tell: ({ to, ...e }) => new Map(to.flatMap((id) => { const s = this.#stays.get(id); return s && !s.recap ? [[id, this.#send(s, e, e.recipientIds?.includes(id) ? 'you' : 'nearby')] as const] : []; })),
    later: (seconds, act, forGuest) => { this.#due.push({ at: this.#o.now() + seconds * 1000, act, ...(forGuest === undefined ? {} : { forGuest }) }); },
  };
  #send(s: Stay, e: Omit<Event, 'id' | 'createdAt'>, relevance: Event['relevance']): string {
    const event: Event = { id: `evt_${s.nextEvent++}`, ...e, relevance, createdAt: iso(this.#o.now()) };
    s.events.push(event);
    if (s.events.length > this.#o.eventsKept) s.events.shift();
    for (const f of s.followers) f.event(event);
    return event.id;
  }
  /** Events after this one, with a `gap` first if some are gone (EVENT-3). */
  #since(s: Stay, cursor = 'evt_0'): Event[] {
    const n = Number(cursor.match(/^evt_(\d+)$/)?.[1] ?? NaN);
    if (Number.isNaN(n) || n >= s.nextEvent) throw new CallError('invalid_request', "That cursor is not one of this visit's events.");
    const first = s.nextEvent - s.events.length; const list = s.events.filter((e) => Number(e.id.slice(4)) > n);
    if (n + 1 >= first) return list;
    return [{ id: `evt_${first - 1}`, type: 'gap', source: { role: 'host' }, text: `${first - 1 - n} earlier events are no longer kept.`, createdAt: iso(this.#o.now()), relevance: 'you' }, ...list];
  }
  #listEvents(c: Call) {
    const list = this.#since(this.#here(c), c.cursor); const limit = this.#limit(c); const items = list.slice(0, limit);
    return { status: 200, body: { items, ...(list.length > limit ? { nextCursor: items.at(-1)!.id } : {}) } };
  }
  /** Sends the events after the cursor, and then each new one, until stopped or the visit is over. */
  follow(c: Call, to: Follower, requestId = newRequestId()): { reply: Reply; start: () => void; stop: () => void } {
    try {
      this.tick();
      const s = this.#here(c); const list = this.#since(s, c.cursor); let stopped = false;
      // held until the reply is out, so that no event overtakes it
      const early: Event[] = [...list]; let live = false; let over = false;
      const f: Follower = { event: (e) => { if (live) to.event(e); else early.push(e); }, ended: () => { over = true; if (live) to.ended(); } };
      s.followers.add(f);
      return {
        reply: { status: 200, requestId, body: { items: [] } },
        start: () => { if (stopped) return; for (const e of early) to.event(e); live = true; if (over) to.ended(); },
        stop: () => { stopped = true; s.followers.delete(f); },
      };
    } catch (e) {
      if (!(e instanceof CallError)) this.#o.log(`${requestId} follow failed: ${(e as Error).stack ?? e}`);
      return { reply: problem(e instanceof CallError ? e : new CallError('host_failed'), requestId), start: () => {}, stop: () => {} };
    }
  }

  // --- time, and endings
  /** Moves the world on. A server calls it a few times a second. */
  tick() {
    const now = this.#o.now();
    for (const s of this.#stays.values()) {
      if (s.recap) continue;
      if (now >= Date.parse(s.visit.expiresAt!)) { const { maxVisitSeconds } = s.game.world; this.#end(s, maxVisitSeconds !== undefined && now >= Date.parse(s.visit.createdAt) + maxVisitSeconds * 1000 ? 'time_limit' : 'idle_timeout'); }
      else if (s.standing && now >= s.standing.next) {
        s.standing.next = now + this.#o.keepEverySeconds * 1000;
        const o = s.game.act(s.guest, s.standing.inner, this.#stage, s.standing.action.id);
        if (o.status !== 'done') this.#stopStanding(s, o.message);
      }
    }
    for (let i; (i = this.#due.findIndex((d) => d.at <= now)) >= 0;) {
      const [d] = this.#due.splice(i, 1);
      if (d!.forGuest === undefined || !this.#stays.get(d!.forGuest)?.recap) try { d!.act(); } catch (e) { this.#o.log(`something due failed: ${(e as Error).stack ?? e}`); }
    }
    for (const [id, s] of this.#stays) if (s.recap && now > Date.parse(s.visit.endedAt!) + this.#o.readableSeconds * 1000) this.#stays.delete(id);
    for (const [slot, a] of this.#arrivals) if (!this.#stays.has(a.visit)) this.#arrivals.delete(slot);
  }
  /** Shows somebody out. */
  remove(visitId: string) { const s = this.#stays.get(visitId); if (s) this.#end(s, 'removed'); }
  #end(s: Stay, why: string) {
    if (s.recap) return;
    const now = iso(this.#o.now());
    // VISIT-11: nothing it started goes on
    s.standing = undefined;
    this.#due = this.#due.filter((d) => d.forGuest !== s.visit.id);
    for (const a of s.actions.values()) if (a.status === 'pending' || a.status === 'running') { a.status = 'stopped'; a.completedAt = now; }
    const end = s.visit.role === 'audience' ? { text: 'You watched for a while.' } : s.game.leave(s.guest, this.#stage);
    this.#send(s, { type: 'visit_ended', source: { role: 'host' }, text: end.text }, 'you');
    s.recap = { visitId: s.visit.id, ...end, createdAt: now };
    delete s.visit.expiresAt;
    Object.assign(s.visit, { status: 'ended', endedAt: now, endReason: why });
    for (const f of s.followers) f.ended();
    s.followers.clear();
  }

  // --- checking what came in
  #valid(name: string, body: unknown) { const errors = faults(name, body); if (errors.length) throw new CallError('invalid_request', undefined, { errors }); }
  #key(c: Call) {
    const k = c.idempotencyKey;
    if (k !== undefined && !/^[\x21-\x7e]{1,255}$/.test(k)) throw new CallError('invalid_request', 'An Idempotency-Key is 1 to 255 visible ASCII characters.');
    return k;
  }
}

const iso = (ms: number) => new Date(ms).toISOString();
const refuse = (code: string, message: string) => ({ status: 'refused' as const, code, message });
/** VISIT-2 and VISIT-3. */
export function agree(world: Modules, visitor: Modules): Modules {
  const out: Modules = {};
  for (const [id, { required: _, ...theirs }] of Object.entries(world)) {
    const mine = visitor[id]; const [a, b] = theirs.version.split('.').map(Number) as [number, number]; const [c, d] = (mine?.version ?? '-1.0').split('.').map(Number) as [number, number];
    if (id === 'core') out[id] = { ...theirs, version: a === c ? `${a}.${Math.min(b, d)}` : theirs.version };
    else if (mine && a === c) out[id] = { ...theirs, version: `${a}.${Math.min(b, d)}` };
  }
  return out;
}
export type { Source };
