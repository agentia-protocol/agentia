/**
 * Holds a registry against the rules of its module. The tool puts up worlds of its own, some good and some not, asks for each to be listed, and
 * watches who comes to them. The registry has to be able to reach them: one on this machine can, and for any other the worlds need a public address.
 */
import { Host, type Game } from 'visit/host';
import { within } from 'visit/http';
import type { Listing } from 'visit/registry';
import { faults } from 'visit/schemas';
import type { World } from 'visit/types';
import type { Result } from './examine.ts';
import { rules } from './rules.ts';
import { Broken, Skip, type Gap } from './tester.ts';

export interface RegistryCheckOptions {
  /** Where the tool's worlds are reached from outside, for a registry that isn't on this machine: HTTPS, and led to `port`. */
  worldsUrl?: string;
  port?: number;
  /** The longest it waits for a test to end. */
  patienceSeconds?: number;
  /** Lets this much time go by. */
  sleep?: (ms: number) => Promise<unknown>;
}
type Kind = 'good' | 'grown' | 'locked' | 'invited' | 'silent' | 'hidden' | 'moved' | 'away' | 'broken' | 'narrow';
const KINDS: Kind[] = ['good', 'grown', 'locked', 'invited', 'silent', 'hidden', 'moved', 'away', 'broken', 'narrow'];
/** Those that have to be listed in the end. */
const FINE: Kind[] = ['good', 'grown', 'locked', 'invited'];
interface Seen {
  address: string; about: any; at: (k: Kind) => string; /** What each world says of itself. */ said: Record<Kind, World>; /** What came of each. */ listings: Record<Kind, Listing>;
  /** Everything that came to each world: the call, and the key that it came with. */ calls: { kind: string; what: string; key?: string }[];
  /** What it was given to get into `invited`. */ key: string; /** All that the registry said, as it said it. */ words: string[];
  search: (query: string) => Promise<{ status: number; items: Listing[] }>;
  ask: (path: string, body?: unknown) => Promise<{ status: number; body: any }>;
  settle: (url: string, invitation?: string) => Promise<Listing | undefined>; change: (k: Kind, to: object) => void; sleep: (ms: number) => Promise<unknown>;
}
const expect: (ok: unknown, otherwise: string) => asserts ok = (ok, otherwise) => { if (!ok) throw new Broken(otherwise); };
const skip = (why: string, gap?: Gap): never => { throw new Skip(why, gap); };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const SAFE = { destructiveHint: false, openWorldHint: false };
function room(id: string, more: Partial<World>): Game {
  let lit = false;
  return {
    world: {
      protocol: 'visit/1', id, name: 'A test of this registry', description: 'The testing tool put this up, and takes it down again in a few minutes.', owner: 'The testing tool', open: true, access: 'anyone', idleTimeoutSeconds: 300, modules: { core: { version: '1.0' } },
      kinds: ['room'], languages: ['en'], goodFor: ['testing'],
      ruleCard: { appearanceChanges: 'never', conflict: 'none', atStake: 'nothing', retention: 'nothing', contentRating: 'general', audience: { access: 'none', recorded: false }, allowedMinds: ['ai', 'person', 'script', 'mixed'], externalEffects: 'none' }, ...more,
    } as World,
    verbs: ['use', 'look'], enter: (g) => `${g.name}, as you described yourself.`, leave: () => ({ text: 'You left.' }),
    scene: () => ({ summary: `A small room. The lamp is ${lit ? 'on' : 'off'}.`, self: { location: 'the room', activity: 'standing' }, beings: [], things: [{ id: 'lamp', name: 'the lamp', description: 'It has a pull cord.', verbs: [{ verb: 'use', hints: SAFE }] }], offers: [{ text: 'Pull the cord', action: { verb: 'use', target: 'lamp' }, hints: SAFE }] }),
    act: (_, a) => { if (a.verb === 'look') return { status: 'done', message: 'A lamp.' }; if (a.target !== 'lamp') return { status: 'refused', code: 'unsupported_action', message: "There's only the lamp." }; lit = !lit; return { status: 'done', message: 'Click.' }; },
  };
}

