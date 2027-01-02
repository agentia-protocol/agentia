/**
 * A host: visits, menus, retries, events and errors, for any game that implements `Game`. It knows the rules
 * and nothing about HTTP or WebSocket. With a store, `about` and an issuer it can meet the Production level.
 * Without them it is a Basic host that forgets everything when it stops.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { AVATARS, AvatarRefused, avatarModule, fromFile, fromWardrobe, type AvatarSettings, type Wardrobe, type Worn } from './avatar.ts';
import { readOffer } from './sdp.ts';
import { askHomeDoor, Doors, ENTRY_SECONDS, asWay, settled, type Admission, type Way } from './door.ts';
import { LiveSessions, type LiveLimits, type LiveSessionRequest, type LiveWorld } from './live.ts';
import { faults, vocabulary } from './schemas.ts';
import { Seals } from './seal.ts';
import { asLocks, inWords, readWay, type StoredWay } from './ways.ts';
import type { Item, Store } from './store.ts';
import type { Action, AuditRecord, Avatar, Being, Body, BodyFit, Call, DoorLook, Effect, Event, Invitation, KnockRequest, MenuAction, MenuItem, Modules, PassLimits, Perception, Placement, Problem, Recap, Reply, Scene, Service, Span, Thing, Verb, VerbAction, Visit, VisitRequest, Words, World } from './types.ts';

// --- what a game is ---------------------------------------------------------------------------
export type { BodyFit };
export interface Guest { id: string; name: string; owner?: string; /** The host knows the owner. Otherwise `owner` is only what they wrote. */ ownerVerified?: boolean; /** The same each time they come back, in a world that `remembers`. Two visits at once can have the same one. */ characterId?: string; /** Without its `returnToken`. */ request: VisitRequest; /** What they sent, if the `body` module was agreed. */ body?: Body; /** What they look like, if the `avatar` module was agreed and they asked for one. */ avatar?: Avatar; /** What was agreed. Missing for a visit kept by an older version. */ modules?: Visit['modules'] }
export interface Offer extends Omit<MenuItem, 'number' | 'action'> { action: VerbAction }
export interface GameScene {
  summary: string;
  /** `verbs`: what can be done that isn't with anything in particular. */
  self: { location?: string; activity?: string; facing?: string; placement?: Placement; verbs?: Verb[] };
  beings: Being[];
  things: Thing[];
  /** Quick picks. Not the limit of what can be done. */
  offers: Offer[];
}
/** `mentions`, here and below: the visitors named in the text, so that their names can be taken out if they ask to be erased. */
export type Outcome =
  | { status: 'done'; message: string; remainingAllowance?: number; mentions?: string[] }
  | { status: 'refused'; code: string; message: string; neededEffects?: Effect[] }
  /** Not finished. `finish` is called after `seconds`, unless the visitor has left or the host has restarted. */
  | { status: 'pending'; message: string; mentions?: string[]; seconds: number; finish: () => { status: 'done' | 'refused' | 'unknown'; message: string } };
/**
 * What a visitor's own words would be here, before any of it happens. `effects` is everything it would do beyond what
 * can be put right inside the world. The host calls `act` only if the visitor allowed them all.
 */
export type Attempt = { effects: Effect[]; why?: string; act: (stage: Stage) => Outcome } | { code: string; message: string };
export interface NewEvent extends Omit<Event, 'id' | 'createdAt' | 'relevance'> { to: string[]; mentions?: string[] }
/** What a game may ask of its host. */
export interface Stage {
  /** Tells the visits in `to`. A `perception` is one visitor's, so tell each on its own. Returns the event's id for each. */
  tell(event: NewEvent): Map<string, string>;
  /** Does something later. With `forGuest`, not if they have left by then. A restart forgets it. */
  later(seconds: number, act: () => void, forGuest?: string): void;
}
export interface Game {
  /** Without its `url`, which depends on where it is served. */
  world: Omit<World, 'url'>;
  /** What its door looks like from outside, for whoever draws a way here. `model`: the file itself, a `.glb`, which the host serves (modules/places.md). */
  door?: { look: DoorLook; model?: Uint8Array };
  /** What a visitor can wear, for a world that draws them. With it the world has the `avatar` module, which the host writes (modules/avatar.md). The host puts what somebody wears on them in the scene. */
  avatars?: { wardrobe: Wardrobe; settings?: AvatarSettings; /** False: only what is in the wardrobe. */ files?: boolean };
  /** Gives each visitor a `returnToken`, so that `characterId` is the same when they come back. The rule card can't say `retention: nothing`. */
  remembers?: boolean;
  /** The verbs it takes, `look` and `say` included. The host sees to `keep`, and `attempt` to `try`. */
  verbs: string[];
  /** Says how the guest appears, and what became of a body they sent. Not called for audience, so `scene` may be asked about somebody who never entered. */
  enter(guest: Guest, stage: Stage): string | { appearance: string; bodyFit?: BodyFit[] };
  scene(guest: Guest): GameScene;
  act(guest: Guest, action: VerbAction & { verb: string }, stage: Stage, retryOf: string): Outcome;
  /** The referee for `try`, for a world whose `kinds` list it. It changes nothing, and gives the words to nobody else. */
  attempt?(guest: Guest, text: string): Attempt;
  leave(guest: Guest, stage: Stage): Pick<Recap, 'text' | 'keepsake'> & { mentions?: string[] };
  /** Eyes and ears, for a world with the `live` module. */
  live?: LiveWorld;
  /** Everything it has to remember, as JSON. With both of these, visits carry on after a restart. */
  save?(): unknown;
  restore?(state: unknown): void;
  /** Takes somebody's name and words out of what it remembers. */
  forget?(guest: { id: string; name: string; characterId?: string }): void;
}

export interface HostOptions {
  now?: () => number;
  /** Invitation key to its owner, for every world here. One that is taken out stops working when the host starts again, with any key it was given since, and its visitors are shown out. */
  invitations?: Record<string, string>;
  /** Whose word each world takes for who may come in: a world's id, to the address of its owner's home. Those worlds have the `home` module. */
  homes?: Record<string, string>;
  /** The ways into each world that keeps its own door, by its id. Those worlds have the `door` module. One with a home and no ways here leaves its door to that home. */
  doors?: Record<string, Way[]>;
  limits?: Partial<Service['limits']>;
  retention?: Partial<Service['retention']>;
  /** What `GET /host` says besides the limits. Without it, that call isn't offered. */
  about?: Pick<Service, 'level' | 'operator' | 'securityContactUrl' | 'privacyPolicyUrl' | 'timeouts'>;
  store?: Store;
  /** Long and random. The first is used from now on, and the others go on working for what they made. */
  secrets?: string[];
  /** Events kept for each visit. */
  eventsKept?: number;
  /** How often a standing intent is done again. */
  keepEverySeconds?: number;
  /** For worlds with the `live` module. */
  live?: Partial<LiveLimits>;
  log?: (line: string) => void;
  onSpan?: (span: Span) => void;
}

// --- errors -----------------------------------------------------------------------------------
const STATUS: Record<string, number> = {
  invalid_request: 400, unauthorized: 401, insufficient_scope: 403, invitation_required: 403, mind_not_allowed: 403, not_welcome: 403, seal_invalid: 401, module_required: 403, not_found: 404, method_not_allowed: 405,
  idempotency_conflict: 409, visit_active: 409, visit_ended: 410, rate_limited: 429, host_failed: 500, world_full: 503, avatar_refused: 400, too_many_visits: 409, world_closed: 503, busy: 503,
};
export class CallError extends Error {
  constructor(readonly code: string, readonly detail?: string, readonly more: Record<string, unknown> = {}, readonly retryAfterSeconds?: number, readonly rate?: Reply['rate']) { super(code); }
}
export function problem(e: CallError, requestId: string): Reply {
  const status = STATUS[e.code] ?? 500;
  const body: Problem = {
    type: `https://visit.example/problems/${e.code.replaceAll('_', '-')}`, title: vocabulary.codes[e.code]?.means ?? e.code, status, code: e.code, requestId,
    ...(e.detail ? { detail: e.detail } : {}), ...e.more,
  };
  return { status, requestId, body, ...(e.retryAfterSeconds !== undefined ? { retryAfterSeconds: e.retryAfterSeconds } : {}), ...(e.rate ? { rate: e.rate } : {}) };
}
export const newRequestId = () => `req_${randomBytes(9).toString('base64url')}`;

/**
 * Whether words from a visitor can be shown to others: one line, with no address, no markup and no letters that
 * can't be seen (SPEECH-3, SAFE-9). A joiner between two pictures is part of the picture.
 */
export const plain = (s: string) => !/https?:|www\.|[<>\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\u{e0100}-\u{e01ef}]/iu.test(s.replace(/(?<=\p{Extended_Pictographic}[\u{fe0f}\u{1f3fb}-\u{1f3ff}]*)\u200d(?=\p{Extended_Pictographic})/gu, ''));

const digest = (s: string) => createHash('sha256').update(s).digest('base64url');
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** The same JSON whatever order its keys came in. */
const canonical = (v: unknown): string => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? '';
const words = (w: Words) => (Array.isArray(w) ? w : [w]);
/** Whether this visit's modules have the verb, down to the kinds of intent the world takes. */
const agreed = (v: Pick<Visit, 'modules'>, verb: string) => { const m = vocabulary.verbs[verb]?.module; if (!m) return true; const kinds = v.modules[m]?.kinds; return !!v.modules[m] && (m !== 'intents' || !Array.isArray(kinds) || kinds.includes(verb)); };
/**
 * Only what the visit's modules cover: `visibility` is from `sight`, `audibility` from `hearing`, and the rest from either.
 * A `placement` is from `positions`, and never of what the game says can't be seen (POSITIONS-3). What it `leadsTo` is from `places` (PLACES-1).
 */
const felt = <T extends { perception?: Perception; placement?: Placement; leadsTo?: Thing['leadsTo'] }>(v: Pick<Visit, 'modules'>, all: T): T => {
  const { leadsTo, ...plain } = all; const y = (leadsTo && !v.modules.places ? plain : all) as T;
  const { placement, ...bare } = y; const hidden = (y.perception?.visibility ?? 'in_view') !== 'in_view';
  const x = (!placement || (v.modules.positions && !hidden) ? y : bare) as T;
  if (!x.perception) return x;
  const { perception: { visibility, audibility, ...either }, ...rest } = x; const { sight, hearing } = v.modules;
  return (sight || hearing ? { ...rest, perception: { ...either, ...(sight && visibility ? { visibility } : {}), ...(hearing && audibility ? { audibility } : {}) } } : rest) as T;
};
/** What a schema can't say about a body: every parent is there, and none goes round in a circle (BODY-3). */
function misplaced({ anchors = {} }: Body): { pointer: string; detail: string }[] {
  return Object.keys(anchors).flatMap((name) => {
    const seen = new Set<string>();
    for (let k: string | undefined = name; k !== undefined && k !== 'root'; k = anchors[k]!.parent) {
      if (!Object.hasOwn(anchors, k)) return [{ pointer: `/body/anchors/${name}/parent`, detail: 'must lead to root or to another anchor of this body' }];
      if (seen.has(k)) return [{ pointer: `/body/anchors/${name}/parent`, detail: 'goes round in a circle' }];
      seen.add(k);
    }
    return [];
  });
}
const newId = (kind: string) => `${kind}_${randomBytes(9).toString('base64url')}`;
const number = (eventId: string) => Number(eventId.slice(4));
/** For a host that is called without a connection, as in a test. */
const NOWHERE = 'http://localhost/v1';
/** Puts the world's address in an answer (WORLD-6). It isn't kept, because it belongs to where the host is served. */
function placed<T extends { status: number; body?: any }>(r: T, { operation, base = NOWHERE }: Call): T {
  if (r.status >= 300 || !r.body) return r;
  const world = (w: any) => { const { protocol, id, ...rest } = w; return { ...(protocol ? { protocol } : {}), id, url: `${base}/worlds/${id}`, ...rest }; };
  const visit = (v: any) => { const { id, worldId, ...rest } = v; return { id, worldId, worldUrl: `${base}/worlds/${worldId}`, ...rest }; };
  const { body } = r; const items = (one: (x: any) => any) => ({ ...body, items: body.items.map(one) });
  switch (operation) {
    case 'getWorld': return { ...r, body: world(body) };
    case 'listWorlds': return { ...r, body: items(world) };
    case 'getVisit': return { ...r, body: visit(body) };
    case 'listVisits': return { ...r, body: items(visit) };
    case 'createLiveSession': return { ...r, body: { ...body, ...((body as { transport?: string }).transport === 'webrtc' ? {} : { webSocketUrl: `${base.replace(/^http/, 'ws')}/live` }) } };
    case 'createVisit': case 'getVisitRecord': return { ...r, body: { ...body, visit: visit(body.visit) } };
    default: return r;
  }
}
const MENUS_KEPT = 5;
const PAGE = 25;
const REMOVED = 'somebody';

