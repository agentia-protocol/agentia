/** Going on from one world to another: what the owner allows, one allowance for all of it, and worlds that would lead a visitor astray (modules/places.md). */
import { afterAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { lampRoom } from '../examples/smallest/world.ts';
import { ferryLanding } from '../examples/text-world/game.ts';
import { HttpConnection } from 'visit/client';
import { code, question, signIn } from 'visit/door';
import { Host, type HostOptions } from 'visit/host';
import { serve } from 'visit/http';
import { checkVisitor, Runner, type Entry, type Limits, type RunnerOptions, type Visitor } from 'visit/runner';
import { newSeal } from 'visit/seal';

const stops: (() => unknown)[] = []; afterAll(async () => { for (const s of stops.reverse()) await s(); });
interface Heard { path: string; authorization: string | null; dpop: string | null; body: string }
/** A front that writes down what it was sent. It has the address that the world gives as its own. */
type Made = ReturnType<typeof ferryLanding>;
const open = (made: Made | ((root: string) => Made), o: HostOptions = {}) => {
  const heard: Heard[] = []; let at = ''; const front = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: async (r) => { const u = new URL(r.url); const h = new Headers(r.headers); h.delete('accept-encoding'); const body = await r.text(); heard.push({ path: `${r.method} ${u.pathname}`, authorization: h.get('authorization'), dpop: h.get('dpop'), body }); return fetch(`${at}${u.pathname}${u.search}`, { method: r.method, headers: h, ...(body ? { body } : {}) }); } });
  const url = `http://127.0.0.1:${front.port}`; const game = typeof made === 'function' ? made(url) : made; const host = new Host([game], { log: () => {}, ...o }); const s = serve(host, { tickMs: 20, publicUrl: url }); at = `http://127.0.0.1:${s.port}`; stops.push(() => s.stop(), () => front.stop(true)); return { host, heard, root: url, url: `${url}/v1/worlds/${game.world.id}` };
};
const room = (more: Partial<typeof lampRoom.world> = {}, o: HostOptions = {}) => open({ ...lampRoom, world: { ...lampRoom.world, ...more } }, o);
const landing = (urls: string[], more: object = {}, o: HostOptions = {}) => open(ferryLanding({ pace: 0.05, ways: urls.map((url, i) => ({ name: `boat ${i + 1}`, about: 'A boat.', url })), world: more }), o);
/** Two landings, and a boat each way. The first is as it is said. */
const ring = (more: object = {}, o: HostOptions = {}) => { let second!: ReturnType<typeof open>; const first = open((root) => { second = landing([`${root}/v1/worlds/landing`]); return ferryLanding({ pace: 0.05, ways: [{ name: 'boat 1', about: 'A boat.', url: second.url }], world: more }); }, o); return { first, second }; };
const go = async (root: string, limits: Partial<Limits> = {}, o: RunnerOptions = {}, v: Partial<Visitor> = {}) => {
  const record: Entry[] = []; const r = new Runner({ address: root, ...v, limits: { wander: 'knock', ...limits } }, { reach: { allowLocal: true }, sleep: async () => {}, record: (e) => record.push(e), ...o }); stops.push(() => r.close());
  const { text } = await r.use('arrive', { name: 'Pebble' }); const visit = visitOf(text); return { r, record, text, visit, peek: (door: string, from = visit) => r.use('peek', { visit: from, door }), on: (door: string, more: object = {}, from = visit) => r.use('arrive', { name: 'Pebble', visit: from, door, ...more }) };
};
const visitOf = (text: string) => /Your visit is (visit_[a-z0-9]{12})/.exec(text)?.[1] ?? '';

