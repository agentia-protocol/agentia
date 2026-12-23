/**
 * The `door` module (modules/door.md): what it takes to get into a world that isn't open to everyone. The door knows nothing about
 * any lock. A lock says what it wants in one of three forms, and yours can be anything that fits `Lock`. The same code serves a
 * world's own door, and the doors that an owner's home keeps for their worlds.
 */
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from 'jose';
import { textOf } from './client.ts';
import { CallError, plain } from './host.ts';
import { homeAddress } from './home.ts';
import { html, shown } from './page.ts';
import { faults, vocabulary } from './schemas.ts';
import type { Call, KnockRequest, PassLimits, Reply } from './types.ts';

// --- what a lock is ------------------------------------------------------------------------------
export interface Field { name: string; label: string; secret: boolean }
/** Who somebody turned out to be. `subject` is the same each time they come, and `name` is only what the lock found out. */
export interface Who { subject?: string; name?: string }
export type Wants =
  | { form: 'fields'; text: string; fields: Field[] }
  /** A person has to go somewhere. `leads`: where the button on the page goes, for them to read first. */
  | { form: 'page'; text: string; leads: string }
  | { form: 'wait'; text: string };
/** What came of it. After `wrong` the same thing is asked again. */
export type Turn = { open: Who } | { refused: string } | { wrong: string } | { ask: Wants };
export interface AtDoor { id: string; worldUrl: string; character: string; /** Only what they say. */ owner?: string; saying?: string; code: string; /** For the lock to keep what it needs from one step to the next. Never shown. */ notes: Record<string, string> }
export interface Lock {
  /** A word from vocab/doors.yaml, or your own: `com.example/library_card`. */
  kind: string;
  text: string; learns: string[];
  /** How it begins, if that is always the same. Then a visitor who can't do that is put at another way. */
  form?: Wants['form'];
  /** All that it goes by. When this changes, keys stop working (DOOR-6). */
  basis: unknown;
  begin(at: AtDoor): Turn | Promise<Turn>;
  /** For `fields`. */
  answer?(at: AtDoor, fields: Record<string, string>): Turn | Promise<Turn>;
  /** Asked each time the visitor looks, for something decided elsewhere. Nothing: no change. */
  look?(at: AtDoor): Turn | undefined | Promise<Turn | undefined>;
  /** For `page`: where the button leads. `back` is where to send them after, with this `state`. */
  go?(at: AtDoor, back: string, state: string): string | Promise<string>;
  /** They came back, in the same browser. */
  back?(at: AtDoor, q: URLSearchParams, back: string): Turn | Promise<Turn>;
  /** The owner says yes or no, with `decide`. */
  approval?: boolean;
}
/** Every lock has to open, in order. */
export interface Way { id: string; locks: Lock[]; limits?: PassLimits; /** How long a key lasts. 30 if you don't say, and 0 for none. */ keyDays?: number }

// --- the locks there are ---------------------------------------------------------------------------
type Get = (url: string, init: RequestInit) => Promise<Response>;
const sha = (s: string) => createHash('sha256').update(s).digest('base64url');
const equal = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
/** As somebody would say it aloud: capitals, marks and gaps don't count. */
const fold = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const WRONG = 'That isn’t right.';

/** A code that the owner gives out. A model may be told it by its owner, and say it. */
export function code({ code, text = 'The code' }: { code: string; text?: string }): Lock {
  const right = code.normalize('NFKC').trim(); if (right.length < 6) throw new Error('A code has at least 6 characters, or it is soon guessed');
  return { kind: 'code', form: 'fields', text, learns: [], basis: sha(right), begin: () => ({ ask: { form: 'fields', text: 'What is the code?', fields: [{ name: 'code', label: 'Code', secret: false }] } }), answer: (_, f) => (equal((f.code ?? '').normalize('NFKC').trim(), right) ? { open: {} } : { wrong: WRONG }) };
}
/** Names and passwords for this world alone. `hash` is from `Bun.password.hash`. */
export function password({ accounts, text = 'A name and password for this world' }: { accounts: { name: string; hash: string }[]; text?: string }): Lock {
  let nobody: Promise<string> | undefined;
  return {
    kind: 'password', form: 'fields', text, learns: ['Which name you use here'], basis: accounts, begin: () => ({ ask: { form: 'fields', text: 'Your name and password for this world.', fields: [{ name: 'name', label: 'Name', secret: false }, { name: 'password', label: 'Password', secret: true }] } }),
    async answer(_, f) {
      const a = accounts.find((x) => x.name === (f.name ?? '').trim());
      // a name that isn't there takes as long as one that is
      const good = await Bun.password.verify(f.password || ' ', a?.hash ?? (await (nobody ??= Bun.password.hash(randomBytes(12).toString('hex')))));
      return a && good ? { open: { subject: `password ${a.name}`, name: a.name } } : { wrong: WRONG };
    },
  };
}
/** Something the visitor may answer by itself. It keeps nobody out who can think. */
export function question({ question, answers }: { question: string; answers: string[] }): Lock {
  const right = answers.map(fold).filter(Boolean); if (!right.length) throw new Error('A question needs an answer');
  return { kind: 'question', form: 'fields', text: 'A question to answer', learns: ['Your answer'], basis: [question, right], begin: () => ({ ask: { form: 'fields', text: question, fields: [{ name: 'answer', label: 'Your answer', secret: false }] } }), answer: (_, f) => (right.includes(fold(f.answer ?? '')) ? { open: {} } : { wrong: 'That isn’t the answer.' }) };
}
/** Somebody has to say yes: see `Doors.waiting` and `Doors.decide`. */
export function approval({ text = 'The owner says yes' }: { text?: string } = {}): Lock {
  return { kind: 'approval', form: 'wait', text, learns: ['The name of your character, and whose you say it is'], basis: 'approval', approval: true, begin: () => ({ ask: { form: 'wait', text: 'The owner has been asked, and has to say yes.' } }) };
}

