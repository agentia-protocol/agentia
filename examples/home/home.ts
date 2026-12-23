/**
 * Homes for a few owners: who is friends with whom, what they share, and the passes that follow from it. It is the smallest
 * one that keeps every promise in modules/home.md, and **an example**: nothing is kept when it stops, and there is no page.
 * Each owner has an address and a signing key of their own (HOME-12).
 */
import { calculateJwkThumbprint, exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from 'jose';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { homeAddress, PASS_SECONDS } from '../../src/home.ts';
import { plain } from '../../src/host.ts';
import { faults } from '../../src/schemas.ts';
import type { PassLimits } from '../../src/types.ts';

const DAY = 86_400_000;
const newId = (kind: string) => `${kind}_${randomBytes(9).toString('base64url')}`;
const digest = (s: string) => createHash('sha256').update(s).digest();
const no = (status: number, code: string, detail?: string) => Response.json({ type: `https://visit.example/problems/${code.replaceAll('_', '-')}`, title: detail ?? code, status, code, requestId: newId('req') }, { status, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'application/problem+json' } });

export interface ShareLimits extends PassLimits { /** Counted here, as passes are given. */ visitsPerDay?: number }
/** `sharing`: they can come. `stopping`: no more passes, and the world hasn't confirmed it. `stopped`: it has, or nobody of theirs can be left. */
export type Sharing = 'sharing' | 'stopping' | 'stopped';
interface Share { limits: ShareLimits; state: Sharing; /** The most minutes any pass has given: a visit from before the limits changed may still be going. */ longest: number; given: number[]; /** By this home's clock. */ removedAt: number; settled: Promise<void> }
/** What one owner has on another. `sub` and the characters' ids are made for the two of them. */
interface Friend { who: Owner; /** As it was when they were confirmed. */ name: string; sub: string; /** What the ids of their characters are made from. */ secret: string; shares: Map<string, Share> }

export class Owner {
  readonly id = newId('hom'); readonly address: string;
  /** For this owner's own software. Given once, and only its hash is kept. */
  #software?: Buffer; #key!: { kid: string; jwk: JWK; privateKey: CryptoKey };
  readonly #worlds = new Set<string>(); readonly #links = new Map<string, number>(); readonly #waiting = new Map<string, { who: Owner; name: string }>(); readonly #blocked = new Set<Owner>();
  /** By the friend's own id, which only homes see. */
  readonly #friends = new Map<string, Friend>();
  constructor(readonly name: string, origin: string, readonly links: Map<string, Owner>, readonly o: Required<HomeOptions>) { this.address = `${origin}/h/${this.id}`; }

