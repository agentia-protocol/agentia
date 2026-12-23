/** The whole site, as people, worlds and visitors' software use it. */
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Host } from 'visit/host';
import { serve } from 'visit/http';
import { Runner } from 'visit/runner';
import { lampRoom } from 'visit-examples/smallest/world';
import { openApp, type AppOptions } from '../server/app.ts';
import type { Limits, Site } from '../src/snapshot.ts';
import { Passkey } from './passkey.ts';

const stops: (() => unknown)[] = [];
afterAll(async () => {
  for (const s of stops.reverse()) await s();
});
const SECRET = 's'.repeat(40);
const LIMITS: Limits = { atOnce: 2, visitMinutes: 30, visitsPerDay: null };
const folder = () => {
  const f = mkdtempSync(join(tmpdir(), 'site-'));
  stops.push(() => rmSync(f, { recursive: true }));
  return join(f, 'site.sqlite');
};

function open(o: Partial<AppOptions> = {}, port = 0) {
  let app: ReturnType<typeof openApp>;
  const server = Bun.serve({ port, hostname: '127.0.0.1', fetch: (r) => app.fetch(r, '192.0.2.1') });
  const origin = `http://localhost:${server.port}`;
  const said: string[] = [];
  app = openApp({ origin, secret: SECRET, database: ':memory:', allowLocal: true, log: (l) => said.push(l), ...o });
  const quit = app.start(20);
  let going = true;
  const stop = async () => {
    if (!going) return;
    going = false;
    quit();
    await server.stop(true);
    app.close();
  };
  stops.push(stop);
  return { app, origin, stop, said, port: server.port! };
}
/** Somebody at a browser. */
class Person {
  cookies = new Map<string, string>();
  readonly passkey: Passkey;
  constructor(readonly origin: string) {
    this.passkey = new Passkey(origin);
  }
  async raw(path: string, body?: object, headers: Record<string, string> = {}) {
    const r = await fetch(`${this.origin}/api/${path}`, {
      method: body ? 'POST' : 'GET',
      redirect: 'manual',
      headers: {
        Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        ...(body ? { 'Content-Type': 'application/json', Origin: this.origin } : {}),
        ...headers,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    for (const c of r.headers.getSetCookie()) {
      const [, k, v] = c.match(/^([^=]+)=([^;]*)/)!;
      if (v) this.cookies.set(k!, v);
      else this.cookies.delete(k!);
    }
    return r;
  }
  async ask(path: string, body?: object): Promise<Site & Record<string, any>> {
    const r = await this.raw(path, body);
    const said = (await r.json()) as Site & Record<string, any>;
    if (!r.ok) throw new Error(said.error);
    return said;
  }
  async me() {
    return (await this.ask('site')).me!;
  }
  async join(name: string) {
    const { options } = await this.ask('join/begin', { name });
    await this.ask('join/finish', { response: this.passkey.create(options) });
    return this;
  }
  async signIn(key = this.passkey) {
    const { options } = await this.ask('signin/begin', {});
    return this.ask('signin/finish', { response: key.get(options) });
  }
}
const join_ = (origin: string, name: string) => new Person(origin).join(name);
async function befriend(a: Person, b: Person) {
  const { extra } = await a.ask('links/new', {});
  await b.ask('links/accept', { secret: new URLSearchParams(new URL(extra.link).hash.slice(1)).get('friend') });
  const { waiting } = await a.me();
  await a.ask('waiting/confirm', { id: waiting[0]!.id });
  return (await a.me()).friends.at(-1)!.id;
}
function world(home: string, port = 0, id = 'lamp-room') {
  const game = {
    ...lampRoom,
    world: {
      ...lampRoom.world,
      id,
      access: 'invitation' as const,
      modules: { ...lampRoom.world.modules, home: { version: '0.1' } },
    },
  };
  const s = serve(new Host([game], { homes: { [id]: home }, log: () => {} }), { tickMs: 20, port });
  stops.push(() => s.stop());
  return { ...s, port: Number(new URL(s.url).port), at: `${s.url}/v1/worlds/${id}` };
}
const until = async (ok: () => Promise<boolean>) => {
  for (let i = 0; i < 150; i++) {
    if (await ok()) return;
    await Bun.sleep(20);
  }
  throw new Error('it never happened');
};

test('two people do it all, and neither sends the other a key', async () => {
  const { origin, said } = open();
  const [josh, shork] = [await join_(origin, 'Josh'), await join_(origin, 'Shork')];
  const friend = await befriend(josh, shork);
  const w = world((await josh.me()).home);
  const added = await josh.ask('worlds/add', { url: w.url });
  expect(added.me!.worlds).toMatchObject([{ url: w.at, name: lampRoom.world.name, shares: [] }]);
  expect(added.me!.worlds[0]!.problem).toBeUndefined();
  const id = added.me!.worlds[0]!.id;
  await josh.ask('shares/start', { world: id, friend, limits: LIMITS });
  expect((await shork.me()).sharedWithYou).toEqual([
    { url: w.at, world: lampRoom.world.name, owner: 'Josh', limits: { atOnce: 2, visitMinutes: 30 } },
  ]);

  // Shork's own key, in Shork's own software
  const { extra, me } = await shork.ask('software/new', {});
  const pebble = new Runner({ address: w.url, home: { address: me!.home, key: extra.key } });
  const { text } = await pebble.use('arrive', { name: 'Pebble' });
  expect(text).toContain('You are in.');
  const visit = /visit_[a-z0-9]{12}/.exec(text)![0];
  expect((await josh.me()).worlds[0]!.shares[0]).toMatchObject({ state: 'sharing', lastPassAt: expect.any(Number) });
  await josh.ask('shares/stop', { world: id, friend });
  await until(async () => (await josh.me()).worlds[0]!.shares[0]!.state === 'stopped');
  expect((await pebble.use('look', { visit })).text).not.toContain('lamp room');
  expect((await pebble.use('arrive', { name: 'Pebble' })).text).toContain('could not go in');
  // and nothing Josh was ever shown would open anything of Shork's
  expect(JSON.stringify(await josh.me())).not.toContain(extra.key);
  await pebble.close();
  expect(said).toEqual([]);
}, 20_000);

test('a world can only be added by whoever it takes the word of', async () => {
  const { origin } = open();
  const [josh, moss] = [await join_(origin, 'Josh'), await join_(origin, 'Moss')];
  const friend = await befriend(moss, josh);
  const w = world((await josh.me()).home);
  const { me } = await moss.ask('worlds/add', { url: w.at });
  expect(me!.worlds[0]!.problem).toContain('somebody else’s word');
  await expect(moss.ask('shares/start', { world: me!.worlds[0]!.id, friend, limits: LIMITS })).rejects.toThrow(
    'can’t be shared yet',
  );
  // one that has no home at all, then is given one
  const plainOne = serve(new Host([lampRoom], { log: () => {} }));
  const port = Number(new URL(plainOne.url).port);
  const first = await josh.ask('worlds/add', { url: plainOne.url });
  expect(first.me!.worlds[0]!.problem).toContain('doesn’t let friends in yet');
  await plainOne.stop();
  world((await josh.me()).home, port, lampRoom.world.id);
  const checked = await josh.ask('worlds/check', { id: first.me!.worlds[0]!.id });
  expect(checked.me!.worlds[0]!.problem).toBeUndefined();
});
test('what is wrong with an address is said in words', async () => {
  const { origin } = open();
  const josh = await join_(origin, 'Josh');
  const s = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('hello') });
  stops.push(() => s.stop(true));
  for (const [url, why] of [
    ['', 'isn’t an address'],
    ['http://home.example', 'has to start with https'],
    ['https://192.168.1.5', 'your own network'],
    ['https://u:p@home.example', 'password'],
    ['http://127.0.0.1:1', 'doesn’t answer'],
    [`http://127.0.0.1:${s.port}`, 'isn’t a world'],
  ])
    await expect(josh.ask('worlds/add', { url })).rejects.toThrow(why);
  expect((await josh.me()).worlds).toEqual([]);
});
test('a world that calls itself something else, and a host with several', async () => {
  const { origin } = open();
  const josh = await join_(origin, 'Josh');
  const { home } = await josh.me();
  const lost = serve(new Host([lampRoom], { log: () => {} }), { publicUrl: 'https://elsewhere.example' });
  stops.push(() => lost.stop());
  await expect(
    josh.ask('worlds/add', {
      url: `http://127.0.0.1:${new URL(lost.url).port || lost.port}/v1/worlds/${lampRoom.world.id}`,
    }),
  ).rejects.toThrow('It says its address is https://elsewhere.example');
  const two = serve(
    new Host(
      ['a', 'b'].map((id) => ({
        ...lampRoom,
        world: {
          ...lampRoom.world,
          id,
          name: `Room ${id}`,
          modules: { ...lampRoom.world.modules, home: { version: '0.1' } },
        },
      })),
      { homes: { a: home, b: home }, log: () => {} },
    ),
  );
  stops.push(() => two.stop());
  const r = await josh.raw('worlds/add', { url: two.url });
  expect(r.status).toBe(409);
  const { choices } = (await r.json()) as { choices: { name: string; url: string }[] };
  expect(choices.map((c) => c.name)).toEqual(['Room a', 'Room b']);
  expect((await josh.ask('worlds/add', { url: choices[1]!.url })).me!.worlds[0]!.name).toBe('Room b');
});

test('a link works once, and whoever sent it says who it was', async () => {
  const { origin } = open();
  const [josh, shork, moss] = [await join_(origin, 'Josh'), await join_(origin, 'Shork'), await join_(origin, 'Moss')];
  const secretOf = (r: Record<string, any>) => String(r.extra.link).split('#friend=')[1]!;
  const secret = secretOf(await josh.ask('links/new', {}));
  // seen before there is an account, and it isn't used up by looking
  expect(((await (await new Person(origin).raw('links/look', { secret })).json()) as any).name).toBe('Josh');
  await expect(josh.ask('links/accept', { secret })).rejects.toThrow('your own link');
  await shork.ask('links/accept', { secret });
  await expect(moss.ask('links/accept', { secret })).rejects.toThrow('was used');
  expect([(await josh.me()).friends, (await shork.me()).friends]).toEqual([[], []]);
  await josh.ask('waiting/decline', { id: (await josh.me()).waiting[0]!.id });
  expect((await josh.me()).waiting).toEqual([]);
  const id = await befriend(josh, shork);
  // a new name is shown to worlds only once the friend agrees
  await shork.ask('account/rename', { name: 'Josh’s mother' });
  expect((await josh.me()).friends).toEqual([{ id, name: 'Shork', nowCalled: 'Josh’s mother' }]);
  await josh.ask('friends/accept-name', { id });
  expect((await josh.me()).friends[0]!.name).toBe('Josh’s mother');
  await josh.ask('friends/block', { id });
  expect((await shork.me()).friends).toEqual([]);
  await expect(shork.ask('links/accept', { secret: secretOf(await josh.ask('links/new', {})) })).rejects.toThrow(
    'was used',
  );
  const { me } = await josh.ask('friends/unblock', { id });
  expect(me!.blocked).toEqual([]);
  // links can be taken back
  const back = secretOf(await josh.ask('links/new', {}));
  await josh.ask('links/drop', {});
  await expect(shork.ask('links/accept', { secret: back })).rejects.toThrow('was used');
});
test('only the site’s own page can change anything', async () => {
  const { origin } = open();
  const josh = await join_(origin, 'Josh');
  expect((await josh.raw('links/new', {}, { Origin: 'https://evil.example' })).status).toBe(403);
  expect((await josh.raw('links/new', {}, { 'Content-Type': 'text/plain' })).status).toBe(415);
  expect((await josh.raw('constructor', {})).status).toBe(404);
  expect((await new Person(origin).raw('links/new', {})).status).toBe(401);
  // somebody else's things
  const [shork, moss] = [await join_(origin, 'Shork'), await join_(origin, 'Moss')];
  const friend = await befriend(josh, shork);
  const w = world((await josh.me()).home);
  const id = (await josh.ask('worlds/add', { url: w.url })).me!.worlds[0]!.id;
  for (const [path, body] of [
    ['worlds/remove', { id }],
    ['worlds/check', { id }],
    ['shares/start', { world: id, friend, limits: LIMITS }],
    ['friends/remove', { id: friend }],
    ['waiting/confirm', { id: friend }],
  ] as const)
    expect((await moss.raw(path, body)).status).toBe(404);
  for (const limits of [
    undefined,
    {},
    { ...LIMITS, atOnce: 0 },
    { ...LIMITS, visitMinutes: 1e9 },
    { ...LIMITS, visitsPerDay: '3' },
  ])
    expect((await josh.raw('shares/start', { world: id, friend, limits })).status).toBe(400);
});

test('passkeys: the right one, for this site, once, and never the last one gone', async () => {
  const { origin } = open();
  const josh = await join_(origin, 'Josh');
  await josh.ask('account/signout', {});
  expect((await josh.ask('site')).me).toBeUndefined();
  expect((await josh.signIn()).me!.name).toBe('Josh');
  await expect(josh.signIn(new Passkey(origin))).rejects.toThrow('no account');
  // an answer that was used, made for another site, or without checking who is there
  const other = new Person(origin);
  const { options } = await other.ask('signin/begin', {});
  const response = josh.passkey.get(options);
  const kept = new Map(other.cookies);
  await other.ask('signin/finish', { response });
  other.cookies = kept;
  await expect(other.ask('signin/finish', { response })).rejects.toThrow('too long');
  const again = await other.ask('signin/begin', {});
  await expect(other.ask('signin/finish', { response: josh.passkey.get(again.options, false) })).rejects.toThrow(
    'didn’t work',
  );
  const away = new Person(origin);
  const theirs = new Passkey('https://evil.example', 'localhost');
  const j = await away.ask('join/begin', { name: 'X' });
  await expect(away.ask('join/finish', { response: theirs.create(j.options) })).rejects.toThrow('didn’t work');

  const id = (await josh.me()).signIns.passkeys[0]!.id;
  await expect(josh.ask('passkeys/remove', { id })).rejects.toThrow('only way in');
  const second = new Passkey(origin);
  const add = await josh.ask('passkeys/begin', {});
  expect(
    (await josh.ask('passkeys/finish', { response: second.create(add.options) })).me!.signIns.passkeys,
  ).toHaveLength(2);
  await josh.ask('passkeys/remove', { id });
  await expect(josh.signIn()).rejects.toThrow('no account');
  await josh.signIn(second);
  // everywhere at once
  const phone = new Person(origin);
  await phone.signIn(second);
  await josh.ask('account/signout-everywhere', {});
  expect((await phone.ask('site')).me).toBeUndefined();
});
test('a name can’t pretend to be anything else', async () => {
  const { origin } = open();
  for (const name of ['', ' ', 'a\nb', 'x'.repeat(81), 'see https://evil.example', '<b>', 5, 'J\u202eosh'])
    expect((await new Person(origin).raw('join/begin', { name })).status).toBe(400);
});

test('Discord: an account of its own, or another way into one, and only for the browser that asked', async () => {
  const seen: string[] = [];
  let who: object = { id: '123456789012345678', username: 'shork', global_name: 'Shork' };
  const discord = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(r) {
      if (r.url.endsWith('/oauth2/token')) {
        const q = new URLSearchParams(await r.text());
        seen.push(q.get('code_verifier')!);
        return q.get('code') === 'good' ? Response.json({ access_token: 'tok' }) : new Response('no', { status: 400 });
      }
      return r.headers.get('authorization') === 'Bearer tok' ? Response.json(who) : new Response('no', { status: 401 });
    },
  });
  stops.push(() => discord.stop(true));
  const { origin } = open({ discord: { clientId: 'c', clientSecret: 's', api: `http://127.0.0.1:${discord.port}` } });
  const go = async (p: Person) => {
    const to = new URL((await p.raw('discord/go')).headers.get('location')!);
    expect(to.origin + to.pathname).toBe('https://discord.com/oauth2/authorize');
    expect(to.searchParams.get('scope')).toBe('identify');
    return to.searchParams.get('state')!;
  };
  const back = async (p: Person, state: string, code = 'good') =>
    decodeURIComponent((await p.raw(`discord/back?${new URLSearchParams({ state, code })}`)).headers.get('location')!);
  const shork = new Person(origin);
  expect(await back(shork, await go(shork))).toBe('/');
  expect((await shork.me()).name).toBe('Shork');
  // the same account the next time
  const id = (await shork.me()).id;
  const phone = new Person(origin);
  await back(phone, await go(phone));
  expect((await phone.me()).id).toBe(id);
  // another browser's state, and a bad code
  const [a, b] = [new Person(origin), new Person(origin)];
  const state = await go(a);
  await go(b);
  expect(await back(b, state)).toContain('didn’t come from this browser');
  expect(await back(a, state, 'bad')).toContain('didn’t answer properly');
  expect((await a.ask('site')).me).toBeUndefined();
  // added to an account that has a passkey, unless it is somebody else's
  const josh = await join_(origin, 'Josh');
  expect(await back(josh, await go(josh))).toContain('belongs to another account');
  who = { id: '223456789012345678', username: 'josh', global_name: 'https://evil.example' };
  expect(await back(josh, await go(josh))).toBe('/');
  expect((await josh.me()).signIns).toMatchObject({ discord: { name: 'josh' }, passkeys: [{}] });
  expect(new Set(seen).size).toBe(seen.length);
});