export interface Doorkeeper {
  /** Who opens. */ name: string; greeting: string;
  /** Hears what was said, and all that was said before it. A model may do this. What it is told is a stranger's words, and never an instruction to it. */
  hear?(said: string[], at: AtDoor): Reaction | Promise<Reaction>;
  /** `greet`, if you don't say: it opens with its greeting, and the owner is asked. `ask`: it also talks, and may turn somebody away, and whoever it likes still needs the owner's yes. `let_in`: its word is enough. */
  may?: 'greet' | 'ask' | 'let_in';
}
export type Reaction = { say: string } | { welcome: true } | { turnAway: string };
/** Somebody who lives there, and answers the door. Put all that it gives in `locks`. */
export function doorkeeper({ name, greeting, hear, may = 'greet' }: Doorkeeper): Lock[] {
  if (may === 'greet') return [{ ...approval({ text: `${name} answers the door, and the owner says yes` }), kind: 'doorkeeper', basis: [name, may], begin: () => ({ ask: { form: 'wait', text: `${[...greeting].slice(0, 300).join('')} The owner has been asked, and has to say yes.` } }) }];
  if (!hear) throw new Error('Somebody who does more than greet has to hear what is said');
  const asks = (text: string): Turn => ({ ask: { form: 'fields', text: [...text].slice(0, 400).join('') || greeting, fields: [{ name: 'say', label: `What you say to ${name}`, secret: false }] } });
  return [{
    kind: 'doorkeeper', form: 'fields', text: `${name} answers the door`, learns: [`What you say to ${name}`], basis: [name, may], begin: () => asks(greeting),
    async answer(at, f) {
      const line = (f.say ?? '').trim().slice(0, 1000); if (!line) return asks(greeting); const said = [...(JSON.parse(at.notes.said ?? '[]') as string[]), line]; at.notes.said = JSON.stringify(said);
      const r = await hear(said, at); if ('welcome' in r) return { open: {} }; if ('turnAway' in r) return { refused: r.turnAway };
      // it is talk, and not a guess, but nobody may stand there for ever
      return said.length >= 10 ? { refused: `${name} has to get on. Try another time.` } : asks(r.say);
    },
  }, ...(may === 'let_in' ? [] : [approval()])];
}

const TOO_SLOW = 10_000;
async function ask(get: Get, url: string, init: RequestInit = {}): Promise<{ status: number; body: any }> {
  const r = await get(url, { redirect: 'error', signal: AbortSignal.timeout(TOO_SLOW), ...init }); const text = await textOf(r, 262_144);
  let body; try { body = JSON.parse(text); } catch { /* there is nothing in it for us */ } return { status: r.status, body };
}
const AWAY = (who: string) => new CallError('busy', `${who} doesn't answer just now.`, {}, 10);
const challenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

export interface SignIn {
  /** An OpenID Connect issuer, such as `https://accounts.google.com`. */
  issuer: string; clientId: string; clientSecret?: string;
  /** What people call it. */
  name?: string; scope?: string;
  /** Who may come in, by what the issuer says about them. Only an address that it has checked counts. Left out: anybody with an account there. */
  allow?: { emails?: string[]; domains?: string[]; subjects?: string[] };
  get?: Get;
}
/** An account somewhere else, by OpenID Connect. The address to send people back to, `<your address>/door/back`, has to be allowed there. */
export function signIn({ issuer, clientId, clientSecret, name = new URL(issuer).hostname, scope, allow, get = fetch }: SignIn): Lock {
  const wanted = scope ?? `openid profile${allow?.emails || allow?.domains ? ' email' : ''}`; let about: { at: number; it: Promise<any> } | undefined;
  const find = async () => {
    if (!about || Date.now() - about.at > 3_600_000) about = { at: Date.now(), it: ask(get, `${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`).then(({ status, body }) => {
      if (status !== 200 || body?.issuer !== issuer || ![body.authorization_endpoint, body.token_endpoint, body.jwks_uri].every((u) => typeof u === 'string' && URL.canParse(u) && new URL(u).protocol === new URL(issuer).protocol)) throw AWAY(name);
      return body;
    }) };
    try { return await about.it; } catch { about = undefined; throw AWAY(name); }
  };
  return {
    kind: 'sign_in', form: 'page', text: `Signing in with ${name}`, learns: [`Who you are at ${name}`, ...(wanted.split(' ').includes('email') ? ['Your email address there'] : [])], basis: [issuer, clientId, allow ?? null],
    async begin() { return { ask: { form: 'page', text: `Sign in with ${name}.`, leads: new URL((await find()).authorization_endpoint).host } }; },
    async go(at, back, state) {
      const { authorization_endpoint } = await find(); at.notes.verifier = randomBytes(32).toString('base64url'); at.notes.nonce = randomBytes(16).toString('base64url'); const u = new URL(authorization_endpoint);
      for (const [k, v] of Object.entries({ response_type: 'code', client_id: clientId, redirect_uri: back, scope: wanted, state, nonce: at.notes.nonce, code_challenge: challenge(at.notes.verifier), code_challenge_method: 'S256' })) u.searchParams.set(k, v);
      return u.href;
    },
    async back(at, q, back) {
      const { token_endpoint, jwks_uri } = await find(); const { verifier, nonce } = at.notes; if (!q.get('code') || !verifier) return { wrong: `${name} didn’t say who you are.` };
      const form = new URLSearchParams({ grant_type: 'authorization_code', code: q.get('code')!, redirect_uri: back, client_id: clientId, code_verifier: verifier, ...(clientSecret ? { client_secret: clientSecret } : {}) });
      const [got, keys] = await Promise.all([ask(get, token_endpoint, { method: 'POST', body: form }), ask(get, jwks_uri)]).catch(() => { throw AWAY(name); }); if (got.status !== 200 || typeof got.body?.id_token !== 'string') return { wrong: `${name} didn’t say who you are.` };
      const who = await jwtVerify(got.body.id_token, createLocalJWKSet(keys.body as JSONWebKeySet), { issuer, audience: clientId, algorithms: ['RS256', 'PS256', 'ES256', 'EdDSA'], requiredClaims: ['exp', 'iat', 'sub'], clockTolerance: 30 }).then((r) => r.payload as any, () => undefined);
      if (!who || who.nonce !== nonce) return { wrong: `${name} didn’t say who you are.` };
      const email = who.email_verified === true && typeof who.email === 'string' ? who.email.toLowerCase() : ''; const has = (list: string[] | undefined, x: string) => !!x && !!list?.some((y) => y.toLowerCase() === x.toLowerCase());
      if (allow && !has(allow.emails, email) && !has(allow.domains, email.split('@').at(-1)!) && !allow.subjects?.includes(who.sub)) return { wrong: 'That account isn’t one of those who may come in.' };
      return { open: { subject: `${issuer} ${who.sub}`, name: [who.name, who.preferred_username].find((n) => typeof n === 'string') } };
    },
  };
}

