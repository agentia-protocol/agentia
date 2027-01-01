/** The site's calls: `/api` for its own page, and `/h/{owner}` for worlds and for owners' software (modules/home.md). */
import type { Database } from 'bun:sqlite';
import { join, resolve, sep } from 'node:path';
import { CallError, plain, problem } from 'visit/host';
import { faults } from 'visit/schemas';
import type { Limits, Site } from '../src/snapshot.ts';
import { newId, openDatabase, Vault } from './db.ts';
import { SiteDoors } from './doors.ts';
import { Exams } from './exams.ts';
import { openHall, type HallOptions } from './hall.ts';
import { Homes, Refused } from './homes.ts';
import { Keeping } from './keeping.ts';
import { openRegistry, registryUrl, type SiteRegistryOptions } from './registry.ts';
import { openFetch, openReach, type Reach } from 'visit/reach';
import { SESSION_DAYS, SignIn, type DiscordApp } from './signin.ts';

export interface AppOptions {
  /** Where the site is, as people reach it: `https://home.example`. */
  origin: string;
  /** 32 characters or more, that only the server knows. */
  secret: string;
  /** The file everything is kept in. */
  database: string;
  siteName?: string;
  discord?: DiscordApp;
  /** The header a proxy you run puts the caller's address in. Only set it if every call comes through that proxy. */
  clientAddressHeader?: string;
  /** The built page. */
  pages?: string;
  /** Worlds on this machine may be added. Only for trying things out. */
  allowLocal?: boolean;
  reach?: Reach;
  /** The worlds that have a door in the Corridor. */
  hanging?: HallOptions['doors'];
  /** Whose accounts look at what is reported in the Corridor. Without any, nothing can be reported, and nobody can put up their own door. */
  keepers?: string[] | 'everybody';
  /** Keeps who is in the Corridor, and since when each door is up, through a restart. */
  hallStore?: HallOptions['store'];
  /** Keeps the registry's list through a restart. */
  registryStore?: SiteRegistryOptions['store'];
  now?: () => number;
  log?: (line: string) => void;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** So many, in so long. */
const LIMITS = {
  everything: [600, MINUTE],
  joining: [10, HOUR],
  signing: [60, HOUR],
  links: [60, HOUR],
  worlds: [60, HOUR],
  software: [120, MINUTE],
  exams: [6, HOUR],
  doors: [120, HOUR],
} as const;

class Counter {
  readonly #seen = new Map<string, { n: number; until: number }>();
  constructor(readonly now: () => number) {}
  count(what: keyof typeof LIMITS, who: string): void {
    const [most, time] = LIMITS[what];
    const now = this.now();
    if (this.#seen.size > 50_000) for (const [k, s] of this.#seen) if (s.until <= now) this.#seen.delete(k);
    const key = `${what} ${who}`;
    let s = this.#seen.get(key);
    if (!s || s.until <= now) this.#seen.set(key, (s = { n: 0, until: now + time }));
    if (++s.n > most)
      throw new Refused('That is too much at once. Try again later.', 429, {
        retryAfter: Math.ceil((s.until - now) / 1000),
      });
  }
}

type Body = Record<string, unknown>;
interface Caller {
  /** Signed in as. */
  owner: string;
  from: string;
  body: Body;
}
const text = (v: unknown): string => {
  if (typeof v !== 'string' || !v || v.length > 2000) throw new Refused('Something is missing.');
  return v;
};

/** `connect`: where else its scripts may ask. The hall's page goes to other people's worlds, and the page with accounts on it goes nowhere. */
const rules = (connect = '') => ({
  'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'${connect}; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
});
const PAGE = rules();
const HALL = rules(' https:');
const HALL_HERE = rules(' https: http://localhost:* http://127.0.0.1:*');
const ALWAYS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy':
    'publickey-credentials-get=(self), publickey-credentials-create=(self), camera=(), microphone=(), geolocation=()',
};

/** The most in a call to anything but the hall. */
const BODY = 65_536;
/** The same call, once it is sure that there isn't much in it. */
async function small(req: Request): Promise<Request> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for await (const p of req.body as unknown as AsyncIterable<Uint8Array<ArrayBuffer>>) {
    if ((size += p.length) > BODY) throw new Refused('That is too much at once.', 413);
    parts.push(p);
  }
  return new Request(req.url, { method: req.method, headers: req.headers, body: new Blob(parts), signal: req.signal });
}

