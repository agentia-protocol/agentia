/**
 * A registry (modules/registry.md): where worlds are listed. A world lists itself by naming the registry in its own description, so there are no
 * accounts and no keys. It reads worlds a few at a time, and answers from what it last read.
 */
import { createHash, randomBytes } from 'node:crypto';
import { textOf, type Fetch } from './client.ts';
import { CallError, newRequestId, plain, problem } from './host.ts';
import { openFetch, openReach, type Reach, type Where } from './reach.ts';
import { faults } from './schemas.ts';
import type { Store } from './store.ts';
import type { World } from './types.ts';

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000];
const MAX_BYTES = 8192;
const AT_ONCE = 6;
/** In all. Above it, the refusal that has been here longest makes room. */
const MOST = 100_000;
/** Between two tests of one world. A test costs its owner something. */
const REST = 10 * MINUTE;
/** Of refusals, so that whoever asked can read why. */
const KEPT = 7 * DAY;
/** Of a world that never answers again. */
const GIVEN_UP = 30 * DAY;
/** Who a listed world has to take (REGISTRY-11), and when that begins for those that were listed before there was this rule. */
const EVERYBODY = ['person', 'ai']; const EVERYBODY_FROM = Date.parse('2027-02-01T00:00:00Z');

export interface Failure { rule: string; note?: string }
/** What the testing tool saw. */
export interface Found {
  passed: number; notChecked: number; failures: Failure[];
  /** How far it got, as the tool says it. */
  reach: HowFar;
  /** Of those that weren't checked: how many it had no way in for, and how many it just didn't see. The rest are about what the world doesn't have. */
  gaps: { noWayIn: number; notSeen: number };
}
export type HowFar = 'outside' | 'visited' | 'whole';
export interface ListedWorld {
  id: string; url: string; name: string; description: string; open: boolean; access: World['access']; veiled?: boolean;
  kinds?: World['kinds']; languages?: string[]; goodFor?: string[]; contentRating: string; allowedMinds: string[]; modules: string[];
  /** The rest of the rule card that an owner may have a limit about. A registry that is older leaves it out. */
  audience?: { access: 'none' | 'owner' | 'public'; recorded: boolean }; conflict?: string; atStake?: string; appearanceChanges?: string; externalEffects?: string;
}
export interface Listing {
  id: string; url: string; status: 'checking' | 'listed' | 'away' | 'refused'; reason?: string; detail?: string; failures?: Failure[]; world?: ListedWorld;
  check?: { level: 'basic'; reach?: HowFar; passed: number; notChecked: number; gaps?: Found['gaps']; checkedAt: string }; createdAt: string; readAt?: string;
}
/** A listing, and what is only for the registry to know. */
interface Row extends Listing {
  /** When it was last looked at, and last tested, in milliseconds. */
  lookedAt?: number; testedAt?: number;
  /** What was tested. Another one needs another test. */
  tested?: string;
  /** Since when it hasn't answered. */
  silentSince?: number;
}
export interface ReportOf { id: string; listing: Listing; reason: string; text?: string; createdAt: string }

export interface RegistryOptions {
  /** Its full address, ending in `/v1/registry`. Worlds write this down, so it can't change. */
  url: string;
  name: string;
  description: string;
  contactUrl?: string;
  /**
   * Holds a world against the rules at Basic. It throws if the world couldn't be tried. The invitation is a stranger's word: if it gets nobody in, the
   * test goes on without it, or with `only` stops there and gives nothing. Don't keep it, log it or send it anywhere else.
   */
  test: (worldUrl: string, get: Fetch, by?: { invitation: string; only: boolean }) => Promise<Found | undefined>;
  /** Why this registry doesn't want a world, for its owner to read, or nothing. */
  refuse?: (world: World) => string | undefined;
  /** Somebody looks at these. Without it, the registry takes none. */
  onReport?: (report: ReportOf) => void;
  readsEveryHours?: number;
  store?: Store;
  reach?: Where;
  now?: () => number;
  log?: (line: string) => void;
}

