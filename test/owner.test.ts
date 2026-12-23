/** The world's own page for its owner (`owner.ts`), an invitation as a link, and somebody who answers the door. */
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ferryLanding, nightLanding } from '../examples/text-world/game.ts';
import { lampRoom } from '../examples/smallest/world.ts';
import { doorkeeper } from 'visit/door';
import { Host, type HostOptions } from 'visit/host';
import { serve, type ServeOptions } from 'visit/http';
import { OwnerPages } from 'visit/owner';
import { checkVisitor, readLink, Runner } from 'visit/runner';
import { newSeal } from 'visit/seal';
import { SqliteStore } from 'visit/store';

const stops: (() => unknown)[] = []; afterAll(async () => { for (const s of stops.reverse()) await s(); });
const room = (world: object = {}) => ({ ...lampRoom, save: () => ({}), restore: () => {}, world: { ...lampRoom.world, ruleCard: { ...lampRoom.world.ruleCard, retention: 'record' }, modules: { ...lampRoom.world.modules, seal: { version: '0.1' } }, ...world } });
const text = (html: string) => html.replace(/<style>.*?<\/style>/s, '').replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/\s+/g, ' ');
const open = (games = [room()], o: HostOptions = {}, s: ServeOptions = {}) => {
  const host = new Host(games, { log: () => {}, ...o }); const server = serve(host, { tickMs: 20, ownerPage: true, ...s }); stops.push(() => server.stop()); const { url } = server; let cookie = '';
  const get = async (path: string, more: RequestInit = {}) => { const r = await fetch(path.startsWith('http') ? path : url + path, { redirect: 'manual', ...more, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(more.headers as object) } }); return { status: r.status, to: r.headers.get('location'), set: r.headers.get('set-cookie'), headers: r.headers, html: await r.text() }; };
  const post = (path: string, body: Record<string, string> = {}, headers: object = { Origin: url }) => get(path, { method: 'POST', body: new URLSearchParams(body), headers: headers as Record<string, string> });
  const signIn = async (worlds?: string[]) => { const link = server.ownerLink(worlds); const r = await post(link); cookie = r.set!.split(';')[0]!; return { link, r }; };
  const here = '/owner/lamp-room'; const act = (what: string, more: Record<string, string> = {}) => post(here, { do: what, ...more }); const page = async () => text((await get(here)).html);
  const seals = new Map<string, string>(); const said: string[] = [];
  /** A visitor's software, new each time, with nothing but its seal. */
  const visit = async (who: string, address = `${url}/v1/worlds/lamp-room`, more: object = {}) => { if (!seals.has(who)) seals.set(who, newSeal()); const r = new Runner({ address, ...more }, { seal: seals.get(who)!, record: (e) => said.push(JSON.stringify(e)) }); stops.push(() => r.close()); const a = await r.use('arrive', { name: who }); said.push(a.text); return a.text; };
  const linkIn = (html: string) => /class="link">([^<]+#invitation=[^<]+)</.exec(html)![1]!.replaceAll('&#38;', '&');
  return { ...server, host, get, post, signIn, act, page, visit, said, linkIn, forget: () => { cookie = ''; }, cookie: () => cookie, id: async (what: string) => new RegExp(`name="do" value="${what}"><input type="hidden" name="id" value="([^"]+)"`).exec((await get(here)).html)?.[1] ?? '' };
};
const IN = 'You are in.';

test('all of step 2, on the page: close the world, invite, come back with no link, remove, and stay out', async () => {
  const w = open(); await w.signIn(); expect(await w.visit('Grit')).toContain(IN); expect((await w.act('close')).to).toBe('/owner/lamp-room#door'); expect(await w.visit('Flint')).not.toContain(IN);
  const made = await w.act('invite', { name: 'Shork', once: 'x'.repeat(24) }); expect(made.status).toBe(200); const link = w.linkIn(made.html); expect(link).toStartWith(`${w.url}/v1/worlds/lamp-room#invitation=`);
  // the page loaded again gives the same link, and there is one Shork
  expect(w.linkIn((await w.act('invite', { name: 'Shork', once: 'x'.repeat(24) })).html)).toBe(link); expect(w.host.owner('lamp-room').list()).toHaveLength(1);
  expect(await w.page()).toContain('hasn’t come yet'); expect(await w.visit('Pebble', link)).toContain(IN); expect(await w.visit('Slate', link)).not.toContain(IN); expect(await w.visit('Pebble')).toContain(IN);
  expect(await w.page()).toContain('Pebble , of Shork'); expect((await w.act('remove', { id: await w.id('remove') })).to).toEndWith('#friends'); expect(await w.visit('Pebble')).not.toContain(IN); expect(await w.visit('Pebble', link)).not.toContain(IN); expect(await w.page()).toContain('Shork Removed');
  // the key is a secret like any other: the mind and the record never have it
  expect(w.said.join('\n')).not.toContain(link.split('=')[1]!);
});

