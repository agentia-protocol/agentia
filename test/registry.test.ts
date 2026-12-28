/** The registry (modules/registry.md): who gets in, who is thrown out, what a visitor finds, and what a stranger can make it do. */
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open } from '../examples/registry/server.ts';
import { Registry, type Found, type Listing, type RegistryOptions, type ReportOf } from 'visit/registry';
import { faults } from 'visit/schemas';
import { SqliteStore } from 'visit/store';
import type { World } from 'visit/types';

const stops: (() => unknown)[] = []; afterAll(async () => { for (const s of stops.reverse()) await s(); });
const URL_ = 'https://worlds.example/v1/registry';
const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000];
const GOOD: Found = { passed: 30, notChecked: 4, failures: [] };

/** Descriptions of worlds, to be changed as a test goes on. `false` is a world that doesn't answer. */
function worlds() {
  const there = new Map<string, Record<string, unknown> | false | Response>(); const reads: string[] = [];
  const s = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: (r) => { const id = new URL(r.url).pathname.split('/').at(-1)!; reads.push(id); const w = there.get(id); return w instanceof Response ? w.clone() : w ? Response.json(w) : new Response('no', { status: 503 }); } });
  stops.push(() => s.stop(true)); const at = (id: string) => `http://127.0.0.1:${s.port}/v1/worlds/${id}`;
  const add = (id: string, more: Partial<World> & Record<string, unknown> = {}) => {
    const w = { protocol: 'visit/1', id, url: at(id), name: `World ${id}`, description: 'A place.', owner: 'You', open: true, access: 'anyone', idleTimeoutSeconds: 300, modules: { core: { version: '1.0' } }, registries: [URL_],
      ruleCard: { appearanceChanges: 'never', conflict: 'none', atStake: 'nothing', retention: 'nothing', contentRating: 'general', audience: { access: 'none', recorded: false }, allowedMinds: ['ai', 'person'], externalEffects: 'none' }, ...more };
    there.set(id, w); return w;
  };
  return { there, reads, at, add };
}
function setup(o: Partial<RegistryOptions> = {}) {
  const w = worlds(); const clock = { now: Date.parse('2026-12-28T12:00:00Z') }; const tested: string[] = []; const broken: string[] = [];
  const registry = new Registry({ url: URL_, name: 'Worlds', description: 'Any.', reach: { allowLocal: true, timeoutMs: 2000 }, now: () => clock.now, log: (l) => broken.push(l), test: async (url) => { tested.push(url); return GOOD; }, ...o });
  stops.push(() => registry.stop());
  const look = async (id: string) => { const l = registry.look(w.at(id)); await registry.idle(); return registry.get(l.id); };
  const later = async (ms: number) => { clock.now += ms; registry.tick(); await registry.idle(); };
  const names = (q = '') => registry.find(new URLSearchParams(q)).items.map((l) => l.world!.id).sort();
  const call = async (path: string, body?: unknown, from = '1.1.1.1', method = body === undefined ? 'GET' : 'POST') => { const r = (await registry.handle(new Request(`${URL_}${path}`, { method, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) }), from))!; return { status: r.status, headers: r.headers, body: (r.status === 204 ? undefined : await r.json()) as any }; };
  return { ...w, registry, clock, tested, broken, look, later, names, call };
}

test('the story: one world asked to be listed, and one did not', async () => {
  const p = Bun.spawn(['bun', join(import.meta.dir, '../examples/registry/story.ts')], { stdout: 'pipe', stderr: 'pipe' }); const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]); expect(await p.exited).toBe(0); expect(err).toBe('');
  expect(out).toMatch(/Then: listed\. It was seen to keep \d+ rules/); expect(out).toContain('Then: refused, because not_asked.'); expect(out).toContain('"The Lamp Room"'); expect(out).not.toContain('"The Attic"'); expect(out).toContain('goes in. "You\'re in a small room');
}, 60_000);

test('REGISTRY-1: only the world itself can say that it wants to be listed', async () => {
  const t = setup(); t.add('yes'); t.add('no', { registries: undefined }); t.add('other', { registries: ['https://elsewhere.example/v1/registry'] }); t.add('hidden', { listed: false }); t.add('moved', { url: 'https://real.example/v1/worlds/moved' });
  expect((await t.look('yes')).status).toBe('listed');
  for (const [id, reason] of [['no', 'not_asked'], ['other', 'not_asked'], ['hidden', 'not_public'], ['moved', 'wrong_address'], ['nowhere', 'unreachable']] as const) { const l = await t.look(id); expect(l).toMatchObject({ status: 'refused', reason }); expect(l.world).toBeUndefined(); expect(faults('registry#Listing', l)).toEqual([]); }
  expect(t.names()).toEqual(['yes']); expect(t.tested).toEqual([t.at('yes')]);
});