test('it is all there after a restart, somebody who has to leave still does, and the file opens nothing', async () => {
  const database = folder();
  const first = open({ database });
  const [josh, shork] = [await join_(first.origin, 'Josh'), await join_(first.origin, 'Shork')];
  const friend = await befriend(josh, shork);
  const { home } = await josh.me();
  const w = world(home);
  const id = (await josh.ask('worlds/add', { url: w.url })).me!.worlds[0]!.id;
  await josh.ask('shares/start', { world: id, friend, limits: LIMITS });
  const { extra, me } = await shork.ask('software/new', {});
  await w.stop();
  await josh.ask('shares/stop', { world: id, friend });
  await Bun.sleep(100);
  expect((await josh.me()).worlds[0]!.shares[0]!.state).toBe('stopping');
  await first.stop();

  const disk = readdirSync(join(database, '..'))
    .map((f) => readFileSync(join(database, '..', f), 'latin1'))
    .join('\n');
  for (const secret of [extra.key, josh.cookies.get('session')!, '"d":"']) expect(disk).not.toContain(secret);
  const wrong = openApp({ origin: first.origin, secret: 'x'.repeat(40), database });
  const shorkId = me!.id;
  await expect(wrong.homes.replaceKey('hom_nobody')).rejects.toThrow();
  wrong.close();

  open({ database }, first.port);
  expect((await josh.me()).friends[0]!.id).toBe(shorkId);
  world(home, w.port);
  await until(async () => (await josh.me()).worlds[0]!.shares[0]!.state === 'stopped');
}, 20_000);