test('somebody who knocks is on the page, and the owner says yes or no', async () => {
  const w = open(); await w.signIn(); await w.act('close'); expect((await w.act('addway', { kind: 'approval' })).to).toEndWith('#door');
  for (let i = 0; i < 2; i++) expect(await w.visit('Moss')).toContain('has to say yes'); expect(w.host.owner('lamp-room').waiting()).toHaveLength(1); expect(await w.page()).toContain('At the door Moss'); await w.act('yes', { id: await w.id('yes') }); expect(await w.visit('Moss')).toContain(IN);
  await w.visit('Fern'); await w.act('no', { id: await w.id('no') }); expect(await w.page()).not.toContain('At the door'); expect(await w.page()).toMatch(/Who may come in.*Moss/);
  const v = await w.id('showout'); await w.act('showout', { id: v }); expect(await w.page()).toContain('Nobody is here now');
});

test('ways in: each kind is checked before it is kept, secrets aren’t shown, and taking one away shows out who used it', async () => {
  const w = open(); await w.signIn(); await w.act('close');
  for (const [kind, f, why] of [['code', { f_code: 'abc' }, 'at least 6'], ['question', { f_question: 'Who?' }, 'Answers that will do'], ['discord', { f_serverName: 'Reef', f_server: 'reef', f_clientId: '12345678', f_clientSecret: 's' }, 'a long number'], ['sign_in', { f_issuer: 'http://elsewhere.example', f_clientId: 'c' }, 'https://'], ['nothing', {}, 'no such lock'], ['toString', {}, 'no such lock']] as const) { const r = await w.act('addway', { kind, ...f }); expect(r.status).toBe(400); expect(text(r.html)).toContain(why); }
  await w.act('addway', { kind: 'discord', f_serverName: 'Reef <b>', f_server: '1234567890', f_clientId: '987654321', f_clientSecret: 'very-secret-thing' }); const shownPage = (await w.get('/owner/lamp-room')).html; expect(shownPage).not.toContain('very-secret-thing'); expect(shownPage).not.toContain('Reef <b>'); expect(text(shownPage)).toContain('Being in the Discord server Reef <b>');
  await w.act('removeway', { id: await w.id('removeway') }); await w.act('addway', { kind: 'code', f_code: 'low-tide', also: 'on' }); expect(await w.page()).toContain('The code: low-tide, and then you say yes'); await w.act('removeway', { id: await w.id('removeway') });
  await w.act('addway', { kind: 'code', f_code: 'low-tide' }); expect(await w.visit('Moss', undefined, { door: { answers: { code: 'low-tide' } } })).toContain(IN); expect(await w.visit('Moss')).toContain(IN); await w.act('removeway', { id: await w.id('removeway') }); expect(await w.page()).toContain('Nobody is here now'); expect(await w.visit('Moss')).not.toContain(IN);
  // opened again, it is as the program made it
  await w.act('open'); const world = (await (await fetch(`${w.url}/v1/worlds/lamp-room`)).json()) as any; expect(world.access).toBe('anyone'); expect(world.modules.door).toBeUndefined(); expect(await w.visit('Fern')).toContain(IN);
});