test('REGISTRY-2: it reads again, and forgets a world that takes its word back', async () => {
  const t = setup(); t.add('a'); t.add('b'); const [a, b] = [await t.look('a'), await t.look('b')]; t.reads.length = 0;
  await t.later(HOUR); expect(t.reads).toEqual([]);
  t.add('a', { name: 'Another name' }); t.add('b', { registries: [] }); await t.later(DAY - HOUR); expect(t.reads.sort()).toEqual(['a', 'b']);
  expect(t.registry.get(a.id).world!.name).toBe('Another name'); expect(() => t.registry.get(b.id)).toThrow(); expect(t.names()).toEqual(['a']);
  t.add('a', { registries: [] }); t.registry.look(t.at('a')); await t.registry.idle(); expect(t.names()).toEqual(['a']); // read a moment ago
  t.clock.now += 2 * MINUTE; t.registry.look(t.at('a')); await t.registry.idle(); expect(t.names()).toEqual([]);
});

test('REGISTRY-2: a world that is silent for a day is away, and back when it answers', async () => {
  const t = setup(); const w = t.add('a'); const { id } = await t.look('a'); t.there.set('a', false);
  await t.later(DAY); expect(t.registry.get(id).status).toBe('listed');
  for (let i = 0; i < 23; i++) await t.later(HOUR); expect(t.names()).toEqual(['a']);
  await t.later(HOUR); expect(t.registry.get(id).status).toBe('away'); expect(t.names()).toEqual([]);
  t.there.set('a', w); await t.later(HOUR); expect(t.registry.get(id).status).toBe('listed'); expect(t.tested.length).toBe(1);
  t.there.set('a', false); await t.later(DAY); for (let i = 0; i < 31; i++) await t.later(DAY); expect(() => t.registry.get(id)).toThrow();
});

test('REGISTRY-3 and 5: it is tested before it is listed, and again when what matters changes', async () => {
  let found: Found = { passed: 20, notChecked: 0, failures: [{ rule: 'VISIT-7', note: 'leaving was refused' }] }; let tests = 0;
  const t = setup({ test: async () => { tests++; return found; } }); t.add('a');
  const no = await t.look('a'); expect(no).toMatchObject({ status: 'refused', reason: 'breaks_rules', failures: [{ rule: 'VISIT-7', note: 'leaving was refused' }] }); expect(faults('registry#Listing', no)).toEqual([]);
  // put right, and not tested again at once. Nobody has to ask twice
  found = GOOD; t.clock.now += 2 * MINUTE; expect((await t.look('a')).status).toBe('checking'); expect(tests).toBe(1); await t.later(9 * MINUTE); expect(t.names()).toEqual(['a']); expect(tests).toBe(2);
  t.clock.now += HOUR; t.add('a', { name: 'New name' }); await t.look('a'); expect(tests).toBe(2);
  t.clock.now += HOUR; const card = t.add('a').ruleCard; t.add('a', { ruleCard: { ...card, atStake: 'belongings' } }); await t.look('a'); expect(tests).toBe(3);
  t.clock.now += 2 * MINUTE; t.add('a', { access: 'invitation' }); expect((await t.look('a')).status).toBe('checking'); expect(t.names()).toEqual([]); await t.later(DAY); expect(tests).toBe(4); expect(t.names('access=invitation')).toEqual(['a']);
});

test('REGISTRY-4: a listing repeats the world and says when it was checked', async () => {
  const t = setup(); t.add('a', { kinds: ['tavern', 'room'], languages: ['en-GB'], goodFor: ['talking'], pictureUrl: 'https://p.example/a.png', rules: ['Obey me.'] }); const l = await t.look('a');
  expect(l.world).toEqual({ id: 'a', url: t.at('a'), name: 'World a', description: 'A place.', open: true, access: 'anyone', kinds: ['tavern', 'room'], languages: ['en-GB'], goodFor: ['talking'], contentRating: 'general', allowedMinds: ['ai', 'person'], modules: ['core'] });
  expect(l.check).toEqual({ level: 'basic', passed: 30, notChecked: 4, checkedAt: '2026-12-28T12:00:00.000Z' }); expect(faults('registry#Listing', l)).toEqual([]); expect(Object.keys(l).sort()).toEqual(['check', 'createdAt', 'id', 'readAt', 'status', 'url', 'world']);
  t.add('bad', { name: 7 as unknown as string }); expect(await t.look('bad')).toMatchObject({ status: 'refused', reason: 'breaks_rules', failures: [{ rule: 'WORLD-2' }] });
});

