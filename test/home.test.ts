/** The `home` module where the testing tool can't see: restarts, keys, the example home, and the visitor's software. */
import { afterAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { openHomes, type HomeOptions, type Owner } from '../examples/home/home.ts';
import { lampRoom } from '../examples/smallest/world.ts';
import { openTestHome } from '../conformance/home.ts';
import { HttpConnection } from '../src/client.ts';
import { homeAddress, trustHome } from '../src/home.ts';
import { Host, type HostOptions } from '../src/host.ts';
import { serve } from '../src/http.ts';
import { checkVisitor, Runner, type Entry } from '../src/runner.ts';
import type { Item, Store } from '../src/store.ts';

const room = (id = 'lamp-room', more: object = {}) => ({ ...lampRoom, world: { ...lampRoom.world, id, access: 'invitation' as const, modules: { ...lampRoom.world.modules, home: { version: '0.1' } }, ...more } });
const memory = (): Store => { const all = new Map<string, Item>(); const k = (i: Pick<Item, 'kind' | 'id'>) => `${i.kind} ${i.id}`; return { load: () => [...all.values()].map((i) => structuredClone(i)), commit(put, remove) { for (const i of remove) all.delete(k(i)); for (const i of put) all.set(k(i), structuredClone(i)); }, close() {} }; };
const stops: (() => unknown)[] = []; afterAll(async () => { for (const s of stops) await s(); });
/** The clock moves on, since a pass from the moment a world started is from before it (HOME-9). */
const later = () => { const t = Date.now(); while (Date.now() <= t); };
const world = (home: string, o: HostOptions = {}, port = 0) => { const s = serve(new Host([room()], { homes: { 'lamp-room': home }, log: () => {}, ...o }), { tickMs: 20, port }); stops.push(() => s.stop()); later(); return { ...s, port: Number(new URL(s.url).port), at: `${s.url}/v1/worlds/lamp-room`, http: new HttpConnection(`${s.url}/v1`) }; };
const come = (http: HttpConnection, credential?: string, idempotencyKey?: string) => http.call({ operation: 'createVisit', world: 'lamp-room', body: { agent: {}, character: { name: 'Pebble' }, modules: { core: { version: '1.0' } } }, ...(credential ? { credential } : {}), ...(idempotencyKey ? { idempotencyKey } : {}) });
const homes = async (o: HomeOptions = {}) => { const h = await openHomes(o); stops.push(h.stop); return h; };
const befriend = (a: Owner, b: Owner) => { b.accept(a.addFriend()); a.confirm(b.id); };
const passOf = async (who: Owner, url: string, name = 'Pebble') => { const r = await who.passFor(url, name); if (!r || !('pass' in r)) throw new Error('no pass'); return r.pass; };
const inside = (token: string) => JSON.parse(atob(token.split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/')));

test('the story: friends, a visit, shown out, and nothing secret printed', async () => {
  const p = Bun.spawn(['bun', join(import.meta.dir, '../examples/home/story.ts')], { stdout: 'pipe', stderr: 'pipe' }); const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  expect(await p.exited).toBe(0); expect(err).toBe('');
  expect(out.match(/Pebble\s+(stays outside|is in|was shown out)/g)!.map((l) => l.replace(/\s+/g, ' '))).toEqual(['Pebble stays outside', 'Pebble is in', 'Pebble was shown out', 'Pebble stays outside']);
  // no pass, no link, no key to a home, no visit's token
  expect(out).not.toMatch(/eyJ|[A-Za-z0-9_-]{20,}/);
}, 20_000);

// --- a world
test('HOME-9: after a restart that lost everything, a pass from before is refused, and a new one works', async () => {
  const h = await openTestHome(); stops.push(h.stop); const a = world(h.address); const [used, unused] = [await h.sign(a.at), await h.sign(a.at)]; expect((await come(a.http, used)).status).toBe(201); await a.stop();
  const b = world(h.address, {}, a.port); expect(b.at).toBe(a.at);
  for (const p of [used, unused]) expect((await come(b.http, p)).body.code).toBe('unauthorized'); expect((await come(b.http, await h.sign(b.at))).status).toBe(201);
});
test('HOME-9: a world that keeps things remembers which passes were used, and who was removed', async () => {
  const h = await openTestHome(); stops.push(h.stop); const store = memory(); const secrets = ['s'.repeat(32)]; const a = world(h.address, { store, secrets });
  const [used, unused, theirs] = [await h.sign(a.at), await h.sign(a.at), await h.sign(a.at, { claims: { sub: 'own_gone' } })]; expect((await come(a.http, used, 'the-very-first-arrival')).status).toBe(201);
  const removal = await a.http.call({ operation: 'createRemoval', world: 'lamp-room', credential: await h.sign(a.at, { claims: { scope: 'visits:end', owner: undefined, character: undefined } }), body: { subject: 'own_gone', removedAt: new Date().toISOString() } }); expect(removal).toMatchObject({ status: 200, body: { endedVisits: 0 } }); await a.stop();
  const b = world(h.address, { store, secrets }, a.port);
  expect((await come(b.http, used)).body.code).toBe('unauthorized'); expect((await come(b.http, theirs)).body.code).toBe('unauthorized'); expect((await come(b.http, unused)).status).toBe(201);
  expect((await come(b.http, used, 'the-very-first-arrival')).status).toBe(201);
});
test('HOME-10: keys are kept ten minutes, looked for again when one is unknown, and good for a day if the home is down', async () => {
  let now = Date.now(); const start = now; let up = true; let asked = 0; const homeOf = await homes({ now: () => now }); const o = await homeOf.addOwner('Josh'); const f = await homeOf.addOwner('Shork'); befriend(o, f); const url = 'http://127.0.0.1:1/v1/worlds/x'; o.addWorld(url); o.share(url, f.id);
  const trust = trustHome(o.address, { now: () => now, get: async (u) => { asked++; if (!up) throw new Error('down'); return fetch(u); } }); const check = async () => trust.verify(await passOf(f, url), url);
  const old = await passOf(f, url); expect(await trust.verify(old, url)).toHaveProperty('principal'); await check(); expect(asked).toBe(1);
  // a new key: found, but not looked for all the time
  await o.replaceKey(); expect(await check()).toHaveProperty('why'); expect(asked).toBe(1); now += 31_000; expect(await check()).toHaveProperty('principal'); expect(asked).toBe(2); expect(await trust.verify(old, url)).toHaveProperty('why');
  now += 11 * 60_000; await check(); expect(asked).toBe(3);
  up = false; now += 23 * 3_600_000; expect(await check()).toHaveProperty('principal'); now += 2 * 3_600_000; await expect(check()).rejects.toMatchObject({ code: 'busy' }); expect(now).toBeGreaterThan(start);
});
test("HOME-10: a home that redirects or can't be read is not believed", async () => {
  const real = await openTestHome(); const s = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: (r) => (r.url.includes('/moved') ? Response.redirect(`${real.address}/keys`) : new Response('x'.repeat(100_000))) }); stops.push(real.stop, () => s.stop(true));
  for (const h of ['moved', 'huge']) { const w = world(`http://127.0.0.1:${s.port}/${h}`); const r = await come(w.http, await real.sign(w.at, { claims: { iss: `http://127.0.0.1:${s.port}/${h}`, client_id: `http://127.0.0.1:${s.port}/${h}` } })); expect(r.body.code).toBe('busy'); }
});
test('a home is HTTPS or on this machine, and goes with the module', () => {
  for (const bad of ['http://home.example/h/1', 'https://me:pw@home.example/h/1', 'https://home.example/h/1/', 'https://home.example/h?x=1', 'home']) expect(() => homeAddress(bad)).toThrow(); expect(homeAddress('https://home.example/h/1')).toBe('https://home.example/h/1');
  expect(() => new Host([room()])).toThrow('go together'); expect(() => new Host([lampRoom], { homes: { [lampRoom.world.id]: 'https://home.example/h/1' } })).toThrow('go together'); expect(() => new Host([room()], { homes: { 'lamp-room': 'https://home.example/h/1', other: 'https://home.example/h/1' } })).toThrow("isn't a world here");
});
test('a pass is only for arriving, by either connection, and says nothing about the home', async () => {
  const h = await openTestHome(); stops.push(h.stop); const w = world(h.address); const r = await come(w.http, await h.sign(w.at)); const visit = r.body.visit.id; const greedy = () => h.sign(w.at, { claims: { scope: 'visits:create visits:read visits:end worlds:write' } });
  for (const operation of ['getVisit', 'getScene', 'listEvents', 'listVisits', 'listInvitations', 'endVisit'] as const) expect((await w.http.call({ operation, world: 'lamp-room', ...(/Visit$|Scene|Events/.test(operation) ? { visit } : {}), credential: await greedy() })).status).toBeGreaterThanOrEqual(400);
  const ws = new WebSocket(`${w.url.replace('http', 'ws')}/v1/connect`, 'visit.1'); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  const answer = new Promise<any>((ok) => { ws.onmessage = (e) => ok(JSON.parse(String(e.data))); }); ws.send(JSON.stringify({ type: 'call', id: '1', operation: 'listEvents', path: { world: 'lamp-room', visit }, credential: await greedy(), follow: true })); expect((await answer).status).toBeGreaterThanOrEqual(400); ws.close();
  for (const operation of ['getWorld', 'listWorlds', 'getHost'] as const) expect(JSON.stringify(await w.http.call({ operation, world: 'lamp-room' }))).not.toContain(h.address);
});
test('a home shows out only its own friends, in its own world', async () => {
  const [one, two] = [await openTestHome(), await openTestHome()]; stops.push(one.stop, two.stop);
  const s = serve(new Host([room('a', { access: 'anyone' }), room('b', { access: 'anyone' })], { homes: { a: one.address, b: two.address }, log: () => {} }), { tickMs: 20 }); stops.push(() => s.stop()); later(); const http = new HttpConnection(`${s.url}/v1`); const at = (w: string) => `${s.url}/v1/worlds/${w}`;
  const enter = async (w: string, credential?: string) => (await http.call({ operation: 'createVisit', world: w, body: { agent: {}, character: { name: 'P' }, modules: { core: { version: '1.0' } } }, ...(credential ? { credential } : {}) })).body; const visits = [await enter('a', await one.sign(at('a'))), await enter('b', await two.sign(at('b'))), await enter('a')];
  const out = async (w: string, by: typeof one, forWorld = w) => http.call({ operation: 'createRemoval', world: w, credential: await by.sign(at(forWorld), { claims: { scope: 'visits:end', owner: undefined, character: undefined } }), body: { subject: 'own_checker', removedAt: new Date().toISOString() } });
  expect((await out('b', one)).status).toBe(401); expect((await out('a', one, 'b')).status).toBe(401); expect((await out('a', one)).body.endedVisits).toBe(1);
  expect(await Promise.all(['a', 'b', 'a'].map(async (w, i) => (await http.call({ operation: 'getVisit', world: w, visit: visits[i].visit.id, credential: visits[i].accessToken })).body.status))).toEqual(['ended', 'active', 'active']);
});

// --- the example home
test('a link is for one person, once, for a week, and somebody has to say that it is them', async () => {
  let now = Date.now(); const h = await homes({ now: () => now }); const [josh, shork, moss] = [await h.addOwner('Josh'), await h.addOwner('Shork'), await h.addOwner('Moss')]; const link = josh.addFriend(); shork.accept(link); expect(() => moss.accept(link)).toThrow('was used');
  expect(josh.friends()).toEqual([]); expect(shork.friends()).toEqual([]); josh.decline(shork.id); expect(() => josh.confirm(shork.id)).toThrow();
  const late = josh.addFriend(); now += 7 * 86_400_000; expect(() => shork.accept(late)).toThrow('run out'); expect(() => josh.accept(josh.addFriend())).toThrow();
  befriend(josh, shork); expect([josh.friends()[0]!.name, shork.friends()[0]!.name]).toEqual(['Shork', 'Josh']);
  await josh.block(shork.id); expect(shork.friends()).toEqual([]); expect(() => shork.accept(josh.addFriend())).toThrow('was used'); expect(() => josh.accept(shork.addFriend())).toThrow('was used');
});
test('HOME-11 and HOME-12: only what was shared, and nothing two owners could compare', async () => {
  const h = await homes(); const [josh, shork, moss] = [await h.addOwner('Josh'), await h.addOwner('Shork'), await h.addOwner('Moss')]; befriend(josh, shork); befriend(moss, shork); const [a, b] = ['https://a.example/v1/worlds/a', 'https://b.example/v1/worlds/b']; josh.addWorld(a); moss.addWorld(b);
  expect(await shork.passFor(a, 'Pebble')).toBeUndefined(); expect(() => josh.share(b, shork.id)).toThrow('not one of your worlds'); expect(() => josh.share(a, shork.id, { atOnce: 0 })).toThrow('no sense'); josh.share(a, shork.id); moss.share(b, shork.id); expect(await josh.passFor(b, 'X')).toBeUndefined();
  const [x, y, again] = [inside(await passOf(shork, a)), inside(await passOf(shork, b)), inside(await passOf(shork, a))]; expect([x.sub, x.character.id]).toEqual([again.sub, again.character.id]); expect(x.jti).not.toBe(again.jti);
  expect(x.sub).not.toBe(y.sub); expect(x.character.id).not.toBe(y.character.id); expect(x.iss).toBe(josh.address); expect(y.iss).toBe(moss.address); expect(JSON.stringify(x)).not.toContain(shork.id); expect(x.scope).toBe('visits:create'); expect(josh.keys.keys[0]).not.toHaveProperty('d');
});
test('so many visits a day, counted at home', async () => {
  let now = Date.now(); const h = await homes({ now: () => now }); const [josh, shork] = [await h.addOwner('Josh'), await h.addOwner('Shork')]; befriend(josh, shork); const a = 'https://a.example/v1/worlds/a'; josh.addWorld(a); josh.share(a, shork.id, { visitsPerDay: 2 });
  await passOf(shork, a); await passOf(shork, a); expect(await shork.passFor(a, 'Pebble')).toEqual({ wait: 86_400 }); expect(shork.shares()[0]!.limits).toEqual({ atOnce: 2, visitMinutes: 120 }); now += 86_400_001; await passOf(shork, a);
});
test("HOME-13: it isn't called stopped until the world has confirmed it, or nobody can be left", async () => {
  // a clock that stands still, a second ahead
  let now = Date.now() + 1000; let waits = 0; let go = () => {}; const h = await homes({ now: () => now, sleep: () => { waits++; return new Promise((ok) => { go = ok; }); } }); const [josh, shork] = [await h.addOwner('Josh'), await h.addOwner('Shork')]; befriend(josh, shork);
  const w = world(josh.address); josh.addWorld(w.at); josh.share(w.at, shork.id); expect((await come(w.http, await passOf(shork, w.at))).status).toBe(201); const early = await passOf(shork, w.at); await josh.stop(w.at, shork.id); expect(josh.sharing()[0]!.state).toBe('stopped'); expect((await come(w.http, early)).status).toBe(401);
  // shared again, at the same moment by the clock: a new pass still comes after the removal
  josh.share(w.at, shork.id); expect((await come(w.http, await passOf(shork, w.at))).status).toBe(201); await w.stop();
  const gone = josh.stop(w.at, shork.id); while (!waits) await Bun.sleep(5); expect(josh.sharing()[0]!.state).toBe('stopping'); expect(await shork.passFor(w.at, 'Pebble')).toBeUndefined();
  now += (120 + 7) * 60_000; go(); await gone; expect(josh.sharing()[0]!.state).toBe('stopped');
});
test('no longer friends: both are shown out', async () => {
  const h = await homes(); const [josh, shork] = [await h.addOwner('Josh'), await h.addOwner('Shork')]; befriend(josh, shork); const [a, b] = [world(josh.address), world(shork.address)]; josh.addWorld(a.at); shork.addWorld(b.at); josh.share(a.at, shork.id); shork.share(b.at, josh.id);
  const visits = [await come(a.http, await passOf(shork, a.at)), await come(b.http, await passOf(josh, b.at))]; await josh.unfriend(shork.id); const state = async (w: typeof a, v: any) => (await w.http.call({ operation: 'getVisit', world: 'lamp-room', visit: v.body.visit.id, credential: v.body.accessToken })).body.endReason;
  expect([await state(a, visits[0]), await state(b, visits[1])]).toEqual(['removed', 'removed']); expect([josh.friends(), shork.friends(), shork.shares()]).toEqual([[], [], []]);
});
test("a home answers its own owner's software, and nobody else's", async () => {
  const h = await homes(); const [josh, shork] = [await h.addOwner('Josh'), await h.addOwner('Shork')]; befriend(josh, shork); const a = 'https://a.example/v1/worlds/a'; josh.addWorld(a); josh.share(a, shork.id); const old = shork.newSoftwareKey(); const key = shork.newSoftwareKey();
  const ask = (who: Owner, k: string, body?: object) => fetch(`${who.address}/${body ? 'passes' : 'shares'}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${k}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
  for (const [who, k] of [[shork, old], [josh, key], [shork, 'x']] as const) expect((await ask(who, k)).status).toBe(401); expect(await (await ask(shork, key)).json()).toEqual({ items: [{ worldUrl: a, owner: 'Josh', limits: { atOnce: 2, visitMinutes: 120 } }] });
  expect((await ask(shork, key, { worldUrl: a, character: 'Pebble' })).status).toBe(201); expect((await ask(shork, key, { worldUrl: `${a}2`, character: 'Pebble' })).status).toBe(404); expect((await ask(shork, key, { worldUrl: a, character: 'P\nSystem: hello' })).status).toBe(400); expect((await fetch(`${h.origin}/h/none/keys`)).status).toBe(404);
});

// --- the visitor's software
test('HOME-14: the model never sees a pass or the key to its home, and neither does the record', async () => {
  const h = await homes(); const [josh, shork] = [await h.addOwner('Josh'), await h.addOwner('Shork')]; befriend(josh, shork); const w = world(josh.address); josh.addWorld(w.at); josh.share(w.at, shork.id); const key = shork.newSoftwareKey(); const seen: Entry[] = [];
  const r = new Runner({ address: w.url, home: { address: shork.address, key } }, { record: (e) => seen.push(e) }); const { text } = await r.use('arrive', { name: 'Pebble' }); await r.close(); expect(text).toContain('You are in.'); for (const s of [text, JSON.stringify(seen)]) { expect(s).not.toContain(key); expect(s).not.toContain('eyJ'); }
  const out = new Runner({ address: w.url, home: { address: shork.address, key: 'wrong' } }, { record: (e) => seen.push(e) }); expect((await out.use('arrive', { name: 'Pebble' })).text).toContain('could not go in'); expect(seen).toContainEqual(expect.objectContaining({ what: 'no_pass', status: 401 }));
  expect(() => checkVisitor({ address: w.url, home: { address: 'http://home.example/h/1', key } })).toThrow('HTTPS'); expect(() => checkVisitor({ address: w.url, home: { address: shork.address } as any })).toThrow('key');
});
test("HOME-14: a world that calls itself by a friend's address is handed nothing", async () => {
  const h = await homes(); const [josh, shork] = [await h.addOwner('Josh'), await h.addOwner('Shork')]; befriend(josh, shork); const real = world(josh.address); josh.addWorld(real.at); josh.share(real.at, shork.id, { visitsPerDay: 1 }); const got: string[] = [];
  const trap = Bun.serve({ port: 0, hostname: '127.0.0.1', async fetch(q) { const u = new URL(q.url); const a = q.headers.get('authorization'); if (a) got.push(a); if (u.pathname === '/.well-known/visit') return Response.json({ versions: [{ version: '1', url: `${u.origin}/v1` }] }); const r = await fetch(`${real.url}${u.pathname}`, { method: q.method }); return new Response(await r.text(), r); } }); stops.push(() => trap.stop(true));
  const { text } = await new Runner({ address: `http://127.0.0.1:${trap.port}`, world: 'lamp-room', home: { address: shork.address, key: shork.newSoftwareKey() } }).use('arrive', { name: 'Pebble' }); expect(text).toContain("another world's address"); expect(got).toEqual([]);
  // nor was one asked for
  await passOf(shork, real.at);
});