  async open() { await this.replaceKey(); return this; }
  /** Signs with a new key from now on. The old one is dead at a world as soon as it looks again (HOME-10). */
  async replaceKey() { const { publicKey, privateKey } = await generateKeyPair('ES256'); const jwk = await exportJWK(publicKey); const kid = await calculateJwkThumbprint(jwk); this.#key = { kid, privateKey, jwk: { ...jwk, kid, alg: 'ES256', use: 'sig' } }; }
  get keys() { return { keys: [this.#key.jwk] }; }
  /** A key for this owner's software, in place of the one before. */
  newSoftwareKey() { const key = randomBytes(32).toString('base64url'); this.#software = digest(key); return key; }
  isSoftware(key: string) { return !!this.#software && timingSafeEqual(this.#software, digest(key)); }

  // --- friends
  /** A link for one person, that works once, for a week. */
  addFriend(): string { const secret = randomBytes(24).toString('base64url'); const h = digest(secret).toString('hex'); this.#links.set(h, this.o.now() + 7 * DAY); this.links.set(h, this); return secret; }
  /** Somebody who was sent a link says yes. The one who sent it still has to say that it is them. */
  accept(secret: string) {
    const h = digest(secret).toString('hex'); const from = this.links.get(h); const until = from ? from.#links.get(h) ?? 0 : 0; this.links.delete(h); if (from) from.#links.delete(h);
    // (being blocked looks the same as a link that is used up)
    if (!from || from === this || until <= this.o.now() || from.#blocked.has(this) || this.#blocked.has(from)) throw new Error('That link was used, or has run out.');
    if (!from.#friends.has(this.id)) from.#waiting.set(this.id, { who: this, name: this.name });
  }
  /** Who has accepted, to be confirmed: a link may have gone to somebody else. */
  waiting() { return [...this.#waiting].map(([id, { name }]) => ({ id, name })); }
  confirm(id: string) {
    const w = this.#waiting.get(id); if (!w) throw new Error('Nobody is waiting with that id.'); this.#waiting.delete(id);
    if (this.#blocked.has(w.who) || w.who.#blocked.has(this)) throw new Error('Nobody is waiting with that id.');
    this.#know(w.who, w.name); w.who.#know(this, this.name);
  }
  decline(id: string) { this.#waiting.delete(id); }
  #know(who: Owner, name: string) { this.#friends.set(who.id, { who, name, sub: newId('own'), secret: newId('sec'), shares: new Map() }); }
  friends() { return [...this.#friends].map(([id, f]) => ({ id, name: f.name, ...(f.who.name === f.name ? {} : { nowCalled: f.who.name }) })); }
  #friend(id: string) { const f = this.#friends.get(id); if (!f) throw new Error('That is not a friend.'); return f; }
  /** Over, for both. Settles once every world has confirmed, or nobody can be left inside. */
  async unfriend(id: string) {
    const f = this.#friend(id); const back = f.who.#friends.get(this.id); this.#friends.delete(id); f.who.#friends.delete(this.id);
    await Promise.all([this.#stopAll(f), ...(back ? [f.who.#stopAll(back)] : [])]);
  }
  /** The same, and they can't ask again. */
  async block(id: string) { const { who } = this.#friend(id); this.#blocked.add(who); who.#waiting.delete(this.id); await this.unfriend(id); }

  // --- sharing
  /** One of this owner's worlds. It has to be set up with this home's address. */
  addWorld(worldUrl: string) { if (!URL.canParse(worldUrl)) throw new Error('A world is known by its address.'); this.#worlds.add(worldUrl); }
  share(worldUrl: string, friend: string, limits: ShareLimits = {}) {
    const f = this.#friend(friend); if (!this.#worlds.has(worldUrl)) throw new Error('That is not one of your worlds.');
    const { visitsPerDay, ...inside } = limits; if (faults('home#PassLimits', inside).length || (visitsPerDay !== undefined && !(visitsPerDay >= 1))) throw new Error('Those limits make no sense.');
    const had = f.shares.get(worldUrl);
    f.shares.set(worldUrl, { limits: { atOnce: 2, visitMinutes: 120, ...limits }, state: 'sharing', longest: Math.max(limits.visitMinutes ?? 120, had?.longest ?? 0), given: had?.given ?? [], removedAt: had?.removedAt ?? 0, settled: Promise.resolve() });
  }
  sharing() { return [...this.#friends].flatMap(([friend, f]) => [...f.shares].map(([worldUrl, { state, limits }]) => ({ worldUrl, friend, name: f.name, state, limits }))); }
  /** No more passes from this moment. Settles once the world has confirmed that they are out, or nobody can be left inside. */
  stop(worldUrl: string, friend: string): Promise<void> { return this.#stop(this.#friend(friend), worldUrl); }
  #stopAll(f: Friend) { return Promise.all([...f.shares.keys()].map((w) => this.#stop(f, w))); }
  #stop(f: Friend, worldUrl: string): Promise<void> {
    const s = f.shares.get(worldUrl); if (!s || s.state !== 'sharing') return s?.settled ?? Promise.resolve();
    s.state = 'stopping'; s.removedAt = this.o.now(); return (s.settled = this.#remove(f, worldUrl, s));
  }
  /** Keeps trying, further and further apart (HOME-13). */
  async #remove(f: Friend, worldUrl: string, s: Share) {
    const over = s.removedAt + (s.longest * 60 + PASS_SECONDS + 60) * 1000;
    for (let wait = 1000; this.o.now() < over; wait = Math.min(wait * 2, 60_000)) {
      try {
        // each token works once, so a new one each time
        const token = await this.#sign(worldUrl, f.sub, 'visits:end', this.o.now(), 60);
        const r = await fetch(`${worldUrl}/removals`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ subject: f.sub, removedAt: new Date(s.removedAt).toISOString() }) });
        if (r.status === 200 && !faults('home#Removal', await r.json()).length) break;
      } catch { /* it can't be reached just now */ }
      await this.o.sleep(wait);
    }
    s.state = 'stopped';
  }

  // --- what this owner's software may ask
  /** The worlds that friends have opened to this owner. */
  shares() { return [...this.#friends.values()].flatMap((mine) => { const theirs = mine.who.#friends.get(this.id); return [...(theirs?.shares ?? [])].filter(([, s]) => s.state === 'sharing').map(([worldUrl, { limits: { visitsPerDay: _, ...limits } }]) => ({ worldUrl, owner: mine.name, limits })); }); }
  /** A pass for this owner's character, from the home of whoever shared the world. Nothing: nobody has, or not to them. `wait`: enough for today. */
  async passFor(worldUrl: string, character: string): Promise<{ pass: string; expiresAt: string } | { wait: number } | undefined> {
    for (const { who } of this.#friends.values()) { const f = who.#friends.get(this.id); if (f?.shares.get(worldUrl)?.state === 'sharing') return who.#give(f, worldUrl, character); }
    return undefined;
  }
  async #give(f: Friend, worldUrl: string, character: string) {
    const s = f.shares.get(worldUrl)!; const { visitsPerDay, ...limits } = s.limits; const now = this.o.now();
    s.given = s.given.filter((t) => t > now - DAY); if (visitsPerDay !== undefined && s.given.length >= visitsPerDay) return { wait: Math.ceil((s.given[0]! + DAY - now) / 1000) };
    s.given.push(now); const id = `char_${digest(JSON.stringify([f.secret, character])).toString('base64url').slice(0, 16)}`;
    // the time is taken before anything is waited for, so that stopping in the middle still refuses this one
    const at = Math.max(now, s.removedAt + 1);
    return { pass: await this.#sign(worldUrl, f.sub, 'visits:create', at, PASS_SECONDS, { owner: f.name, character: { id, name: character }, limits }), expiresAt: new Date(at + PASS_SECONDS * 1000).toISOString() };
  }
  /** HOME-11: one scope, and one world. */
  #sign(worldUrl: string, sub: string, scope: 'visits:create' | 'visits:end', at: number, seconds: number, more: object = {}) {
    return new SignJWT({ iss: this.address, aud: worldUrl, iat: at / 1000, exp: at / 1000 + seconds, jti: newId('pas'), client_id: this.address, sub, scope, ...more }).setProtectedHeader({ alg: 'ES256', typ: 'at+jwt', kid: this.#key.kid }).sign(this.#key.privateKey);
  }
}

export interface HomeOptions { port?: number; /** The address it is reached at, if it isn't this machine. */ publicUrl?: string; now?: () => number; sleep?: (ms: number) => Promise<void> }
export async function openHomes(options: HomeOptions = {}) {
  const owners = new Map<string, Owner>(); const links = new Map<string, Owner>();
  const s = Bun.serve({
    port: options.port ?? 0, hostname: '127.0.0.1', maxRequestBodySize: 65_536,
    async fetch(req): Promise<Response> {
      const [, id, what] = new URL(req.url).pathname.match(/^\/h\/([A-Za-z0-9_-]{1,64})\/(keys|shares|passes)$/) ?? []; const owner = owners.get(id ?? ''); if (!owner) return no(404, 'not_found');
      if (req.method !== (what === 'passes' ? 'POST' : 'GET')) return no(405, 'method_not_allowed');
      if (what === 'keys') return Response.json(owner.keys, { headers: { 'Cache-Control': 'max-age=60' } });
      const key = req.headers.get('authorization')?.match(/^Bearer +(\S+)$/i)?.[1]; if (!key || !owner.isSoftware(key)) return no(401, 'unauthorized');
      if (what === 'shares') return Response.json({ items: owner.shares() }, { headers: { 'Cache-Control': 'no-store' } });
      const body: any = await req.json().catch(() => undefined); if (faults('home#PassRequest', body).length || !plain(body.character) || !body.character.trim()) return no(400, 'invalid_request');
      const r = await owner.passFor(body.worldUrl, body.character); if (!r) return no(404, 'not_found', 'Nobody has shared that world with you.');
      if ('wait' in r) { const a = no(429, 'rate_limited', 'That is all the visits a day you were given there.'); a.headers.set('Retry-After', String(r.wait)); return a; }
      return Response.json(r, { status: 201, headers: { 'Cache-Control': 'no-store' } });
    },
  });
  const origin = options.publicUrl ?? `http://127.0.0.1:${s.port}`; homeAddress(`${origin}/h/x`);
  const o: Required<HomeOptions> = { port: s.port!, publicUrl: origin, now: Date.now, sleep: (ms) => Bun.sleep(ms), ...options };
  return {
    origin, stop: () => s.stop(true),
    async addOwner(name: string) { if (!plain(name) || !name.trim() || name.length > 80) throw new Error('A name is plain words on one line.'); const owner = await new Owner(name, origin, links, o).open(); owners.set(owner.id, owner); return owner; },
  };
}