/** How often one address may do something, in an hour. */
const LIMITS = { look: 30, report: 10, read: 3600 };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Location, Retry-After, X-Request-Id' };
const PREFLIGHT = { ...CORS, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' };
const wordsOf = (w?: string | string[]) => (w === undefined ? [] : [w].flat());
const digest = (s: string) => createHash('sha256').update(s).digest('base64url');

class Refusal extends Error {
  constructor(readonly reason: string, detail: string, readonly failures?: Failure[]) { super(detail); }
}

export class Registry {
  readonly #rows = new Map<string, Row>();
  readonly #byUrl = new Map<string, string>();
  readonly #line = new Set<string>();
  readonly #counts = new Map<string, { n: number; until: number }>();
  readonly #reported = new Map<string, { id: string; at: number }>();
  readonly #reach: Reach;
  readonly #fetch: Fetch;
  readonly #now: () => number;
  readonly #busy = new Map<string, Promise<void>>();
  /** To get past a locked door, for one test. It is only ever here, and never in the store. */
  readonly #invited = new Map<string, string>();
  #stopped = false;

  constructor(readonly o: RegistryOptions) {
    const wrong = faults('registry#Registry', this.described);
    if (wrong.length) throw new Error(`The registry's settings are wrong: ${wrong[0]!.pointer} ${wrong[0]!.detail}`);
    this.#reach = openReach(o.reach);
    this.#fetch = openFetch(o.reach);
    this.#now = o.now ?? Date.now;
    for (const { kind, value } of o.store?.load() ?? []) if (kind === 'listing') this.#hold(value as Row);
    // it was stopped before it had looked at these
    for (const r of this.#rows.values()) if (r.status === 'checking') this.#queue(r);
  }
  get described() {
    const { url, name, description, contactUrl, readsEveryHours = 24, onReport } = this.o;
    return { url, name, description, ...(contactUrl ? { contactUrl } : {}), readsEveryHours, takesReports: !!onReport };
  }

  // --- what it keeps
  #hold(r: Row) { this.#rows.set(r.id, r); this.#byUrl.set(r.url, r.id); }
  #keep(r: Row) { this.#hold(r); this.o.store?.commit([{ kind: 'listing', id: r.id, value: r }], []); }
  #forget(r: Row) {
    this.#rows.delete(r.id); this.#byUrl.delete(r.url); this.#line.delete(r.id);
    this.o.store?.commit([], [{ kind: 'listing', id: r.id }]);
  }
  #at(ms: number) { return new Date(ms).toISOString(); }
  #shown(r: Row): Listing {
    const { lookedAt: _l, testedAt: _t, tested: _d, silentSince: _s, ...l } = r;
    // one that is already listed stays so while it is looked at again
    if (r.status !== 'refused' || r.reason === 'removed' || !this.#line.has(r.id)) return l;
    const { reason: _r, detail: _e, failures: _f, ...rest } = l;
    return { ...rest, status: 'checking' };
  }

  // --- looking at worlds
  /** Asks for a look at a world. What comes of it is in the listing. With an invitation, the test can go in where only the invited may. */
  look(url: string, invitation?: string): Listing {
    const wrong = faults('core#WorldUrl', url);
    if (wrong.length) throw new CallError('invalid_request', 'That isn’t the full address of a world.', { errors: [{ pointer: '/url', detail: wrong[0]!.detail }] });
    let r = this.#rows.get(this.#byUrl.get(url) ?? '');
    if (r && invitation !== undefined && r.reason !== 'removed') {
      // (it is used at once or not at all, so that it needn't be kept)
      const wait = this.#line.has(r.id) ? MINUTE : Math.max((r.testedAt ?? 0) + REST, (r.lookedAt ?? 0) + MINUTE) - this.#now();
      if (wait > 0) throw new CallError('rate_limited', 'It was looked at a moment ago. Send the invitation again after that.', {}, Math.ceil(wait / 1000));
    }
    if (r && (r.reason === 'removed' || this.#now() - (r.lookedAt ?? 0) < MINUTE)) return this.#shown(r);
    if (this.#line.size >= 1000 && !(r && this.#line.has(r.id))) throw new CallError('busy', 'Many worlds are waiting to be looked at.', {}, 600);
    if (!r && this.#rows.size >= MOST) {
      const old = [...this.#rows.values()].find((x) => x.status === 'refused' && x.reason !== 'removed' && !this.#line.has(x.id));
      if (!old) throw new CallError('busy', 'It is full.', {}, 3600);
      this.#forget(old);
    }
    if (!r) { r = { id: `lst_${randomBytes(9).toString('base64url')}`, url, status: 'checking', createdAt: this.#at(this.#now()) }; this.#keep(r); }
    if (invitation !== undefined) this.#invited.set(r.id, invitation);
    this.#queue(r);
    return this.#shown(r);
  }
  #queue(r: Row) {
    if (this.#stopped) return;
    this.#line.add(r.id);
    this.#next();
  }
  /** Several at once, so that a slow world doesn't hold up the rest. */
  #next() {
    for (const id of this.#line) {
      if (this.#busy.size >= AT_ONCE || this.#stopped) return;
      if (this.#busy.has(id)) continue;
      // (whoever asked is answered first)
      const work = Promise.resolve().then(async () => { const r = this.#rows.get(id); if (r) await this.#visit(r); })
        .catch((e: Error) => this.o.log?.(`looking at ${id} broke: ${e.stack ?? e.message}`))
        .finally(() => { this.#busy.delete(id); this.#line.delete(id); this.#next(); });
      this.#busy.set(id, work);
    }
  }
  /** Everything it was asked to look at has been looked at. */
  async idle(): Promise<void> { while (this.#busy.size) await Promise.all(this.#busy.values()); }

  async #visit(before: Row): Promise<void> {
    const was = { ...before, lookedAt: this.#now() }; const invitation = this.#invited.get(before.id); this.#invited.delete(before.id);
    /** Taken out, or forgotten, while the world was being read. */
    const gone = () => this.#stopped || this.#rows.get(before.id) !== before;
    let world: World;
    try { world = await this.#read(was.url); } catch (e) {
      if (gone()) return;
      if (!(e instanceof Refusal)) throw e;
      if (was.status !== 'listed' && was.status !== 'away') return this.#refuse(was, e);
      // it may only be asleep
      const silentSince = was.silentSince ?? was.lookedAt;
      if (was.lookedAt - silentSince > GIVEN_UP) return this.#forget(before);
      return this.#keep({ ...was, silentSince, status: was.lookedAt - silentSince >= DAY ? 'away' : was.status });
    }
    if (gone()) return;
    const { silentSince: _, ...row } = was;
    try {
      const says = this.#problemWith(world, was.url, was.status === 'listed' || was.status === 'away');
      if (says) {
        // it doesn't want to be here any more, so nothing about it is kept
        if (says.reason === 'not_asked' && before.world) return this.#forget(before);
        throw says;
      }
      const tested = digest(JSON.stringify([world.access, world.modules, world.ruleCard, world.veiled]));
      let { check, testedAt } = row;
      // (one from before tests said how far they got is tested again)
      // or that only saw the outside of a world that lets anybody in, because it was full or closed just then. That is tried again a day later
      const missed = check?.reach === 'outside' && world.access === 'anyone' && world.open && this.#now() - (testedAt ?? 0) >= DAY * 0.9;
      const due = !check?.reach || missed || row.tested !== tested || row.status === 'refused'; const by = invitation !== undefined && world.access === 'invitation' ? { invitation, only: !due } : undefined;
      if (due || (by && check!.reach === 'outside')) {
        // not again at once, whoever asks. Until then it isn't listed, and nobody has to ask again (see `tick`)
        if (testedAt !== undefined && this.#now() - testedAt < REST) {
          const { reason: _r, detail: _d, failures: _f, world: _w, check: _c, readAt: _a, tested: _t, ...rest } = row;
          return this.#keep({ ...rest, status: 'checking' });
        }
        testedAt = this.#now();
        const found = await this.o.test(was.url, this.#fetch, by).catch((e: Error) => { this.o.log?.(`testing ${was.url}: ${e.message}`); return undefined; });
        if (gone()) return;
        // an invitation that is no good, whoever sent it, changes nothing about a world that is listed
        if (by?.only && !found) return this.#keep({ ...row, status: 'listed', world: listed(world), check: check!, tested, readAt: this.#at(was.lookedAt) });
        row.testedAt = testedAt;
        if (!found) throw new Refusal('unreachable', 'It answered, and then couldn’t be tested. Ask again.');
        if (found.failures.length) throw new Refusal('breaks_rules', 'It breaks a rule. Put it right and ask again. It is tested at most once in ten minutes.', found.failures.slice(0, 100).map((f) => ({ rule: f.rule, ...(f.note ? { note: f.note.slice(0, 300) } : {}) })));
        check = { level: 'basic', reach: found.reach, passed: found.passed, notChecked: found.notChecked, gaps: found.gaps, checkedAt: this.#at(this.#now()) };
      }
      const { reason: _r, detail: _d, failures: _f, ...rest } = row;
      this.#keep({ ...rest, status: 'listed', world: listed(world), check, tested, readAt: this.#at(was.lookedAt) });
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      this.#refuse(row, e);
    }
  }
  async #read(url: string): Promise<World> {
    const answer = await this.#reach(url).catch(() => undefined);
    // it doesn't say which: a private address, no answer, or something else
    if (answer?.status !== 200 || typeof answer.body !== 'object' || !answer.body || !('ruleCard' in answer.body)) throw new Refusal('unreachable', 'No world answers there. It has to be on the public internet, over HTTPS, without a redirect.');
    return answer.body as World;
  }
  #problemWith(world: World, url: string, listed: boolean): Refusal | undefined {
    // before anything else, because only a world that asked is told what is wrong with it
    if (!Array.isArray(world.registries) || !world.registries.includes(this.o.url)) return new Refusal('not_asked', `Put ${this.o.url} in the world’s \`registries\`, and ask again.`);
    if (world.url !== url) return new Refusal('wrong_address', 'The world gives another address as its own. Ask with that one, or set the world’s public address.');
    if (world.listed === false) return new Refusal('not_public', 'The world says `listed: false`. Take that out, and ask again.');
    const wrong = faults('core#World', world);
    if (wrong.length) return new Refusal('breaks_rules', 'Its description isn’t in the form the protocol gives.', wrong.map((w) => ({ rule: 'WORLD-2', note: `${w.pointer} ${w.detail}`.slice(0, 300) })));
    // REGISTRY-11. One that was listed before there was this rule has until then
    const out = EVERYBODY.filter((m) => !(world.ruleCard.allowedMinds as string[]).includes(m));
    if (out.length && !(listed && this.#now() < EVERYBODY_FROM)) return new Refusal('not_for_everyone', `A listed world is open to people and to AIs. Put ${out.map((m) => `\`${m}\``).join(' and ')} in \`allowedMinds\` on its rule card, and ask again. It can still have a lock.`);
    const no = this.o.refuse?.(world);
    return no === undefined ? undefined : new Refusal('not_accepted', no.slice(0, 400));
  }
  #refuse({ world: _w, check: _c, readAt: _r, tested: _t, failures: _f, ...row }: Row, why: Refusal) {
    this.#keep({ ...row, status: 'refused', reason: why.reason, detail: why.message, ...(why.failures ? { failures: why.failures } : {}) });
  }
  /** Call it now and then. It reads what is due again, and forgets what is over. */
  tick(): void {
    const now = this.#now();
    const every = this.described.readsEveryHours * HOUR;
    for (const [k, c] of this.#counts) if (c.until <= now) this.#counts.delete(k);
    for (const [k, r] of this.#reported) if (now - r.at > DAY) this.#reported.delete(k);
    for (const r of [...this.#rows.values()]) {
      const since = now - (r.lookedAt ?? now);
      if (r.status === 'refused') { if (r.reason !== 'removed' && since > KEPT) this.#forget(r); }
      else if (r.status === 'checking') { if (now - (r.testedAt ?? now) >= REST) this.#queue(r); }
      // a little early, so that it is never late. One that doesn't answer is tried every hour
      else if (since >= (r.silentSince === undefined ? every * 0.9 : HOUR)) this.#queue(r);
    }
  }

  // --- for whoever runs it
  /** Takes a world out, and keeps it out. */
  remove(url: string, detail = 'Whoever runs this registry took it out.'): void {
    const r = this.#rows.get(this.#byUrl.get(url) ?? '') ?? { id: `lst_${randomBytes(9).toString('base64url')}`, url, status: 'refused' as const, createdAt: this.#at(this.#now()) };
    this.#refuse(r, new Refusal('removed', detail.slice(0, 400)));
  }
  /** The addresses that were taken out. */
  removed(): string[] { return [...this.#rows.values()].filter((r) => r.reason === 'removed').map((r) => r.url); }
  /** Lets it ask again. */
  allow(url: string): void { const r = this.#rows.get(this.#byUrl.get(url) ?? ''); if (r?.reason === 'removed') this.#forget(r); }

  // --- finding worlds
  find(q: URLSearchParams): { items: Listing[]; nextCursor?: string } {
    const bad = (name: string): never => { throw new CallError('invalid_request', `\`${name}\` isn’t something to look for.`); };
    const one = (name: string, ok: (v: string) => boolean) => { const v = q.get(name); if (v !== null && !ok(v)) bad(name); return v ?? undefined; };
    const limit = Number(one('limit', (v) => /^\d{1,3}$/.test(v) && +v >= 1 && +v <= 100) ?? 25);
    const words = one('q', (v) => !!v.trim() && v.length <= 100)?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
    const word = (v: string) => !faults('core#Word', v).length;
    const [kind, goodFor] = [one('kind', word), one('goodFor', word)];
    const language = one('language', (v) => v.length <= 35 && /^[a-z]{2,3}(-[a-z0-9]{1,8})*$/i.test(v))?.toLowerCase();
    const access = one('access', (v) => ['anyone', 'invitation'].includes(v));
    const rating = one('contentRating', (v) => ['general', 'mature'].includes(v)) ?? 'general';
    const mind = one('mind', (v) => !faults('core#Mind', v).length);
    const module = one('module', (v) => !!v && v.length <= 200);
    const fits = (w: ListedWorld) => {
      const text = [w.name, w.description, ...wordsOf(w.kinds), ...(w.goodFor ?? [])].join(' ').toLowerCase();
      return w.contentRating === rating && words.every((x) => text.includes(x)) && (!kind || wordsOf(w.kinds).includes(kind)) && (!goodFor || !!w.goodFor?.includes(goodFor))
        && (!language || !!w.languages?.some((l) => `${l.toLowerCase()}-`.startsWith(`${language}-`))) && (!access || w.access === access) && (!mind || w.allowedMinds.includes(mind)) && (!module || w.modules.includes(module));
    };
    // by chance, and another each day, so that nobody is always first. A page after midnight goes on in the order it began in
    const [day, after] = one('cursor', (v) => /^\d{1,6}\.[\w-]{43}$/.test(v))?.split('.') ?? [String(Math.floor(this.#now() / DAY)), ''];
    const all = [...this.#rows.values()].filter((r) => r.status === 'listed' && fits(r.world!)).map((r) => ({ r, key: digest(`${day} ${r.url}`) })).filter((x) => x.key > after!).sort((a, b) => (a.key < b.key ? -1 : 1));
    const page = all.slice(0, limit);
    return { items: page.map((x) => this.#shown(x.r)), ...(all.length > limit ? { nextCursor: `${day}.${page.at(-1)!.key}` } : {}) };
  }
  get(id: string): Listing {
    const r = this.#rows.get(id);
    if (!r) throw new CallError('not_found', 'There is no such listing. A world that no longer names this registry is forgotten.');
    return this.#shown(r);
  }

  // --- over HTTP
  #count(what: keyof typeof LIMITS, from: string) {
    const now = this.#now(); const key = `${what} ${from}`; let c = this.#counts.get(key);
    if (!c || c.until <= now) this.#counts.set(key, (c = { n: 0, until: now + HOUR }));
    if (++c.n > LIMITS[what]) throw new CallError('rate_limited', undefined, {}, Math.ceil((c.until - now) / 1000));
  }
  #report(id: string, from: string, { reason, text }: { reason: string; text?: string }) {
    if (!this.o.onReport) throw new CallError('not_found', 'Nobody looks at reports here.');
    const listing = this.get(id); if (listing.status !== 'listed') throw new CallError('not_found', 'That world isn’t listed.');
    if (text !== undefined && !plain(text)) throw new CallError('invalid_request', 'Write it without links or markup.', { errors: [{ pointer: '/text', detail: 'Plain words only.' }] });
    const now = this.#now(); const key = `${from} ${id} ${reason}`; const said = this.#reported.get(key);
    if (said) return { id: said.id, createdAt: this.#at(said.at) };
    const report = { id: `rep_${randomBytes(9).toString('base64url')}`, createdAt: this.#at(now) };
    this.#reported.set(key, { id: report.id, at: now });
    this.o.onReport({ ...report, listing, reason, ...(text === undefined ? {} : { text }) });
    return report;
  }
  /** Answers a call for the registry, and nothing if it is for somebody else. `from` is the caller's address, for the limits. */
  async handle(req: Request, from: string): Promise<Response | undefined> {
    const at = new URL(req.url); const base = new URL(this.o.url).pathname;
    if (at.pathname !== base && !at.pathname.startsWith(`${base}/`)) return undefined;
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: PREFLIGHT });
    const requestId = newRequestId();
    const send = (status: number, body: unknown, more: Record<string, string> = {}) => Response.json(body, { status, headers: { ...CORS, 'X-Request-Id': requestId, 'Cache-Control': 'no-store', ...more } });
    try {
      this.#count('read', from);
      const [, listings, id, reports, extra] = at.pathname.slice(base.length).split('/');
      const posted = async (shape: string) => {
        let body: unknown;
        try { body = JSON.parse(await textOf(new Response(req.body), MAX_BYTES)); } catch { throw new CallError('invalid_request', 'It has to be JSON, and short.'); }
        const errors = faults(shape, body); if (errors.length) throw new CallError('invalid_request', undefined, { errors });
        return body;
      };
      const allow = (...methods: string[]) => { if (!methods.includes(req.method)) throw new CallError('method_not_allowed', `That address takes ${methods.join(' and ')}.`); };
      if (listings === undefined) { allow('GET'); return send(200, this.described, { 'Cache-Control': 'public, max-age=300' }); }
      if (listings !== 'listings' || extra !== undefined || id === '') throw new CallError('not_found');
      if (id === undefined) {
        allow('GET', 'POST');
        if (req.method === 'GET') return send(200, this.find(at.searchParams), { 'Cache-Control': 'public, max-age=60' });
        this.#count('look', from);
        const { url, invitation } = await posted('registry#ListingRequest') as { url: string; invitation?: string }; const listing = this.look(url, invitation);
        return send(202, listing, { Location: `${this.o.url}/listings/${listing.id}` });
      }
      if (reports === undefined) { allow('GET'); return send(200, this.get(id)); }
      if (reports !== 'reports') throw new CallError('not_found');
      allow('POST'); this.#count('report', from);
      return send(202, this.#report(id, from, await posted('registry#ReportRequest') as { reason: string; text?: string }));
    } catch (e) {
      if (!(e instanceof CallError)) this.o.log?.(`${requestId}: ${(e as Error).stack ?? e}`);
      const r = problem(e instanceof CallError ? e : new CallError('host_failed'), requestId);
      return send(r.status, r.body, { 'Content-Type': 'application/problem+json', ...(r.retryAfterSeconds === undefined ? {} : { 'Retry-After': String(r.retryAfterSeconds) }) });
    }
  }
  stop(): void { this.#stopped = true; this.#line.clear(); }
}

/** What a listing repeats of a description. */
function listed(w: World): ListedWorld {
  const { contentRating, allowedMinds, audience, conflict, atStake, appearanceChanges, externalEffects } = w.ruleCard as Required<Omit<ListedWorld, 'modules'>>;
  const { id, url, name, description, open, access, veiled, kinds, languages, goodFor } = w;
  return {
    id, url, name, description, open, access, ...(veiled ? { veiled } : {}), ...(kinds ? { kinds } : {}), ...(languages ? { languages } : {}), ...(goodFor ? { goodFor } : {}),
    contentRating, allowedMinds, audience: { access: audience.access, recorded: audience.recorded }, conflict, atStake, appearanceChanges, externalEffects, modules: Object.keys(w.modules),
  };
}