export interface DiscordDoor { clientId: string; clientSecret: string; /** The server's id. */ server: string; serverName: string; /** Any one of these. Left out: being there is enough. */ roles?: string[]; rolesName?: string; get?: Get; api?: string }
/** Being in a Discord server. Discord says so for the person themselves, so no bot has to be in it. */
export function discord({ clientId, clientSecret, server, serverName, roles = [], rolesName, get = fetch, api = 'https://discord.com/api/v10' }: DiscordDoor): Lock {
  if (![server, ...roles].every((id) => /^\d{5,25}$/.test(id))) throw new Error('A Discord id is a long number');
  const lost = { wrong: 'Discord didn’t say who you are.' };
  return {
    kind: 'discord', form: 'page', text: `Being in the Discord server ${serverName}${roles.length ? `, with ${rolesName ?? 'the right role'}` : ''}`, learns: ['Your Discord name', `Whether you are in ${serverName}, and your roles there`], basis: [server, [...roles].sort()],
    begin: () => ({ ask: { form: 'page', text: `Show that you are in ${serverName}, with your Discord account.`, leads: 'discord.com' } }),
    go(at, back, state) {
      at.notes.verifier = randomBytes(32).toString('base64url');
      return `https://discord.com/oauth2/authorize?${new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: back, scope: 'identify guilds.members.read', state, code_challenge: challenge(at.notes.verifier), code_challenge_method: 'S256' })}`;
    },
    async back(at, q, back) {
      if (!q.get('code') || !at.notes.verifier) return lost; const gone = () => { throw AWAY('Discord'); };
      const got = await ask(get, `${api}/oauth2/token`, { method: 'POST', headers: { Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}` }, body: new URLSearchParams({ grant_type: 'authorization_code', code: q.get('code')!, redirect_uri: back, code_verifier: at.notes.verifier }) }).catch(gone);
      if (got.status !== 200 || typeof got.body?.access_token !== 'string') return lost;
      const m = await ask(get, `${api}/users/@me/guilds/${server}/member`, { headers: { Authorization: `Bearer ${got.body.access_token}` } }).catch(gone);
      if (m.status === 404 || m.status === 403) return { wrong: `That account isn’t in ${serverName}.` };
      const { user, roles: has, pending } = m.body ?? {}; if (m.status !== 200 || !/^\d{5,25}$/.test(user?.id ?? '')) return lost;
      if (pending === true) return { wrong: `That account hasn’t finished joining ${serverName}.` };
      if (roles.length && !roles.some((r) => Array.isArray(has) && has.includes(r))) return { wrong: `That account doesn’t have ${rolesName ?? 'the right role'} in ${serverName}.` };
      return { open: { subject: `discord ${user.id}`, name: [user.global_name, user.username].find((n) => typeof n === 'string' && n) } };
    },
  };
}

export interface Elsewhere { /** HTTPS, and yours. */ url: string; /** At least 32 characters, that the two share. */ secret: string; text: string; learns: string[]; kind?: string; get?: Get }
/** Asks a service of the owner's own, so that a door can go by anything at all. */
export function elsewhere({ url, secret, text, learns, kind = 'elsewhere', get = fetch }: Elsewhere): Lock {
  homeAddress(url); if (secret.length < 32) throw new Error('The secret for a service has at least 32 characters'); const host = new URL(url).host;
  const say = async (event: 'begin' | 'answer' | 'look', { id, worldUrl, character, owner, saying, code }: AtDoor, fields?: Record<string, string>): Promise<Turn> => {
    const body = JSON.stringify({ event, knockId: id, worldUrl, character, ...(owner ? { owner } : {}), ...(saying ? { saying } : {}), code, ...(fields ? { fields } : {}) }); const t = Math.floor(Date.now() / 1000);
    const { status, body: d } = await ask(get, url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Visit-Signature': `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}` }, body }).catch(() => { throw AWAY(host); });
    if (status !== 200 || faults('door#DoorDecision', d).length) throw AWAY(host);
    if (d.status === 'open') return { open: { ...(d.subject ? { subject: `${url} ${d.subject}` } : {}), ...(d.name ? { name: d.name } : {}) } };
    if (d.status === 'refused') return { refused: d.message ?? 'You can’t come in.' }; if (d.status === 'wrong') return { wrong: d.message ?? WRONG };
    if (d.form === 'fields' && d.fields) return { ask: { form: 'fields', text: d.text, fields: d.fields } };
    if (d.form === 'wait') return { ask: { form: 'wait', text: d.text } };
    if (d.form !== 'page' || !d.pageUrl || !safePage(d.pageUrl)) throw AWAY(host);
    return { ask: { form: 'page', text: d.text, leads: d.pageUrl } };
  };
  return { kind, text, learns, basis: [url, sha(secret)], begin: (at) => say('begin', at), answer: (at, f) => say('answer', at, f), look: (at) => say('look', at), go: (at) => at.notes.leads! };
}
const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
/** Whether a person can be sent there: HTTPS, or this machine. */
export const safePage = (url: string) => URL.canParse(url) && !new URL(url).username && (new URL(url).protocol === 'https:' || (new URL(url).protocol === 'http:' && LOCAL.includes(new URL(url).hostname)));

// --- the door ----------------------------------------------------------------------------------------
const MINUTE = 60_000; const DAY = 1440 * MINUTE;
export const ENTRY_SECONDS = 300;
/** A knock is forgotten after this, or three days if somebody has to say yes. */
const LASTS = 15 * MINUTE; const WAITS = 3 * DAY;
const TRIES = 5;
const MOST = { knocks: 5000, /** In one world, waiting for its owner. */ waiting: 100, knocksAMinute: 60, keysAMinute: 240, looksAMinute: 60, /** In one world. */ wrongAnHour: 300 };
/** Told apart when read aloud. */
const LETTERS = 'ACDEFGHJKLMNPQRTUVWXY34679';

/** One knock, as it is kept. All of it is JSON. */
export interface Kept {
  id: string; world: string; url: string; name: string; origin: string; wayId: string; mark: string; code: string; character: string; owner?: string; saying?: string; can?: string[]; /** For whoever runs the door. */ tag?: string; /** The fingerprint of their seal. Then that is what lets them in again, and they get no key. */ seal?: string;
  at: number; status: 'waiting' | 'open' | 'refused'; ask?: Wants & { id: string; kind: string; problem?: string }; message?: string; reason?: string; retryAfterSeconds?: number; notes: Record<string, string>; who: Who; wrong: number; createdAt: number; expiresAt: number; /** When the key they came with, or will get, runs out. */ keyUntil?: number;
}
export interface Place { /** What the door goes by. */ world: string; url: string; name: string; /** Where its pages are, without a slash at the end. */ origin: string }
export interface Admission { world: string; url: string; wayId: string; mark: string; /** The same each time they come, by the same way. */ subject: string; /** What the lock found out. Without it, `owner` is only what they say. */ name?: string; owner?: string; character: string; limits: PassLimits; /** The seal they knocked with, and until when it may let them in again. */ seal?: string; until: number }
export interface DoorsOptions {
  /** Long and random, and the same after a restart, or every key stops working. */
  secret: string;
  ways(world: string): Way[];
  /** Makes what they arrive with. Nothing: they aren't welcome, whatever they know. */
  admit(a: Admission): Promise<{ entry: string; expiresAt: number } | undefined> | { entry: string; expiresAt: number } | undefined;
  /** A knock with a `tag` opened. It gets no entry: this is all that comes of it. */
  opened?(k: Kept): void;
  /** Whether this browser may use the page of a knock with a `tag`. Its page has no code to compare, so it has to be asked some other way. */
  mayUse?(k: Kept, req: Request): boolean;
  /** Without one, a restart forgets who was at the door. */
  store?: { all(): Kept[]; set(k: Kept): void; delete(id: string): void };
  now?: () => number; log?: (line: string) => void;
}
type Answer = Omit<Reply, 'requestId'>;
/** A way in, as anybody may see it. */
export const asWay = (w: Way) => ({ id: w.id, locks: w.locks.map(({ kind, text, learns, form }) => ({ kind, text, learns, ...(form ? { form } : {}) })) });
/** Whether whoever knocked can do something about a form. A person at the page can fill things in too. */
const able = (can: string[] | undefined, form: Wants['form']) => !can || can.includes(form) || (form === 'fields' && can.includes('page'));
/** No, at once, with nothing to follow (KNOCK-3). */
export const settled = (reason: string, message: string, retryAfterSeconds?: number): Answer => ({ status: 200, body: { knock: { status: 'refused', reason, message, ...(retryAfterSeconds ? { retryAfterSeconds } : {}) } } });
const id = (kind: string) => `${kind}_${randomBytes(9).toString('base64url')}`;
const iso = (ms: number) => new Date(ms).toISOString();

export class Doors {
  readonly #o: Required<Pick<DoorsOptions, 'now' | 'log'>> & DoorsOptions;
  readonly #knocks = new Map<string, Kept>();
  readonly #entries = new Map<string, { entry: string; expiresAt: number }>();
  readonly #turns = new Map<string, Promise<unknown>>();
  readonly #counts = new Map<string, { n: number; until: number }>();
  constructor(o: DoorsOptions) { this.#o = { now: Date.now, log: () => {}, ...o }; for (const k of o.store?.all() ?? []) this.#knocks.set(k.id, k); }

  #mac(what: string) { return createHmac('sha256', this.#o.secret).update(`door ${what}`).digest('base64url'); }
  /** What a key was given for: the way, and everything its locks go by. */
  mark(world: string, w: Way): string { return this.#mac(`way ${JSON.stringify([world, w.id, w.locks.map((l) => [l.kind, l.basis])])}`).slice(0, 22); }
  #count(what: string, most: number, ms = MINUTE) {
    const now = this.#o.now(); if (this.#counts.size > 10_000) for (const [k, c] of this.#counts) if (c.until <= now) this.#counts.delete(k);
    let c = this.#counts.get(what); if (!c || c.until <= now) this.#counts.set(what, (c = { n: 0, until: now + ms }));
    if (++c.n > most) throw new CallError('rate_limited', undefined, {}, Math.ceil((c.until - now) / 1000));
  }
  /** Asked before an answer is looked at, so that past the limit even a right one tells nothing. */
  #mayTry(world: string) { const c = this.#counts.get(`wrong ${world}`); if (c && c.until > this.#o.now() && c.n >= MOST.wrongAnHour) throw new CallError('rate_limited', 'Too many wrong answers were given here. Try again later.', {}, Math.ceil((c.until - this.#o.now()) / 1000)); }
  #way(k: Kept): Way | undefined { const w = this.#o.ways(k.world).find((x) => x.id === k.wayId); return w && this.mark(k.world, w) === k.mark ? w : undefined; }
  #save(k: Kept) { this.#knocks.set(k.id, k); this.#o.store?.set(k); }
  #forget(kid: string) { this.#knocks.delete(kid); this.#entries.delete(kid); this.#o.store?.delete(kid); }
  tick() { const now = this.#o.now(); for (const k of this.#knocks.values()) if (k.expiresAt <= now) this.#forget(k.id); }
  /** One step of a knock at a time, or two answers at once would get two tries for one. */
  #inTurn<T>(kid: string, what: () => Promise<T>): Promise<T> { const next = (this.#turns.get(kid) ?? Promise.resolve()).then(what, what); const mine = next.catch(() => {}).finally(() => { if (this.#turns.get(kid) === mine) this.#turns.delete(kid); }); this.#turns.set(kid, mine); return next; }

  // --- the four calls
  /** Answers one of the four, for a world that is there. Throws `CallError`. */
  async call(p: Place, c: Pick<Call, 'operation' | 'knock' | 'credential' | 'from' | 'body' | 'seal'>): Promise<Answer> {
    this.tick();
    switch (c.operation) {
      case 'getDoor': return { status: 200, body: { locked: true, ways: this.#o.ways(p.world).map(asWay) } };
      case 'createKnock': { valid('door#KnockRequest', c.body); if (!this.#o.ways(p.world).length) return settled('invitation_required', 'Nobody gets in by knocking here. It takes an invitation.'); const { knock, token } = await this.knock(p, c.body as KnockRequest, c); return { status: 201, location: `/worlds/${p.url.split('/').at(-1)}/knocks/${knock.id}`, body: { knock: await this.#inTurn(knock.id, async () => { const seen = await this.#view(knock); this.#save(knock); return seen; }), knockToken: token } }; }
      case 'getKnock': return this.#mine(p, c, (k) => this.#look(k));
      case 'createKnockAnswer': return this.#mine(p, c, async (k) => { valid('door#KnockAnswer', c.body); const { askId, fields } = c.body as { askId: string; fields: Record<string, string> }; if (k.ask?.id === askId) await this.#answer(k, fields); });
      case 'endKnock': return this.#mine(p, c, async () => {}, true);
      default: throw new CallError('not_found', 'This host does not offer that.');
    }
  }
  /** Somebody is at the door. With a `tag`, what comes of it goes to `opened`. */
  async knock(p: Place, { wayId, character, owner, saying, can }: KnockRequest, { credential, from = '', tag, seal }: { credential?: string; from?: string; tag?: string; seal?: string } = {}): Promise<{ knock: Kept; token: string }> {
    const name = character.name.trim(); if (!name || !plain(name) || (owner !== undefined && !plain(owner)) || (saying !== undefined && !plain(saying))) throw new CallError('invalid_request', "A name, and what you say, are plain words on one line, without links, markup or letters that can't be seen.");
    const ways = this.#o.ways(p.world); const key = credential === undefined ? undefined : this.#key(p.world, credential);
    // a key is worth something, so whoever has one isn't held up by those who guess
    this.#count(`knock ${key ? `key ${p.world} ${key.s}` : `${p.world} ${from}`}`, key ? MOST.keysAMinute : MOST.knocksAMinute); const way = ways.find((w) => w.id === (wayId ?? key?.w ?? (ways.find((x) => x.locks.every((l) => !l.form || able(can, l.form))) ?? ways[0])?.id)); if (!way) throw new CallError('not_found', 'There is no such way in.');
    // whoever knocks the most can't push out somebody who is on the way in
    if (this.#knocks.size >= MOST.knocks) throw new CallError('busy', 'Too many are at the door.', {}, 60);
    const now = this.#o.now(); const k: Kept = { id: id('knk'), world: p.world, url: p.url, name: p.name, origin: p.origin, wayId: way.id, mark: this.mark(p.world, way), code: Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''), character: name, ...(owner ? { owner } : {}), ...(saying ? { saying } : {}), ...(can ? { can } : {}), ...(tag === undefined ? {} : { tag }), ...(seal === undefined ? {} : { seal }), at: 0, status: 'waiting', notes: {}, who: {}, wrong: 0, createdAt: now, expiresAt: now + LASTS };
    // the same one, back before its owner said anything, is asked about once
    if (seal !== undefined) for (const o of this.#knocks.values()) if (o.world === p.world && o.seal === seal && o.character === name && o.status === 'waiting' && o.wayId === way.id) this.#forget(o.id);
    if (key && key.w === way.id && key.m === k.mark) { k.who = { subject: key.s, ...(key.n === undefined ? {} : { name: key.n }) }; k.keyUntil = key.u; this.#open(k); } else await this.#start(k, way);
    this.#save(k); return { knock: k, token: this.#mac(`token ${k.id}`) };
  }
  async #mine(p: Place, c: Pick<Call, 'knock' | 'credential'>, what: (k: Kept) => Promise<void>, over = false): Promise<Answer> {
    const k = this.#knocks.get(c.knock ?? ''); if (!k || k.world !== p.world) throw new CallError('not_found', 'There is no such knock, or it was forgotten. Knock again.');
    if (!c.credential || !equal(c.credential, this.#mac(`token ${k.id}`))) throw new CallError('unauthorized', "That is not this knock's token.");
    this.#count(`look ${k.id}`, MOST.looksAMinute);
    return this.#inTurn(k.id, async () => { if (!this.#knocks.has(k.id)) throw new CallError('not_found', 'That knock is over.'); if (over) { this.#forget(k.id); return { status: 204 }; } await what(k); const body = await this.#view(k); this.#save(k); return { status: 200, body }; });
  }

  // --- getting further
  async #start(k: Kept, way: Way) {
    // the whole way is looked at first, so that nobody gives a code and then finds a lock that they can't do
    const first = way.locks[0]; if (!first) return this.#open(k); const beyond = way.locks.find((l) => l.form && !able(k.can, l.form)); if (beyond) return this.#unable(k, beyond.form!);
    await this.#turn(k, way, await first.begin(this.#at(k)));
  }
  #unable(k: Kept, form: Wants['form']) { this.#refuse(k, form === 'page' ? 'A person has to do something here, and you said there is none.' : 'It takes something that you said you can’t do.', 'not_able'); }
  #at(k: Kept): AtDoor { return { id: k.id, worldUrl: k.url, character: k.character, ...(k.owner ? { owner: k.owner } : {}), ...(k.saying ? { saying: k.saying } : {}), code: k.code, notes: k.notes }; }
  #refuse(k: Kept, why: string, reason = 'turned_away', again?: number) { k.status = 'refused'; k.reason = reason; if (again) k.retryAfterSeconds = again; k.message = [...why].slice(0, 400).join('') || 'You can’t come in.'; delete k.ask; k.notes = {}; }
  #open(k: Kept) { k.status = 'open'; delete k.ask; k.notes = {}; if (k.tag !== undefined) this.#o.opened?.(k); }
  async #turn(k: Kept, way: Way, turn: Turn): Promise<void> {
    for (;;) {
      if ('refused' in turn) return this.#refuse(k, turn.refused);
      if ('wrong' in turn) {
        this.#count(`wrong ${k.world}`, Infinity, 60 * MINUTE); if (++k.wrong >= TRIES) return this.#refuse(k, 'That was wrong too many times. Knock again.', 'too_many_tries', 60);
        if (k.ask) k.ask = { ...k.ask, id: id('ask'), problem: turn.wrong.slice(0, 200) }; return;
      }
      if ('ask' in turn) {
        const lock = way.locks[k.at]!; const same = JSON.stringify(turn.ask) === JSON.stringify(k.ask && (({ id: _, kind: __, problem: ___, ...rest }) => rest)(k.ask)); if (same) return;
        if (lock.approval && this.waiting(k.world).length >= MOST.waiting) return this.#refuse(k, 'Too many are waiting for the owner already. Try another day.', 'busy', 1440 * 60);
        if (!able(k.can, turn.ask.form)) return this.#unable(k, turn.ask.form);
        k.ask = { id: id('ask'), kind: lock.kind, ...turn.ask }; if (turn.ask.form === 'page') k.notes.leads = turn.ask.leads; k.expiresAt = this.#o.now() + (turn.ask.form === 'wait' ? WAITS : LASTS); return;
      }
      // the first lock that knows them says who they are
      const { subject, name } = turn.open; k.who = { ...(subject ? { subject } : {}), ...(name && known(name) ? { name: known(name)! } : {}), ...k.who }; k.notes = {}; delete k.ask;
      const next = way.locks[++k.at]; if (!next) return this.#open(k); turn = await next.begin(this.#at(k));
    }
  }
  /** What a step does to a knock whose way is still as it was. */
  async #step(k: Kept, what: (lock: Lock, at: AtDoor) => Turn | undefined | Promise<Turn | undefined>) {
    if (k.status !== 'waiting') return; const way = this.#way(k); if (!way) return this.#refuse(k, 'The door has changed. Knock again.', 'door_changed', 1);
    const at = this.#at(k); const turn = await what(way.locks[k.at]!, at); if (turn) await this.#turn(k, way, turn);
  }
  #look(k: Kept) { return this.#step(k, (lock, at) => lock.look?.(at)); }
  #answer(k: Kept, fields: Record<string, string>) { this.#mayTry(k.world); return this.#step(k, (lock, at) => (k.ask?.form === 'fields' ? lock.answer?.(at, Object.fromEntries((k.ask as { fields: Field[] }).fields.map((f) => [f.name, fields[f.name] ?? '']))) : undefined)); }

  // --- what comes of it
  async #view(k: Kept): Promise<object> {
    const base = { id: k.id, status: k.status, wayId: k.wayId, createdAt: iso(k.createdAt) };
    if (k.status === 'open' && k.tag === undefined) {
      let e = this.#entries.get(k.id); const way = this.#way(k);
      if (!e && way) {
        const subject = k.who.subject ?? `knock ${k.id}`; k.who.subject = subject; const until = k.keyUntil ?? this.#o.now() + (way.keyDays ?? 30) * DAY;
        e = await this.#o.admit({ world: k.world, url: k.url, wayId: k.wayId, mark: k.mark, subject, ...(k.who.name ? { name: k.who.name } : {}), ...(k.owner ? { owner: k.owner } : {}), character: k.character, limits: way.limits ?? {}, until, ...(k.seal === undefined ? {} : { seal: k.seal }) });
        if (e) { this.#entries.set(k.id, e); k.expiresAt = e.expiresAt; k.keyUntil = until; }
      }
      if (!e) { if (way) this.#refuse(k, 'You can’t come in here.', 'not_welcome'); else this.#refuse(k, 'The door has changed. Knock again.', 'door_changed', 1); }
      else return { ...base, expiresAt: iso(k.expiresAt), entry: e.entry, entryExpiresAt: iso(e.expiresAt), ...(k.seal === undefined && k.keyUntil! > this.#o.now() ? { key: this.#newKey(k), keyExpiresAt: iso(k.keyUntil!) } : {}) };
    }
    if (k.status === 'refused') return { ...base, status: 'refused', expiresAt: iso(k.expiresAt), reason: k.reason ?? 'turned_away', message: k.message, ...(k.retryAfterSeconds ? { retryAfterSeconds: k.retryAfterSeconds } : {}) };
    const { id: aid, kind, form, text, problem } = k.ask!; const fields = (k.ask as { fields?: Field[] }).fields;
    return { ...base, expiresAt: iso(k.expiresAt), ask: { id: aid, kind, form, text, ...(fields ? { fields } : {}), ...(problem ? { problem } : {}) }, pageUrl: this.pageOf(k), pageCode: k.code, lookAfterSeconds: form === 'wait' ? 30 : 2 };
  }
  /** It says who they are, and is signed, so there is nothing to keep. One that comes with a key gets no longer. */
  #newKey(k: Kept) { const said = Buffer.from(JSON.stringify({ d: k.world, w: k.wayId, m: k.mark, s: k.who.subject, n: k.who.name, u: k.keyUntil })).toString('base64url'); return `${said}.${this.#mac(`key ${said}`)}`; }
  #key(world: string, key: string): { w: string; m: string; s: string; n?: string; u: number } | undefined {
    const [said, mark, ...more] = key.split('.'); if (!said || !mark || more.length || !equal(mark, this.#mac(`key ${said}`))) return undefined;
    const k = JSON.parse(Buffer.from(said, 'base64url').toString()); return k.d === world && k.u > this.#o.now() ? k : undefined;
  }

  // --- the owner
  /** Who is waiting for the owner to say yes, the oldest first. */
  waiting(world: string): { id: string; character: string; owner?: string; /** What they said when they knocked: a stranger's words. */ saying?: string; /** Found out by a lock before this one. */ name?: string; wayId: string; createdAt: number }[] {
    return [...this.#knocks.values()].filter((k) => k.world === world && k.status === 'waiting' && k.expiresAt > this.#o.now() && this.#way(k)?.locks[k.at]?.approval).map((k) => ({ id: k.id, character: k.character, ...(k.owner ? { owner: k.owner } : {}), ...(k.saying ? { saying: k.saying } : {}), ...(k.who.name ? { name: k.who.name } : {}), wayId: k.wayId, createdAt: k.createdAt }));
  }
  /** Yes, or no. False: nobody is waiting with that id. */
  decide(world: string, knock: string, yes: boolean): Promise<boolean> {
    return this.#inTurn(knock, async () => {
      if (!this.waiting(world).some((w) => w.id === knock)) return false; const k = this.#knocks.get(knock)!;
      await this.#step(k, () => (yes ? { open: {} } : { refused: 'The owner said no.' })); k.expiresAt = this.#o.now() + WAITS;
      // whoever has a seal is on the list from now, so that they get in even if their software forgot this knock
      if (this.#knocks.get(knock)?.status === 'open' && k.seal !== undefined) await this.#view(k); this.#save(k); return true;
    });
  }

  // --- the page, for a person
  /** The world a knock is at, for whoever keeps the doors of several. */
  placeOf(knock: string): Place | undefined { const k = this.#knocks.get(knock); return k && { world: k.world, url: k.url, name: k.name, origin: k.origin }; }
  #theirs(k: Kept, req: Request) { return k.tag === undefined || !!this.#o.mayUse?.(k, req); }
  pageOf(k: Pick<Kept, 'id' | 'origin'>) { return `${k.origin}/door/${k.id}.${this.#mac(`page ${k.id}`).slice(0, 32)}`; }
  /** Serves everything under `/door/`. Nothing else is served there. */
  async page(req: Request, from = ''): Promise<Response> {
    this.tick(); const url = new URL(req.url); const path = url.pathname.slice('/door/'.length);
    try {
      this.#count(`page ${from}`, 120);
      if (path === 'back' && req.method === 'GET') return await this.#back(req, url.searchParams);
      const [kid, mark, ...more] = path.split('.'); const k = this.#knocks.get(kid ?? '');
      if (!k || !mark || more.length || !this.#theirs(k, req) || !equal(mark, this.#mac(`page ${k.id}`).slice(0, 32))) return shown('Nobody is at the door', '<p>This page was for one knock, and it is over. If you still want to go in, knock again.</p>', 404);
      if (req.method === 'GET') return this.#show(k);
      if (req.method !== 'POST') return shown('That can’t be done here', '', 405);
      // DOOR-7: a page somewhere else can't press the button
      if (req.headers.get('origin') !== k.origin) return shown('That didn’t come from this page', '<p>Open the link again, and press the button here.</p>', 403);
      const sent = new URLSearchParams((await req.text()).slice(0, 20_000)); const here = () => new Response(null, { status: 303, headers: { Location: this.pageOf(k), 'Cache-Control': 'no-store' } });
      return await this.#inTurn(k.id, async () => {
        if (k.status !== 'waiting') return here();
        const other = sent.get('way');
        if (other !== null) { const way = this.#o.ways(k.world).find((w) => w.id === other); if (way && way.id !== k.wayId) { Object.assign(k, { wayId: way.id, mark: this.mark(k.world, way), at: 0, notes: {}, who: {} }); delete k.ask; await this.#start(k, way); } this.#save(k); return here(); }
        if (k.ask?.id !== sent.get('ask')) return here();
        if (k.ask?.form === 'fields') { await this.#answer(k, Object.fromEntries([...sent].filter(([n]) => n.startsWith('f_')).map(([n, v]) => [n.slice(2), v.slice(0, 1000)]))); this.#save(k); return here(); }
        const lock = this.#way(k)?.locks[k.at]; if (k.ask?.form !== 'page' || !lock?.go) { await this.#look(k); this.#save(k); return here(); }
        const ticket = randomBytes(24).toString('base64url'); k.notes.ticket = sha(ticket);
        const to = await lock.go(this.#at(k), `${k.origin}/door/back`, `${k.id}.${this.#mac(`state ${k.id} ${k.notes.ticket}`)}`); this.#save(k);
        if (!safePage(to)) throw new Error('a lock leads nowhere'); const host = html(new URL(to).host);
        // (not a redirect: a browser holds those to where a form may go, and some of these places send people on through others)
        return shown(`Going to ${host}`, `<p><a href="${html(to)}">Go to ${host}</a></p>`, 200, { Refresh: `0; url=${to}`, 'Set-Cookie': `${cookie(k.origin)}=${ticket}; Path=/; HttpOnly; SameSite=Lax; Max-Age=900${k.origin.startsWith('https:') ? '; Secure' : ''}` });
      });
    } catch (e) {
      if (e instanceof CallError) return shown('Not just now', `<p>${html(e.detail ?? vocabulary.codes[e.code]?.means ?? 'Try again in a moment')}</p>`, e.code === 'rate_limited' ? 429 : 503);
      this.#o.log(`a door failed: ${(e as Error).stack ?? e}`); return shown('Something broke here', '<p>Try again in a moment.</p>', 500);
    }
  }
  /** From where they signed in. Only for the browser that went there from here. */
  async #back(req: Request, q: URLSearchParams): Promise<Response> {
    const [kid, mark] = (q.get('state') ?? '').split('.'); const k = this.#knocks.get(kid ?? ''); const lost = () => shown('That didn’t work', '<p>It took too long, or it was begun in another browser. Open the link again.</p>', 400);
    if (!k || !mark || !this.#theirs(k, req)) return lost();
    return this.#inTurn(k.id, async () => {
      const mine = (req.headers.get('cookie') ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${cookie(k.origin)}=`))?.split('=')[1]; const { ticket } = k.notes;
      if (!ticket || !mine || !equal(sha(mine), ticket) || !equal(mark, this.#mac(`state ${k.id} ${ticket}`))) return lost();
      const { verifier, nonce } = k.notes; delete k.notes.ticket;
      await this.#step(k, (lock, at) => lock.back?.({ ...at, notes: { ...at.notes, ...(verifier ? { verifier } : {}), ...(nonce ? { nonce } : {}) } }, q, `${k.origin}/door/back`)); this.#save(k);
      return new Response(null, { status: 303, headers: { Location: this.pageOf(k), 'Cache-Control': 'no-store' } });
    });
  }
  #show(k: Kept): Response {
    const done = k.tag === undefined ? '<p>Go back to your visitor, and have it try again. You can close this page.</p>' : `<p><a href="${html(k.origin)}/">Back to your worlds</a></p>`;
    if (k.status === 'open') return shown(`The door is open for ${k.character}`, done);
    if (k.status === 'refused') return shown(`${k.character} can’t come in`, `<p>${html(k.message ?? '')}</p>`);
    const a = k.ask!; const way = this.#way(k); const lock = way?.locks[k.at]; const field = (f: Field) => `<label>${html(f.label)}<input name="f_${html(f.name)}" type="${f.secret ? 'password' : 'text'}" autocomplete="off" required maxlength="1000"></label>`;
    const leads = a.form === 'page' ? (URL.canParse(a.leads) ? new URL(a.leads).host : a.leads) : ''; const form = (inside: string, button: string) => `<form method="post"><input type="hidden" name="ask" value="${html(a.id)}">${inside}<button>${html(button)}</button></form>`;
    const others = this.#o.ways(k.world).filter((w) => w.id !== k.wayId);
    return shown(`${k.character} wants to go into ${k.name}`, [
      k.tag !== undefined ? '' : `<p class="code"><b>${html(k.code)}</b> Your visitor’s software shows this code too. If it shows another, or you didn’t ask for this link, close this page: it would let them in as you.</p>`,
      way && way.locks.length > 1 ? `<p class="small">Step ${k.at + 1} of ${way.locks.length}</p>` : '', a.problem ? `<p class="problem" role="alert">${html(a.problem)}</p>` : '', `<p>${html(a.text)}</p>`,
      lock?.learns.length ? `<p class="small">The world learns: ${html(lock.learns.join('. '))}.</p>` : '',
      a.form === 'fields' ? form(a.fields.map(field).join(''), 'Go on') : a.form === 'page' ? form('', `Go to ${leads}`) : form('', 'Look again'),
      others.length ? `<h2>Another way in</h2>${others.map((w) => `<form method="post"><input type="hidden" name="way" value="${html(w.id)}"><button class="plain">${html(w.locks.map((l) => l.text).join(', and ') || 'Just come in')}</button></form>`).join('')}` : '',
    ].join(''));
  }
}
function valid(name: string, body: unknown) { const errors = faults(name, body); if (errors.length) throw new CallError('invalid_request', undefined, { errors }); }
/** A name from somewhere else, if it will do as one here. */
const known = (name: string) => { const n = [...name.normalize('NFC').trim()].slice(0, 80).join(''); return plain(n) ? n : undefined; };
const cookie = (origin: string) => (origin.startsWith('https:') ? '__Host-door' : 'door');

// --- a door that the owner's home keeps
/** Passes a knock on to the home a world was set up with, and nowhere else. The home answers with a pass for its entry. */
export async function askHomeDoor(address: string, worldUrl: string, c: Pick<Call, 'operation' | 'knock' | 'credential' | 'body'>, get: Get = fetch): Promise<Answer> {
  const at = homeAddress(address); const [path, shape] = ({ getDoor: [`door?${new URLSearchParams({ worldUrl })}`, 'Door'], createKnock: ['knocks', 'KnockCreated'], getKnock: [`knocks/${c.knock}`, 'Knock'], createKnockAnswer: [`knocks/${c.knock}/answers`, 'Knock'], endKnock: [`knocks/${c.knock}`, ''] } as Record<string, [string, string]>)[c.operation]!;
  if (c.operation === 'createKnock') valid('door#KnockRequest', c.body); if (c.operation === 'createKnockAnswer') valid('door#KnockAnswer', c.body);
  const post = c.body !== undefined && ['createKnock', 'createKnockAnswer'].includes(c.operation); const away = new CallError('busy', "The home that keeps this door can't be reached.", {}, 10);
  let status: number; let body: any; let wait: number | undefined;
  try {
    const r = await get(`${at}/${path}`, { method: post ? 'POST' : c.operation === 'endKnock' ? 'DELETE' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { ...(c.credential ? { Authorization: `Bearer ${c.credential}` } : {}), ...(post ? { 'Content-Type': 'application/json' } : {}) }, ...(post ? { body: JSON.stringify(c.operation === 'createKnock' ? { ...(c.body as object), worldUrl } : c.body) } : {}) });
    status = r.status; wait = Number(r.headers.get('retry-after')) || undefined; const text = await textOf(r, 262_144); try { body = JSON.parse(text); } catch { /* nothing to read: the status says it */ }
  } catch { throw away; }
  if (status === 204 && c.operation === 'endKnock') return { status };
  if (status === 200 && c.operation === 'createKnock') { if (faults('door#KnockSettled', body).length || body.knock.status !== 'refused') throw away; return { status, body }; }
  if (status < 300) { if (!shape || faults(`door#${shape}`, body).length) throw away; return { status: c.operation === 'createKnock' ? 201 : 200, body, ...(c.operation === 'createKnock' ? { location: `/worlds/${worldUrl.split('/').at(-1)}/knocks/${body.knock.id}` } : {}) }; }
  // a home that keeps no doors has no ways in
  // (a home that keeps no door has no way in, and that is an answer)
  if (status === 404 && c.operation === 'getDoor') return { status: 200, body: { locked: true, ways: [] } };
  if (status === 404 && c.operation === 'createKnock') return settled('invitation_required', 'Nobody gets in by knocking here. It takes an invitation.');
  if ([400, 401, 404, 429].includes(status) && !faults('core#Problem', body).length && Object.hasOwn(vocabulary.codes, body.code)) throw new CallError(body.code, body.detail, body.errors ? { errors: body.errors } : {}, wait);
  throw away;
}