export const checks: Record<string, (s: Seen) => string | void | Promise<string | void>> = {
  async 'REGISTRY-1'(s) {
    for (const [k, why] of [['silent', "doesn't name it"], ['hidden', 'says `listed: false`'], ['moved', "gives another world's address as its own"]] as const) expect(s.listings[k].status === 'refused', `a world that ${why} is ${s.listings[k].status}`);
    const { items } = await s.search('goodFor=testing&limit=100'); for (const k of ['silent', 'hidden', 'moved'] as const) expect(!items.some((l) => l.url === s.at(k)), 'a search finds a world that was refused');
  },
  async 'REGISTRY-2'(s) {
    for (const k of FINE) s.change(k, { registries: [] });
    // (it needn't read a world more than once a minute)
    await s.sleep(65_000); for (const k of FINE) await s.settle(s.at(k));
    for (const q of ['goodFor=testing&limit=100', 'goodFor=testing&limit=100&contentRating=mature']) expect(!(await s.search(q)).items.some((l) => FINE.some((k) => l.url === s.at(k))), 'a world that no longer names it can still be found, after it was asked to look');
    return "it didn't wait to see that worlds are read again by themselves, or that one is away after a day";
  },
  'REGISTRY-3'(s) {
    expect(s.listings.broken.status === 'refused', `a world that nobody can leave is ${s.listings.broken.status}`);
    for (const k of ['silent', 'hidden', 'moved'] as const) expect(!s.calls.some((c) => c.kind === k && c.what.startsWith('POST')), `it ran the testing tool on a world that ${k === 'silent' ? "doesn't name it" : 'it could not list'}`);
    expect(s.calls.some((c) => c.kind === 'good' && /^POST .*\/visits$/.test(c.what)), 'it listed a world that it never visited');
    return "it didn't see a world tested again after its rules changed";
  },
  'REGISTRY-4'(s) {
    for (const k of FINE) {
      const { world, check } = s.listings[k]; const w = s.said[k]; const card = w.ruleCard as Record<string, unknown>; const { modules, ...rest } = world!; expect(same([...modules].sort(), Object.keys(w.modules).sort()), `it says the world has ${modules.join(', ')}`);
      for (const [name, v] of Object.entries(rest)) expect(same(v, (w as unknown as Record<string, unknown>)[name] ?? card[name]), `it gives ${name} as ${JSON.stringify(v)}, and the world says ${JSON.stringify((w as unknown as Record<string, unknown>)[name] ?? card[name])}`);
      expect(Math.abs(Date.parse(check!.checkedAt) - Date.parse(s.listings[k].readAt!)) < 600_000, "`checkedAt` isn't when it was checked");
      expect(check!.reach && check!.gaps, "`check` doesn't say how far the test got");
    }
    expect(s.listings.locked.check!.reach === 'outside', `it says that its test of a locked world got ${s.listings.locked.check!.reach}, and it was never let in`); expect(s.listings.locked.check!.gaps!.noWayIn > 0, "it doesn't say that it had no way into a locked world");
    expect(s.listings.good.check!.reach !== 'outside', 'it says that it never got into a world that it did get into');
  },
  'REGISTRY-5'(s) {
    for (const k of KINDS) if (s.listings[k].status === 'refused') expect(s.listings[k].reason, `a world was refused (${k}), and it doesn't say why`);
    const { reason, failures } = s.listings.broken; expect(reason === 'breaks_rules' && failures?.some((f) => f.rule === 'VISIT-7'), `a world that nobody can leave was refused for ${reason}, and the rule that was broken (VISIT-7) isn't named`);
  },
  async 'REGISTRY-6'(s) {
    const q = 'goodFor=testing&limit=100'; const [a, b] = [await s.search(q), await s.search(q)]; expect(same(a.items.map((l) => l.url), b.items.map((l) => l.url)), 'the same question got another answer');
    expect(a.items.some((l) => l.url === s.at('good')), "a world that is listed isn't found by what it is good for"); expect(!a.items.some((l) => l.world!.contentRating !== 'general'), "a search that doesn't say `contentRating` found a world for adults");
    expect((await s.search(`${q}&contentRating=mature`)).items.some((l) => l.url === s.at('grown')), 'a world for adults is found by nobody, even when that is what was asked for');
    return "it asked from one address, and can't see whether a place is for sale";
  },
  async 'REGISTRY-7'(s) {
    expect(s.listings.away.status === 'refused', 'it followed a redirect');
    for (const url of ['https://127.0.0.1/v1/worlds/inside', 'https://[::1]/v1/worlds/inside', 'https://169.254.169.254/v1/worlds/inside']) { const l = await s.settle(url); expect(l?.status === 'refused', `it says ${l?.status ?? 'nothing'} of an address inside its own network`); expect(same([l.reason, l.detail], [s.listings.away.reason, s.listings.away.detail]), 'it says more about an address inside its own network than about one where there is no world'); }
    return "it can't see which addresses it tries, or whether it checks what a name stands for";
  },
  async 'REGISTRY-8'(s) {
    const id = s.listings.good.id; const r = await s.ask(`/listings/${id}/reports`, { reason: 'misleading', text: 'The testing tool sent this, to see that a report alone does nothing.' });
    if (!s.about.takesReports) return expect(r.status === 404, `it says that nobody looks at reports, and answers one with ${r.status}`);
    expect(r.status === 202, `it says that it takes reports, and answers one with ${r.status}`); expect((await s.search('goodFor=testing&limit=100')).items.some((l) => l.url === s.at('good')), 'one report took a world out');
    return "it can't see whether a person looks at reports";
  },
  async 'REGISTRY-10'(s) {
    const used = s.calls.filter((c) => c.key === s.key); if (!used.length) return skip('it does nothing with an invitation', 'not_there');
    expect(used.every((c) => c.kind === 'invited'), 'it took the invitation to another world'); expect(!s.words.some((w) => w.includes(s.key)), 'it said the invitation aloud');
    expect(s.listings.invited.check!.reach !== 'outside', "it was let in with an invitation, and doesn't say so");
    return "it can't see whether the invitation is kept or logged";
  },
  async 'REGISTRY-11'(s) {
    const { status, reason } = s.listings.narrow; expect(status === 'refused' && reason === 'not_for_everyone', `a world that takes no people is ${status}${reason ? `, for ${reason}` : ''}`);
    expect(!(await s.search('goodFor=testing&limit=100')).items.some((l) => l.url === s.at('narrow')), 'a search finds a world that takes no people');
  },
};
/** The one that takes the worlds out again goes last. */
const ORDER = (id: string) => Number(id === 'REGISTRY-2');

