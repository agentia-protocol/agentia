/** The `door` module where the testing tool can't see: the page, places to sign in, keys, a home's door, and the visitor's software. */
import { afterAll, expect, test } from 'bun:test';
import { createHmac } from 'node:crypto';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { lampRoom } from '../examples/smallest/world.ts';
import { HttpConnection } from 'visit/client';
import { approval, code, discord, Doors, elsewhere, password, question, signIn, type Kept, type Way } from 'visit/door';
import { Host, type HostOptions } from 'visit/host';
import { serve } from 'visit/http';
import { checkVisitor, Runner, type Entry, type Visitor } from 'visit/runner';
import type { Item, Store } from 'visit/store';

const stops: (() => unknown)[] = []; afterAll(async () => { for (const s of stops.reverse()) await s(); });
const room = (more: object = {}) => ({ ...lampRoom, save: () => ({}), restore: () => {}, world: { ...lampRoom.world, access: 'invitation' as const, modules: { ...lampRoom.world.modules, door: { version: '0.1' } }, ...more } });
const memory = (): Store => { const all = new Map<string, Item>(); const k = (i: Pick<Item, 'kind' | 'id'>) => `${i.kind} ${i.id}`; return { load: () => [...all.values()].map((i) => structuredClone(i)), commit(put, remove) { for (const i of remove) all.delete(k(i)); for (const i of put) all.set(k(i), structuredClone(i)); } } as Store; };
const open = (locks: Way['locks'] | Way[], o: HostOptions = {}, more: object = {}, port = 0) => {
  const lines: string[] = []; const doors = { 'lamp-room': (locks.length && 'locks' in locks[0]! ? locks : [{ id: 'way', locks }]) as Way[] }; const host = new Host([room(more)], { log: (l) => lines.push(l), doors, ...o }); const s = serve(host, { tickMs: 20, port }); stops.push(() => s.stop());
  const http = new HttpConnection(`${s.url}/v1`); const call = (operation: string, c: object = {}) => http.call({ operation, world: 'lamp-room', ...c });
  const knock = async (name = 'Pebble', c: object = {}, body: object = {}) => { const r = await call('createKnock', { body: { character: { name }, ...body }, ...c }); if (r.status !== 201) throw new Error(`${r.status} ${JSON.stringify(r.body)}`); const { knock: k, knockToken: credential } = r.body; return { k, credential, look: async () => (await call('getKnock', { knock: k.id, credential })).body, answer: async (fields: object, ask = k.ask.id) => (await call('createKnockAnswer', { knock: k.id, credential, body: { askId: ask, fields } })).body }; };
  const come = (credential: string, more: object = {}) => call('createVisit', { credential, body: { agent: {}, character: { name: 'Pebble' }, modules: { core: { version: '1.0' } }, ...more } });
  return { ...s, port: Number(new URL(s.url).port), host, http, call, knock, come, lines };
};
/** A person's browser: it keeps its cookies, and sees where the page sends it. */
const browser = () => {
  let jar = ''; const go = async (url: string, init: RequestInit = {}) => { const r = await fetch(url, { redirect: 'manual', ...init, headers: { ...init.headers, ...(jar ? { Cookie: jar } : {}) } }); const set = r.headers.get('set-cookie'); if (set) jar = set.split(';')[0]!; const text = await r.text(); return { status: r.status, text, to: r.headers.get('refresh')?.replace('0; url=', '') ?? r.headers.get('location') ?? '', headers: r.headers, ask: /name="ask" value="([^"]+)"/.exec(text)?.[1] ?? '' }; };
  return { go, press: (url: string, fields: Record<string, string>, origin = new URL(url).origin) => go(url, { method: 'POST', headers: { Origin: origin }, body: new URLSearchParams(fields) }) };
};
const listen = (f: (r: Request) => Response | Promise<Response>) => { const s = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: f }); stops.push(() => s.stop(true)); return `http://127.0.0.1:${s.port}`; };