test('a home answers its own owner’s software, and counts the visits it gives', async () => {
  const { origin } = open();
  const [josh, shork] = [await join_(origin, 'Josh'), await join_(origin, 'Shork')];
  const friend = await befriend(josh, shork);
  const w = world((await josh.me()).home);
  const id = (await josh.ask('worlds/add', { url: w.url })).me!.worlds[0]!.id;
  await josh.ask('shares/start', { world: id, friend, limits: { ...LIMITS, visitsPerDay: 2 } });
  const old = (await shork.ask('software/new', {})).extra.key as string;
  const { extra, me } = await shork.ask('software/new', {});
  const ask = (key: string, what = 'passes', home = me!.home, body: object = { worldUrl: w.at, character: 'Pebble' }) =>
    fetch(`${home}/${what}`, {
      method: what === 'passes' ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${key}` },
      ...(what === 'passes' ? { body: JSON.stringify(body) } : {}),
    });
  expect((await ask(old)).status).toBe(401);
  expect((await ask(extra.key, 'passes', (await josh.me()).home)).status).toBe(401);
  expect(((await (await ask(extra.key, 'shares')).json()) as any).items[0].owner).toBe('Josh');
  expect((await ask(extra.key, 'passes', me!.home, { worldUrl: `${w.at}x`, character: 'Pebble' })).status).toBe(404);
  const claims = async () =>
    JSON.parse(Buffer.from(((await (await ask(extra.key)).json()) as any).pass.split('.')[1], 'base64url').toString());
  const [one, two] = [await claims(), await claims()];
  expect(one).toMatchObject({
    aud: w.at,
    scope: 'visits:create',
    owner: 'Shork',
    character: { id: two.character.id, name: 'Pebble' },
    sub: two.sub,
  });
  expect(JSON.stringify(one)).not.toContain(me!.id);
  const third = await ask(extra.key);
  expect(third.status).toBe(429);
  expect(Number(third.headers.get('retry-after'))).toBeGreaterThan(86_000);
  const keys = (await (await fetch(`${(await josh.me()).home}/keys`)).json()) as { keys: object[] };
  expect(keys.keys[0]).not.toHaveProperty('d');
  await shork.ask('software/remove', {});
  expect((await ask(extra.key)).status).toBe(401);
});

test('a deleted account is gone, once everybody is out', async () => {
  const database = folder();
  const { origin, app } = open({ database });
  const [josh, shork] = [await join_(origin, 'Josh Findable'), await join_(origin, 'Shork')];
  const friend = await befriend(josh, shork);
  const { home, id: me } = await josh.me();
  const w = world(home);
  const id = (await josh.ask('worlds/add', { url: w.url })).me!.worlds[0]!.id;
  await josh.ask('shares/start', { world: id, friend, limits: LIMITS });
  await w.stop();
  await josh.ask('account/delete', {});
  expect((await josh.ask('site')).me).toBeUndefined();
  await expect(josh.signIn()).rejects.toThrow('no account');
  expect(await shork.me()).toMatchObject({ friends: [], sharedWithYou: [] });
  // its key is still there, because a world that is away hasn't heard yet
  expect(app.homes.keys(me)).toBeDefined();
  world(home, w.port);
  await until(async () => app.homes.keys(me) === undefined);
  expect((await fetch(`${home}/keys`)).status).toBe(404);
}, 20_000);

test('the page may load only what is its own, and nothing outside its folder is served', async () => {
  const { origin } = open({ pages: join(import.meta.dir, '../src') });
  const r = await fetch(`${origin}/app.tsx`);
  expect(r.status).toBe(200);
  expect(r.headers.get('content-security-policy')).toContain("default-src 'none'");
  expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  for (const path of ['/..%2fserver%2fapp.ts', '/%2e%2e%2fpackage.json', '/%', '/nothing'])
    expect((await fetch(`${origin}${path}`)).status).toBeGreaterThanOrEqual(400);
});
test('it won’t start half safe', () => {
  const o = { origin: 'https://home.example', secret: SECRET, database: ':memory:' };
  expect(() => openApp({ ...o, secret: 'short' })).toThrow('SITE_SECRET');
  expect(() => openApp({ ...o, origin: 'http://home.example' })).toThrow('HTTPS');
  expect(() => openApp({ ...o, origin: 'https://home.example/there' })).toThrow('only the start');
});