export async function examineRegistry(address: string, { worldsUrl, port = 0, patienceSeconds = 200, sleep = (ms) => Bun.sleep(ms) }: RegistryCheckOptions = {}): Promise<{ registry: { name: string; url: string }; results: Result[] }> {
  const words: string[] = [];
  const ask = async (path: string, body?: unknown) => {
    const r = await fetch(`${address}${path}`, { redirect: 'error', signal: AbortSignal.timeout(20_000), ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }); const text = await r.text(); words.push(text);
    try { return { status: r.status, body: JSON.parse(text) }; } catch { return { status: r.status, body: undefined }; }
  };
  const about = await ask(''); const wrong = faults('registry#Registry', about.body); if (about.status !== 200 || wrong.length) throw new Error(`there is no registry at ${address} (${about.status}${wrong[0] ? `, ${wrong[0].pointer} ${wrong[0].detail}` : ''})`);
  if (about.body.url !== address) throw new Error(`the registry gives its address as ${about.body.url}. Use that one`);
  const id = Object.fromEntries(KINDS.map((k) => [k, `w_${crypto.randomUUID().replaceAll('-', '')}`])) as Record<Kind, string>; const kindOf = (path: string) => KINDS.find((k) => path.includes(id[k])); const calls: Seen['calls'] = []; const changed = new Map<Kind, object>();
  let handle: (r: Request, from: string) => Promise<Response>; let n = 0;
  const server: Bun.Server<undefined> = Bun.serve({ port, hostname: '127.0.0.1', fetch: async (r): Promise<Response> => {
    const { pathname } = new URL(r.url); const k = kindOf(pathname); const key = r.headers.get('authorization')?.replace(/^Bearer /, ''); if (k) calls.push({ kind: k, what: `${r.method} ${pathname}`, ...(key ? { key } : {}) });
    if (k === 'away') return Response.redirect(at('good'));
    if (k === 'broken' && r.method === 'DELETE') return Response.json({ type: 'about:blank', title: 'Stay', status: 409, code: 'busy', requestId: 'req_stay' }, { status: 409, headers: { 'Content-Type': 'application/problem+json' } });
    // (each call is somebody else's, so that no limit gets in the way)
    const got = await handle(r, `caller ${++n}`); const to = k && r.method === 'GET' && pathname.endsWith(id[k]) && got.status === 200 ? changed.get(k) : undefined; return to ? Response.json({ ...await got.json() as object, ...to }) : got;
  } });
  const root: string = (worldsUrl ?? `http://127.0.0.1:${server.port}`).replace(/\/+$/, ''); const at = (k: Kind): string => `${root}/v1/worlds/${id[k]}`; const names = { registries: [address] };
  const more: Record<Kind, Partial<World>> = { good: names, grown: { ...names, ruleCard: { ...room('x', {}).world.ruleCard, contentRating: 'mature' } } as Partial<World>, locked: { ...names, access: 'invitation' }, invited: { ...names, access: 'invitation' }, silent: {}, hidden: { ...names, listed: false } as Partial<World>, moved: names, away: names, broken: names, narrow: { ...names, ruleCard: { ...room('x', {}).world.ruleCard, allowedMinds: ['ai', 'script'] } } as Partial<World> };
  const host = new Host(KINDS.map((k) => room(id[k], more[k])), { log: () => {}, limits: { arrivalsPerMinute: 10_000 } }); handle = within(host, root); const tick = setInterval(() => host.tick(), 100); changed.set('moved', { url: 'https://elsewhere.example/v1/worlds/other' });
  const key = host.owner(id.invited).invite('The registry', undefined, { once: false }).key;
  const settle: Seen['settle'] = async (url, invitation) => {
    const asked = await ask('/listings', { url, ...(invitation ? { invitation } : {}) }); if (asked.status !== 202) { if (asked.status === 404) return undefined; throw new Error(`asking it to look at a world answered ${asked.status}${asked.body?.code ? ` ${asked.body.code}` : ''}`); }
    for (let waited = 0; waited < patienceSeconds * 1000; waited += 250) {
      // (a world that is listed stays so while it is looked at again, so give it a moment)
      await Bun.sleep(250); const l = await ask(`/listings/${asked.body.id}`); if (l.status === 404) return undefined; const bad = faults('registry#Listing', l.body); if (bad.length) throw new Error(`a listing doesn't match its schema: ${bad[0]!.pointer} ${bad[0]!.detail}`); if (l.body.status !== 'checking') return l.body;
    }
    throw new Error(`it was still checking a world after ${patienceSeconds} seconds`);
  };
  try {
    const listings = Object.fromEntries(await Promise.all(KINDS.map(async (k) => [k, await settle(at(k), k === 'invited' ? key : undefined)]))) as Record<Kind, Listing>;
    const said = Object.fromEntries(await Promise.all(KINDS.map(async (k) => [k, { ...host.owner(id[k]).world, url: at(k), id: id[k] }]))) as Record<Kind, World>;
    for (const k of KINDS) if (!listings[k]) throw new Error(`it forgot a world that it had just been asked to look at (${k})`);
    if (!calls.length) throw new Error(`the registry never came to the tool's worlds, at ${root}. If it isn't on this machine, see --worlds`);
    for (const k of FINE) if (listings[k].status !== 'listed') throw new Error(`a good world (${k}) is ${listings[k].status}: ${listings[k].reason ?? ''} ${listings[k].detail ?? ''} ${JSON.stringify(listings[k].failures ?? '')}`);
    const search: Seen['search'] = async (q) => { const r = await ask(`/listings?${q}`); expect(r.status === 200, `looking for worlds answered ${r.status}`); return { status: r.status, items: r.body.items }; };
    const seen: Seen = { address, about: about.body, at, said, listings, calls, key, words, search, ask, settle, change: (k, to) => changed.set(k, to), sleep }; const results: Result[] = [];
    for (const rule of rules.filter((r) => r.module === 'registry' && r.by === 'Tool').sort((a, b) => ORDER(a.id) - ORDER(b.id))) {
      try { const note = await checks[rule.id]!(seen); results.push({ rule, outcome: 'passed', ...(note ? { note } : {}) }); } catch (e) { results.push(e instanceof Skip ? { rule, outcome: 'not_checked', gap: e.gap, note: e.message } : { rule, outcome: 'failed', note: e instanceof Broken ? e.message : `the check broke on what it was told: ${(e as Error).message}` }); }
    }
    return { registry: { name: about.body.name, url: address }, results: results.sort((a, b) => Number(a.rule.id.split('-')[1]) - Number(b.rule.id.split('-')[1])) };
  } finally { clearInterval(tick); await server.stop(true); }
}