// --- the page
test('DOOR-7: the page says who wants to go where, shows the code, and does nothing until its own button is pressed', async () => {
  const w = open([code({ code: 'open-sesame' })]); const { k, look } = await w.knock('Pebble <b>'.replace(' <b>', '')); const me = browser(); const page = await me.go(k.pageUrl);
  expect(page.text).toContain('Pebble wants to go into'); expect(page.text).toContain(`<b>${k.pageCode}</b>`); expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'none'"); expect(page.headers.get('cache-control')).toBe('no-store'); expect((await look()).status).toBe('waiting');
  expect((await me.press(k.pageUrl, { ask: page.ask, f_code: 'open-sesame' }, 'https://evil.example')).status).toBe(403); expect((await look()).status).toBe('waiting');
  expect((await me.press(k.pageUrl, { ask: page.ask, f_code: 'nope' })).status).toBe(303); expect((await me.go(k.pageUrl)).text).toContain('right.'); const again = await me.go(k.pageUrl);
  await me.press(k.pageUrl, { ask: page.ask, f_code: 'open-sesame' }); expect((await look()).status).toBe('waiting'); // for an ask that has passed
  await me.press(k.pageUrl, { ask: again.ask, f_code: 'open-sesame' }); const end = await look(); expect(end.status).toBe('open'); expect((await me.go(k.pageUrl)).text).toContain('The door is open'); expect((await me.go(k.pageUrl)).text).not.toContain(end.entry);
  // the address of the page isn't in the knock's id, and nothing else is served there
  expect((await me.go(`${w.url}/door/${k.id}`)).status).toBe(404); expect((await me.go(`${w.url}/door/${k.id}.x`)).status).toBe(404);
  expect((await w.come(end.entry)).status).toBe(201);
});
test('a person can take another way on the page', async () => {
  const w = open([{ id: 'code', locks: [code({ code: 'open-sesame' })] }, { id: 'quiz', locks: [question({ question: 'What turns on?', answers: ['The lamp!'] })] }]); const { k, look, answer } = await w.knock(); const me = browser(); await me.press(k.pageUrl, { way: 'quiz' });
  const now = await look(); expect(now).toMatchObject({ wayId: 'quiz', ask: { kind: 'question', text: 'What turns on?' } }); expect((await answer({ answer: 'the  LAMP' }, now.ask.id)).status).toBe('open');
});