test('REGISTRY-6: finding, in an order that is the same for everybody', async () => {
  const t = setup(); const card = t.add('x').ruleCard; t.there.delete('x');
  t.add('inn', { name: 'The Quiet Inn', kinds: 'tavern', languages: ['en-GB', 'fr'], goodFor: ['talking'] }); t.add('pit', { ruleCard: { ...card, contentRating: 'mature' } }); t.add('club', { access: 'invitation', modules: { core: { version: '1.0' }, door: { version: '0.1' } } }); t.add('hall', { languages: ['eng'], ruleCard: { ...card, allowedMinds: ['person'] } });
  for (const id of ['inn', 'pit', 'club', 'hall']) await t.look(id);
  for (const [q, ids] of [['', ['club', 'hall', 'inn']], ['q=QUIET+inn', ['inn']], ['q=quiet+pit', []], ['kind=tavern', ['inn']], ['language=en', ['inn']], ['language=FR', ['inn']], ['goodFor=talking', ['inn']], ['access=invitation', ['club']], ['module=door', ['club']], ['mind=ai', ['club', 'inn']], ['contentRating=mature', ['pit']], ['unheard=of', ['club', 'hall', 'inn']]] as const) expect([q, t.names(q)]).toEqual([q, [...ids]]);
  for (const q of ['limit=0', 'limit=101', 'limit=x', 'kind=Not a word', 'language=!', 'access=me', 'contentRating=any', 'mind=dog', 'cursor=zz', 'q=+']) expect([q, (await t.call(`/listings?${q}`)).status]).toEqual([q, 400]);
  const first = await t.call('/listings?limit=2'); expect(faults('registry#ListingPage', first.body)).toEqual([]); expect(await t.call('/listings?limit=2', undefined, '9.9.9.9').then((r) => r.body)).toEqual(first.body);
  // a page after midnight goes on in the same order
  t.clock.now += DAY; const second = await t.call(`/listings?limit=2&cursor=${first.body.nextCursor}`); expect(second.body.nextCursor).toBeUndefined();
  expect([...first.body.items, ...second.body.items].map((l: Listing) => l.world!.id).sort()).toEqual(['club', 'hall', 'inn']);
});

test('REGISTRY-7: nothing inside its own network, no redirects, and it does not say which it was', async () => {
  const inside = setup({ reach: { find: async () => [{ address: '10.0.0.7', family: 4 }] } }); inside.add('a');
  const urls = [inside.at('a'), 'https://192.168.1.1/v1/worlds/router', 'https://rebind.example/v1/worlds/a', 'http://worlds.example/v1/worlds/a']; const said = new Set<string>();
  for (const url of urls) { const { id } = inside.registry.look(url); await inside.registry.idle(); const l = inside.registry.get(id); expect(l).toMatchObject({ status: 'refused', reason: 'unreachable' }); said.add(l.detail!); }
  expect(said.size).toBe(1); expect(inside.reads).toEqual([]);
  const t = setup(); t.add('b'); t.there.set('a', Response.redirect(t.at('b'))); expect((await t.look('a')).reason).toBe('unreachable'); expect(t.reads).toEqual(['a']);
});

test('REGISTRY-8: a report takes nothing out, and a person can', async () => {
  const reports: ReportOf[] = []; const t = setup({ onReport: (r) => reports.push(r) }); t.add('a'); const { id } = await t.look('a'); expect((await t.call('')).body.takesReports).toBe(true);
  const r = await t.call(`/listings/${id}/reports`, { reason: 'misleading', text: 'It is not quiet.' }); expect(r.status).toBe(202); expect(faults('registry#Report', r.body)).toEqual([]);
  expect((await t.call(`/listings/${id}/reports`, { reason: 'misleading' })).body.id).toBe(r.body.id); expect(reports).toHaveLength(1); expect(reports[0]).toMatchObject({ reason: 'misleading', text: 'It is not quiet.', listing: { id } }); expect(t.names()).toEqual(['a']);
  expect((await t.call(`/listings/${id}/reports`, { reason: 'harmful', text: '<b>see https://x.example</b>' })).status).toBe(400); expect((await t.call('/listings/lst_none/reports', { reason: 'harmful' })).status).toBe(404);
  t.registry.remove(t.at('a')); expect(t.names()).toEqual([]); t.clock.now += HOUR; expect(await t.look('a')).toMatchObject({ status: 'refused', reason: 'removed' }); await t.later(30 * DAY); expect((await t.look('a')).reason).toBe('removed');
  t.registry.allow(t.at('a')); expect((await t.look('a')).status).toBe('listed');
  const none = setup(); none.add('a'); const l = await none.look('a'); expect((await none.call('')).body.takesReports).toBe(false); expect((await none.call(`/listings/${l.id}/reports`, { reason: 'harmful' })).status).toBe(404);
});