test('what is set outlives a restart, is closed in the file, and is lost with the secret', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'visit-owner-')), 'world.db'); const secrets = ['s'.repeat(32)]; const s1 = new SqliteStore(file); const a = open([room()], { store: s1, secrets });
  await a.signIn(); await a.act('close'); await a.act('addway', { kind: 'code', f_code: 'low-tide-seven' }); const link = a.linkIn((await a.act('invite', { name: 'Shork', once: 'y'.repeat(24) })).html); const cookie = a.cookie(); await a.stop(); s1.close();
  const port = Number(new URL(a.url).port); const again = (more: string[], s: SqliteStore) => open([room()], { store: s, secrets: more }, { port });
  expect(readFileSync(file).includes('low-tide-seven')).toBe(false);
  // a new secret in front, and the old one still there
  const s2 = new SqliteStore(file); const b = again(['n'.repeat(32), ...secrets], s2); expect((await b.get('/owner/lamp-room', { headers: { Cookie: cookie } })).html).toContain('low-tide-seven'); expect(await b.visit('Pebble', link)).toContain(IN); await b.stop(); s2.close();
  const s3 = new SqliteStore(file); const c = again(['z'.repeat(32)], s3); expect(c.host.owner('lamp-room').door()).toEqual({ access: 'invitation', ways: [] }); expect((await c.get('/owner', { headers: { Cookie: cookie } })).status).toBe(401); await c.stop(); s3.close();
});