// --- who they are
const DISCORD = { clientId: 'app', clientSecret: 'app-secret', server: '123456789', serverName: 'The Dock', roles: ['555555'], rolesName: 'Sailor' };
test('discord: only somebody in the server, with the role, who has finished joining', async () => {
  let member: { status: number; body: object } = { status: 404, body: {} }; const seen: Request[] = [];
  const api = listen(async (r) => { seen.push(r.clone()); if (r.url.endsWith('/oauth2/token')) { const f = new URLSearchParams(await r.text()); return f.get('code') === 'good' && f.get('code_verifier') ? Response.json({ access_token: 'theirs' }) : new Response('{}', { status: 400 }); } return Response.json(member.body, { status: member.status }); });
  const w = open([discord({ ...DISCORD, api })]);
  const via = async (code = 'good') => {
    const at = await w.knock(); const me = browser(); const page = await me.go(at.k.pageUrl); expect(page.text).toContain('Go to discord.com'); const sent = await me.press(at.k.pageUrl, { ask: page.ask }); const u = new URL(sent.to); expect(u.origin).toBe('https://discord.com'); expect(u.searchParams.get('scope')).toBe('identify guilds.members.read'); expect(u.searchParams.get('redirect_uri')).toBe(`${w.url}/door/back`);
    const back = `${w.url}/door/back?${new URLSearchParams({ state: u.searchParams.get('state')!, code })}`; expect((await browser().go(back)).status).toBe(400); /* in another browser */ expect((await me.go(back)).status).toBe(303); expect((await me.go(back)).status).toBe(400); /* twice */ return at.look();
  };
  expect((await via()).ask.problem).toContain("isn’t in The Dock"); expect((await via('bad')).ask.problem).toContain('didn’t say who you are');
  const user = { id: '987654321', username: 'shork', global_name: 'Shork' }; member = { status: 200, body: { user, roles: ['1'] } }; expect((await via()).ask.problem).toContain('doesn’t have Sailor'); member = { status: 200, body: { user, roles: ['555555'], pending: true } }; expect((await via()).ask.problem).toContain('hasn’t finished');
  member = { status: 200, body: { user, roles: ['555555'], pending: false } }; const k = await via(); expect(k.status).toBe('open');
  const v = await w.come(k.entry, { owner: 'Somebody else' }); expect(v.status).toBe(201); expect(JSON.stringify(w.host)).not.toContain('987654321'); expect(seen.some((r) => r.url.endsWith('/users/@me/guilds/123456789/member') && r.headers.get('authorization') === 'Bearer theirs')).toBe(true);
  expect(w.lines.join('\n')).not.toMatch(/theirs|app-secret|987654321/);
});
test('sign_in: only an answer that the issuer signed, for this knock, and an address that it checked', async () => {
  const keys = await generateKeyPair('ES256'); const other = await generateKeyPair('ES256'); let nonce = ''; let odd: { claims?: object; forged?: boolean } = {};
  const issuer: string = listen(async (r) => {
    const { pathname, origin } = new URL(r.url); if (pathname === '/.well-known/openid-configuration') return Response.json({ issuer: origin, authorization_endpoint: `${origin}/go`, token_endpoint: `${origin}/token`, jwks_uri: `${origin}/keys` }); if (pathname === '/keys') return Response.json({ keys: [{ ...(await exportJWK(keys.publicKey)), alg: 'ES256' }] });
    return Response.json({ id_token: await new SignJWT({ iss: origin, aud: 'app', sub: 's1', nonce, name: 'Shork', email: 'shork@dock.example', email_verified: true, ...odd.claims }).setProtectedHeader({ alg: 'ES256' }).setIssuedAt().setExpirationTime('5m').sign((odd.forged ? other : keys).privateKey) });
  });
  const w = open([signIn({ issuer, clientId: 'app', name: 'The Dock', allow: { domains: ['dock.example'] } })]);
  const via = async (o: typeof odd = {}) => { odd = o; const at = await w.knock(); const me = browser(); const u = new URL((await me.press(at.k.pageUrl, { ask: (await me.go(at.k.pageUrl)).ask })).to); expect(u.pathname).toBe('/go'); expect(u.searchParams.get('code_challenge_method')).toBe('S256'); nonce = u.searchParams.get('nonce')!; await me.go(`${w.url}/door/back?${new URLSearchParams({ state: u.searchParams.get('state')!, code: 'x' })}`); return at.look(); };
  for (const o of [{ forged: true }, { claims: { nonce: 'old' } }, { claims: { aud: 'another' } }, { claims: { iss: 'https://evil.example' } }, { claims: { email_verified: false } }, { claims: { email: 'a@evil.example' } }, { claims: { email: 'dock.example@evil.example' } }]) expect(await via(o)).toMatchObject({ status: 'waiting', ask: { problem: expect.any(String) } });
  expect((await via()).status).toBe('open');
});
test('elsewhere: a service of the owner decides, by any rule, and is only believed about what it may say', async () => {
  const secret = 'x'.repeat(40); let reply: object = { status: 'waiting', form: 'fields', text: 'Your library card?', fields: [{ name: 'card', label: 'Card', secret: false }] }; const asked: any[] = [];
  const url = listen(async (r) => { const body = await r.text(); const [, t, v] = /^t=(\d+),v1=(\w+)$/.exec(r.headers.get('visit-signature')!)!; expect(v).toBe(createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')); asked.push(JSON.parse(body)); return Response.json(reply); });
  const w = open([elsewhere({ url, secret, kind: 'com.example/library_card', text: 'A library card', learns: ['The number of your card'] })]); expect((await w.call('getDoor')).body.ways[0].locks[0]).toEqual({ kind: 'com.example/library_card', text: 'A library card', learns: ['The number of your card'] });
  const { k, answer } = await w.knock('Pebble', {}, { owner: 'Josh' }); expect(k.ask).toMatchObject({ kind: 'com.example/library_card', form: 'fields' }); reply = { status: 'wrong', message: 'No such card.' }; const next = await answer({ card: '1', more: 'x' }); expect(next.ask.problem).toBe('No such card.');
  reply = { status: 'open', subject: 'card 2', name: 'Shork' }; expect((await answer({ card: '2' }, next.ask.id)).status).toBe('open'); expect(asked).toMatchObject([{ event: 'begin', character: 'Pebble', owner: 'Josh', worldUrl: `${w.url}/v1/worlds/lamp-room` }, { event: 'answer', fields: { card: '1' } }, { event: 'answer' }]); expect(asked[1].fields).toEqual({ card: '1' });
  for (const bad of [{ status: 'yes' }, { status: 'waiting', form: 'page', text: 'Go', pageUrl: 'http://evil.example/' }, { status: 'waiting', form: 'fields', text: 'x' }]) { reply = bad; await expect(w.knock()).rejects.toThrow('503'); }
});
test('approval: the owner sees who is there, and says yes or no', async () => {
  const w = open([question({ question: 'Say friend', answers: ['friend'] }), approval()]); const [a, b] = [await w.knock('Pebble', {}, { owner: 'Shork' }), await w.knock('Grit')]; expect(w.host.doors.waiting('lamp-room')).toEqual([]);
  for (const x of [a, b]) expect((await x.answer({ answer: 'Friend.' })).ask.form).toBe('wait'); const list = w.host.doors.waiting('lamp-room'); expect(list.map((x) => [x.character, x.owner])).toEqual([['Pebble', 'Shork'], ['Grit', undefined]]);
  expect(await w.host.doors.decide('lamp-room', list[0]!.id, true)).toBe(true); expect(await w.host.doors.decide('lamp-room', list[1]!.id, false)).toBe(true); expect(await w.host.doors.decide('lamp-room', list[1]!.id, true)).toBe(false); expect(await w.host.doors.decide('other', list[0]!.id, true)).toBe(false);
  expect((await a.look()).status).toBe('open'); expect(await b.look()).toMatchObject({ status: 'refused', message: 'The owner said no.' });
});

// --- every world answers a knock
const settled = async (more: object, body: object = {}, o: HostOptions = {}) => { const g = { ...lampRoom, world: { ...lampRoom.world, ...more } }; const s = serve(new Host([g], { log: () => {}, ...o })); stops.push(() => s.stop()); const http = new HttpConnection(`${s.url}/v1`); const call = (operation: string, c: object = {}) => http.call({ operation, world: 'lamp-room', ...c }); return { url: s.url, call, door: (await call('getDoor')).body, r: await call('createKnock', { body: { character: { name: 'Pebble' }, ...body } }) }; };
test('KNOCK-1: a world with no lock answers too: come in, or no and why, with nothing to follow', async () => {
  const entrance = { kind: 'be_met', text: 'Somebody will come down.' }; const free = await settled({ entrance }); expect(free.door).toEqual({ locked: false, ways: [] }); expect([free.r.status, free.r.body]).toEqual([200, { knock: { status: 'open', entrance } }]);
  const shut = await settled({ open: false }); expect(shut.r.body.knock).toMatchObject({ status: 'refused', reason: 'world_closed', retryAfterSeconds: 60 });
  const full = await settled({ maxVisitors: 0 }); expect(full.r.body.knock).toMatchObject({ reason: 'world_full', retryAfterSeconds: 60 });
  const people = await settled({ ruleCard: { ...lampRoom.world.ruleCard, allowedMinds: ['person'] } }, { mind: 'ai' }); expect(people.r.body.knock.reason).toBe('mind_not_allowed'); expect(people.r.body.knock.retryAfterSeconds).toBeUndefined();
  const asked = await settled({ access: 'invitation' }); expect(asked.door).toEqual({ locked: true, ways: [] }); expect(asked.r.body.knock.reason).toBe('invitation_required');
  expect((await settled({}, { saying: 'see https://evil.example' })).r.status).toBe(400); expect((await free.call('getKnock', { knock: 'knk_1', credential: 'x' })).status).toBe(404);
  const at = `${free.url}/v1/worlds/lamp-room/door`; const etag = (await fetch(at)).headers.get('etag')!; expect((await fetch(at, { headers: { 'If-None-Match': etag } })).status).toBe(304);
});
test('KNOCK-3: a locked world that is closed says so before it asks for anything', async () => {
  const w = open([code({ code: 'open-sesame' })], {}, { open: false }); const r = await w.call('createKnock', { body: { character: { name: 'Pebble' } } }); expect([r.status, r.body.knock.reason]).toEqual([200, 'world_closed']);
});
test('KNOCK-4: the first way that suits them is taken, and one that takes a person says so', async () => {
  const w = open([{ id: 'dock', locks: [discord({ clientId: 'app', clientSecret: 'app-secret', server: '123456789', serverName: 'The Dock' })] }, { id: 'code', locks: [code({ code: 'open-sesame' })] }]); expect((await w.knock()).k.wayId).toBe('dock');
  expect((await w.knock('Pebble', {}, { can: ['fields'] })).k).toMatchObject({ wayId: 'code', status: 'waiting' }); expect((await w.knock('Pebble', {}, { can: ['fields'], wayId: 'dock' })).k).toMatchObject({ status: 'refused', reason: 'not_able' });
});
test('KNOCK-5: a knock that is taken back is gone, and its owner is no longer asked', async () => {
  const w = open([approval()]); const at = await w.knock('Pebble', {}, { saying: 'I heard there is a lamp.' }); expect(w.host.doors.waiting('lamp-room')).toMatchObject([{ character: 'Pebble', saying: 'I heard there is a lamp.' }]);
  const token = (await w.call('createKnock', { body: { character: { name: 'Grit' } } })).body.knockToken; expect((await w.call('endKnock', { knock: at.k.id, credential: token })).status).toBe(401); expect(w.host.doors.waiting('lamp-room').length).toBe(2);
  const mine = (await w.call('createKnock', { body: { character: { name: 'Moss' } } })).body; expect((await w.call('endKnock', { knock: mine.knock.id, credential: mine.knockToken })).status).toBe(204); expect(w.host.doors.waiting('lamp-room').map((x) => x.character)).toEqual(['Pebble', 'Grit']);
});
test('KNOCK-6: a visitor that was turned away stays away until the time it was given', async () => {
  let now = Date.now(); const w = open([code({ code: 'open-sesame' })], {}, { maxVisitors: 0 }); let knocks = 0; const real = w.host.atDoor.bind(w.host); w.host.atDoor = (c, id) => { if (c.operation === 'createKnock') knocks++; return real(c, id); };
  const r = go({ address: w.url }, [], { now: () => now }); const arrive = async () => (await r.use('arrive', { name: 'Pebble' })).text; expect(await arrive()).toContain('try again in 60 seconds'); expect(await arrive()).toContain('turned away'); expect(knocks).toBe(1); now += 61_000; await arrive(); expect(knocks).toBe(2);
  const alone = go({ address: open([signIn({ issuer: 'https://id.example', clientId: 'app', name: 'The Dock', allow: { domains: ['dock.example'] } })]).url, alone: true }); expect((await alone.use('arrive', { name: 'Pebble' })).text).toContain('A person has to do something here');
});

// --- keys
test('DOOR-6: a key opens its own way again, until a lock on it changes, and whoever came by it is shown out', async () => {
  const store = memory(); const o = { store, secrets: ['s'.repeat(32)] }; const a = open([code({ code: 'open-sesame' })], o); const { answer } = await a.knock(); const first = await answer({ code: 'open-sesame' }); const v = await a.come(first.entry); expect(v.status).toBe(201);
  const back = (await a.knock('Pebble', { credential: first.key })).k; expect(back.status).toBe('open'); expect(back.keyExpiresAt).toBe(first.keyExpiresAt); // a key can't make itself last
  expect((await a.knock('Pebble', { credential: `${first.key}x` })).k.status).toBe('waiting'); await a.stop();
  const look = (w: ReturnType<typeof open>) => w.call('getVisit', { visit: v.body.visit.id, credential: v.body.accessToken });
  const same = open([code({ code: 'open-sesame' })], o, {}, a.port); expect((await look(same)).body.status).toBe('active'); expect((await same.knock('Pebble', { credential: first.key })).k.status).toBe('open'); await same.stop();
  const changed = open([code({ code: 'another-code' })], o, {}, a.port); expect((await look(changed)).body).toMatchObject({ status: 'ended', endReason: 'removed' }); expect((await changed.knock('Pebble', { credential: first.key })).k.status).toBe('waiting');
});
test('DOOR-9: nothing that was answered is kept or logged', async () => {
  const kept: Kept[] = []; const doors = new Doors({ secret: 'x'.repeat(32), ways: () => [{ id: 'w', locks: [password({ accounts: [{ name: 'josh', hash: await_hash }] }), approval()] }], admit: () => undefined, store: { all: () => [], set: (k) => kept.push(structuredClone(k)), delete: () => {} } }); const place = { world: 'w', url: 'https://x.example/v1/worlds/w', name: 'W', origin: 'https://x.example' };
  const r = await doors.call(place, { operation: 'createKnock', body: { character: { name: 'Pebble' } } }); const { knock, knockToken } = r.body as any; for (const p of ['not-the-one', 'the-right-one']) { const now = (await doors.call(place, { operation: 'getKnock', knock: knock.id, credential: knockToken })).body as any; await doors.call(place, { operation: 'createKnockAnswer', knock: knock.id, credential: knockToken, body: { askId: now.ask.id, fields: { name: 'josh', password: p } } }); }
  expect(kept.at(-1)).toMatchObject({ at: 1, who: { name: 'josh' } }); expect(JSON.stringify(kept)).not.toMatch(/not-the-one|the-right-one/); expect(JSON.stringify(kept)).not.toContain(knockToken);
});
const await_hash = Bun.password.hashSync('the-right-one', { algorithm: 'bcrypt', cost: 4 });
test('two answers at once are two tries', async () => {
  const w = open([code({ code: 'open-sesame' })]); const { answer, look } = await w.knock(); const all = await Promise.all(Array.from({ length: 8 }, () => answer({ code: 'nope' }))); expect(all.filter((x) => x.ask?.problem).length).toBe(8); expect((await look()).status).toBe('waiting');
  // the seven others were for an ask that had passed
  let k = await look(); for (let i = 0; i < 4; i++) k = await answer({ code: 'nope' }, k.ask.id); expect(k.status).toBe('refused');
});
test('a door has to be set up right, or the host says why and stops', () => {
  const g = room(); expect(() => new Host([g], { log: () => {} })).toThrow('needs ways in'); expect(() => new Host([{ ...lampRoom }], { log: () => {}, doors: { 'lamp-room': [] } })).toThrow('need the door module'); expect(() => new Host([room({ access: 'anyone' })], { log: () => {}, doors: { 'lamp-room': [] } })).toThrow('needs no door'); expect(() => new Host([g], { log: () => {}, doors: { 'lamp-room': [{ id: 'a', locks: [] }, { id: 'a', locks: [] }] } })).toThrow('same id'); expect(() => code({ code: '123' })).toThrow('at least 6');
});

// --- a home that keeps the door, and the visitor's software
test("a home keeps the door: the knock is passed on, and a home that talks nonsense isn't believed", async () => {
  let twist = (b: any) => b; const seen: any[] = []; let doors!: Doors; const home: string = listen(async (r) => { const u = new URL(r.url); const m = /^\/h\/o\/(door|knocks)(?:\/(\w[\w-]*))?(\/answers)?$/.exec(u.pathname); if (!m) return new Response(null, { status: 404 }); const body = r.method === 'POST' ? await r.json() as any : undefined; seen.push(body); const out = await doors.call({ world: 'x', url: body?.worldUrl ?? u.searchParams.get('worldUrl') ?? '', name: 'Lamp', origin: u.origin }, { operation: m[1] === 'door' ? 'getDoor' : m[3] ? 'createKnockAnswer' : m[2] ? 'getKnock' : 'createKnock', ...(m[2] ? { knock: m[2] } : {}), ...(r.headers.get('authorization') ? { credential: r.headers.get('authorization')!.slice(7) } : {}), ...(body ? { body } : {}) }); return Response.json(twist(out.body), { status: out.status }); });
  doors = new Doors({ secret: 'x'.repeat(32), ways: () => [{ id: 'w', locks: [code({ code: 'open-sesame' })] }], admit: () => ({ entry: 'a-pass-from-the-home-of-the-owner', expiresAt: Date.now() + 200_000 }) });
  const w = open([], { doors: {}, homes: { 'lamp-room': `${home}/h/o` } }, { modules: { ...lampRoom.world.modules, door: { version: '0.1' }, home: { version: '0.1' } } }); expect((await w.call('getDoor')).body.ways[0].id).toBe('w'); const { k, answer } = await w.knock(); expect(seen.at(-1)).toEqual({ character: { name: 'Pebble' }, worldUrl: `${w.url}/v1/worlds/lamp-room` }); expect(k.pageUrl).toStartWith(home);
  expect((await answer({ code: 'open-sesame' })).entry).toBe('a-pass-from-the-home-of-the-owner'); twist = () => ({ ways: 'all of them' }); expect((await w.call('getDoor')).body.code).toBe('busy');
});
const go = (v: Partial<Visitor>, record: Entry[] = [], more: object = {}) => { const r = new Runner(v as Visitor, { record: (e) => record.push(e), ...more }); stops.push(() => r.close()); return r; };
test('DOOR-10: the mind may say a code, and is never asked for a password', async () => {
  const w = open([{ id: 'code', locks: [code({ code: 'open-sesame' })] }, { id: 'pw', locks: [password({ accounts: [{ name: 'josh', hash: await_hash }] })] }]); const record: Entry[] = []; const said: string[] = []; const r = go({ address: w.url }, record); const arrive = async (x: Runner, a: object = {}) => { const { text } = await x.use('arrive', { name: 'Pebble', ...a }); said.push(text); return text; };
  const first = await arrive(r); expect(first).toContain('wants: "What is the code?"'); expect(first).toContain('as `answer`'); expect(first).toMatch(new RegExp(`${w.url}/door/`)); expect(first).toMatch(/show the code [A-Z0-9]{4}\b/);
  expect(await arrive(r, { answer: 'nope' })).toContain('It says: "That isn'); expect(await arrive(r, { answer: 'open-sesame' })).toContain('You are in.');
  const shy = go({ address: w.url, door: { way: 'pw' } }, record); const asks = await arrive(shy, { answer: 'the-right-one' }); expect(asks).toContain('Only a person may do this'); expect(asks).toContain("Don't ask them to tell you a password"); const page = JSON.parse(/exactly: ("[^"]+")/.exec(asks)![1]!); const me = browser(); await me.press(page, { ask: (await me.go(page)).ask, f_name: 'josh', f_password: 'the-right-one' }); expect(await arrive(shy)).toContain('You are in.');
  // the owner's settings do it without anybody
  expect(await arrive(go({ address: w.url, door: { way: 'pw', answers: { name: 'josh', password: 'the-right-one' } } }, record))).toContain('You are in.'); const wrong = await arrive(go({ address: w.url, door: { way: 'pw', answers: { name: 'josh', password: 'not-the-one' } } }, record)); expect(wrong).toContain('It says: "That isn');
  expect(JSON.stringify([said, record])).not.toMatch(/the-right-one|not-the-one/);
});
test('a key is kept between runs, and is used for its own world alone', async () => {
  const w = open([code({ code: 'open-sesame' })]); const other = open([code({ code: 'another-one' })]); let all: Record<string, string> = {}; const keys = { load: () => all, save: (x: Record<string, string>) => { all = x; } }; const given: (string | undefined)[] = [];
  const one = go({ address: w.url, door: { answers: { code: 'open-sesame' } } }, [], { keys }); expect((await one.use('arrive', { name: 'Pebble' })).text).toContain('You are in.'); expect(Object.keys(all)).toEqual([`${w.url}/v1/worlds/lamp-room`]);
  expect((await go({ address: w.url }, [], { keys }).use('arrive', { name: 'Pebble' })).text).toContain('You are in.'); const real = other.host.atDoor.bind(other.host); other.host.atDoor = (c, id) => { given.push(c.credential); return real(c, id); }; expect((await go({ address: other.url }, [], { keys }).use('arrive', { name: 'Pebble' })).text).toContain('What is the code?'); expect(given).toEqual([undefined]);
});
test('a visitor goes to every world that its home knows of, by name, and never sees an address', async () => {
  const [a, b] = [open([question({ question: 'Which room?', answers: ['lamp'] })], {}, { name: 'The lamp room' }), open([], {}, { name: 'The lamp room', veiled: true, description: 'Dim.' })]; let up = true; const url = (w: typeof a) => `${w.url}/v1/worlds/lamp-room`;
  const home = listen((r) => (!up ? new Response(null, { status: 500 }) : r.url.endsWith('/shares') ? Response.json({ items: [{ worldUrl: url(a), owner: 'Josh', name: 'The lamp room', locked: true }, { worldUrl: url(b), owner: 'Shork', name: 'The lamp room' }, { worldUrl: 'http://10.0.0.1/v1/worlds/x', owner: 'Mallory', name: 'Trap' }] }) : new Response(null, { status: 404 })));
  const r = go({ home: { address: home, key: 'k'.repeat(30) } }); const { text } = await r.use('worlds', {}); expect(text).toContain('"The lamp room", of "Josh". You have to get past its door first.'); expect(text).toContain('"The lamp room (2)", of "Shork"'); expect(text).not.toMatch(/http|Trap/);
  expect((await r.use('arrive', { name: 'Pebble' })).text).toContain('more than one world'); expect((await r.use('arrive', { name: 'Pebble', world: 'Atlantis' })).text).toContain('no world with that name');
  const [x, y] = [(await r.use('arrive', { name: 'Pebble', world: 'the lamp room (2)' })).text, (await r.use('arrive', { name: 'Pebble', world: 'The lamp room' })).text]; expect(x).toContain('You are in.'); expect(y).toContain('Which room?'); expect((await r.use('arrive', { name: 'Pebble', world: 'The lamp room', answer: 'Lamp' })).text).toContain('You are in.'); expect(r.visiting).toBe(2);
  up = false; expect((await r.use('arrive', { name: 'Pebble', world: 'The lamp room' })).text).toContain("Your home doesn't answer");
});
test('a visitor file needs an address or a home, and answers go with an address', () => {
  expect(() => checkVisitor({})).toThrow('or a home'); expect(() => checkVisitor({ home: { address: 'https://h.example/h/a', key: 'k' }, door: { answers: { code: 'x' } } })).toThrow('door goes with an address'); expect(() => checkVisitor({ address: 'https://w.example', door: { answers: { code: 1 } } })).toThrow('answers are text');
});