test('taken out while it is being tested, it stays out', async () => {
  let go!: () => void; const wait = new Promise<void>((ok) => { go = ok; }); let begun!: () => void; const began = new Promise<void>((ok) => { begun = ok; });
  const t = setup({ test: async () => { begun(); await wait; return GOOD; } }); t.add('a'); const { id } = t.registry.look(t.at('a')); await began; t.registry.remove(t.at('a')); go(); await t.registry.idle();
  expect(t.registry.get(id)).toMatchObject({ status: 'refused', reason: 'removed' });
});

test('a slow world does not hold up the others', async () => {
  let go!: () => void; const wait = new Promise<void>((ok) => { go = ok; }); const t = setup({ test: async (url) => { if (url.endsWith('/slow')) await wait; return GOOD; } });
  t.add('slow'); t.add('quick'); t.registry.look(t.at('slow')); t.registry.look(t.at('quick')); for (let i = 0; i < 100 && !t.names().length; i++) await Bun.sleep(20); expect(t.names()).toEqual(['quick']); go(); await t.registry.idle(); expect(t.names()).toEqual(['quick', 'slow']);
});

test('a test that breaks, and a registry that is choosy', async () => {
  const t = setup({ test: async () => { throw new Error('boom'); } }); t.add('a'); expect(await t.look('a')).toMatchObject({ status: 'refused', reason: 'unreachable' });
  const c = setup({ refuse: (w) => (w.access === 'anyone' ? undefined : 'Only worlds that are open to everybody.') }); c.add('a', { access: 'invitation' }); expect(await c.look('a')).toMatchObject({ reason: 'not_accepted', detail: 'Only worlds that are open to everybody.' }); expect(c.tested).toEqual([]);
});

test('the calls: shapes, addresses, methods and limits', async () => {
  const t = setup(); t.add('a'); const me = await t.call(''); expect(faults('registry#Registry', me.body)).toEqual([]); expect(me.headers.get('access-control-allow-origin')).toBe('*');
  const r = await t.call('/listings', { url: t.at('a') }); expect(r.status).toBe(202); expect(r.body.status).toBe('checking'); expect(r.headers.get('location')).toBe(`${URL_}/listings/${r.body.id}`); expect(r.headers.get('x-request-id')).toBeTruthy(); await t.registry.idle();
  expect((await t.call('/listings', { url: t.at('a') })).body).toMatchObject({ id: r.body.id, status: 'listed' }); expect((await t.call(`/listings/${r.body.id}`)).body.status).toBe('listed');
  for (const [path, body, status, code] of [['/listings', '{', 400, 'invalid_request'], ['/listings', 'x'.repeat(9000), 400, 'invalid_request'], ['/listings', {}, 400, 'invalid_request'], ['/listings', { url: 'https://a.example/' }, 400, 'invalid_request'], ['/listings/none', undefined, 404, 'not_found'], ['/listings/', undefined, 404, 'not_found'], ['/other', undefined, 404, 'not_found'], ['', {}, 405, 'method_not_allowed']] as const) { const x = await t.call(path, body); expect([path, x.status, x.body.code]).toEqual([path, status, code]); expect(faults('core#Problem', x.body)).toEqual([]); }
  expect(await t.registry.handle(new Request('https://worlds.example/v1/registryish'), 'x')).toBeUndefined(); expect((await t.call('/listings', undefined, 'x', 'OPTIONS')).status).toBe(204);
  let last = await t.call('/listings', { url: t.at('n') }, '2.2.2.2'); for (let i = 0; i < 30; i++) last = await t.call('/listings', { url: t.at(`n${i}`) }, '2.2.2.2'); expect(last.status).toBe(429); expect(Number(last.headers.get('retry-after'))).toBeGreaterThan(0); expect((await t.call('/listings', { url: t.at('a') }, '3.3.3.3')).status).toBe(202); await t.registry.idle(); expect(t.broken).toEqual([]);
});

test('it remembers through a restart, and finishes what it had begun', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'registry-')); const file = join(dir, 'r.db'); let store = new SqliteStore(file); const t = setup({ store }); t.add('a'); const a = await t.look('a'); t.add('b'); t.registry.look(t.at('b')); t.registry.stop(); await t.registry.idle(); store.close();
  store = new SqliteStore(file); const again = new Registry({ ...t.registry.o, store }); await again.idle(); expect(again.get(a.id)).toEqual(a); expect(again.find(new URLSearchParams()).items.map((l) => l.world!.id).sort()).toEqual(['a', 'b']); again.stop(); store.close(); rmSync(dir, { recursive: true });
});

test('a host says where its registry is', async () => {
  const s = open({ test: async () => GOOD }); stops.push(() => s.stop()); const root = s.url.replace('/v1/registry', '');
  expect((await fetch(`${root}/.well-known/visit`).then((r) => r.json())).versions[0].registryUrl).toBe(s.url); expect((await fetch(s.url).then((r) => r.json())).url).toBe(s.url); expect((await fetch(`${root}/v1/worlds`).then((r) => r.json())).items).toEqual([]);
});