export function openApp(o: AppOptions) {
  const origin = new URL(o.origin).origin;
  if (origin !== o.origin) throw new Error(`SITE_URL is only the start of the address, such as ${origin}`);
  const secure = origin.startsWith('https:');
  const now = o.now ?? Date.now;
  const log = o.log ?? console.error;
  const db: Database = openDatabase(o.database);
  const vault = new Vault(o.secret);
  const homes: Homes = new Homes({
    db,
    vault,
    onDrop: (w) => {
      doors.dropped(w);
      keeping.dropped(w);
    },
    origin,
    now,
    reach: o.reach ?? openReach({ allowLocal: o.allowLocal ?? false }),
  });
  const signIn = new SignIn({
    db,
    homes,
    origin,
    siteName: o.siteName ?? 'Doorhop',
    now,
    ...(o.discord ? { discord: o.discord } : {}),
  });
  const counter = new Counter(now);

  const get = openFetch({ allowLocal: o.allowLocal ?? false });
  const doors = new SiteDoors({
    db,
    vault,
    homes,
    secret: o.secret,
    origin,
    get,
    now,
    log,
    who: (req) => signIn.ownerOf(cookieOf(req, 'session')),
    ...(o.discord ? { discord: o.discord } : {}),
  });
  const exams = new Exams({
    db,
    homes,
    get,
    now,
    log,
    tidy: (world, since) => doors.tidy(world, since),
    done: (world) => keeping.examined(world),
  });
  const keeping = new Keeping({ db, homes, now, log, listed: o.hanging ?? [], keepers: o.keepers ?? [] });

  const corridorUrl = `${origin}/v1/worlds/corridor`;
  const hall = openHall({
    origin,
    secret: o.secret,
    doors: keeping.doors(),
    ...(keeping.on ? { report: (r) => keeping.report(r) } : {}),
    ...(o.hallStore ? { store: o.hallStore } : {}),
    allowLocal: o.allowLocal ?? false,
    registryUrl: registryUrl(origin),
    now,
    log,
  });
  const registry = openRegistry({
    origin,
    name: o.siteName ?? 'Doorhop',
    allowLocal: o.allowLocal ?? false,
    own: { url: corridorUrl, fetch: (req, from) => hall.fetch(req, from) },
    now,
    log,
    ...(keeping.on ? { onReport: (r) => keeping.reportListing(r) } : {}),
    ...(o.registryStore ? { store: o.registryStore } : {}),
  });
  keeping.begin(hall, exams, registry);

  // --- cookies
  const prefix = secure ? '__Host-' : '';
  const cookie = (name: 'session' | 'ticket', value: string, seconds: number) =>
    `${prefix}${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure ? '; Secure' : ''}`;
  const cookieOf = (req: Request, name: string) =>
    (req.headers.get('cookie') ?? '')
      .split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${prefix}${name}=`))
      ?.slice(prefix.length + name.length + 1);
  const sessionCookie = (owner: string) => cookie('session', signIn.open(owner), SESSION_DAYS * 86_400);

  const site = (owner?: string): Site => {
    const discord = signIn.hasDiscord;
    if (!owner) return { discord };
    const mine = homes.snapshot(owner);
    const worlds = mine.worlds.map((w) => {
      const exam = exams.shown(w.id);
      const hung = keeping.shown(w.id);
      return { ...w, door: doors.shown(w.id), ...(exam ? { exam } : {}), ...(hung ? { hung } : {}) };
    });
    const kept = keeping.forKeeper(owner);
    return {
      discord,
      me: {
        ...mine,
        worlds,
        openings: doors.openings(owner),
        signIns: signIn.signIns(owner),
        canHang: keeping.on,
        ...(kept ? { keeping: kept } : {}),
      },
    };
  };

  // --- what the page may ask for. Each answers with what the page shows now, unless it says otherwise
  const id = (b: Body) => text(b.id);
  const actions: Record<string, (c: Caller) => unknown> = {
    'links/new': ({ owner }) => ({ link: `${origin}/home#friend=${homes.addFriend(owner)}` }),
    'links/drop': ({ owner }) => homes.dropLinks(owner),
    'links/accept': ({ owner, from, body }) => {
      counter.count('links', from);
      homes.accept(owner, text(body.secret));
    },
    'waiting/confirm': ({ owner, body }) => homes.confirm(owner, id(body)),
    'waiting/decline': ({ owner, body }) => homes.decline(owner, id(body)),
    'friends/remove': ({ owner, body }) => homes.unfriend(owner, id(body)),
    'friends/block': ({ owner, body }) => homes.block(owner, id(body)),
    'friends/unblock': ({ owner, body }) => homes.unblock(owner, id(body)),
    'friends/accept-name': ({ owner, body }) => homes.acceptName(owner, id(body)),
    'worlds/add': ({ owner, body }) => {
      counter.count('worlds', owner);
      return homes.addWorld(owner, body.url);
    },
    'worlds/check': ({ owner, body }) => {
      counter.count('worlds', owner);
      return homes.checkWorld(owner, id(body));
    },
    'worlds/remove': ({ owner, body }) => homes.dropWorld(owner, id(body)),
    'worlds/exam': ({ owner, body }) => {
      counter.count('exams', owner);
      exams.begin(owner, id(body));
    },
    'corridor/hang': ({ owner, body }) => {
      counter.count('exams', owner);
      return keeping.hang(owner, id(body));
    },
    'corridor/take-back': ({ owner, body }) => keeping.takeBack(owner, id(body)),
    'corridor/decide': ({ owner, body }) => keeping.decide(owner, text(body.about), text(body.what)),
    'corridor/see': ({ owner, body }) => keeping.see(owner, text(body.url)),
    'corridor/undo': ({ owner, body }) => keeping.undo(owner, text(body.url)),
    'registry/remove': ({ owner, body }) => keeping.unlist(owner, text(body.url)),
    'registry/allow': ({ owner, body }) => keeping.relist(owner, text(body.url)),
    'doors/save': ({ owner, body }) => {
      counter.count('doors', owner);
      return doors.save(owner, text(body.world), body.shown, body.ways);
    },
    'doors/decide': async ({ owner, body }) => {
      if (!(await doors.decide(owner, text(body.world), id(body), body.yes === true)))
        throw new Refused('They aren’t waiting any more.', 404);
    },
    'doors/remove-guest': ({ owner, body }) => doors.removeGuest(owner, text(body.world), id(body)),
    'doors/allow-guest': ({ owner, body }) => doors.allowGuest(owner, text(body.world), id(body)),
    'doors/open': async ({ owner, body }) => {
      const page = await doors.open(owner, homes.snapshot(owner).name, text(body.world));
      return page ? { page } : undefined;
    },
    'shares/start': ({ owner, body }) => homes.share(owner, text(body.world), text(body.friend), body.limits as Limits),
    'shares/stop': ({ owner, body }) => homes.stop(owner, text(body.world), text(body.friend)),
    'software/new': ({ owner }) => ({ key: homes.newSoftwareKey(owner) }),
    'software/remove': ({ owner }) => homes.dropSoftwareKey(owner),
    'account/rename': ({ owner, body }) => homes.rename(owner, body.name),
    'account/replace-key': ({ owner }) => homes.replaceKey(owner),
    'passkeys/remove': ({ owner, body }) => signIn.removePasskey(owner, id(body)),
    'discord/remove': ({ owner }) => signIn.removeDiscord(owner),
  };

  const json = (body: unknown, status = 200, headers: [string, string][] = []) => {
    const r = Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
    for (const [k, v] of headers) r.headers.append(k, v);
    return r;
  };
  const bodyOf = async (req: Request): Promise<Body> => {
    if (!req.headers.get('content-type')?.startsWith('application/json')) throw new Refused('Send JSON.', 415);
    const b = (await req.json().catch(() => undefined)) as unknown;
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Refused('Send JSON.');
    return b as Body;
  };

  async function api(req: Request, path: string, from: string): Promise<Response> {
    const token = cookieOf(req, 'session');
    const owner = signIn.ownerOf(token);
    const ticket = cookieOf(req, 'ticket');
    const begun = (t: string): [string, string] => ['Set-Cookie', cookie('ticket', t, 600)];
    const done: [string, string] = ['Set-Cookie', cookie('ticket', '', 0)];

    if (req.method === 'GET') {
      if (path === 'site') return json(site(owner));
      if (path === 'corridor') return json(hall.front());
      if (path.startsWith('corridor/wardrobe/')) {
        const figure = hall.figure(path.slice('corridor/wardrobe/'.length));
        if (!figure) throw new Refused('There is no such thing in the wardrobe.', 404);
        return new Response(figure as Uint8Array<ArrayBuffer>, {
          headers: { 'Content-Type': 'model/gltf-binary', 'Cache-Control': 'public, max-age=3600' },
        });
      }
      if (path.startsWith('corridor/doors/')) {
        const seen = hall.look(path.slice('corridor/doors/'.length));
        if (!seen) throw new Refused('There is no such door.', 404);
        const r = json(seen);
        r.headers.set('Cache-Control', 'private, max-age=10');
        return r;
      }
      if (path === 'discord/go') {
        counter.count('signing', from);
        const { url, ticket: t } = signIn.toDiscord(owner);
        return new Response(null, {
          status: 303,
          headers: [['Location', url], ['Cache-Control', 'no-store'], begun(t)],
        });
      }
      if (path === 'discord/back') {
        const q = new URL(req.url).searchParams;
        const back = (to: string, more: [string, string][] = []) =>
          new Response(null, {
            status: 303,
            headers: [['Location', `/home${to}`], ['Cache-Control', 'no-store'], done, ...more],
          });
        try {
          const who = await signIn.fromDiscord(ticket, q.get('state'), q.get('code'), owner);
          return back('', who === owner ? [] : [['Set-Cookie', sessionCookie(who)]]);
        } catch (e) {
          if (!(e instanceof Refused)) throw e;
          return back(`#problem=${encodeURIComponent(e.message)}`);
        }
      }
      throw new Refused('There is no such thing.', 404);
    }
    if (req.method !== 'POST') throw new Refused('There is no such thing.', 405);
    // only this site's own page may change anything, whatever cookies come along
    if (req.headers.get('origin') !== origin) throw new Refused('That didn’t come from this site.', 403);
    const body = await bodyOf(req);

    switch (path) {
      case 'join/begin': {
        counter.count('joining', from);
        const { options, ticket: t } = await signIn.join(body.name);
        return json({ options }, 200, [begun(t)]);
      }
      case 'join/finish': {
        const who = await signIn.joined(ticket, body.response);
        return json(site(who), 200, [done, ['Set-Cookie', sessionCookie(who)]]);
      }
      case 'signin/begin': {
        counter.count('signing', from);
        const { options, ticket: t } = await signIn.signIn();
        return json({ options }, 200, [begun(t)]);
      }
      case 'signin/finish': {
        const who = await signIn.signedIn(ticket, body.response);
        return json(site(who), 200, [done, ['Set-Cookie', sessionCookie(who)]]);
      }
      case 'links/look':
        counter.count('links', from);
        return json(homes.lookAtLink(text(body.secret)));
    }
    if (!owner || !token) throw new Refused('Sign in first.', 401);
    const out: [string, string] = ['Set-Cookie', cookie('session', '', 0)];
    switch (path) {
      case 'passkeys/begin': {
        const { options, ticket: t } = await signIn.addPasskey(owner, homes.snapshot(owner).name);
        return json({ options }, 200, [begun(t)]);
      }
      case 'passkeys/finish':
        await signIn.addedPasskey(owner, ticket, body.response);
        return json(site(owner), 200, [done]);
      case 'account/signout':
        signIn.close(token);
        return json(site(), 200, [out]);
      case 'account/signout-everywhere':
        signIn.closeAll(owner);
        return json(site(), 200, [out]);
      case 'account/delete':
        homes.close(owner);
        return json(site(), 200, [out]);
    }
    const action = Object.hasOwn(actions, path) ? actions[path] : undefined;
    if (!action) throw new Refused('There is no such thing.', 404);
    const extra = await action({ owner, from, body });
    void homes.tick().catch(broke);
    return json({ ...site(owner), ...(extra ? { extra } : {}) });
  }

  /** What worlds and owners' software ask. Its errors are the protocol's, and not the page's. */
  async function home(req: Request, owner: string, what: string): Promise<Response> {
    const no = (status: number, code: string, title: string, headers: Record<string, string> = {}) =>
      Response.json(
        {
          type: `https://visit.example/problems/${code.replaceAll('_', '-')}`,
          title,
          status,
          code,
          requestId: newId('req'),
        },
        { status, headers: { 'Content-Type': 'application/problem+json', 'Cache-Control': 'no-store', ...headers } },
      );
    const keys = homes.keys(owner);
    if (!keys) return no(404, 'not_found', 'There is no such home.');
    if (what === 'door' || what.startsWith('knocks')) return knock(req, owner, what);
    if (req.method !== (what === 'passes' ? 'POST' : 'GET')) return no(405, 'method_not_allowed', 'Not like that.');
    if (what === 'keys') return Response.json(keys, { headers: { 'Cache-Control': 'max-age=60' } });
    const key = req.headers.get('authorization')?.match(/^Bearer +(\S{1,200})$/i)?.[1];
    if (!key || !homes.isSoftware(owner, key)) return no(401, 'unauthorized', 'That key doesn’t open this home.');
    try {
      counter.count('software', owner);
    } catch {
      return no(429, 'rate_limited', 'That is too much at once.', { 'Retry-After': '60' });
    }
    if (what === 'shares') {
      const shared = homes.sharedWith(owner).map((s) => ({
        worldUrl: s.url,
        name: s.world,
        owner: s.name,
        limits: { atOnce: s.at_once, visitMinutes: s.minutes },
      }));
      const behind = doors.openings(owner).map((s) => ({
        worldUrl: s.url,
        name: s.world,
        owner: s.owner,
        locked: s.locked,
        ...(s.limits ? { limits: s.limits } : {}),
      }));
      return json({ items: [...shared, ...behind] });
    }
    const body = (await req.json().catch(() => undefined)) as { worldUrl: string; character: string } | undefined;
    if (faults('home#PassRequest', body).length || !plain(body!.character) || !body!.character.trim())
      return no(400, 'invalid_request', 'That isn’t a request for a pass.');
    const r = await homes.passFor(owner, body!.worldUrl, body!.character);
    if (!r) return no(404, 'not_found', 'Nobody has shared that world with you.');
    if ('wait' in r)
      return no(429, 'rate_limited', 'That is all the visits a day you were given there.', {
        'Retry-After': String(r.wait),
      });
    return json(r, 201);
  }

  /** A knock that a world passes on. The door says who may see it, so there is no key here. */
  async function knock(req: Request, owner: string, what: string): Promise<Response> {
    const [, kid, answers] = what.split('/');
    const post = req.method === 'POST';
    const requestId = newId('req');
    const credential = req.headers.get('authorization')?.match(/^Bearer +(\S{1,2048})$/i)?.[1];
    const none = new CallError('not_found', 'This home keeps no door for that world.');
    const reply = await (async () => {
      const operation =
        what === 'door'
          ? 'getDoor'
          : !kid
            ? 'createKnock'
            : answers
              ? 'createKnockAnswer'
              : req.method === 'DELETE'
                ? 'endKnock'
                : 'getKnock';
      if (post !== operation.startsWith('create')) throw new CallError('method_not_allowed');
      const { worldUrl, ...body } = post
        ? ((await req.json().catch(() => {
            throw new CallError('invalid_request', 'Send JSON.');
          })) as Record<string, unknown>)
        : { worldUrl: new URL(req.url).searchParams.get('worldUrl') ?? undefined };
      const call = {
        operation,
        ...(kid ? { knock: kid } : {}),
        ...(credential ? { credential } : {}),
        ...(post ? { body } : {}),
      };
      const r = await doors.answer(owner, call, typeof worldUrl === 'string' ? worldUrl : undefined);
      if (!r) throw none;
      return { ...r, requestId };
    })().catch((e: unknown) => {
      if (e instanceof CallError) return problem(e, requestId);
      throw e;
    });
    if (reply.status === 204) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    return Response.json(reply.body, {
      status: reply.status,
      headers: {
        'Cache-Control': 'no-store',
        ...(reply.status >= 400 ? { 'Content-Type': 'application/problem+json' } : {}),
        ...(reply.retryAfterSeconds ? { 'Retry-After': String(reply.retryAfterSeconds) } : {}),
      },
    });
  }

  // --- the page
  const pages = o.pages ? resolve(o.pages) : undefined;
  async function page(path: string): Promise<Response> {
    if (!pages) return new Response('The page isn’t built. Run: bun run site:build', { status: 404 });
    const wanted = path === '/' ? 'index.html' : path === '/home' ? 'home.html' : path.slice(1);
    const at = join(pages, wanted);
    const file = Bun.file(at);
    if (!at.startsWith(pages + sep) || !(await file.exists()))
      return new Response('There is nothing here.', { status: 404 });
    return new Response(file, {
      headers: {
        ...(wanted !== 'index.html' ? PAGE : o.allowLocal ? HALL_HERE : HALL),
        'Cache-Control': wanted.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      },
    });
  }

  const broke = (e: unknown) => log(`the site broke: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
  async function answer(asked: Request, address: string): Promise<Response> {
    let req = asked;
    const { pathname } = new URL(req.url);
    const from =
      (o.clientAddressHeader && req.headers.get(o.clientAddressHeader)?.split(',').at(-1)?.trim()) || address;
    try {
      counter.count('everything', from);
      // only the hall takes files, and it counts for itself
      if (req.body && !pathname.startsWith('/v1/')) req = await small(req);
      const [, owner, what] =
        pathname.match(
          /^\/h\/([A-Za-z0-9_-]{1,64})\/(keys|shares|passes|door|knocks(?:\/[A-Za-z0-9_-]{1,64}(?:\/answers)?)?)$/,
        ) ?? [];
      if (owner && what) return await home(req, owner, what);
      if (pathname.startsWith('/api/')) return await api(req, pathname.slice(5), from);
      if (pathname.startsWith('/door/')) return await doors.doors.page(req, from);
      const listed = await registry.handle(req, from);
      if (listed) return listed;
      if (pathname.startsWith('/v1/') || pathname === '/.well-known/visit') return await hall.fetch(req, from);
      if (pathname === '/healthz') return new Response('ok');
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new Refused('There is no such thing.', 405);
      return await page(decodeURIComponent(pathname));
    } catch (e) {
      if (e instanceof Refused) {
        const wait = (e.more as { retryAfter?: number }).retryAfter;
        return json({ error: e.message, ...e.more }, e.status, wait ? [['Retry-After', String(wait)]] : []);
      }
      if (e instanceof URIError) return json({ error: 'That isn’t an address.' }, 400);
      broke(e);
      return json({ error: 'Something broke here. Try again in a moment.' }, 500);
    }
  }

  return {
    homes,
    signIn,
    hall,
    registry,
    async fetch(req: Request, address = 'unknown'): Promise<Response> {
      const r = await answer(req, address);
      // (a door's page has its own about where people come from: it has to know its own button)
      for (const [k, v] of Object.entries(ALWAYS)) if (!r.headers.has(k)) r.headers.set(k, v);
      if (secure) r.headers.set('Strict-Transport-Security', 'max-age=31536000');
      return r;
    },
    /** Does what is due, now and then. Gives back how to stop. */
    start(everyMs = 1000): () => void {
      let going = false;
      const timer = setInterval(() => {
        if (going) return;
        going = true;
        try {
          doors.tick();
          keeping.tick();
        } catch (e) {
          broke(e);
        }
        void homes
          .tick()
          .catch(broke)
          .finally(() => (going = false));
      }, everyMs);
      const shut = hall.start();
      // the hall asks to be listed, as any world does, once it can be reached. It may take a few tries after a start
      let asks = 15;
      let listing = '';
      const reading = setInterval(() => {
        registry.tick();
        if (asks <= 0) return;
        asks--;
        const now = listing ? registry.get(listing) : undefined;
        if (now?.status === 'listed') asks = 0;
        else if (now?.reason === 'breaks_rules') {
          // asking again changes nothing, and would hide why
          asks = 0;
          log(`the hall isn't in the site's registry: ${JSON.stringify(now.failures)}`);
        } else if (now?.status !== 'checking') listing = registry.look(corridorUrl).id;
      }, MINUTE);
      return () => {
        clearInterval(timer);
        clearInterval(reading);
        shut();
      };
    },
    close: () => {
      exams.stop();
      registry.stop();
      db.close();
    },
  };
}