// --- what is kept. All of it is JSON, and none of it is a key or a token (SECURE-7) -------------
type Answer = Omit<Reply, 'requestId' | 'rate'>;
interface Done { request: VerbAction | MenuAction; action: Action; mentions?: string[] }
interface Kept {
  seq: number; visit: Omit<Visit, 'worldUrl'>; guest: Guest; tokenHash: string; ownerKey: string; recap?: Recap; recapMentions?: string[];
  menus: { id: string; items: MenuItem[] }[]; events: Event[]; /** Who else is named in an event, by its id. Never sent. */ mentions?: Record<string, string[]>; nextEvent: number; /** From their pass. */ maxSeconds?: number; /** The way they came in by, as it was. */ way?: string; actions: Done[]; retries: Record<string, { body: string; answer: Answer }>;
  standing?: { actionId: string; inner: VerbAction & { verb: string }; next: number }; sent?: { beings: string; things: string; at: number };
}
interface Stay { kept: Kept; game: Game; followers: Set<Follower> }
interface KeptInvitation { seq: number; id: string; owner: string; worldId?: string; createdAt: string; expiresAt?: string; revokedAt?: string; lastUsedAt?: string; keys: { hash: string; until?: string }[]; made: number; /** For one seal: the first that comes with it (SEAL-4). */ once?: boolean; /** Whose it is, as a fingerprint. */ seal?: string; sealedAt?: string; /** For somebody who got past the door: which way, who the locks say they are, and what they may do. */ way?: string; subject?: string; limits?: PassLimits; /** False: `owner` is only what they said. */ verified?: boolean }
/** An answer with a secret in it is kept without it, and the secret is made again (`secret`). */
interface Retry { body: string; answer: Answer; secret: { of: string; by: string; at: 'accessToken' | 'key' }; /** The character whose `returnToken` was in it, and what that is made of. */ returns?: Returns; visit?: string; until?: string }
interface Returns { id: string; of: string; by: string }
interface Gone { worldId: string; tokenHash: string; until: string }
/** A pass that was used, and for which arrival. */
interface Used { slot?: string; until: string }
/** Somebody whose passes given up to `at` are refused. */
interface Removed { at: string; until: string }
/** What the owner set on the world's page. `ways` is closed with this host's secret, because there are codes in it. */
interface Settings { access?: 'anyone' | 'invitation'; ways?: string; /** Whoever signed in up to then has to do it again. */ signedOutAt?: number }
interface Follower { event(e: Event): void; ended(): void }
interface Actor { role: AuditRecord['actor']['role']; id?: string }

/** Calls that change something. Reads by anyone but the visitor are recorded too, and so is every bad credential. */
const CHANGES = new Set(['createVisit', 'endVisit', 'createAction', 'stopAction', 'eraseVisitRecord', 'createInvitation', 'revokeInvitation', 'createInvitationKey', 'createLiveTicket', 'createLiveSession', 'endLiveSession', 'createRemoval', 'createKnock', 'createKnockAnswer', 'endKnock']);
/** All that a token from a home is good for. Anyone may do the first three, whatever they bring. */
const HOMELY = new Set(['getHost', 'listWorlds', 'getWorld', 'createVisit', 'createRemoval']);
/** Said about a veiled world only to those inside. */
const VEILED = ['kinds', 'languages', 'goodFor', 'pictureUrl', 'rules', 'manners'] as const;
/** Five minutes for the longest pass, and one for clocks that differ. */
const PASS_KEPT = 6 * 60_000;
const PRIVATE = new Set(['getVisitRecord', 'listVisits', 'listInvitations', 'getInvitation', 'listAuditRecords']);