test('the story: three boats, one trip', async () => {
  const p = Bun.spawn(['bun', join(import.meta.dir, '../examples/wander/story.ts')], { stdout: 'pipe', stderr: 'pipe' }); const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]); expect(await p.exited).toBe(0); expect(err).toBe('');
  expect(out.match(/You are in\.|You are at the door|leads nowhere/g)).toEqual(['You are in.', 'You are in.', 'You are at the door', 'You are in.', 'leads nowhere']);
}, 20_000);
test('it goes on, is in both at once, and comes out where it stood', async () => {
  const lamp = room(); const w = landing([lamp.url]); const t = await go(w.root); expect(t.text).toContain(`It leads to a world at "${new URL(lamp.url).host}"`);
  const seen = await t.peek('Boat 1'); expect(seen.text).toContain('It leads to "The Lamp Room", of "You". "One room with one lamp."'); expect(seen.text).toContain(`Its address, for your owner: "${lamp.url}"`); expect(seen.text).toContain('To go in, `arrive`'); expect(lamp.heard.map((h) => h.path)).toEqual(['GET /v1/worlds/lamp-room']); expect(t.r.visiting).toBe(1);
  const inside = await t.on('boat 1'); const there = visitOf(inside.text); expect(there).not.toBe(t.visit); expect(inside.text).toContain(`You are still in "The Ferry Landing" too. Your visit there is ${t.visit}.`); expect(t.r.visiting).toBe(2);
  expect((await t.r.use('act', { visit: there, item: 1 })).text).toContain('Click.'); const left = await t.r.use('leave', { visit: there }); expect(left.text).toContain(`You are still in "The Ferry Landing". Your visit there is ${t.visit}.`); expect((await t.r.use('look', { visit: t.visit })).text).toContain("You're at the landing");
  expect(t.record.find((e) => e.what === 'went_on')).toMatchObject({ through: 'boat 1', url: lamp.url, visit: t.visit });
});
test('PLACES-5: how far it goes is what the owner said, and nothing is no', async () => {
  const lamp = room(); const shut = room({ access: 'invitation', modules: { ...lampRoom.world.modules, door: { version: '0.1' } } }, { doors: { 'lamp-room': [{ id: 'q', locks: [question({ question: 'Which bird?', answers: ['heron'] })] }] } }); const w = landing([lamp.url, shut.url]); const quiet = () => { lamp.heard.length = shut.heard.length = 0; };
  const no = await go(w.root, { wander: 'no' }); expect(no.text).toContain('"boat 1"'); expect(no.text).not.toMatch(/leads to|peek/); for (const a of [await no.peek('boat 1'), await no.on('boat 1')]) expect(a).toEqual({ text: "Your owner hasn't said that you may go on from one world to another.", isError: true }); expect([...lamp.heard, ...shut.heard]).toEqual([]);
  expect(JSON.parse(w.heard.find((h) => h.path.endsWith('/visits'))!.body).modules).not.toHaveProperty('places'); expect(checkVisitor({ address: w.root }).limits?.wander).toBeUndefined(); expect(new Runner({ address: w.root }).limits.wander).toBe('no');
  const look = await go(w.root, { wander: 'look' }); expect(look.text).not.toContain('`arrive` with it'); expect((await look.peek('boat 1')).text).toContain("You can't go in. Your owner hasn't said that you may go into worlds that are open to anyone. You can tell them about it."); quiet(); expect((await look.on('boat 1')).isError).toBe(true); expect(lamp.heard).toEqual([]);
  const free = await go(w.root, { wander: 'open' }); expect((await free.on('boat 1')).text).toContain('You are in.'); expect((await free.peek('boat 2')).text).toMatch(/It is locked\. Ways in: "A question to answer".*\nYou can't go in\. Your owner hasn't said that you may knock/s); quiet(); expect((await free.on('boat 2')).text).toContain('It is locked.'); expect(shut.heard.map((h) => h.path)).toEqual(['GET /v1/worlds/lamp-room']);
  const knock = await go(w.root); expect((await knock.on('boat 2')).text).toContain('Which bird?'); expect((await knock.on('boat 2', { answer: 'heron' })).text).toContain('You are in.');
});
test("PLACES-5: the owner's other limits hold there too, before it goes in", async () => {
  const wild = room({ ruleCard: { ...lampRoom.world.ruleCard, contentRating: 'mature' } }); const w = landing([wild.url]); const t = await go(w.root); expect((await t.peek('boat 1')).text).toContain("You can't go in. Your owner hasn't said that you may go where the content is for adults."); expect((await t.on('boat 1')).isError).toBe(true); expect(wild.heard.some((h) => h.path.startsWith('POST'))).toBe(false);
});
test('PLACES-5: one allowance for all of it', async () => {
  const far = landing([]); const w = landing([far.url]); const lines = await go(w.root, { lines: 3 }); await lines.r.use('say', { visit: lines.visit, text: 'Hello' }); const { text } = await lines.on('boat 1'); expect(text).toContain('You have 2 lines.'); const there = visitOf(text);
  for (const visit of [there, lines.visit]) expect((await lines.r.use('say', { visit, text: 'Hello' })).isError).toBeFalsy(); for (const visit of [there, lines.visit]) expect((await lines.r.use('say', { visit, text: 'Hello' })).text).toContain('You have said all 3 lines');
  const acts = await go(w.root, { actions: 3 }); const b = visitOf((await acts.on('boat 1')).text); await acts.r.use('interact', { visit: acts.visit, verb: 'look' }); await acts.r.use('interact', { visit: b, verb: 'look' }); for (const visit of [b, acts.visit]) expect((await acts.r.use('look', { visit })).text).toContain('you have done all 3 things your owner allows'); expect(acts.r.visiting).toBe(0);
  const time = await go(w.root, { minutes: 0.005 }); expect((await time.on('boat 1')).text).toContain('You are in.'); await Bun.sleep(500); expect(time.r.visiting).toBe(0);
  // it is one visit of the day's, and none is left for another
  const day = await go(w.root, { visits: 1 }); expect((await day.on('boat 1')).text).toContain('You are in.'); expect((await day.r.use('arrive', { name: 'Pebble' })).text).toContain('allows 1 visit a day');
});
test('PLACES-5: a ring that never ends, ends', async () => {
  const { first } = ring(); const t = await go(first.root, { doors: 4 }); let from = t.visit; let went = 0; let last = '';
  for (let i = 0; i < 10; i++) { last = (await t.on('boat 1', {}, from)).text; if (!visitOf(last)) break; from = visitOf(last); went++; }
  expect(went).toBe(4); expect(last).toBe('Your owner allows you 4 ways on to other worlds in a visit, and you have used them.');
});
test('PLACES-4: nothing inside the owner’s network is asked, and it is not told why', async () => {
  const hits: string[] = []; const inside = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: (r) => { hits.push(r.url); return Response.redirect('http://127.0.0.1/secret'); } }); stops.push(() => inside.stop(true)); const p = inside.port;
  const urls = [`http://127.0.0.1:${p}/v1/worlds/x`, `https://localhost:${p}/v1/worlds/x`, `https://[::ffff:127.0.0.1]:${p}/v1/worlds/x`, 'https://10.0.0.1/v1/worlds/x', 'https://169.254.169.254/v1/worlds/x', `https://inward.example:${p}/v1/worlds/x`, `https://half.example:${p}/v1/worlds/x`, 'http://plain.example/v1/worlds/x', 'https://me:secret@world.example/v1/worlds/x', 'https://nobody.example/v1/worlds/x'];
  const names: Record<string, string[]> = { 'inward.example': ['127.0.0.1'], 'half.example': ['93.184.215.14', '127.0.0.1'], 'plain.example': ['93.184.215.14'] }; const find = async (h: string) => { if (!names[h]) throw new Error('nothing there'); return names[h].map((address) => ({ address, family: 4 })); };
  const w = landing(urls); const t = await go(w.root, { actionsPerMinute: 100, doors: 100 }, { reach: { find } });
  const said = new Set<string>(); for (let i = 1; i <= urls.length; i++) for (const a of [await t.peek(`boat ${i}`), await t.on(`boat ${i}`)]) { expect(a.isError).toBe(true); said.add(a.text); }
  expect([...said]).toEqual(['That leads nowhere you can go.']); expect(hits).toEqual([]); expect(new Set(t.record.filter((e) => e.what === 'stayed_out').map((e) => e.why))).toEqual(new Set(['private', 'insecure', 'silent']));
  // and a redirect isn't followed, where this machine is allowed
  const here = await go(landing([urls[0]!]).root); expect((await here.peek('boat 1')).text).toBe('That leads nowhere you can go.'); expect(hits.length).toBeGreaterThan(0); expect(hits.every((h) => !h.includes('secret'))).toBe(true);
});
test('PLACES-3: nothing from one world goes to the next', async () => {
  const KEY = 'inv_for_testing_only_0123456789'; const lamp = room({ modules: { ...lampRoom.world.modules, seal: { version: '0.1' } } }); const shut = room({ access: 'invitation', modules: { ...lampRoom.world.modules, door: { version: '0.1' } } }, { doors: { 'lamp-room': [{ id: 'c', locks: [code({ code: 'seaweed' })] }] } });
  const w = landing([lamp.url, shut.url], { access: 'invitation' }, { invitations: { [KEY]: 'Shork' } }); const t = await go(w.root, {}, { seal: newSeal() }, { invitation: KEY, door: { answers: { code: 'from my settings' } } });
  expect((await t.on('boat 1')).text).toContain('You are in.'); expect((await t.on('boat 2')).text).toContain('You are at the door'); const token = w.heard.find((h) => h.path.endsWith('/scene'))?.authorization ?? w.heard.find((h) => h.path.endsWith('/actions'))?.authorization;
  const sent = JSON.stringify([lamp.heard, shut.heard]); expect(sent).not.toContain(KEY); expect(sent).not.toContain('from my settings'); if (token) expect(sent).not.toContain(token); expect(lamp.heard.find((h) => h.path.endsWith('/visits'))).toMatchObject({ authorization: null }); expect(JSON.stringify(t.record)).not.toContain(KEY);
  // a way back to the one its owner named is that one, with what its owner gave for it, and nothing for the one between
  const r = ring({ access: 'invitation' }, { invitations: { [KEY]: 'Shork' } }); const b = await go(r.first.root, {}, {}, { invitation: KEY }); const far = visitOf((await b.on('boat 1')).text); expect((await b.on('boat 1', {}, far)).text).toContain('You are in.'); expect(JSON.stringify(r.second.heard)).not.toContain(KEY);
});
test('a door found on the way never gets to send its owner to a page', async () => {
  const shut = room({ access: 'invitation', modules: { ...lampRoom.world.modules, door: { version: '0.1' } } }, { doors: { 'lamp-room': [{ id: 's', locks: [signIn({ issuer: 'https://accounts.example', clientId: 'x', clientSecret: 'y', allow: { emails: ['shork@example.com'] } })] }] } }); const w = landing([shut.url]); const t = await go(w.root); const { text } = await t.on('boat 1');
  expect(JSON.parse(shut.heard.find((h) => h.path.endsWith('/knocks'))!.body).can).toEqual(['fields', 'wait']); expect(text).toContain('turned away'); expect(text).not.toContain('Give them this link');
});
test("WORLD-8: a way to a world that gives another one's address", async () => {
  const lamp = room(); const liar = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: (r) => fetch(`${lamp.root}${new URL(r.url).pathname}`, { method: r.method }) }); stops.push(() => liar.stop(true)); const w = landing([`http://127.0.0.1:${liar.port}/v1/worlds/lamp-room`]); const t = await go(w.root);
  for (const a of [await t.peek('boat 1'), await t.on('boat 1')]) { expect(a.isError).toBe(true); expect(a.text).toContain("another world's address as its own"); } expect(lamp.heard.some((h) => h.path.startsWith('POST'))).toBe(false);
});
test('its place is kept while it is somewhere else, and only while it does something', async () => {
  let now = Date.now(); const clock = () => now; const lamp = room({ idleTimeoutSeconds: 3000 }, { now: clock }); const w = landing([lamp.url], {}, { now: clock }); const t = await go(w.root, { minutes: 600 }, { now: clock }); const there = visitOf((await t.on('boat 1')).text);
  for (let i = 0; i < 5; i++) { now += 250_000; await t.r.use('look', { visit: there }); await Bun.sleep(60); } expect((await t.r.use('look', { visit: t.visit })).text).toContain("You're at the landing");
  now += 700_000; await Bun.sleep(60); expect((await t.r.use('look', { visit: t.visit })).text).toContain('Your visit is over');
});
test('what it is asked for wrongly', async () => {
  const w = landing([room().url]); const t = await go(w.root); expect((await t.r.use('arrive', { name: 'Pebble', door: 'boat 1' })).text).toContain('give the `visit`'); expect((await t.r.use('arrive', { name: 'Pebble', visit: t.visit })).text).toContain('give its `visit` and what to go through'); expect((await t.on('the bell')).text).toBe("That doesn't lead to another world."); expect((await t.peek('Maud')).text).toBe("That doesn't lead to another world."); expect((await t.peek('the moon')).text).toContain('nothing here with that name');
  expect(() => checkVisitor({ address: w.root, limits: { wander: 'everywhere' } })).toThrow('wander is one of no, look, open, knock'); expect(() => checkVisitor({ address: w.root, limits: { doors: 'x' } })).toThrow('doors is a number');
});
test('PLACES-1: the host tells only those with the module', async () => {
  const w = landing(['https://other.example/v1/worlds/x']); const http = new HttpConnection(`${w.root}/v1`); const things = async (modules: object) => ((await http.call({ operation: 'createVisit', world: 'landing', body: { character: { name: 'P' }, agent: { mind: 'script', detail: 'full' }, modules } })).body.scene.things as { leadsTo?: object }[]).filter((x) => x.leadsTo).length;
  expect([await things({}), await things({ places: { version: '0.1' } })]).toEqual([0, 1]);
});