// --- who may see it
test('nobody sees the page without a link, a link works once, and looking at it doesn’t use it up', async () => {
  const w = open(); for (const p of ['/owner', '/owner/lamp-room', '/owner/nowhere']) { const r = await w.get(p); expect(r.status).toBe(401); expect(r.html).not.toContain('Lamp Room'); } expect((await w.act('invite', { name: 'Me' })).status).toBe(401); expect(w.host.owner('lamp-room').list()).toEqual([]);
  const link = w.ownerLink(); for (let i = 0; i < 2; i++) expect((await w.get(link)).set).toBeNull(); expect((await w.post(link, {}, { Origin: 'https://elsewhere.example' })).status).toBe(403); expect((await w.post(link, {}, {})).status).toBe(403);
  const r = await w.post(link); expect(r.set).toMatch(/; Path=\/; HttpOnly; SameSite=Strict; Max-Age=2592000$/); expect((await w.post(link)).status).toBe(404); expect((await w.post('/owner/in/guess')).status).toBe(404);
});
test('a page somewhere else can’t press a button here, and a cookie that was touched is nobody’s', async () => {
  const w = open(); await w.signIn(); for (const Origin of ['https://elsewhere.example', 'null']) expect((await w.post('/owner/lamp-room', { do: 'close' }, { Origin })).status).toBe(403); expect(w.host.owner('lamp-room').door().access).toBe('anyone');
  const [name, value] = w.cookie().split('='); const [said, mark] = value!.split('.'); const forged = Buffer.from(JSON.stringify({ worlds: ['lamp-room'], at: Date.now() + 1000 })).toString('base64url'); const mine = w.cookie(); w.forget();
  for (const v of [`${forged}.${mark}`, `${said}.${mark}x`, said, `${said}.${mark}.x`, '']) expect((await w.get('/owner/lamp-room', { headers: { Cookie: `${name}=${v}` } })).status).toBe(401);
  // a form that was signed in elsewhere is no key to the API, and the API's keys are none here
  expect((await w.get('/v1/worlds/lamp-room/invitations', { headers: { Cookie: mine } })).status).toBe(401);
});
test('signing out counts everywhere, and a link can be for one world of several', async () => {
  const w = open([ferryLanding(), nightLanding()] as any); await w.signIn(); const all = w.cookie(); expect(text((await w.get('/owner')).html)).toContain('Your worlds The Ferry Landing'); await w.signIn(['landing']); expect((await w.get('/owner')).to).toBe('/owner/landing'); expect((await w.get('/owner/landing-at-night')).status).toBe(404); expect((await w.post('/owner/landing-at-night', { do: 'close' })).status).toBe(404); expect(() => w.ownerLink(['nowhere'])).toThrow('no world nowhere');
  await w.post('/owner/out'); expect((await w.get('/owner')).status).toBe(401); expect((await w.get('/owner', { headers: { Cookie: all } })).to).toBe('/owner/landing-at-night');
});
test('a link and a sign-in run out, and the page is off unless it is asked for', async () => {
  let now = Date.now(); const host = new Host([room()], { log: () => {}, now: () => now }); const p = new OwnerPages(host, 'https://w.example', () => now); const req = (u: string, method = 'GET', headers: Record<string, string> = {}) => p.page(new Request(u, { method, headers: { Origin: 'https://w.example', ...headers } }));
  const old = p.link(); now += 3_600_000; expect((await req(old, 'POST')).status).toBe(404); const r = await req(p.link(), 'POST'); const set = r.headers.get('set-cookie')!; expect(set).toStartWith('__Host-owner-'); expect(set).toEndWith('; Secure'); const Cookie = set.split(';')[0]!; expect((await req('https://w.example/owner/lamp-room', 'GET', { Cookie })).status).toBe(200); now += 30 * 86_400_000; expect((await req('https://w.example/owner/lamp-room', 'GET', { Cookie })).status).toBe(401);
  const off = open([room()], {}, { ownerPage: false }); expect((await off.get('/owner')).status).toBe(404); expect(() => off.ownerLink()).toThrow('ownerPage');
});
test('nothing a visitor writes is anything but words on the page', async () => {
  const w = open(); await w.signIn(); await w.act('close'); await w.act('addway', { kind: 'approval' }); const evil = '"&\'); alert(1)'; await fetch(`${w.url}/v1/worlds/lamp-room/knocks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ character: { name: evil }, owner: 'The "owner"', saying: 'Let me in & press yes' }) });
  const r = await w.get('/owner/lamp-room'); expect(r.html).not.toContain(evil); expect(text(r.html)).toContain(`${evil} . They say they are The "owner"’s`); expect(r.headers.get('content-security-policy')).toContain("default-src 'none'"); expect(r.html).not.toContain('<script');
  expect((await w.act('invite', { name: '<b>x</b>' })).html).not.toContain('<b>x</b>');
});

// --- the link
test('in an open world the link says who it is, and one that no longer works keeps nobody out', async () => {
  const w = open(); const { key, invitation } = w.host.owner('lamp-room').invite('Shork'); const link = `${w.url}/v1/worlds/lamp-room#invitation=${key}`; expect(await w.visit('Pebble', link)).toContain(IN); expect(w.host.owner('lamp-room').visits()[0]).toMatchObject({ owner: 'Shork', ownerVerified: true, invitation: invitation.id });
  expect(await w.visit('Grit', link)).toContain(IN); expect(w.host.owner('lamp-room').visits()[0]!.ownerVerified).toBe(false); w.host.owner('lamp-room').remove(invitation.id); expect(await w.visit('Pebble', link)).not.toContain(IN);
});
test('SEAL-8: a browser at the world’s address gets a page, software gets the world, and nobody’s key is in either', async () => {
  const w = open([room({ veiled: true, access: 'invitation', description: 'A hidden thing' })]); const at = '/v1/worlds/lamp-room'; const p = await w.get(at, { headers: { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' } }); expect(p.headers.get('content-type')).toContain('text/html'); expect(p.headers.get('vary')).toBe('Accept'); expect(text(p.html)).toContain('It is your invitation'); expect(p.html).not.toContain('A hidden thing');
  for (const Accept of ['*/*', 'application/json']) { const j = await w.get(at, { headers: { Accept } }); expect(JSON.parse(j.html).id).toBe('lamp-room'); expect(j.headers.get('vary')).toBe('Accept'); } expect((await w.get('/v1/worlds/nowhere', { headers: { Accept: 'text/html' } })).status).toBe(404);
});
test('a link is read whole or not at all, and its key goes to no other world', () => {
  const key = 'k'.repeat(43); const at = 'https://w.example/v1/worlds/lamp'; const link = `${at}#invitation=${key}`; expect(readLink(link)).toEqual({ address: 'https://w.example/v1', world: 'lamp', invitation: key }); expect(readLink(at)).toEqual({ address: 'https://w.example/v1', world: 'lamp' }); expect(readLink('https://w.example')).toBeUndefined();
  for (const v of [{ address: link }, { invitation: link }, { invitation: `${link}\n` }, { address: 'https://w.example', invitation: link }]) expect(checkVisitor(v)).toMatchObject({ address: 'https://w.example/v1', world: 'lamp', invitation: key }); expect(checkVisitor(checkVisitor({ address: link }))).toMatchObject({ invitation: key });
  for (const [v, why] of [[{ address: `${at}#invit` }, 'whole'], [{ invitation: `${at}#invitation=short` }, 'whole'], [{ invitation: at }, 'no key'], [{ address: 'https://other.example', invitation: link }, 'another world'], [{ address: 'https://w.example', world: 'x', invitation: link }, 'another world'], [{ address: at, world: 'x' }, 'says another'], [{ address: link, invitation: 'y'.repeat(43) }, 'another beside it']] as const) expect(() => checkVisitor(v)).toThrow(why);
});

// --- somebody answers the door
test('a resident answers the door, and lets nobody in alone unless the owner says so', async () => {
  const heard: string[][] = []; const maud = (may?: 'ask' | 'let_in') => doorkeeper({ name: 'Maud', greeting: 'The door opens a crack. “What do you want?”', ...(may ? { may } : {}), hear: (said) => { heard.push(said); return /cat/.test(said.at(-1)!) ? { welcome: true } : /sell/.test(said.at(-1)!) ? { turnAway: 'Not today, thank you.' } : { say: '“And what’s that to me?”' }; } });
  const world = { access: 'invitation', modules: { ...lampRoom.world.modules, door: { version: '0.1' } } }; const at = (may?: 'ask' | 'let_in') => open([room(world)], { doors: { 'lamp-room': [{ id: 'maud', locks: maud(may) }] } }); const talk = async (w: ReturnType<typeof open>, ...lines: string[]) => { const r = new Runner({ address: w.url }); stops.push(() => r.close()); let last = (await r.use('arrive', { name: 'Moss' })).text; expect(last).toContain('What do you want?'); for (const answer of lines) last = (await r.use('arrive', { name: 'Moss', answer })).text; return last; };
  const shy = at(); expect(await talk(shy)).toContain('has to say yes'); expect(heard).toEqual([]); expect(shy.host.owner('lamp-room').waiting()).toHaveLength(1); expect(() => doorkeeper({ name: 'Maud', greeting: 'Hello', may: 'let_in' })).toThrow('has to hear');
  const w = at('ask'); expect(await talk(w, 'Hello')).toContain('that to me'); expect(await talk(w, 'Hello', 'I heard there’s a cat')).toContain('has to say yes'); expect(heard.at(-1)).toEqual(['Hello', 'I heard there’s a cat']); expect(w.host.owner('lamp-room').waiting()).toHaveLength(1); expect(await talk(w, 'I sell brushes')).toContain('Not today, thank you.');
  expect(await talk(at('let_in'), 'The cat')).toContain(IN); expect(await talk(at('ask'), ...Array.from({ length: 10 }, () => 'Hm'))).toContain('has to get on');
});

test('the Ferry Landing prints the link, and keeps what was set in a file that is its owner’s alone', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'visit-landing-')), 'landing.db'); const run = async (port = '0') => { const p = Bun.spawn(['bun', join(import.meta.dir, '../examples/text-world/server.ts')], { env: { ...process.env, PORT: port, VISIT_KEEP: file }, stdout: 'pipe', stderr: 'ignore' }); let out = ''; const d = new TextDecoder(); for await (const c of p.stdout as unknown as AsyncIterable<Uint8Array>) { out += d.decode(c, { stream: true }); if (out.includes('/owner/in/') && out.includes('once')) break; } return { p, link: /(http\S+\/owner\/in\/\S+)/.exec(out)![1]! }; };
  const a = await run(); const origin = new URL(a.link).origin; const r = await fetch(a.link, { method: 'POST', redirect: 'manual', headers: { Origin: origin } }); const Cookie = r.headers.get('set-cookie')!.split(';')[0]!; expect((await fetch(`${origin}/owner/landing`, { method: 'POST', redirect: 'manual', headers: { Origin: origin, Cookie }, body: new URLSearchParams({ do: 'close' }) })).status).toBe(303); a.p.kill('SIGTERM'); expect(await a.p.exited).toBe(0);
  const b = await run(new URL(a.link).port); const there = new URL(b.link).origin; expect(((await (await fetch(`${there}/v1/worlds/landing`)).json()) as any).access).toBe('invitation'); expect((await fetch(`${there}/owner/landing`, { headers: { Cookie } })).status).toBe(200); b.p.kill('SIGTERM'); await b.p.exited; for (const f of [file, `${file}.secret`]) expect(statSync(f).mode & 0o777).toBe(0o600);
}, 20_000);