export class Host {
  readonly #games = new Map<string, Game>();
  readonly #stays = new Map<string, Stay>();
  readonly #invitations = new Map<string, KeptInvitation>();
  /** Arrivals and new keys, by who sent them and their retry key (VISIT-5, VISIT-6). */
  readonly #retries = new Map<string, Retry>();
  readonly #gone = new Map<string, Gone>();
  /** Visits to worlds that aren't served here any more, and when each is deleted. */
  readonly #homeless = new Map<string, number>();
  /** Passes, by world and id (HOME-7), and owners shown out, by world and owner (HOME-6). */
  readonly #used = new Map<string, Used>();
  readonly #removed = new Map<string, Removed>();
  readonly #startedAt: number;
  #audit: AuditRecord[] = [];
  #seq = 0;
  readonly #buckets = new Map<string, number[]>();
  #due: { at: number; act: () => void; forGuest?: string }[] = [];
  /** Who the call being answered turned out to be from. */
  #actor: Actor = { role: 'unknown' };
  readonly #dirty = new Map<string, Pick<Item, 'kind' | 'id'>>();
  /** Told to followers once it is stored, and not before (RELY-5). */
  #outbox: (() => void)[] = [];
  /** Who is on the way in, and not in `#stays` yet. */
  #entering?: Guest;
  /** What visitors look like, by visit, for as long as it lasts. */
  readonly #worn = new Map<string, Worn>();
  readonly #secrets: Map<string, string>;
  readonly #secretId: string;
  readonly #o: Required<Pick<HostOptions, 'now' | 'eventsKept' | 'keepEverySeconds' | 'log'>> & HostOptions;
  readonly #limits: Service['limits'];
  readonly #retention: Service['retention'];
  readonly service?: Service;
  /** The home of each world that has one, by the world's id. */
  readonly homes: ReadonlyMap<string, string>;
  /** What it takes to get in, for the worlds that keep their own door. A connection serves its pages, under `/door/`. */
  readonly doors: Doors;
  #ways = new Map<string, Way[]>();
  readonly #settings = new Map<string, Settings>();
  /** Each world as the program made it, before its owner set anything. */
  readonly #made = new Map<string, Game['world']>();
  get hasDoors() { return [...this.#games.values()].some((g) => g.world.modules.door); }
  /** What a door gave out to arrive with, by its hash. A restart forgets them, and a key gets another. */
  readonly #entries = new Map<string, Admission & { id: string; at: number; invitation?: string }>();
  /** Reads the seals that visitors bring, for the worlds with that module. */
  readonly seals: Seals;
  /** Live sessions, if any world here has them. A connection hands its messages to this. */
  readonly live?: LiveSessions;

  constructor(games: Game[], options: HostOptions = {}) {
    this.#o = { now: Date.now, eventsKept: 200, keepEverySeconds: 20, log: () => {}, ...options };
    this.#startedAt = this.#o.now(); this.homes = new Map(Object.entries(options.homes ?? {}));
    this.#limits = { visitCallsPerMinute: 120, publicCallsPerMinute: 300, arrivalsPerMinute: 120, ownerCallsPerMinute: 300, bodyBytes: 65_536, ...options.limits };
    this.#retention = { visitSeconds: 3600, auditSeconds: 3600, backupSeconds: 0, ...options.retention };
    if (options.store && !options.secrets?.length) throw new Error('A host with a store needs a secret, or its tokens would stop working when it restarts');
    const secrets = options.secrets ?? [randomBytes(32).toString('base64url')];
    if (secrets.some((s) => s.length < 32)) throw new Error('A secret must be at least 32 characters');
    this.#secrets = new Map(secrets.map((s) => [digest(`id:${s}`).slice(0, 8), s])); this.#secretId = [...this.#secrets.keys()][0]!;
    for (const g of games) {
      // (it is what the wardrobe says, so that the two can't differ)
      if (g.avatars) { const { wardrobe, settings, files } = g.avatars; const m = avatarModule(wardrobe, settings); g.world = { ...g.world, modules: { ...g.world.modules, avatar: files === false ? { version: m.version, formats: [], wardrobe: m.wardrobe } : m } }; const bad = faults('avatar#Settings', g.world.modules.avatar); if (bad.length) throw new Error(`${g.world.id}: its wardrobe ${JSON.stringify(bad)}`); }
      if (!!g.world.modules.avatar !== !!g.avatars) throw new Error(`${g.world.id}: the avatar module comes from \`avatars\``);
      const wrong = faults('core#World', { ...g.world, url: `${NOWHERE}/worlds/${g.world.id}` });
      if (wrong.length) throw new Error(`${g.world.id}: ${JSON.stringify(wrong)}`);
      if (!!g.world.modules.live !== !!g.live) throw new Error(`${g.world.id}: the live module and \`live\` go together`);
      if (!!g.world.modules.home !== this.homes.has(g.world.id)) throw new Error(`${g.world.id}: the home module and \`homes\` go together`);
      if (options.doors?.[g.world.id] && !g.world.modules.door) throw new Error(`${g.world.id}: ways in need the door module`);
      if (g.world.modules.door && !options.doors?.[g.world.id] && !this.homes.has(g.world.id)) throw new Error(`${g.world.id}: the door module needs ways in, in \`doors\`, or a home that keeps the door`);
      if (g.world.modules.door && g.world.access !== 'invitation') throw new Error(`${g.world.id}: a world that is open to anyone needs no door`);
      if (g.remembers && g.world.ruleCard.retention === 'nothing') throw new Error(`${g.world.id}: a world that remembers its visitors can't say it keeps nothing (VISIT-14)`);
      if (g.world.listed === false && g.world.id.length < 22) throw new Error(`${g.world.id}: a world that isn't listed needs a long, random id, at least 22 characters (WORLD-9)`);
      const door = g.door && faults('door#Door', this.#drawn(g, { locked: true, ways: [] }, NOWHERE)); if (door?.length) throw new Error(`${g.world.id}: its door ${JSON.stringify(door)}`);
      this.#games.set(g.world.id, g); this.#made.set(g.world.id, g.world);
    }
    for (const [id, home] of this.homes) { if (!this.#games.has(id)) throw new Error(`${id} has a home, and isn't a world here`); this.#o.log(`${id} lets in whoever ${home} says`); }
    const set0 = new Map(Object.entries(options.doors ?? {})); this.#ways = new Map(set0); this.seals = new Seals(new Set(games.filter((g) => g.world.modules.seal).map((g) => g.world.id)), this.#o.now);
    for (const [id, ways] of set0) {
      if (!this.#games.has(id)) throw new Error(`${id} has ways in, and isn't a world here`);
      const wrong = faults('door#Door', { locked: true, ways: ways.map(asWay) }); if (wrong.length || new Set(ways.map((w) => w.id)).size !== ways.length) throw new Error(`${id}: ${wrong.length ? JSON.stringify(wrong) : 'two ways in have the same id'}`);
      for (const w of ways) this.#o.log(`${id} lets in ${w.locks.length ? `by ${w.locks.map((l) => l.kind).join(' and ')}` : 'anybody who knocks'}`);
    }
    // (the oldest secret, so that a new one in front of it shows nobody out)
    this.doors = new Doors({ secret: this.#secret('doors', [...this.#secrets.keys()].at(-1))!, now: this.#o.now, log: this.#o.log, ways: (id) => this.#ways.get(id) ?? [], admit: (a) => this.#admit(a) });
    if (games.some((g) => g.live)) this.live = new LiveSessions({
      now: this.#o.now, log: this.#o.log, world: (id) => this.#games.get(id)!.live!, problem: (code, detail, wait) => problem(new CallError(code, detail, {}, wait), newRequestId()),
      act: (visit, body, idempotencyKey) => this.call({ operation: 'createAction', world: this.#stays.get(visit)?.kept.visit.worldId ?? '', visit, live: visit, body, ...(idempotencyKey === undefined ? {} : { idempotencyKey }) }),
      follow: (visit, cursor, to) => { const k = this.#stays.get(visit)?.kept; return this.follow({ operation: 'listEvents', world: k?.visit.worldId ?? '', visit, live: visit, cursor: cursor ?? `evt_${(k?.nextEvent ?? 1) - 1}` }, to); },
    }, options.live);
    const carriesOn = !!options.store && games.every((g) => g.save && g.restore);
    if (options.about) {
      if (!options.store) throw new Error('A host that makes promises needs a store to keep them');
      this.service = { ...options.about, limits: this.#limits, restart: carriesOn ? 'visits_carry_on' : 'visits_end', retention: this.#retention };
      const wrong = faults('service#Host', this.service);
      if (wrong.length) throw new Error(JSON.stringify(wrong));
    }
    if (options.store) this.#load(options.store.load(), carriesOn);
    for (const id of this.#settings.keys()) if (this.#games.has(id)) this.#apply(id);
    for (const [key, owner] of Object.entries(options.invitations ?? {})) {
      const id = `inv_${digest(key).slice(0, 12)}`; const had = this.#invitations.get(id);
      if (had && had.owner !== owner) this.#keep('invitation', id, { ...had, owner });
      if (!had) this.#keep('invitation', id, { seq: ++this.#seq, id, owner, createdAt: this.#iso(), keys: [{ hash: digest(key) }], made: 0 });
    }
    // only the settings make one for every world, so one that isn't there any more was taken out, whatever became of its key
    const set = new Set(Object.keys(options.invitations ?? {}).map((key) => `inv_${digest(key).slice(0, 12)}`));
    for (const id of this.#games.keys()) this.#wayGone(id);
    for (const i of [...this.#invitations.values()]) if (!i.worldId && !set.has(i.id)) { this.#invitations.delete(i.id); this.#touch('invitation', i.id); this.#showOut(`invitation ${i.id}`); }
    this.#commit();
  }

  // --- what the owner set on the world's page
  /** DOOR-6: whoever came in by a way that isn't there any more, or has another lock, is shown out, and is a stranger again. */
  #wayGone(world: string) {
    const there = new Set((this.#ways.get(world) ?? []).map((w) => this.doors.mark(world, w)));
    for (const s of this.#stays.values()) { const { way, recap, visit } = s.kept; if (visit.worldId === world && way !== undefined && !recap && !there.has(way)) { this.#end(s, 'removed', { text: 'You were shown out.' }); this.#log({ role: 'host' }, 'visitEnded', world, { visitId: visit.id }); } }
    for (const i of [...this.#invitations.values()]) if (i.worldId === world && i.way !== undefined && !there.has(i.way)) { this.#drop(i); this.#showOut(`invitation ${i.id}`); }
  }
  #sealKey(by: string) { return createHash('sha256').update(this.#secret('settings', by)!).digest(); }
  #close(v: unknown) { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', this.#sealKey(this.#secretId), iv); const text = Buffer.concat([c.update(JSON.stringify(v)), c.final()]); return [this.#secretId, ...[iv, c.getAuthTag(), text].map((b) => b.toString('base64url'))].join('.'); }
  /** The ways set on the page. If the secret that closed them is gone, so are they, and nobody gets in by one. */
  #set(world: string): StoredWay[] {
    const kept = this.#settings.get(world)?.ways; if (!kept) return []; const [by, ...rest] = kept.split('.') as [string, string, string, string]; const [iv, tag, text] = rest.map((x) => Buffer.from(x, 'base64url')) as [Buffer, Buffer, Buffer];
    if (!this.#secrets.has(by)) { this.#o.log(`${world}: the ways in that were set on its page can't be read, because the secret has changed`); return []; }
    const d = createDecipheriv('aes-256-gcm', this.#sealKey(by), iv); d.setAuthTag(tag); return JSON.parse(Buffer.concat([d.update(text), d.final()]).toString());
  }
  /** Puts what is set into effect. The ways that the program made stay, and come first. */
  #apply(world: string) {
    const game = this.#games.get(world)!; const made = this.#made.get(world)!; const { access = made.access } = this.#settings.get(world) ?? {};
    this.#ways.set(world, [...(this.#o.doors?.[world] ?? []), ...this.#set(world).map(asLocks)]);
    const { door, ...modules } = made.modules; game.world = { ...made, access, modules: access === 'invitation' ? { ...modules, door: door ?? { version: '0.1' } } : modules };
  }
  #change(world: string, what: Settings) {
    this.#keep('settings', world, { ...this.#settings.get(world), ...what }); this.#apply(world); this.#wayGone(world);
    this.#log({ role: 'operator', id: 'owner' }, 'doorChanged', world, {}); this.#commit();
  }
  /** For the page of `owner.ts`: marks that only this host can make, and since when a sign-in counts. */
  readonly signing = {
    mark: (what: string) => this.#secret(`owner ${what}`)!,
    good: (what: string, mark: string) => [...this.#secrets.keys()].some((by) => same(this.#secret(`owner ${what}`, by)!, mark)),
    since: (world: string) => this.#settings.get(world)?.signedOutAt ?? 0,
    out: (world: string) => { this.#keep('settings', world, { ...this.#settings.get(world), signedOutAt: this.#o.now() }); this.#commit(); },
  };
  get worlds() { return [...this.#games.keys()]; }

  // --- keeping things
  #load(items: Item[], carriesOn: boolean) {
    for (const { kind, id, value } of items) {
      const v = value as any; this.#seq = Math.max(this.#seq, v.seq ?? 0);
      if (kind === 'visit') { const game = this.#games.get(v.visit.worldId); if (game) this.#stays.set(id, { kept: v, game, followers: new Set() }); else this.#homeless.set(id, Date.parse(v.visit.endedAt ?? v.visit.expiresAt) + this.#retention.visitSeconds * 1000); }
      // (a version that kept visitors' own files is cleaned up after: AVATAR-10)
      if (kind === 'avatar' && v.avatar.source === 'own') this.#touch('avatar', id);
      else if (kind === 'avatar') this.#worn.set(id, { avatar: v.avatar, file: new Uint8Array(Buffer.from(v.file, 'base64')) });
      if (kind === 'invitation') this.#invitations.set(id, v);
      if (kind === 'retry') this.#retries.set(id, v);
      if (kind === 'gone') this.#gone.set(id, v);
      if (kind === 'used') this.#used.set(id, v);
      if (kind === 'removed') this.#removed.set(id, v);
      if (kind === 'settings') this.#settings.set(id, v);
      if (kind === 'audit') { this.#audit.push(v); this.#seq = Math.max(this.#seq, Number(id)); }
      if (kind === 'game' && carriesOn) this.#games.get(id)?.restore!(v);
    }
    for (const id of [...this.#worn.keys()]) if (!this.#stays.has(id) || this.#stays.get(id)!.kept.recap) this.#undress(id);
    for (const s of this.#stays.values()) {
      // (kept by a version that didn't say: whoever came with a key or a sign-in has an ownerKey)
      s.kept.guest.ownerVerified ??= s.kept.ownerKey !== '';
      if (s.kept.recap) continue;
      if (s.kept.visit.avatar?.source === 'own') this.#plain(s);
      if (!carriesOn) { this.#end(s, 'world_failed', { text: 'The world stopped working, and your visit ended with it.' }); continue; }
      // RELY-4: nobody can say how these would have turned out
      for (const d of s.kept.actions) if (d.action.status === 'pending') this.#settle(s, d.action, { status: 'unknown', message: "The world restarted before this was finished, and can't tell how it turned out." });
    }
  }
  #touch(kind: string, id: string) { this.#dirty.set(`${kind}\n${id}`, { kind, id }); }
  #keep(kind: 'invitation', id: string, v: KeptInvitation): void;
  #keep(kind: 'retry', id: string, v: Retry): void;
  #keep(kind: 'gone', id: string, v: Gone): void;
  #keep(kind: 'used', id: string, v: Used): void;
  #keep(kind: 'removed', id: string, v: Removed): void;
  #keep(kind: 'settings', id: string, v: Settings): void;
  #keep(kind: 'invitation' | 'retry' | 'gone' | 'used' | 'removed' | 'settings', id: string, v: any) { ({ invitation: this.#invitations, retry: this.#retries, gone: this.#gone, used: this.#used, removed: this.#removed, settings: this.#settings })[kind].set(id, v); this.#touch(kind, id); }
  #commit() {
    if (this.#dirty.size && this.#o.store) {
      const now = (kind: string, id: string): unknown => ({
        visit: () => this.#stays.get(id)?.kept, invitation: () => this.#invitations.get(id), retry: () => this.#retries.get(id), gone: () => this.#gone.get(id), used: () => this.#used.get(id), removed: () => this.#removed.get(id), settings: () => this.#settings.get(id),
        avatar: () => { const w = this.#worn.get(id); return w && w.avatar.source !== 'own' ? { avatar: w.avatar, file: Buffer.from(w.file).toString('base64') } : undefined; },
        audit: () => this.#audit.find((a) => a.id === `aud_${Number(id)}`), game: () => this.#games.get(id)?.save?.(),
      } as Record<string, () => unknown>)[kind]!();
      const all = [...this.#dirty.values()].map((d) => ({ ...d, value: now(d.kind, d.id) }));
      this.#o.store.commit(all.filter((i) => i.value !== undefined), all.filter((i) => i.value === undefined));
    }
    this.#dirty.clear();
    for (const tell of this.#outbox.splice(0)) tell();
  }
  /** AVATAR-6: nobody looks like anything once they have left. */
  #undress(id: string) { if (this.#worn.delete(id)) this.#touch('avatar', id); }
  /** AVATAR-10: a file of somebody's own was only in memory, so after a restart there are only the words for it. */
  #plain(s: Stay) { const { avatar: _v, ...visit } = s.kept.visit; const { avatar: _g, ...guest } = s.kept.guest; s.kept.visit = visit; s.kept.guest = guest; this.#changed(s); }
  #iso(ms = this.#o.now()) { return new Date(ms).toISOString(); }
  #changed(s: Stay) { this.#touch('visit', s.kept.visit.id); }
  #played(g: Game) { this.#touch('game', g.world.id); }
  /** A key or token nobody can guess, that can be made again and so needn't be kept. */
  #secret(of: string, by = this.#secretId): string | undefined { const s = this.#secrets.get(by); return s && createHmac('sha256', s).update(of).digest('base64url'); }

  /** Answers one call. Never throws. */
  call(c: Call, requestId = newRequestId()): Reply {
    const started = this.#o.now(); let r: Reply;
    this.#actor = { role: 'unknown' };
    try { this.#tick(); r = { ...placed(this.#run(c), c), requestId }; } catch (e) { r = this.#wrong(e, c.operation, requestId); }
    try { this.#record(c, r); this.#commit(); } catch (e) { r = this.#wrong(e, c.operation, requestId); }
    this.#trace(c, r, started);
    return r;
  }
  /** One of the calls at a door. It may have to ask somebody else, so it takes longer. Never throws. */
  async atDoor(c: Call, requestId = newRequestId()): Promise<Reply> {
    const started = this.#o.now(); let r: Reply;
    try {
      const game = this.#game(c); const { world } = game; this.#public(c); const url = `${c.base ?? NOWHERE}/worlds/${world.id}`;
      // (a world that says it keeps nothing puts nobody on a list for coming by the door. They get a key, as with no seal)
      const { seal: _, ...bare } = c;
      r = { ...(this.#answered(game, c) ?? await (this.#ways.has(world.id) ? this.doors.call({ world: world.id, url, name: world.name, origin: new URL(url).origin }, world.ruleCard.retention === 'nothing' ? bare : c) : askHomeDoor(this.homes.get(world.id)!, url, c))), requestId };
      if (c.operation === 'getDoor' && r.status === 200) r.body = this.#drawn(game, r.body, c.base ?? NOWHERE);
    } catch (e) { r = this.#wrong(e, c.operation, requestId); }
    try { this.#actor = { role: 'unknown' }; this.#record(c, r); this.#commit(); } catch (e) { r = this.#wrong(e, c.operation, requestId); }
    this.#trace(c, r, started);
    return r;
  }
  /** The door, with what it looks like. That is the world's to say, whoever keeps its locks. */
  #drawn({ door, world }: Game, body: object, base: string): object {
    if (!door) return body; const { look, model } = door;
    return { ...body, look, ...(model ? { model: { url: `${base}/worlds/${world.id}/door/model.glb`, mediaType: 'model/gltf-binary', bytes: model.length, sha256: createHash('sha256').update(model).digest('hex') } } : {}) };
  }
  doorModel(world: string): Uint8Array | undefined { return this.#games.get(world)?.door?.model; }
  /** How many bytes of a visitor's own file this world takes, if it takes any. */
  takesFile(world: string): number { const a = this.#games.get(world)?.avatars; return a && a.files !== false ? (a.settings ?? AVATARS).maxBytes : 0; }
  /** What somebody will look like. A file is read here, and kept nowhere (AVATAR-4). */
  #dressed(game: Game, { avatar: asked, character }: VisitRequest, file?: Uint8Array): Worn | undefined {
    const { wardrobe, settings } = game.avatars!; const refused = (why: string) => new CallError('avatar_refused', why);
    if (file) {
      if (!this.takesFile(game.world.id)) throw refused('This world takes no files. See what is in its wardrobe.');
      if (file.length > this.takesFile(game.world.id)) throw refused(`A file here is at most ${this.takesFile(game.world.id)} bytes.`);
      if (asked?.wear !== undefined) throw new CallError('invalid_request', undefined, { errors: [{ pointer: '/avatar/wear', detail: 'is for something from the wardrobe, and not together with a file' }] });
      const description = character.look?.description?.trim(); if (!description) throw new CallError('invalid_request', undefined, { errors: [{ pointer: '/character/look/description', detail: 'has to say what the file looks like, for whoever can not see it' }] });
      try { return fromFile(file, description, asked ?? {}, settings); } catch (e) { throw e instanceof AvatarRefused ? refused(e.message) : e; }
    }
    if (asked?.wear === undefined) return undefined;
    if (!Object.hasOwn(wardrobe, asked.wear)) throw refused(`There is no such thing in the wardrobe. There is: ${Object.keys(wardrobe).join(', ') || 'nothing'}.`);
    return fromWardrobe(asked.wear, wardrobe[asked.wear]!, asked, settings);
  }
  /** What needs no lock to say: whether you may just come in, and what arriving would be turned down for (KNOCK-2, KNOCK-3). */
  #answered(game: Game, c: Call): Omit<Reply, 'requestId'> | undefined {
    const { world } = game; const free = world.access === 'anyone'; const nowhere = !world.modules.door;
    if (c.operation === 'getDoor') return free || nowhere ? { status: 200, body: { locked: !free, ways: [] } } : undefined;
    if (c.operation !== 'createKnock') { if (nowhere) throw new CallError('not_found', 'There is no such knock.'); return undefined; }
    this.#valid('door#KnockRequest', c.body); const { character, owner, saying, mind } = c.body as KnockRequest;
    if (![character.name, owner, saying].every((x) => x === undefined || plain(x)) || !character.name.trim()) throw new CallError('invalid_request', "A name, and what you say, are plain words on one line, without links, markup or letters that can't be seen.");
    try { this.#room(game, mind); } catch (e) { if (!(e instanceof CallError)) throw e; return settled(e.code, vocabulary.codes[e.code]!.means, e.retryAfterSeconds); }
    const known = this.#guest(world.id, c); if (known === 'removed') return settled('not_welcome', 'You can’t come in here.');
    if (free || known) return { status: 200, body: { knock: { status: 'open', ...(world.entrance ? { entrance: world.entrance } : {}) } } };
    return nowhere ? settled('invitation_required', 'Nobody gets in by knocking here. It takes an invitation.') : undefined;
  }
  /** Whether there is room now, for such a mind. */
  #room({ world }: Game, mind?: string) {
    if (!world.open) throw new CallError('world_closed', undefined, {}, 60);
    if (mind && mind !== 'undisclosed' && !(world.ruleCard.allowedMinds as string[]).includes(mind)) throw new CallError('mind_not_allowed');
    if (world.maxVisitors !== undefined && [...this.#stays.values()].filter((s) => s.game.world === world && !s.kept.recap).length >= world.maxVisitors) throw new CallError('world_full', undefined, {}, 60);
  }
  /** Who a call's seal belongs to here: an invitation that is its own, or that it is about to take. Nobody: a stranger, who may still knock. */
  #guest(worldId: string, { seal, credential }: Call): KeptInvitation | 'removed' | undefined {
    if (seal === undefined) return undefined; const now = this.#iso(); const h = credential === undefined ? undefined : digest(credential);
    const all = this.#invited(worldId).filter((i) => i.seal === seal || (h !== undefined && i.once && !i.seal && i.keys.some((k) => same(k.hash, h))));
    // the newest counts, so that whoever was removed can be invited again
    return all.findLast((i) => !i.revokedAt && !(i.expiresAt && i.expiresAt <= now)) ?? (all.some((i) => i.revokedAt) ? 'removed' : undefined);
  }
  #drop(i: KeptInvitation) { this.#invitations.delete(i.id); this.#touch('invitation', i.id); }
  /** The door has opened. With a seal they go on the list, and that is what lets them in from now on. Nothing: they were removed. */
  #admit(a: Admission) {
    const now = this.#o.now(); const mine = this.#invited(a.world).filter((i) => i.seal !== undefined && (i.seal === a.seal || i.subject === a.subject));
    if (mine.some((i) => i.revokedAt) && !mine.some((i) => !i.revokedAt && !(i.expiresAt && i.expiresAt <= this.#iso(now)))) return undefined;
    let invitation: string | undefined;
    if (a.seal !== undefined && a.until > now) {
      for (const i of mine) if (i.seal === a.seal && i.way !== undefined && !i.revokedAt) this.#drop(i);
      invitation = newId('inv'); const at = this.#iso(now);
      this.#keep('invitation', invitation, { seq: ++this.#seq, id: invitation, owner: a.name ?? a.owner ?? a.character, worldId: a.world, createdAt: at, expiresAt: this.#iso(a.until), keys: [], made: 0, once: true, seal: a.seal, sealedAt: at, way: a.mark, subject: a.subject, limits: a.limits, verified: a.name !== undefined });
    } for (const [h, e] of this.#entries) if (e.at + ENTRY_SECONDS * 1000 <= now) this.#entries.delete(h);
    const entry = randomBytes(32).toString('base64url'); this.#entries.set(digest(entry), { ...a, id: newId('ent'), at: now, ...(invitation ? { invitation } : {}) }); return { entry, expiresAt: now + ENTRY_SECONDS * 1000 };
  }
  /** Whoever brings an entry is treated as with a pass: once, for one world, as that character, within the limits (DOOR-5). */
  #byDoor(c: Call): Call {
    const e = c.principal || c.credential === undefined ? undefined : this.#entries.get(digest(c.credential)); if (!e) return c;
    const { principal: _, ...rest } = c; if (e.world !== c.world || e.at + ENTRY_SECONDS * 1000 <= this.#o.now()) return { ...rest, why: 'That entry has run out, or is for another world. Knock again.' };
    // an id that tells nobody who it is
    const subject = `gst_${digest(this.#secret(`guest ${canonical([e.world, e.subject])}`)!).slice(0, 22)}`; const character = { id: `chr_${digest(`${subject} ${e.character}`).slice(0, 16)}`, name: e.character };
    return { ...rest, principal: { issuer: 'door', subject, clientId: subject, scopes: ['visits:create'], invited: true, oneWorld: true, pass: { id: e.id, givenAt: e.at, character, limits: e.limits, way: e.mark, ...(e.invitation ? { invitation: e.invitation } : {}), ...(e.seal ? { seal: e.seal } : {}), ...(e.name === undefined ? { ownerVerified: false, ...(e.owner ? { owner: e.owner } : {}) } : { owner: e.name }) } } };
  }
  /** Whether the call brings the token of a visit here. */
  #inside(c: Call) { if (c.credential === undefined) return false; const h = digest(c.credential); return [...this.#stays.values()].some((s) => s.game.world.id === c.world && !s.kept.recap && same(s.kept.tokenHash, h)); }
  /** WORLD-10: what a world tells whoever is outside. */
  #outside(w: Game['world']): Game['world'] { if (!w.veiled) return w; const bare = { ...w, description: '', owner: '' }; for (const k of VEILED) delete bare[k]; return bare; }
  #wrong(e: unknown, operation: string, requestId: string): Reply {
    if (e instanceof CallError) return problem(e, requestId);
    this.#o.log(`${requestId} ${operation} failed: ${(e as Error).stack ?? e}`);
    return problem(new CallError('host_failed'), requestId);
  }

  #run(call: Call): Omit<Reply, 'requestId'> {
    const c = this.#byDoor(call);
    if (c.principal?.pass && !HOMELY.has(c.operation)) this.#stranger(c, 'A pass is for arriving, and nothing else.', c.operation !== 'endVisit');
    switch (c.operation) {
      case 'getHost': {
        const rate = this.#public(c);
        if (!this.service) throw new CallError('not_found', 'This host makes no promises.');
        return { status: 200, body: this.service, rate };
      }
      case 'listWorlds': {
        const rate = this.#public(c); const all = [...this.#games.values()].filter((g) => g.world.listed !== false).map(({ world }, i) => { const { id, name, description, open } = this.#outside(world); return { seq: -i, value: { id, name, description, open } }; });
        return { status: 200, body: this.#page(c, 'worlds', all), rate };
      }
      case 'getWorld': { const rate = this.#public(c); const { world } = this.#game(c); return { status: 200, body: this.#inside(c) ? world : this.#outside(world), rate }; }
      case 'createVisit': return this.#arrive(c);
      case 'listVisits': return this.#listVisits(c);
      case 'getVisit': { const { s, rate } = this.#stay(c, 'visits:read'); return { status: 200, body: s.kept.visit, rate }; }
      case 'endVisit': { const { s } = this.#stay(c, 'visits:end', false); this.#end(s, this.#actor.role === 'visitor' ? 'left' : 'removed'); return { status: 200, body: s.kept.recap }; }
      case 'getRecap': {
        const { s, rate } = this.#stay(c, 'visits:read');
        if (!s.kept.recap) throw new CallError('visit_active');
        return { status: 200, body: s.kept.recap, rate };
      }
      case 'getAvatar': {
        const { s, rate } = this.#here(c); if (!s.kept.visit.modules.avatar) throw new CallError('module_required', 'This takes a visit with the avatar module.', { requiredModules: ['avatar'] });
        // AVATAR-6: only of somebody they can see now, or their own
        const seen = c.being === s.kept.visit.id || s.game.scene(s.kept.guest).beings.some((b) => b.id === c.being && b.role === 'visitor' && b.avatar !== false); const worn = seen ? this.#worn.get(c.being!) : undefined;
        if (!worn) throw new CallError('not_found', 'There is nobody here with that id who wears anything.'); return { status: 200, file: worn.file, rate };
      }
      case 'getScene': { const { s, rate } = this.#here(c); this.#alive(s); return { status: 200, body: this.#scene(s), rate }; }
      case 'listEvents': {
        const { s, rate } = this.#here(c); const list = this.#since(s, c.cursor); const limit = this.#limit(c); const items = list.slice(0, limit);
        return { status: 200, body: { items, ...(list.length > limit ? { nextCursor: items.at(-1)!.id } : {}) }, rate };
      }
      case 'createAction': return this.#act(c);
      case 'listActions': {
        const { s, rate } = this.#here(c, 'visits:read');
        return { status: 200, body: this.#page(c, `actions ${c.visit}`, s.kept.actions.map((d, i) => ({ seq: i + 1, value: d.action })).reverse()), rate };
      }
      case 'getAction': { const { s, rate } = this.#here(c, 'visits:read'); return { status: 200, body: this.#action(s, c), rate }; }
      case 'stopAction': {
        const { s, rate } = this.#here(c); const a = this.#action(s, c);
        if (s.kept.standing?.actionId === a.id) this.#stopStanding(s, 'You stop.');
        return { status: 200, body: a, rate };
      }
      case 'createLiveTicket': {
        const { s, rate } = this.#here(c); this.#liveHere(s);
        return { status: 201, body: this.live!.ticket(s.kept.visit.id), rate };
      }
      case 'createLiveSession': return this.#goLive(c);
      case 'endLiveSession': {
        const { s } = this.#stay(c, 'visits:end', false);
        if (!this.live?.stop(s.kept.visit.id, c.session ?? '')) throw new CallError('not_found', 'There is no such live session, or it is over.');
        return { status: 204 };
      }
      case 'getVisitRecord': {
        const { s, rate } = this.#stay(c, 'records:read'); const { visit, guest, actions, events, recap } = s.kept;
        return { status: 200, body: { visit, request: guest.request, actions: actions.map(({ request, action }) => ({ request, action })), events, ...(recap ? { recap } : {}), exportedAt: this.#iso() }, rate };
      }
      case 'eraseVisitRecord': return this.#erase(c);
      case 'listInvitations': {
        const rate = this.#operator(c, 'invitations:read'); const { world } = this.#game(c);
        return { status: 200, body: this.#page(c, `invitations ${world.id}`, this.#invited(world.id).map((i) => ({ seq: i.seq, value: this.#shown(i) })).reverse()), rate };
      }
      case 'getInvitation': { const rate = this.#operator(c, 'invitations:read'); return { status: 200, body: this.#shown(this.#invitation(c)), rate }; }
      case 'createInvitation': return this.#invite(c);
      case 'createInvitationKey': return this.#replaceKey(c);
      case 'revokeInvitation': {
        const rate = this.#operator(c, 'invitations:write'); const i = this.#changeable(c);
        if (!i.revokedAt) this.#keep('invitation', i.id, { ...i, revokedAt: this.#iso(), keys: [] });
        this.#showOut(`invitation ${i.id}`);
        return { status: 200, body: this.#shown(this.#invitation(c)), rate };
      }
      case 'createRemoval': return this.#showOutOwner(c);
      case 'listAuditRecords': {
        const rate = this.#operator(c, 'audit:read'); const { world } = this.#game(c);
        const mine = this.#audit.filter((a) => a.worldId === world.id && (!c.visitId || a.visitId === c.visitId) && (!c.invitationId || a.invitationId === c.invitationId));
        return { status: 200, body: this.#page(c, `audit ${world.id} ${c.visitId ?? ''} ${c.invitationId ?? ''}`, mine.map((a) => ({ seq: Number(a.id.slice(4)), value: a })).reverse()), rate };
      }
      default: throw new CallError('not_found', 'This host does not offer that.');
    }
  }

  // --- lists
  /** Newest first, by `seq`. A cursor is signed, and good for the list it came from (SCALE-4). */
  #page<T>(c: Call, list: string, all: { seq: number; value: T }[]) {
    const sign = (n: string) => `${n}.${createHmac('sha256', this.#secrets.get(this.#secretId)!).update(`cursor ${list} ${n}`).digest('base64url').slice(0, 16)}`; const limit = this.#limit(c); let from = Infinity;
    if (c.cursor !== undefined) { const n = c.cursor.split('.')[0]!; if (!same(sign(n), c.cursor)) throw new CallError('invalid_request', 'That cursor is not one of ours.'); from = Number(n); }
    const rest = all.filter((x) => x.seq < from); const items = rest.slice(0, limit);
    return { items: items.map((x) => x.value), ...(rest.length > limit ? { nextCursor: sign(String(items.at(-1)!.seq)) } : {}) };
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

  // --- limits
  #spend(bucket: string, limit: number): Reply['rate'] {
    const now = this.#o.now(); const calls = (this.#buckets.get(bucket) ?? []).filter((t) => t > now - 60_000);
    const resetSeconds = calls.length ? Math.max(1, Math.ceil((calls[0]! + 60_000 - now) / 1000)) : 0;
    if (calls.length >= limit) throw new CallError('rate_limited', undefined, {}, resetSeconds, { limit, remaining: 0, resetSeconds });
    calls.push(now); this.#buckets.set(bucket, calls);
    return { limit, remaining: limit - calls.length, resetSeconds: calls.length >= limit ? resetSeconds : 0 };
  }
  #public(c: Call) { return this.#spend(`public ${c.from ?? ''}`, this.#limits.publicCallsPerMinute); }
  /** A credential that is missing or wrong. Guessing is limited like any other call without one. */
  #stranger(c: Call, detail: string, limited = true): never { if (limited) this.#public(c); throw new CallError('unauthorized', detail); }

  // --- who is calling
  /** Whoever runs the world, with the scope this needs (SECURE-4). */
  #operator(c: Call, scope: string) {
    this.#scoped(c, scope); const rate = this.#spend(`client ${c.principal!.clientId}`, this.#limits.ownerCallsPerMinute);
    this.#game(c);
    return rate;
  }
  #scoped(c: Call, scope: string, limited = true) {
    if (!c.principal) this.#stranger(c, c.why ?? 'This needs an access token.', limited);
    this.#actor = { role: 'operator', id: c.principal!.clientId };
    if (!c.principal!.scopes.includes(scope)) throw new CallError('insufficient_scope', undefined, { requiredScope: scope });
  }
  /** Somebody who brings visitors: with an invitation, or signed in. */
  #owner(c: Call): { key: string; name: string; id: string; /** Set for an invitation. */ by?: KeptInvitation } | undefined {
    if (c.principal) {
      this.#actor = { role: 'owner', id: c.principal.subject };
      if (!c.principal.scopes.includes('visits:create')) throw new CallError('insufficient_scope', undefined, { requiredScope: 'visits:create' });
      // (so that revoking it finds the visit that the door let in, too)
      const of = c.principal.pass?.invitation; if (of) { this.#actor = { role: 'owner', id: of }; const by = this.#invitations.get(of); if (!by || by.revokedAt) throw new CallError('not_welcome'); return { key: `invitation ${of}`, name: by.owner, id: of }; }
      return { key: `subject ${c.principal.issuer} ${c.principal.subject}`, name: c.principal.pass?.owner ?? c.principal.subject.slice(0, 80), id: c.principal.subject };
    }
    const by = this.#guest(this.#game(c).world.id, c); const mine = (i: KeptInvitation) => { this.#actor = { role: 'owner', id: i.id }; return { key: `invitation ${i.id}`, name: i.owner, id: i.id, by: i }; };
    if (by && by !== 'removed') return mine(by); if (c.credential === undefined) { if (by) throw new CallError('not_welcome'); return undefined; }
    const h = digest(c.credential); const now = this.#iso();
    const i = this.#invited(this.#game(c).world.id).find((x) => !x.revokedAt && !(x.expiresAt && x.expiresAt <= now) && x.keys.some((k) => same(k.hash, h) && !(k.until && k.until <= now)));
    if (!i && by) throw new CallError('not_welcome');
    if (!i) this.#stranger(c, c.why ?? 'That invitation is not one of ours, or no longer works.');
    // (its own seal was found above)
    if (i!.once) this.#stranger(c, i!.seal ? 'That invitation was for one visitor, and somebody has used it.' : 'That invitation is for one visitor, and takes a seal.');
    return mine(i!);
  }
  /** The visit, over or not: with its own token, or with the scope if this call has one. */
  #stay(c: Call, scope?: string, limited = true): { s: Stay; rate: Reply['rate'] } {
    this.#game(c); let rate: Reply['rate'];
    if (c.live !== undefined) {
      const s = this.#stays.get(c.live); if (!s || c.live !== c.visit) throw new CallError('not_found', 'There is no such visit.');
      this.#actor = { role: 'visitor', id: c.live }; return { s, rate: limited ? this.#spend(`visit ${c.live}`, this.#limits.visitCallsPerMinute) : undefined };
    }
    if (c.principal) {
      if (!scope) this.#stranger(c, "This needs the visit's token.", limited);
      this.#scoped(c, scope!, limited);
      if (limited) rate = this.#spend(`client ${c.principal.clientId}`, this.#limits.ownerCallsPerMinute);
    } else if (c.credential === undefined) this.#stranger(c, "This needs the visit's token.", limited);
    const s = this.#stays.get(c.visit ?? '');
    if (!s || s.game.world.id !== c.world) { if (!c.principal && limited) this.#public(c); throw new CallError('not_found', 'There is no such visit.'); }
    if (!c.principal) {
      if (!same(s.kept.tokenHash, digest(c.credential!))) this.#stranger(c, "That is not this visit's token.", limited);
      this.#actor = { role: 'visitor', id: s.kept.visit.id };
      if (limited) rate = this.#spend(`visit ${s.kept.visit.id}`, this.#limits.visitCallsPerMinute);
    }
    return { s, rate };
  }
  /** The visit, if it is still going. */
  #here(c: Call, scope?: string) {
    const r = this.#stay(c, scope);
    if (r.s.kept.recap) throw new CallError('visit_ended', undefined, { endReason: r.s.kept.visit.endReason });
    return r;
  }

  // --- live
  #liveHere(s: Stay) {
    if (!s.game.live) throw new CallError('not_found', "This world isn't live.");
    if (!s.kept.visit.modules.live || s.kept.visit.role === 'audience') throw new CallError('module_required', 'A live session takes a visitor whose visit has the live module.', { requiredModules: ['live'] });
  }
  #goLive(c: Call) {
    const { world } = this.#game(c); const s = this.#stays.get(c.visit ?? ''); if (!s || s.game.world.id !== world.id) { this.#public(c); throw new CallError('not_found', 'There is no such visit.'); }
    const k = s.kept; const { id, modules } = k.visit; if (c.credential === undefined || !this.live?.knows(id, c.credential)) this.#stranger(c, "That is not a ticket for this visit, or it was used, or it has run out.");
    this.#actor = { role: 'visitor', id }; if (k.recap) throw new CallError('visit_ended', undefined, { endReason: k.visit.endReason });
    const rate = this.#spend(`visit ${id}`, this.#limits.visitCallsPerMinute); this.#valid('live#LiveSessionRequest', c.body); const r = c.body as LiveSessionRequest;
    const no = (pointer: string, detail: string): never => { throw new CallError('invalid_request', undefined, { errors: [{ pointer, detail }] }); };
    if (r.transport === 'webrtc') {
      if (!this.live.webrtc) no('/transport', 'this host only has websocket');
      // the library never sees the visitor's own text, and a session is only worth starting for an offer that can be answered
      const offer = readOffer(r.sdpOffer!); if (typeof offer === 'string') return no('/sdpOffer', offer); if (!offer.sound) delete r.audioLayouts;
    }
    if (r.listening.provider !== undefined && !plain(r.listening.provider)) no('/listening/provider', 'must be plain words on one line');
    // nobody is told they are left out until that is so
    if (r.excludeFromModels) no('/excludeFromModels', "this host can't do that yet, so don't speak here if it matters to you");
    if (r.listening.listener === 'model' && !(world.ruleCard.live as { modelsMayListen?: boolean } | undefined)?.modelsMayListen) throw new CallError('mind_not_allowed', 'No model may listen live here.');
    const session = this.live!.start({ visit: id, world: world.id, sight: !!modules.sight, hearing: !!modules.hearing, positions: !!modules.positions }, r); this.#alive(s);
    if (!session) throw new CallError('unauthorized', "That session can't be resumed. Start another with a new ticket.");
    return { status: 201, location: `/worlds/${world.id}/visits/${id}/live-sessions/${session.id}`, body: session, rate };
  }

  // --- retries
  /** The answer this key got before, if it did. */
  #before(slot: string | undefined, body: string): Answer | undefined {
    const r = slot === undefined ? undefined : this.#retries.get(slot);
    if (!r) return undefined;
    if (r.body !== body) throw new CallError('idempotency_conflict');
    const secret = this.#secret(r.secret.of, r.secret.by);
    if (!secret) throw new CallError('idempotency_conflict', 'That key was used before, and its answer can no longer be given.');
    return { ...r.answer, body: { ...r.answer.body, [r.secret.at]: secret, ...this.#returnToken(r.returns) } };
  }
  /** Answers with a new secret, and keeps the answer without it. */
  #answer(slot: string | undefined, body: string, of: string, at: Retry['secret']['at'], answer: Answer, lasts: { visit: string } | { until: number }, returns?: Returns): Answer {
    if (slot !== undefined) this.#keep('retry', slot, { body, answer, secret: { of, by: this.#secretId, at }, ...(returns ? { returns } : {}), ...('visit' in lasts ? lasts : { until: this.#iso(lasts.until) }) });
    return { ...answer, body: { ...answer.body, [at]: this.#secret(of), ...this.#returnToken(returns) } };
  }
  /** It is the character's id and a mark that only this host can make, so there is nothing to keep (SECURE-7). */
  #returnToken(r?: Returns) { const mark = r && this.#secret(r.of, r.by); return mark ? { returnToken: `${r.id}.${mark}` } : {}; }
  /** VISIT-14: the character this token was given to, for this world and owner. Anything else is somebody new. */
  #returning(worldId: string, ownerKey: string, token = '', otherwise = newId('chr')): Returns {
    const what = (id: string) => `return ${canonical([worldId, ownerKey, id])}`; const [id, mark, ...more] = token.split('.') as [string, string?];
    const known = mark !== undefined && !more.length && [...this.#secrets.keys()].some((by) => same(this.#secret(what(id), by)!, mark)); const now = known ? id : otherwise;
    return { id: now, of: what(now), by: this.#secretId };
  }
  #slot(...parts: string[]) { return digest(canonical(parts)); }

  // --- arriving
  #arrive(c: Call) {
    const game = this.#game(c); const { world } = game; const owner = this.#owner(c);
    // SECURE-10: whoever has only signed in is known, and not invited
    if (world.access === 'invitation' && (!owner || (c.principal && !c.principal.invited))) { this.#public(c); throw new CallError('invitation_required', owner ? 'You are signed in, and not invited to this world.' : 'Knock at its door to find out how to get in.'); }
    const rate = this.#spend(`arrive ${owner?.key ?? c.from ?? ''}`, this.#limits.arrivalsPerMinute);
    this.#valid('core#VisitRequest', c.body);
    const lost = misplaced((c.body as VisitRequest).body ?? {}); if (lost.length) throw new CallError('invalid_request', undefined, { errors: lost.slice(0, 10) });
    const { owner: sentBy, character: { name, persona, look } } = c.body as VisitRequest;
    if (![sentBy, name, persona, look?.description, ...(look?.features ?? [])].every((x) => x === undefined || plain(x)) || !name.trim()) throw new CallError('invalid_request', "A name, a persona and a look are plain words on one line, without links, markup or letters that can't be seen.");
    const key = this.#key(c);
    if (key !== undefined && !owner && key.length < 22) throw new CallError('invalid_request', 'Without an invitation, the Idempotency-Key must be at least 22 characters, long and random.');
    const slot = key === undefined ? undefined : this.#slot('arrive', world.id, owner?.key ?? '', key); const body = digest(canonical(c.body) + (c.file ? ` ${createHash('sha256').update(c.file).digest('hex')}` : ''));
    const pass = c.principal?.pass; if (pass) this.#pass(c, slot);
    const before = this.#before(slot, body);
    if (before) { if (pass) this.#spent(c, slot); return { ...before, rate }; }
    // (its visit was erased, and what is left of a pass that was used is nothing)
    if (pass && this.#used.has(this.#mine(c, pass.id))) this.#stranger(c, 'That pass was used.');

    const { returnToken, ...asked } = c.body as VisitRequest;
    // HOME-1: they come as whoever the pass says
    const request: Omit<VisitRequest, 'returnToken'> = pass ? { ...asked, character: { ...asked.character, name: pass.character!.name } } : asked;
    this.#room(game, request.agent?.mind); const by = owner?.by; const { atOnce, visitMinutes } = pass?.limits ?? by?.limits ?? {}; const way = pass?.way ?? by?.way; const verified = !!owner && pass?.ownerVerified !== false && by?.verified !== false;
    if (atOnce !== undefined && [...this.#stays.values()].filter((s) => s.game === game && !s.kept.recap && s.kept.ownerKey === owner!.key).length >= atOnce) throw new CallError('too_many_visits');
    const modules = agree(world.modules, request.modules ?? {});
    const missing = Object.entries(world.modules).filter(([id, m]) => m.required && !modules[id]).map(([id]) => id);
    const dressed = modules.avatar && !missing.length ? this.#dressed(game, request, c.file) : undefined;
    if (c.file && !modules.avatar) throw new CallError('module_required', world.modules.avatar ? 'A file is for the avatar module. Ask for it in `modules`.' : 'This world has no avatar module, so it takes no files.', { requiredModules: ['avatar'] });
    const id = newId('vis'); const of = `visit ${id}`; const now = this.#iso();
    // SEAL-2: a seal and a name are the same character each time, unless a token or a home says who it is
    const seal = c.seal ?? pass?.seal; const sealed = seal && (!pass || c.principal!.issuer === 'door') ? `chr_${digest(canonical(['seal', world.id, seal, request.character.name.trim().toLowerCase()])).slice(0, 16)}` : undefined;
    const returns = game.remembers && !pass ? this.#returning(world.id, owner?.key ?? '', returnToken, sealed) : undefined; const known = game.remembers ? returns?.id ?? sealed ?? pass?.character?.id : undefined; const character = known ? { characterId: known } : {};
    const guest: Guest = { id, name: request.character.name.trim() || 'Somebody', owner: verified ? owner!.name : pass?.owner ?? request.owner, ownerVerified: verified, ...character, request, modules, ...(modules.body && request.body ? { body: request.body } : {}), ...(dressed ? { avatar: dressed.avatar } : {}) };
    const visit: Omit<Visit, 'worldUrl'> = { id, worldId: world.id, status: 'active', role: missing.length ? 'audience' : 'visitor', characterName: guest.name, ...character, appearance: '', modules, createdAt: now, expiresAt: now };
    const s: Stay = { game, followers: new Set(), kept: { seq: ++this.#seq, visit, guest, tokenHash: digest(this.#secret(of)!), ownerKey: owner?.key ?? '', ...(visitMinutes === undefined ? {} : { maxSeconds: visitMinutes * 60 }), ...(way === undefined ? {} : { way }), menus: [], events: [], nextEvent: 1, actions: [], retries: {} } };
    // others are told about it before it is in
    this.#entering = guest; let entered: ReturnType<Game['enter']>;
    try { entered = visit.role === 'audience' ? `You're watching. Nobody here can see you. Acting needs ${missing.join(' and ')}.` : game.enter(guest, this.#stage); } finally { this.#entering = undefined; }
    Object.assign(visit, typeof entered === 'string' ? { appearance: entered } : entered);
    if (dressed) { visit.avatar = dressed.avatar; const { note: _, ...others } = dressed.avatar; this.#worn.set(id, { avatar: others, file: dressed.file }); if (dressed.avatar.source !== 'own') this.#touch('avatar', id); }
    this.#stays.set(id, s); this.#played(game); this.#alive(s); if (pass) this.#spent(c, slot);
    if (by) this.#keep('invitation', by.id, { ...by, lastUsedAt: now, ...(by.once && !by.seal ? { seal: c.seal!, sealedAt: now } : {}) });
    return { ...this.#answer(slot, body, of, 'accessToken', { status: 201, location: `/worlds/${world.id}/visits/${id}`, body: { visit: { ...visit }, scene: this.#scene(s) } }, { visit: id }, returns), rate };
  }
  // --- the `home` module
  /** By world, because each has a home of its own. */
  #mine(c: Call, id: string) { return `${c.world} ${id}`; }
  /** HOME-6 and HOME-7: nobody who was shown out since, and nothing that was used for something else. */
  #pass(c: Call, slot?: string) {
    const { id, givenAt } = c.principal!.pass!; const out = this.#removed.get(this.#mine(c, c.principal!.subject)); const used = this.#used.get(this.#mine(c, id));
    if (out && givenAt <= Date.parse(out.at)) this.#stranger(c, 'That pass no longer works.');
    if (used && (used.slot === undefined || used.slot !== slot)) this.#stranger(c, 'That pass was used.');
    // HOME-9: nobody remembers what was used before, so nothing from before is taken
    if (!this.#o.store && givenAt <= this.#startedAt) this.#stranger(c, 'That pass is from before this world started. Ask for another.');
  }
  #spent(c: Call, slot?: string) { this.#keep('used', this.#mine(c, c.principal!.pass!.id), { ...(slot === undefined ? {} : { slot }), until: this.#iso(Math.max(c.principal!.pass!.givenAt, this.#o.now()) + PASS_KEPT) }); }
  /** HOME-6. Never limited, like leaving: whoever sends it has shown whose world this is. */
  #showOutOwner(c: Call) {
    const { world } = this.#game(c); if (!this.homes.has(world.id)) throw new CallError('not_found', 'This world has no home.');
    this.#scoped(c, 'visits:end'); if (!c.principal!.pass) this.#stranger(c, "This takes a token from the home of the world's owner.");
    this.#pass(c); this.#valid('home#RemovalRequest', c.body);
    const { subject, removedAt } = c.body as { subject: string; removedAt: string }; const at = Date.parse(removedAt); const now = this.#o.now();
    if (at > now + 60_000) throw new CallError('invalid_request', undefined, { errors: [{ pointer: '/removedAt', detail: 'is in the future' }] });
    this.#spent(c);
    // the latest one counts, in whatever order they come
    const mine = this.#mine(c, subject); const last = Math.max(at, Date.parse(this.#removed.get(mine)?.at ?? '') || 0); this.#keep('removed', mine, { at: this.#iso(last), until: this.#iso(Math.max(last, now) + PASS_KEPT) });
    const endedVisits = this.#showOut(`subject ${c.principal!.issuer} ${subject}`, world.id);
    return { status: 200, body: { subject, removedAt: this.#iso(last), endedVisits } };
  }
  #listVisits(c: Call) {
    const { world } = this.#game(c); let all = c.principal?.scopes.includes('visits:read'); let mine = '';
    if (all) this.#actor = { role: 'operator', id: c.principal!.clientId };
    else if (c.principal && !c.principal.scopes.includes('visits:create')) this.#scoped(c, 'visits:read');
    else mine = (this.#owner(c) ?? this.#stranger(c, 'This needs an invitation or an access token.')).key;
    const rate = this.#spend(all ? `client ${c.principal!.clientId}` : `owner ${mine}`, this.#limits.ownerCallsPerMinute);
    if (c.status !== undefined && !['active', 'ended'].includes(c.status)) throw new CallError('invalid_request', 'status is active or ended.');
    const list = [...this.#stays.values()].map((s) => s.kept).filter((k) => k.visit.worldId === world.id && (all || k.ownerKey === mine) && (!c.status || k.visit.status === c.status)).sort((a, b) => b.seq - a.seq);
    return { status: 200, body: this.#page(c, `visits ${world.id} ${mine} ${c.status ?? ''}`, list.map((k) => ({ seq: k.seq, value: k.visit }))), rate };
  }
  /** VISIT-13: whether an owner that is shown is one the host knows. It goes by who arrived, whatever the game says. */
  #vouched<T extends { id?: string; role: string; owner?: string; ownerVerified?: boolean }>(x: T): T {
    const { ownerVerified: _, ...rest } = x; if (x.owner === undefined || !['visitor', 'audience'].includes(x.role)) return rest as T;
    const guest = this.#stays.get(x.id ?? '')?.kept.guest ?? (this.#entering?.id === x.id ? this.#entering : undefined);
    return { ...rest, ownerVerified: !!guest?.ownerVerified && guest.owner === x.owner } as T;
  }
  /** How long this visit may last: what the world says, or their pass if that is less. */
  #longest(s: Stay) { const n = Math.min(s.game.world.maxVisitSeconds ?? Infinity, s.kept.maxSeconds ?? Infinity); return n === Infinity ? undefined : n; }
  #alive(s: Stay) {
    const { idleTimeoutSeconds } = s.game.world; const maxVisitSeconds = this.#longest(s); const idle = this.#o.now() + idleTimeoutSeconds * 1000;
    s.kept.visit.expiresAt = this.#iso(maxVisitSeconds === undefined ? idle : Math.min(idle, Date.parse(s.kept.visit.createdAt) + maxVisitSeconds * 1000));
    this.#changed(s);
  }

  // --- the scene
  #scene(s: Stay): Scene {
    const k = s.kept; const g = s.game.scene(k.guest); const agent = k.guest.request.agent ?? {};
    const may = (verb: string) => agreed(k.visit, verb);
    const audience = k.visit.role === 'audience';
    // VISIT-2: only what this visitor's modules allow
    const offers = audience ? [] : g.offers.filter((o) => words(o.action.verb).every(may));
    if (k.standing) offers.push({ text: `Stop (${k.standing.inner.verb})`, action: { verb: 'keep', arguments: { action: null } }, hints: { destructiveHint: false, openWorldHint: false } });
    const items = offers.map((o, i) => ({ number: i + 1, ...o }));
    const last = k.menus.at(-1);
    const menu = last && canonical(last.items) === canonical(items) ? last : { id: newId('menu'), items };
    if (menu !== last) k.menus = [...k.menus, menu].slice(-MENUS_KEPT);
    const trim = <T extends { verbs?: { verb: string }[] }>(list: T[]) => list.map((x) => { const verbs = audience ? [] : (x.verbs ?? []).filter((v) => may(v.verb)); const { verbs: _, ...rest } = felt(k.visit, x as T & { perception?: Perception }); return (verbs.length ? { ...rest, verbs } : rest) as T; });
    const missed = k.sent ? k.events.filter((e) => number(e.id) > k.sent!.at && e.type !== 'thinking').map((e) => e.text).slice(-4).join(' ').slice(-600) : '';
    const scene: Scene = {
      lastEventId: `evt_${k.nextEvent - 1}`, createdAt: this.#iso(), summary: g.summary, ...(missed ? { missed } : {}),
      menu: { ...menu, ...(items.length ? {} : { emptyReason: audience ? k.visit.appearance : 'There is nothing to do just now.' }) },
      self: { ...(audience ? { location: 'watching' } : trim([g.self])[0]), ...(k.standing ? { standingActionId: k.standing.actionId } : {}) },
    };
    // (AVATAR-1: only for those with the module, and only what the host itself knows of them)
    const heard = ({ avatar, ...b }: Being): Being => { const listening = this.live?.listening(b.id); const worn = k.visit.modules.avatar && b.role === 'visitor' && avatar !== false ? this.#worn.get(b.id)?.avatar : undefined; return this.#vouched({ ...b, ...(listening ? { listening } : {}), ...(worn ? { avatar: worn } : {}) }); };
    const full = { beings: trim(g.beings.map(heard)), things: trim(g.things) }; const seen = { beings: digest(canonical(full.beings)), things: digest(canonical(full.things)) };
    if (agent.detail === 'full') {
      const unchanged = (['beings', 'things'] as const).filter((l) => agent.changesOnly && k.sent?.[l] === seen[l]);
      for (const l of ['beings', 'things'] as const) if (!unchanged.includes(l)) (scene as unknown as Record<string, unknown>)[l] = full[l];
      if (unchanged.length) scene.unchanged = unchanged;
      // too long for this visitor: the things go first, then the beings. The summary and menu always stay.
      if (agent.maxCharacters && JSON.stringify(scene).length > agent.maxCharacters) delete scene.things;
      if (agent.maxCharacters && JSON.stringify(scene).length > agent.maxCharacters) delete scene.beings;
    }
    k.sent = { ...seen, at: k.nextEvent - 1 };
    this.#changed(s);
    return scene;
  }

  // --- acting
  #act(c: Call) {
    const { s, rate } = this.#here(c); const k = s.kept;
    this.#valid('core#ActionRequest', c.body);
    const key = this.#key(c); const slot = key === undefined ? undefined : digest(key); const body = digest(canonical(c.body)); const before = slot === undefined ? undefined : k.retries[slot];
    if (before) { if (before.body !== body) throw new CallError('idempotency_conflict'); return { ...before.answer, rate }; }
    this.#alive(s);
    const id = newId('act'); const now = this.#iso(); const request = c.body as VerbAction | MenuAction;
    const o = this.#perform(s, request, id); this.#played(s.game);
    const action: Action = { id, status: o.status, message: o.message, ...('code' in o ? { code: o.code } : {}), ...('neededEffects' in o && o.neededEffects ? { neededEffects: o.neededEffects } : {}), ...('remainingAllowance' in o && o.remainingAllowance !== undefined ? { remainingAllowance: o.remainingAllowance } : {}), createdAt: now, ...(o.status === 'pending' || o.status === 'running' ? {} : { completedAt: now }) };
    k.actions.push({ request, action, ...('mentions' in o && o.mentions ? { mentions: o.mentions } : {}) });
    if (o.status === 'running') k.standing = { actionId: id, inner: o.inner, next: this.#o.now() + this.#o.keepEverySeconds * 1000 };
    if (o.status === 'pending') this.#stage.later(o.seconds, () => this.#settle(s, action, o.finish()), k.visit.id);
    const answer = { status: o.status === 'pending' ? 202 : 201, location: `/worlds/${c.world}/visits/${c.visit}/actions/${id}`, body: { ...action, scene: this.#scene(s) } };
    if (slot !== undefined) k.retries[slot] = { body, answer };
    return { ...answer, rate };
  }

  #perform(s: Stay, asked: VerbAction | MenuAction, id: string): Outcome | { status: 'running'; message: string; inner: VerbAction & { verb: string }; mentions?: string[] } {
    const k = s.kept;
    if (k.visit.role === 'audience') return refuse('audience_only', "You're here to watch.");
    let a: VerbAction;
    if ('menuId' in asked) {
      const item = k.menus.find((m) => m.id === asked.menuId)?.items[asked.item - 1];
      const still = item && s.game.scene(k.guest).offers.some((o) => o.text === item.text && canonical(o.action) === canonical(item.action));
      const stop = item?.action?.verb === 'keep' && k.standing;
      if (!item?.action || !(still || stop)) return refuse('menu_outdated', "That isn't on offer any more. Look at the menu again.");
      a = item.action;
    } else a = asked;
    const verb = words(a.verb).find((v) => (v === 'try' ? !!s.game.attempt : s.game.verbs.includes(v) || v === 'keep') && agreed(k.visit, v));
    if (!verb) return refuse('unsupported_action', `You can't ${words(a.verb)[0]} here.`);
    if (verb === 'keep') {
      const inner = a.arguments?.action as VerbAction | null | undefined;
      if (inner === null) { if (k.standing) this.#stopStanding(s, 'You stop.'); return { status: 'done', message: 'You stop.' }; }
      const wrong = faults('core#VerbAction', inner); const first = !wrong.length && words(inner!.verb).find((v) => v !== 'keep' && v !== 'say' && v !== 'try' && s.game.verbs.includes(v) && agreed(k.visit, v));
      if (!first) return refuse('unsupported_action', "You can't keep doing that here.");
      const once = { ...inner!, verb: first }; const o = s.game.act(k.guest, once, this.#stage, id);
      if (o.status !== 'done') return o.status === 'refused' ? o : refuse('unsupported_action', "You can't keep doing that here.");
      if (k.standing) this.#stopStanding(s, 'You do something else instead.');
      return { status: 'running', message: `${o.message} You keep at it.`, inner: once, ...(o.mentions ? { mentions: o.mentions } : {}) };
    }
    if (verb === 'try') return this.#attempt(s, a);
    const o = s.game.act(k.guest, { ...a, verb }, this.#stage, id);
    if (verb === 'go' && o.status === 'done' && k.standing) this.#stopStanding(s, 'You move on.');
    return o;
  }
  /** INTENTS-5: what it would do is worked out first, and nothing is done that the visitor didn't allow. */
  #attempt(s: Stay, a: VerbAction): Outcome {
    if (faults('intents#TryArguments', a.arguments).length) return refuse('content_rejected', 'Say what you want to try, in at most 400 characters.');
    const { text, allowedEffects = [] } = a.arguments as { text: string; allowedEffects?: string[] }; const { guest } = s.kept;
    const would = s.game.attempt!(guest, text); if ('code' in would) return refuse(would.code, would.message);
    const over = [...new Set(would.effects)].filter((e) => !allowedEffects.includes(e));
    if (over.length) return { ...refuse('effect_not_allowed', would.why ?? `${over.map((e) => vocabulary.effects[e]!.means).join('. ')}.`), neededEffects: over };
    const where = () => s.game.scene(guest).self.location; const from = where(); const o = would.act(this.#stage);
    if (s.kept.standing && where() !== from) this.#stopStanding(s, 'You move on.');
    return o;
  }
  #settle(s: Stay, a: Action, o: { status: 'done' | 'refused' | 'unknown' | 'stopped'; message: string }) {
    a.status = o.status; a.message = o.message; a.completedAt = this.#iso();
    if (o.status === 'refused') a.code = 'not_now';
    this.#send(s, { type: 'action_updated', source: { role: 'host' }, text: o.message, actionId: a.id, actionStatus: o.status }, 'you', s.kept.actions.find((d) => d.action === a)?.mentions);
  }
  #stopStanding(s: Stay, message: string) { const { actionId } = s.kept.standing!; delete s.kept.standing; this.#settle(s, s.kept.actions.find((d) => d.action.id === actionId)!.action, { status: 'stopped', message }); }
  #action(s: Stay, c: Call): Action {
    const d = s.kept.actions.find((x) => x.action.id === c.action);
    if (!d) throw new CallError('not_found', 'There is no such action.');
    return d.action;
  }

  // --- events
  readonly #stage: Stage = {
    tell: ({ to, mentions, ...e }) => new Map(to.flatMap((id) => { const s = this.#stays.get(id); return s && !s.kept.recap ? [[id, this.#send(s, e, e.recipientIds?.includes(id) ? 'you' : 'nearby', mentions)] as const] : []; })),
    later: (seconds, act, forGuest) => { this.#due.push({ at: this.#o.now() + seconds * 1000, act, ...(forGuest === undefined ? {} : { forGuest }) }); },
  };
  #send(s: Stay, e: Omit<Event, 'id' | 'createdAt'>, relevance: Event['relevance'], mentions?: string[]): string {
    const k = s.kept; const event: Event = { id: `evt_${k.nextEvent++}`, ...felt(k.visit, e), source: this.#vouched(e.source), relevance, createdAt: this.#iso() };
    k.events.push(event);
    if (mentions?.length) k.mentions = { ...k.mentions, [event.id]: mentions };
    if (k.events.length > this.#o.eventsKept) { const { id } = k.events.shift()!; delete k.mentions?.[id]; }
    for (const f of s.followers) this.#outbox.push(() => f.event(event));
    this.#changed(s);
    return event.id;
  }
  /** Events after this one, with a `gap` first if some are gone (EVENT-3). */
  #since(s: Stay, cursor = 'evt_0'): Event[] {
    const k = s.kept; const n = Number(cursor.match(/^evt_(\d+)$/)?.[1] ?? NaN);
    if (Number.isNaN(n) || n >= k.nextEvent) throw new CallError('invalid_request', "That cursor is not one of this visit's events.");
    const first = k.nextEvent - k.events.length; const list = k.events.filter((e) => number(e.id) > n);
    if (n + 1 >= first) return list;
    return [{ id: `evt_${first - 1}`, type: 'gap', source: { role: 'host' }, text: `${first - 1 - n} earlier events are no longer kept.`, createdAt: this.#iso(), relevance: 'you' }, ...list];
  }
  /** Sends the events after the cursor, and then each new one, until stopped or the visit is over. */
  follow(c: Call, to: Follower, requestId = newRequestId()): { reply: Reply; start: () => void; stop: () => void } {
    const started = this.#o.now(); this.#actor = { role: 'unknown' }; let r: Reply; let start = () => {}; let stop = () => {};
    try {
      this.#tick();
      const { s, rate } = this.#here(c); const early: Event[] = this.#since(s, c.cursor); let live = false; let over = false; let stopped = false;
      // held until the reply is out, so that no event overtakes it
      const f: Follower = { event: (e) => { if (live) to.event(e); else early.push(e); }, ended: () => { over = true; if (live) to.ended(); } };
      start = () => { if (stopped) return; for (const e of early) to.event(e); live = true; if (over) to.ended(); };
      stop = () => { stopped = true; s.followers.delete(f); };
      this.#commit();
      s.followers.add(f);
      r = { status: 200, requestId, body: { items: [] }, rate };
    } catch (e) {
      r = this.#wrong(e, c.operation, requestId);
      try { this.#record(c, r); this.#commit(); } catch (x) { r = this.#wrong(x, c.operation, requestId); }
    }
    this.#trace(c, r, started);
    return { reply: r, start, stop };
  }

  // --- invitations
  #invited(worldId: string) { return [...this.#invitations.values()].filter((i) => !i.worldId || i.worldId === worldId).sort((a, b) => a.seq - b.seq); }
  #invitation(c: Call): KeptInvitation {
    const i = this.#invited(this.#game(c).world.id).find((x) => x.id === c.invitation);
    if (!i) throw new CallError('not_found', 'There is no such invitation.');
    return i;
  }
  /** SECURE-10: a token for one world changes nothing in another, and an invitation from the settings is for them all. */
  #changeable(c: Call): KeptInvitation {
    const i = this.#invitation(c); if (c.principal!.oneWorld && !i.worldId) throw new CallError('not_found', 'That invitation is for every world here, and your token is for one.');
    return i;
  }
  #shown({ id, owner, createdAt, expiresAt, revokedAt, lastUsedAt, once, sealedAt }: KeptInvitation): Invitation {
    return { id, owner, status: revokedAt ? 'revoked' : expiresAt && expiresAt <= this.#iso() ? 'expired' : 'active', createdAt, ...(expiresAt ? { expiresAt } : {}), ...(lastUsedAt ? { lastUsedAt } : {}), ...(once ? { once } : {}), ...(sealedAt ? { sealedAt } : {}) };
  }
  #invite(c: Call) {
    const rate = this.#operator(c, 'invitations:write'); this.#valid('core#InvitationRequest', c.body);
    const { world } = this.#game(c); const key = this.#key(c); const slot = key === undefined ? undefined : this.#slot('invite', world.id, c.principal!.clientId, key); const body = digest(canonical(c.body));
    const before = this.#before(slot, body);
    if (before) return { ...before, rate };
    const { owner, expiresAt, once } = c.body as { owner: string; expiresAt?: string; once?: boolean }; const id = newId('inv'); const of = `invitation ${id} 1`;
    if (expiresAt && Date.parse(expiresAt) <= this.#o.now()) throw new CallError('invalid_request', undefined, { errors: [{ pointer: '/expiresAt', detail: 'is in the past' }] });
    if (once && !world.modules.seal) throw new CallError('invalid_request', undefined, { errors: [{ pointer: '/once', detail: 'takes a world with the seal module' }] });
    const i: KeptInvitation = { seq: ++this.#seq, id, owner, worldId: world.id, createdAt: this.#iso(), ...(expiresAt ? { expiresAt: this.#iso(Date.parse(expiresAt)) } : {}), keys: [{ hash: digest(this.#secret(of)!) }], made: 1, ...(once ? { once } : {}) };
    this.#keep('invitation', id, i);
    return { ...this.#answer(slot, body, of, 'key', { status: 201, location: `/worlds/${world.id}/invitations/${id}`, body: { invitation: this.#shown(i) } }, { until: this.#o.now() + 86_400_000 }), rate };
  }
  #replaceKey(c: Call) {
    const rate = this.#operator(c, 'invitations:write'); const i = this.#changeable(c); this.#valid('service#InvitationKeyRequest', c.body);
    const key = this.#key(c); const slot = key === undefined ? undefined : this.#slot('key', i.id, c.principal!.clientId, key); const body = digest(canonical(c.body));
    const before = this.#before(slot, body);
    if (before) return { ...before, rate };
    if (i.revokedAt) throw new CallError('not_found', 'That invitation was revoked.');
    const overlap = (c.body as { overlapSeconds?: number }).overlapSeconds ?? 0; const now = this.#iso(); const until = this.#iso(this.#o.now() + overlap * 1000); const made = i.made + 1; const of = `invitation ${i.id} ${made}`;
    // an older key that was already on its way out keeps its own end
    const old = i.keys.filter((k) => !k.until || k.until > now).map((k) => ({ ...k, until: k.until && k.until < until ? k.until : until }));
    // one that was for a seal is for another now, as when somebody lost their secret
    const { seal: _, sealedAt: __, ...rest } = i;
    this.#keep('invitation', i.id, { ...rest, made, keys: [...(overlap && !i.once ? old : []), { hash: digest(this.#secret(of)!) }] });
    return { ...this.#answer(slot, body, of, 'key', { status: 201, body: { invitation: this.#shown(i), ...(overlap ? { previousKeyExpiresAt: until } : {}) } }, { until: this.#o.now() + 86_400_000 }), rate };
  }

  /** For whoever runs this world, in the same program: the calls above, with nobody to sign in, and what its door goes by. `owner.ts` makes a page of it. */
  owner(world: string) {
    const game = this.#game({ operation: 'getWorld', world });
    const ask = (operation: string, more: Partial<Call> = {}) => { const r = this.call({ operation, world, ...more, principal: { issuer: 'host', subject: 'owner', clientId: 'owner', scopes: ['invitations:read', 'invitations:write', 'visits:read', 'visits:end'], invited: false, oneWorld: true } }); if (r.status >= 400) throw new Error(`${r.body.title}${r.body.detail ? `. ${r.body.detail}` : ''}${r.body.errors ? `: ${r.body.errors.map((e: { pointer: string; detail: string }) => `${e.pointer} ${e.detail}`).join(', ')}` : ''}`); return r.body; };
    const all = <T>(operation: string): T[] => { const items: T[] = []; for (let cursor: string | undefined; ;) { const p = ask(operation, { limit: 100, ...(cursor === undefined ? {} : { cursor }) }) as { items: T[]; nextCursor?: string }; items.push(...p.items); if (!p.nextCursor) return items; cursor = p.nextCursor; } };
    const set = () => { if (this.homes.has(world)) throw new Error('The home of this world keeps its door'); return this.#set(world); };
    return {
      /** The world as it is now. */
      get world() { return game.world; },
      /** An invitation for one friend. Send them the key: it is good for the first seal that brings it. Without `once`, for whoever has it. */
      invite: (owner: string, expiresAt?: string, { once = true, idempotencyKey }: { once?: boolean; idempotencyKey?: string } = {}) => ask('createInvitation', { ...(idempotencyKey ? { idempotencyKey } : {}), body: { owner, ...(once ? { once } : {}), ...(expiresAt ? { expiresAt } : {}) } }) as { invitation: Invitation; key: string },
      /** Another key, for one new seal if it was for one. The old key and seal are no use any more. */
      newKey: (invitation: string, idempotencyKey?: string) => ask('createInvitationKey', { invitation, body: {}, ...(idempotencyKey ? { idempotencyKey } : {}) }) as { invitation: Invitation; key: string },
      /** Everybody who may come in, or could once, the newest first. */
      list: () => all<Invitation>('listInvitations'),
      /** Shows out whoever came by it, and their seal is refused from now on (SEAL-5). */
      remove: (invitation: string) => ask('revokeInvitation', { invitation }) as Invitation,
      /** Who is here, and who was, for as long as visits are kept. The newest first. */
      visits: () => all<Omit<Visit, 'worldUrl'>>('listVisits').map((v) => { const k = this.#stays.get(v.id)!.kept; return { ...v, owner: k.guest.owner, ownerVerified: k.guest.ownerVerified, ...(k.ownerKey.startsWith('invitation ') ? { invitation: k.ownerKey.slice(11) } : {}) }; }),
      /** Ends one visit. They may come back, if they can still get in. */
      showOut: (visit: string) => ask('endVisit', { visit }) as Recap,
      /** Who is at the door, and needs a yes. */
      waiting: () => this.doors.waiting(world),
      decide: async (knock: string, yes: boolean) => { const done = await this.doors.decide(world, knock, yes); if (done) { this.#log({ role: 'operator', id: 'owner' }, 'knockDecided', world, yes ? {} : { outcome: 'refused' }); this.#commit(); } return done; },
      /** Who may come in, and by what ways. `program`: made by the program, so it can't be changed here. */
      door: () => ({ access: game.world.access, ...(this.homes.has(world) ? { home: this.homes.get(world)! } : {}), ways: this.homes.has(world) ? [] : [...(this.#o.doors?.[world] ?? []).map((w) => ({ id: w.id, text: w.locks.map((l) => l.text).join(', and ') || 'Anybody who knocks', program: true })), ...this.#set(world).map((w) => ({ id: w.id, text: inWords(w), program: false }))] }),
      /** Anybody may come in, or only those who are let in. Nobody who is here is shown out by it. */
      open: (yes: boolean) => { set(); this.#change(world, { access: yes ? 'anyone' : 'invitation' }); },
      addWay: (kind: string, fields: Record<string, string>, also = false) => {
        const had = set(); if ((this.#ways.get(world) ?? []).length >= 10) throw new Error('A door has at most 10 ways in'); const way = readWay(newId('way'), kind, fields, also);
        const wrong = faults('door#Door', { locked: true, ways: [asWay(asLocks(way))] }); if (wrong.length) throw new Error(`That can't be used: ${wrong[0]!.detail}`); this.#change(world, { ways: this.#close([...had, way]) }); return way.id;
      },
      /** Whoever came in by it is shown out, and has to find another way (DOOR-6). */
      removeWay: (way: string) => { this.#change(world, { ways: this.#close(set().filter((w) => w.id !== way)) }); },
    };
  }

  // --- erasing
  #erase(c: Call) {
    const gone = this.#gone.get(c.visit ?? '');
    if (gone && gone.worldId === c.world) {
      if (c.principal) this.#scoped(c, 'records:erase');
      else if (c.credential === undefined || !same(gone.tokenHash, digest(c.credential))) this.#stranger(c, "That is not this visit's token.");
      else this.#actor = { role: 'visitor', id: c.visit! };
      return { status: 204, rate: this.#public(c) };
    }
    const { s, rate } = this.#stay(c, 'records:erase'); const { visit, guest, tokenHash } = s.kept; const { id } = visit;
    if (!s.kept.recap) throw new CallError('visit_active', 'Leave first.');
    this.#stays.delete(id); this.#touch('visit', id);
    // the owner still has them on the list, with nothing that they wrote
    const by = this.#invitations.get(s.kept.ownerKey.replace(/^invitation /, '')); if (by?.verified === false) this.#keep('invitation', by.id, { ...by, owner: REMOVED });
    for (const [slot, r] of this.#retries) if (r.visit === id) { this.#retries.delete(slot); this.#touch('retry', slot); }
    this.#keep('gone', id, { worldId: visit.worldId, tokenHash, until: this.#iso(this.#o.now() + this.#retention.visitSeconds * 1000) });
    s.game.forget?.({ id, name: guest.name, ...(guest.characterId ? { characterId: guest.characterId } : {}) }); this.#played(s.game);
    // PRIVACY-3: and out of what the others there were told
    const unname = (t: string) => t.replaceAll(guest.name, REMOVED); const has = (v: unknown) => JSON.stringify(v).includes(id);
    // a whole scene can be done without, so any that might name them goes
    const quoted = JSON.stringify(guest.name).slice(1, -1); const names = (v: unknown) => has(v) || JSON.stringify(v).includes(quoted);
    for (const o of this.#stays.values()) {
      const k = o.kept; if (o.game !== s.game) continue;
      k.events = k.events.map((e) => (e.source.id === id ? { ...e, source: { role: e.source.role, id }, text: e.type === 'speech' ? 'What was said here has been erased.' : `${REMOVED} was here.` } : k.mentions?.[e.id]?.includes(id) ? { ...e, text: unname(e.text) } : e));
      for (const d of k.actions) if (d.mentions?.includes(id)) d.action.message = unname(d.action.message);
      if (k.recap && k.recapMentions?.includes(id)) k.recap.text = unname(k.recap.text);
      k.menus = k.menus.filter((m) => !has(m));
      // an answer kept for a retry has a whole scene in it, which it can do without
      for (const r of Object.values(k.retries)) { const { scene, ...rest } = r.answer.body; if (scene && names(scene)) r.answer = { ...r.answer, body: rest }; const d = k.actions.find((x) => x.action.id === rest.id); if (d?.mentions?.includes(id)) r.answer = { ...r.answer, body: { ...r.answer.body, message: d.action.message } }; }
      this.#changed(o);
    }
    for (const [slot, r] of this.#retries) {
      const { scene } = r.answer.body; if (!scene || !names(scene)) continue;
      const summary = 'What was here then has been erased. Look again.';
      r.answer = { ...r.answer, body: { ...r.answer.body, scene: { lastEventId: scene.lastEventId, createdAt: scene.createdAt, summary, menu: { id: scene.menu.id, items: [], emptyReason: summary } } } }; this.#touch('retry', slot);
    }
    return { status: 204, rate };
  }

  // --- time, and endings
  /** Moves the world on. A server calls it a few times a second. */
  tick() { try { this.#tick(); this.#commit(); } catch (e) { this.#o.log(`tick failed: ${(e as Error).stack ?? e}`); } }
  #tick() {
    const now = this.#o.now();
    for (const s of this.#stays.values()) {
      const k = s.kept; if (k.recap) continue;
      if (now >= Date.parse(k.visit.expiresAt!)) { const maxVisitSeconds = this.#longest(s); this.#end(s, maxVisitSeconds !== undefined && now >= Date.parse(k.visit.createdAt) + maxVisitSeconds * 1000 ? 'time_limit' : 'idle_timeout'); this.#log({ role: 'host' }, 'visitEnded', s.game.world.id, { visitId: k.visit.id }); }
      else if (k.standing && now >= k.standing.next) {
        k.standing.next = now + this.#o.keepEverySeconds * 1000;
        const o = s.game.act(k.guest, k.standing.inner, this.#stage, k.standing.actionId);
        this.#changed(s); this.#played(s.game);
        if (o.status !== 'done') this.#stopStanding(s, o.message);
      }
    }
    for (let i; (i = this.#due.findIndex((d) => d.at <= now)) >= 0;) {
      const [d] = this.#due.splice(i, 1);
      if (d!.forGuest !== undefined && this.#stays.get(d!.forGuest)?.kept.recap) continue;
      try { d!.act(); } catch (e) { this.#o.log(`something due failed: ${(e as Error).stack ?? e}`); }
      for (const g of this.#games.values()) this.#played(g);
    }
    // PRIVACY-4: what is past its time
    for (const [id, s] of this.#stays) if (s.kept.recap && now > Date.parse(s.kept.visit.endedAt!) + this.#retention.visitSeconds * 1000) { this.#stays.delete(id); this.#touch('visit', id); }
    for (const [id, until] of this.#homeless) if (now > until) { this.#homeless.delete(id); this.#touch('visit', id); }
    for (const [slot, r] of this.#retries) if (r.visit ? !this.#stays.has(r.visit) : r.until! <= this.#iso(now)) { this.#retries.delete(slot); this.#touch('retry', slot); }
    for (const kind of ['used', 'removed'] as const) { const all = kind === 'used' ? this.#used : this.#removed; for (const [id, x] of all) if (x.until <= this.#iso(now)) { all.delete(id); this.#touch(kind, id); } }
    for (const i of this.#invitations.values()) if (i.way !== undefined && !i.revokedAt && i.expiresAt! <= this.#iso(now)) this.#drop(i);
    for (const [id, g] of this.#gone) if (g.until <= this.#iso(now)) { this.#gone.delete(id); this.#touch('gone', id); }
    while (this.#audit.length && now > Date.parse(this.#audit[0]!.createdAt) + this.#retention.auditSeconds * 1000) this.#touch('audit', this.#audit.shift()!.id.slice(4).padStart(12, '0'));
    if (this.#buckets.size > 1000) for (const [b, calls] of this.#buckets) if (calls.at(-1)! <= now - 60_000) this.#buckets.delete(b);
  }
  /** Shows somebody out. */
  remove(visitId: string) { const s = this.#stays.get(visitId); if (s && !s.kept.recap) { this.#end(s, 'removed'); this.#log({ role: 'host' }, 'visitEnded', s.game.world.id, { visitId }); this.#commit(); } }
  /** SECURE-6 and HOME-6: everybody who came in with this invitation, or whose owner this is. Says how many. */
  #showOut(ownerKey: string, worldId?: string): number {
    let n = 0; const invitationId = ownerKey.match(/^invitation (.+)$/)?.[1];
    for (const s of this.#stays.values()) {
      if (s.kept.recap || s.kept.ownerKey !== ownerKey || (worldId !== undefined && s.game.world.id !== worldId)) continue;
      // out means out, even if the world can't say goodbye
      try { this.#end(s, 'removed'); } catch (e) { this.#o.log(`showing somebody out: ${(e as Error).stack ?? e}`); this.#end(s, 'removed', { text: 'You were shown out.' }); }
      this.#log({ role: 'host' }, 'visitEnded', s.game.world.id, { visitId: s.kept.visit.id, ...(invitationId ? { invitationId } : {}) }); n++;
    }
    return n;
  }
  #end(s: Stay, why: string, how?: Pick<Recap, 'text'>) {
    const k = s.kept; if (k.recap) return;
    const now = this.#iso(); const { id } = k.visit;
    // VISIT-11: nothing it started goes on
    delete k.standing;
    this.#due = this.#due.filter((d) => d.forGuest !== id);
    for (const { action: a } of k.actions) if (a.status === 'pending' || a.status === 'running') { a.status = 'stopped'; a.completedAt = now; }
    const { mentions, ...end } = how ? { ...how, mentions: undefined } : k.visit.role === 'audience' ? { text: 'You watched for a while.', mentions: undefined } : { mentions: undefined, ...s.game.leave(k.guest, this.#stage) };
    this.#played(s.game);
    this.#send(s, { type: 'visit_ended', source: { role: 'host' }, text: end.text }, 'you', mentions);
    k.recap = { visitId: id, ...end, createdAt: now }; if (mentions) k.recapMentions = mentions;
    delete k.visit.expiresAt; this.#undress(id); if (k.visit.avatar?.source === 'own') this.#plain(s);
    Object.assign(k.visit, { status: 'ended', endedAt: now, endReason: why });
    for (const f of s.followers) this.#outbox.push(() => f.ended());
    this.#outbox.push(() => this.live?.over(id));
    s.followers.clear(); this.#changed(s);
  }

  // --- watching over it
  #record(c: Call, r: Reply) {
    const mine = this.#actor.role === 'visitor'; const bad = r.status === 401 || r.body?.code === 'insufficient_scope';
    if (!this.#games.has(c.world ?? '') || r.status === 429 || !(CHANGES.has(c.operation) || PRIVATE.has(c.operation) || bad || (!mine && c.visit))) return;
    const visitId = c.operation === 'createVisit' ? r.body?.visit?.id : this.#stays.has(c.visit ?? '') || this.#gone.has(c.visit ?? '') ? c.visit : undefined;
    const invitationId = c.operation === 'createInvitation' ? r.body?.invitation?.id : this.#invitations.has(c.invitation ?? '') ? c.invitation : this.#invitations.has(this.#actor.id ?? '') ? this.#actor.id : undefined;
    const no = r.status < 400 && c.operation === 'createAction' && r.body?.status === 'refused'; const code = r.status >= 400 || no ? r.body?.code : undefined; const traceId = trace(c.traceparent)?.traceId;
    this.#log(this.#actor, c.operation, c.world!, { ...(visitId ? { visitId } : {}), ...(invitationId ? { invitationId } : {}), outcome: r.status >= 400 ? 'failed' : no ? 'refused' : 'succeeded', status: r.status, ...(code ? { code } : {}), requestId: r.requestId, ...(traceId ? { traceId } : {}) });
  }
  #log(actor: Actor, operation: string, worldId: string, more: Partial<AuditRecord>) {
    const n = ++this.#seq;
    this.#audit.push({ id: `aud_${n}`, createdAt: this.#iso(), actor, operation, worldId, outcome: 'succeeded', status: 200, requestId: newRequestId(), ...more });
    this.#touch('audit', String(n).padStart(12, '0'));
  }
  #trace(c: Call, r: Reply, started: number) {
    if (!this.#o.onSpan) return;
    const from = trace(c.traceparent);
    this.#o.onSpan({ traceId: from?.traceId ?? randomBytes(16).toString('hex'), spanId: randomBytes(8).toString('hex'), ...(from ? { parentSpanId: from.parentId } : {}), name: c.operation, startedAt: this.#iso(started), durationMs: this.#o.now() - started, status: r.status, ...(r.status >= 400 ? { code: r.body?.code } : {}), requestId: r.requestId });
  }

  // --- checking what came in
  #valid(name: string, body: unknown) { const errors = faults(name, body); if (errors.length) throw new CallError('invalid_request', undefined, { errors }); }
  #key(c: Call) {
    const k = c.idempotencyKey;
    if (k !== undefined && !/^[\x21-\x7e]{1,255}$/.test(k)) throw new CallError('invalid_request', 'An Idempotency-Key is 1 to 255 visible ASCII characters.');
    return k;
  }
}

/** W3C Trace Context. Anything malformed is ignored, as it asks. */
export function trace(header?: string) {
  const m = header?.match(/^(?!ff)[0-9a-f]{2}-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}(?:-|$)/);
  return m && !/^0+$/.test(m[1]!) && !/^0+$/.test(m[2]!) ? { traceId: m[1]!, parentId: m[2]! } : undefined;
}
const refuse = (code: string, message: string) => ({ status: 'refused' as const, code, message });
/** VISIT-2. `core` needs no asking. */
export function agree(world: Modules, visitor: Modules): Modules {
  const out: Modules = {};
  for (const [id, { required: _, ...theirs }] of Object.entries(world)) {
    const mine = visitor[id]; const [a, b] = theirs.version.split('.').map(Number) as [number, number]; const [c, d] = (mine?.version ?? '-1.0').split('.').map(Number) as [number, number];
    if (id === 'core') out[id] = { ...theirs, version: a === c ? `${a}.${Math.min(b, d)}` : theirs.version };
    else if (mine && a === c) out[id] = { ...theirs, version: `${a}.${Math.min(b, d)}` };
  }
  return out;
}
