/** The whole site, as people, worlds and visitors' software use it. */
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Host } from 'visit/host';
import { serve } from 'visit/http';
import { Runner } from 'visit/runner';
import { SqliteStore } from 'visit/store';
import { lampRoom } from 'visit-examples/smallest/world';
import { openApp, type AppOptions } from '../server/app.ts';
import type { Limits, Site } from '../src/snapshot.ts';
import { placeOf } from '../src/hall/place.ts';
import type { Look } from '../src/hall/seen.ts';
import { Stay } from '../src/hall/stay.ts';
import { landingDoor } from 'visit-examples/door-models/landing';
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
function world(home: string, port = 0, id = 'lamp-room', more: object = {}) {
  const game = {
    ...lampRoom,
    world: {
      ...lampRoom.world,
      id,
      access: 'invitation' as const,
      modules: { ...lampRoom.world.modules, home: { version: '0.1' } },
      ...more,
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
  expect((await pebble.use('arrive', { name: 'Pebble' })).text).toContain('takes an invitation');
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
  expect(await back(shork, await go(shork))).toBe('/home');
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
  expect(await back(josh, await go(josh))).toBe('/home');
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

const DOOR = { modules: { ...lampRoom.world.modules, home: { version: '0.1' }, door: { version: '0.1' } } };
const WAY = { atOnce: 1, visitMinutes: 20 };
const CODE = { ...WAY, locks: [{ kind: 'code', code: 'low-tide-7' }] };
/** Somebody with a world that has a door, and somebody who comes by with no home at all. */
async function withDoor(o: Partial<AppOptions> = {}) {
  const site = open(o);
  const josh = await join_(site.origin, 'Josh');
  const w = world((await josh.me()).home, 0, 'lamp-room', DOOR);
  const id = (await josh.ask('worlds/add', { url: w.url })).me!.worlds[0]!.id;
  const save = (ways: object[], shown = false) => josh.ask('doors/save', { world: id, shown, ways });
  const door = async () => (await josh.me()).worlds[0]!.door;
  let skipped = 0;
  /** Whoever was turned away waits a minute before knocking again. */
  const aMinuteLater = () => (skipped += 61_000);
  const stranger = () => {
    const r = new Runner({ address: w.url }, { now: () => Date.now() + skipped });
    stops.push(() => r.close());
    return async (answer?: string) => (await r.use('arrive', { name: 'Pebble', ...(answer ? { answer } : {}) })).text;
  };
  return { ...site, josh, w, id, save, door, stranger, aMinuteLater };
}

test('a stranger gets past a door that the owner set on the page, and out again when it changes', async () => {
  const { josh, w, id, save, door, stranger, aMinuteLater, said } = await withDoor();
  expect(await door()).toMatchObject({ has: true, ways: [], guests: [] });
  expect(await stranger()()).toContain('takes an invitation');
  await save([CODE]);
  const pebble = stranger();
  expect(await pebble()).toContain('What is the code?');
  expect(await pebble('high-tide')).toContain('It says: "That isn');
  expect(await pebble('low-tide-7')).toContain('You are in.');
  const [guest] = (await door()).guests;
  expect(guest).toMatchObject({ character: 'Pebble', way: 'The code', blocked: false });
  expect(guest).not.toHaveProperty('name');
  // the same way, saved again, shows nobody out
  const { ways } = await door();
  await save(ways, true);
  await Bun.sleep(100);
  const http = await fetch(`${w.url}/v1/worlds/lamp-room`);
  expect(http.status).toBe(200);
  expect((await door()).guests).toHaveLength(1);
  // out, and their key is no good any more
  await josh.ask('doors/remove-guest', { world: id, id: guest!.id });
  expect(await pebble()).toContain('can’t come in here');
  expect((await door()).guests[0]!.blocked).toBe(true);
  await josh.ask('doors/allow-guest', { world: id, id: guest!.id });
  aMinuteLater();
  expect(await pebble()).toContain('You are in.');
  await save([{ ...ways[0], locks: [{ kind: 'code', code: 'high-tide-8' }] }]);
  expect(await pebble('low-tide-7')).toContain('It says: "That isn');
  expect((await door()).guests).toEqual([]);
  expect(said).toEqual([]);
}, 20_000);
test('the owner says yes to somebody who waits, and nobody else can', async () => {
  const { josh, origin, id, save, door, stranger } = await withDoor();
  await save([{ ...WAY, locks: [{ kind: 'approval' }] }]);
  const [one, two] = [stranger(), stranger()];
  expect(await one()).toContain('has to say yes');
  expect(await two()).toContain('has to say yes');
  const { asking } = await door();
  expect(asking.map((a) => a.character)).toEqual(['Pebble', 'Pebble']);
  const moss = await join_(origin, 'Moss');
  expect((await moss.raw('doors/decide', { world: id, id: asking[0]!.id, yes: true })).status).toBe(404);
  expect((await moss.raw('doors/save', { world: id, ways: [] })).status).toBe(404);
  await josh.ask('doors/decide', { world: id, id: asking[0]!.id, yes: true });
  await josh.ask('doors/decide', { world: id, id: asking[1]!.id, yes: false });
  await expect(josh.ask('doors/decide', { world: id, id: asking[1]!.id, yes: true })).rejects.toThrow(
    'waiting any more',
  );
  expect(await one()).toContain('You are in.');
  expect(await two()).toContain('The owner said no');
});
test('the owner reads what a stranger said, and a knock that is taken back is gone from their page', async () => {
  const { w, save, door } = await withDoor();
  await save([{ ...WAY, locks: [{ kind: 'approval' }] }]);
  const at = `${w.url}/v1/worlds/lamp-room/knocks`;
  const body = JSON.stringify({ character: { name: 'Pebble' }, saying: 'I heard there is a lamp.' });
  const made = await fetch(at, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  expect(made.status).toBe(201);
  const { knock, knockToken } = (await made.json()) as any;
  expect((await door()).asking).toMatchObject([{ character: 'Pebble', saying: 'I heard there is a lamp.' }]);
  const gone = await fetch(`${at}/${knock.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${knockToken}` },
  });
  expect(gone.status).toBe(204);
  expect((await door()).asking).toEqual([]);
});
test('a friend sees a locked world, gets past its door in the browser, and then their character finds it', async () => {
  const { josh, origin, w, id, save } = await withDoor();
  const shork = await join_(origin, 'Shork');
  const friend = await befriend(josh, shork);
  await save([CODE]);
  expect((await shork.me()).openings).toEqual([]);
  await save([CODE], true);
  expect((await shork.me()).openings).toMatchObject([{ id, owner: 'Josh', locked: true, takes: ['The code'] }]);
  const { extra, me } = await shork.ask('software/new', {});
  const pebble = new Runner({ home: { address: me!.home, key: extra.key } });
  stops.push(() => pebble.close());
  expect((await pebble.use('worlds', {})).text).toContain('You have to get past its door first');

  const { page } = (await shork.ask('doors/open', { world: id })).extra;
  const cookie = (p: Person) => [...p.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  const look = (p?: Person) => fetch(page, p ? { headers: { Cookie: cookie(p) } } : {});
  // the page is Shork's alone, or a link to it would let somebody else open the door for them
  expect((await look()).status).toBe(404);
  expect((await look(josh)).status).toBe(404);
  const seen = await look(shork);
  // (a stricter one would keep the page from knowing its own button)
  expect(seen.headers.get('referrer-policy')).toBe('same-origin');
  const html = await seen.text();
  expect(html).toContain('Shork wants to go into');
  const r = await fetch(page, {
    method: 'POST',
    redirect: 'manual',
    headers: { Cookie: cookie(shork), Origin: origin },
    body: new URLSearchParams({ ask: /name="ask" value="([^"]+)"/.exec(html)![1]!, f_code: 'low-tide-7' }),
  });
  expect(r.status).toBe(303);
  expect((await shork.me()).openings).toMatchObject([{ locked: false, limits: { atOnce: 1, visitMinutes: 20 } }]);
  const { text } = await pebble.use('arrive', { name: 'Pebble', world: lampRoom.world.name });
  expect(text).toContain('You are in.');
  const visit = /visit_[a-z0-9]{12}/.exec(text)![0];
  // another code, and they are out until they have it
  await save([{ ...CODE, locks: [{ kind: 'code', code: 'high-tide-8' }] }], true);
  expect((await shork.me()).openings).toMatchObject([{ locked: true }]);
  await until(async () => !(await pebble.use('look', { visit })).text.includes('lamp room'));
  expect((await pebble.use('arrive', { name: 'Pebble' })).text).toContain('What is the code?');
  // no longer friends: it isn't there at all
  await josh.ask('friends/remove', { id: friend });
  expect((await shork.me()).openings).toEqual([]);
  expect((await shork.raw('doors/open', { world: id })).status).toBe(404);
  expect(w.at).toBeDefined();
}, 20_000);
test('what is secret in a door is kept closed, never shown again, and never sent to another address', async () => {
  const database = folder();
  const { origin, save, door, stop } = await withDoor({ database });
  const signIn = {
    kind: 'sign_in',
    issuer: 'https://id.example',
    name: 'The Dock',
    clientId: 'app',
    emails: ['a@dock.example'],
    domains: [],
  };
  await save([
    { ...WAY, locks: [{ kind: 'password', accounts: [{ name: 'maud', password: 'coiled-rope' }] }] },
    { ...WAY, locks: [{ ...signIn, clientSecret: 'very-secret-thing' }] },
    {
      ...WAY,
      locks: [{ kind: 'elsewhere', url: 'https://card.example/door', text: 'A library card', learns: ['Its number'] }],
    },
  ]);
  const { ways } = await door();
  expect(JSON.stringify(ways)).not.toMatch(/coiled-rope|very-secret-thing|hash/);
  // sent back as it was shown, it stays as it was
  await save(ways);
  expect((await door()).ways).toEqual(ways);
  await expect(
    save([ways[0]!, { ...ways[1], locks: [{ ...signIn, issuer: 'https://evil.example' }] }]),
  ).rejects.toThrow('client secret is needed');
  for (const [locks, why] of [
    [[{ kind: 'code', code: '123' }], 'at least 6'],
    [[{ kind: 'password', accounts: [{ name: 'maud', password: 'short' }] }], 'at least 8'],
    [[{ kind: 'password', accounts: [{ name: 'maud' }] }], 'needs a password'],
    [[{ kind: 'question', question: 'Who?', answers: [] }], 'needs an answer'],
    [[{ kind: 'discord', server: '123456', serverName: 'The Dock', roles: [] }], 'isn’t set up'],
    [[{ kind: 'elsewhere', url: 'http://card.example', text: 'x', learns: [] }], 'HTTPS'],
    [[{ kind: 'dance' }], 'can ask for'],
    [Array(6).fill({ kind: 'approval' }), 'is the most'],
  ] as const)
    await expect(save([{ ...WAY, locks }])).rejects.toThrow(why);
  await stop();
  const disk = readdirSync(join(database, '..'))
    .map((f) => readFileSync(join(database, '..', f), 'latin1'))
    .join('\n');
  expect(disk).not.toMatch(/coiled-rope|very-secret-thing|card\.example/);
  expect(origin).toBeDefined();
});
test('a removed world lets nobody in by its door, and whoever is inside goes', async () => {
  const { josh, id, w, save, stranger } = await withDoor();
  await save([{ ...WAY, locks: [] }]);
  const pebble = new Runner({ address: w.url });
  stops.push(() => pebble.close());
  const { text } = await pebble.use('arrive', { name: 'Pebble' });
  expect(text).toContain('You are in.');
  const visit = /visit_[a-z0-9]{12}/.exec(text)![0];
  await josh.ask('worlds/remove', { id });
  await until(async () => !(await pebble.use('look', { visit })).text.includes('lamp room'));
  expect(await stranger()()).toContain('takes an invitation');
});
test('the full check says what a world does wrong, and only its owner can ask for it', async () => {
  const { josh, origin, id, save, door } = await withDoor();
  await save([{ ...WAY, locks: [{ kind: 'approval' }] }]);
  const moss = await join_(origin, 'Moss');
  expect((await moss.raw('worlds/exam', { id })).status).toBe(404);
  expect((await josh.ask('worlds/exam', { id })).me!.worlds[0]!.exam).toMatchObject({ running: true });
  let exam = (await josh.me()).worlds[0]!.exam;
  for (let n = 0; n < 500 && exam?.running; n++) {
    await Bun.sleep(100);
    exam = (await josh.me()).worlds[0]!.exam;
  }
  const found = exam!.found as { passed: number; failed: object[]; notChecked: { rule: string }[] };
  expect(found.failed).toEqual([]);
  expect(found.passed).toBeGreaterThan(35);
  // its own knocks aren’t left for the owner
  expect((await door()).asking).toEqual([]);
}, 60_000);

/** A world of Josh's, with a door that looks like something. */
async function withWorld(origin: string, who: Person, more: object = {}, port = 0) {
  const { home } = await who.me();
  const game = {
    ...lampRoom,
    world: {
      ...lampRoom.world,
      modules: { ...lampRoom.world.modules, home: { version: '0.1' } },
      ...more,
    },
    door: landingDoor,
  };
  const s = serve(new Host([game], { homes: { [game.world.id]: home }, log: () => {} }), { tickMs: 20, port });
  stops.push(() => s.stop());
  const added = await who.ask('worlds/add', { url: s.url });
  const w = added.me!.worlds.find((x) => x.url === `${s.url}/v1/worlds/${game.world.id}`)!;
  expect(w.problem).toBeUndefined();
  return { s, id: w.id, url: w.url, hall: `${origin}/v1/worlds/corridor` };
}
test('somebody we don’t know gets a door without asking, and it comes down when they say', async () => {
  const file = folder();
  const first = open({ keepers: 'everybody', database: file });
  const { origin } = first;
  const [josh, moss] = [await join_(origin, 'Josh'), await join_(origin, 'Moss')];
  const { id, url, hall } = await withWorld(origin, josh);
  expect((await josh.me()).canHang).toBe(true);
  expect((await moss.raw('corridor/hang', { id })).status).toBe(404);
  const hung = async () => (await josh.me()).worlds[0]!.hung;
  expect((await josh.ask('corridor/hang', { id })).me!.worlds[0]!.hung).toEqual({ state: 'checking' });
  for (let n = 0; n < 500 && (await hung())?.state === 'checking'; n++) await Bun.sleep(100);
  expect(await hung()).toEqual({ state: 'up' });

  const me = await Stay.arrive(hall, 'Pebble');
  await me.act('go', 'wing_new');
  expect(placeOf(me.scene).bays).toMatchObject([{ name: lampRoom.world.name }]);
  await me.leave();
  // it is still there after a restart
  await first.stop();
  const again = open({ keepers: 'everybody', database: file }, first.port);
  for (let n = 0; n < 100 && (await hung())?.state !== 'up'; n++) await Bun.sleep(20);
  expect(await hung()).toEqual({ state: 'up' });
  expect(again.app.hall.doors.up().map((d) => d.url)).toEqual([url]);

  expect((await josh.ask('corridor/take-back', { id })).me!.worlds[0]!.hung).toBeUndefined();
  expect(again.app.hall.doors.up()).toEqual([]);
  // it was checked just now, so it goes up at once
  expect((await josh.ask('corridor/hang', { id })).me!.worlds[0]!.hung).toEqual({ state: 'up' });
  await josh.ask('worlds/remove', { id });
  expect(again.app.hall.doors.up()).toEqual([]);
  expect(first.said).toEqual([]);
}, 60_000);
test('no door for a world for adults, one that isn’t to be listed, or where nobody looks after the Corridor', async () => {
  const { origin } = open({ keepers: 'everybody' });
  const josh = await join_(origin, 'Josh');
  const adults = await withWorld(origin, josh, {
    id: 'adults',
    ruleCard: { ...lampRoom.world.ruleCard, contentRating: 'mature' },
  });
  await expect(josh.ask('corridor/hang', { id: adults.id })).rejects.toThrow('for adults');
  const secret = 'a'.repeat(30);
  const { home } = await josh.me();
  const w = world(home, 0, secret, { listed: false });
  const { me } = await josh.ask('worlds/add', { url: w.at });
  await expect(josh.ask('corridor/hang', { id: me!.worlds.find((x) => x.url === w.at)!.id })).rejects.toThrow(
    'isn’t to be listed',
  );

  const none = open({ keepers: ['own_nobody'] });
  expect(none.said).toEqual(['SITE_KEEPERS: there is no account own_nobody']);
  const moss = await join_(none.origin, 'Moss');
  const theirs = await withWorld(none.origin, moss);
  expect(await moss.me()).toMatchObject({ canHang: false });
  expect((await moss.me()).keeping).toBeUndefined();
  await expect(moss.ask('corridor/hang', { id: theirs.id })).rejects.toThrow('Nobody looks after');
});
test('what is reported is plain at once, and only a keeper sees it and decides', async () => {
  const file = folder();
  const before = open({ database: file });
  const keeper = await join_(before.origin, 'Josh');
  const { home } = await keeper.me();
  await before.stop();
  const w = serve(
    new Host(
      [
        {
          ...lampRoom,
          world: { ...lampRoom.world, modules: { ...lampRoom.world.modules } },
          door: landingDoor,
        },
      ],
      { log: () => {} },
    ),
  );
  stops.push(() => w.stop());
  const url = `${w.url}/v1/worlds/lamp-room`;
  const { origin, app } = open(
    { database: file, keepers: [home.split('/h/')[1]!], hanging: [{ url, settled: true }] },
    before.port,
  );
  await app.hall.lookAgain();
  const other = await join_(origin, 'Moss');
  const hall = `${origin}/v1/worlds/corridor`;
  const [a, b, c] = [
    await Stay.arrive(hall, 'Pebble'),
    await Stay.arrive(hall, 'Rude', '', { wear: 'fox' }),
    await Stay.arrive(hall, 'Fern'),
  ];
  await b.act('say', undefined, { text: 'something rude' });
  await a.look();
  const rude = placeOf(a.scene).figures.find((f) => f.name === 'Rude')!;
  expect(rude).toMatchObject({ reports: true, avatar: { sha256: expect.any(String) } });
  expect((await a.act('report', rude.id, { text: 'It was rude' })).ok).toBe(true);
  // to everybody, and once from each
  await c.look();
  expect(placeOf(c.scene).figures.find((f) => f.name === 'Rude')!.avatar).toBeUndefined();
  expect((await a.act('report', rude.id)).ok).toBe(false);

  await a.act('go', 'wing_long');
  const door = placeOf(a.scene).bays[0]!;
  const look = async () => (await other.ask(`corridor/doors/${door.id}`)) as unknown as Look;
  expect((await look()).model).toBeDefined();
  expect((await a.act('report', door.id, { text: 'see https://evil.example' })).ok).toBe(false);
  expect((await a.act('report', door.id)).ok).toBe(true);
  expect(await look()).toMatchObject({ name: lampRoom.world.name, shape: [], colors: {} });
  expect((await look()).model).toBeUndefined();

  expect((await other.me()).keeping).toBeUndefined();
  expect((await other.raw('corridor/decide', { about: url, what: 'fine' })).status).toBe(403);
  expect((await other.raw('corridor/undo', { url })).status).toBe(403);
  expect((await other.raw('corridor/see', { url })).status).toBe(403);
  // it is plain to everybody but whoever has to decide
  expect((await keeper.ask('corridor/see', { url })).extra.look.model).toBeDefined();
  expect((await look()).model).toBeUndefined();
  const { keeping } = await keeper.me();
  expect(keeping).toMatchObject({ waiting: 2, set: [] });
  expect(keeping!.reports.find((r) => r.kind === 'visitor')).toMatchObject({
    name: 'Rude',
    here: true,
    times: 1,
    kept: { words: ['It was rude'], lines: ['something rude'] },
  });

  // found to be fine: another report changes nothing while it looks the same
  await keeper.ask('corridor/decide', { about: url, what: 'fine' });
  expect((await look()).model).toBeDefined();
  await c.act('go', 'wing_long');
  await c.act('report', door.id);
  expect((await look()).model).toBeDefined();
  await keeper.ask('corridor/decide', { about: url, what: 'down' });
  expect((await other.raw(`corridor/doors/${door.id}`)).status).toBe(404);
  expect((await keeper.ask('corridor/undo', { url })).me!.keeping!.set).toEqual([]);
  for (let n = 0; n < 100 && !app.hall.doors.up().length; n++) await Bun.sleep(20);
  expect((await look()).model).toBeDefined();

  const { me } = await keeper.ask('corridor/decide', { about: rude.id, what: 'out' });
  expect(me!.keeping!.reports).toEqual([]);
  await expect(b.look()).rejects.toThrow();
}, 20_000);

test('the registry: any world that asks is in, a report changes nothing, and a keeper can take one out', async () => {
  const folder_ = folder();
  const kept = new SqliteStore(`${folder_}.registry`);
  const { origin, app, said } = open({ keepers: 'everybody', registryStore: kept });
  stops.push(() => kept.close());
  const base = `${origin}/v1/registry`;
  const about = await fetch(`${origin}/.well-known/visit`).then((r) => r.json());
  expect(about.versions[0].registryUrl).toBe(base);
  expect(await fetch(base).then((r) => r.json())).toMatchObject({ url: base, name: 'Doorhop', takesReports: true });
  // the hall is still there beside it
  expect((await fetch(`${origin}/v1/worlds/corridor`)).status).toBe(200);

  const at = (registries: string[]) => {
    const s = serve(new Host([{ ...lampRoom, world: { ...lampRoom.world, registries } }], { log: () => {} }));
    stops.push(() => s.stop());
    return `${s.url}/v1/worlds/lamp-room`;
  };
  const [url, other] = [at([base]), at([])];
  const post = (path: string, body: object) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then((r) => r.json());
  const [mine, theirs] = [await post('/listings', { url }), await post('/listings', { url: other })];
  await app.registry.idle();
  const find = async () => ((await fetch(`${base}/listings`).then((r) => r.json())) as { items: any[] }).items;
  expect((await find()).map((l) => l.url)).toEqual([url]);
  expect(await fetch(`${base}/listings/${theirs.id}`).then((r) => r.json())).toMatchObject({ reason: 'not_asked' });

  const pebble = new Runner(
    { registry: base, limits: { wander: 'open' } },
    { reach: { allowLocal: true }, sleep: async () => {} },
  );
  stops.push(() => pebble.close());
  expect((await pebble.use('find')).text).toContain('found 1: "The Lamp Room"');
  expect((await pebble.use('arrive', { name: 'Pebble', world: 'found 1' })).text).toContain('You are in.');

  await post(`/listings/${mine.id}/reports`, { reason: 'misleading', text: 'There is no lamp.' });
  expect(await find()).toHaveLength(1);
  const josh = await join_(origin, 'Josh');
  expect((await josh.me()).keeping!.reports).toMatchObject([
    { about: mine.id, kind: 'listing', times: 1, kept: { url, words: ['misleading: There is no lamp.'] } },
  ]);
  await expect(josh.ask('corridor/decide', { about: mine.id, what: 'plain' })).rejects.toThrow('missing');
  const { me } = await josh.ask('corridor/decide', { about: mine.id, what: 'down' });
  expect(me!.keeping).toMatchObject({ reports: [], unlisted: [url] });
  expect(await find()).toEqual([]);
  expect((await josh.ask('registry/allow', { url })).me!.keeping!.unlisted).toEqual([]);
  await app.registry.idle();
  expect(await find()).toHaveLength(1);
  await expect(josh.ask('registry/remove', { url: 'nonsense' })).rejects.toThrow('full address');
  expect((await josh.ask('registry/remove', { url })).me!.keeping!.unlisted).toEqual([url]);
  expect(said).toEqual([]);

  const none = open();
  expect(await fetch(`${none.origin}/v1/registry`).then((r) => r.json())).toMatchObject({ takesReports: false });
  const moss = await join_(none.origin, 'Moss');
  for (const path of ['registry/remove', 'registry/allow']) expect((await moss.raw(path, { url })).status).toBe(403);
}, 60_000);
test('the hall is in the site’s own registry, and passes its test without the limit at its door being lifted', async () => {
  const { origin, app, said } = open();
  const url = `${origin}/v1/worlds/corridor`;
  expect(await fetch(url).then((r) => r.json())).toMatchObject({ registries: [`${origin}/v1/registry`] });
  const { id } = app.registry.look(url);
  await app.registry.idle();
  const listing = app.registry.get(id);
  expect(listing).toMatchObject({ status: 'listed', world: { name: 'The Corridor', access: 'anyone' } });
  expect(listing.check!.passed).toBeGreaterThan(30);
  // somebody outside is still held to twelve a minute
  const arrive = () =>
    fetch(`${url}/visits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify({ character: { name: 'Crowd' } }),
    }).then((r) => r.status);
  const all = [];
  for (let i = 0; i < 14; i++) all.push(await arrive());
  expect(all.slice(0, 12)).toEqual(Array(12).fill(201));
  expect(all.slice(12)).toEqual([429, 429]);
  // and an AI with the strictest limits that may `wander` can go in
  const pebble = new Runner(
    { registry: `${origin}/v1/registry`, limits: { wander: 'open' } },
    { reach: { allowLocal: true }, sleep: async () => {} },
  );
  stops.push(() => pebble.close());
  expect((await pebble.use('find', { words: 'somewhere quiet to talk' })).text).toContain('"The Corridor"');
  expect((await pebble.use('peek', { world: 'found 1' })).text).toContain('To go in, `arrive`');
  expect(said).toEqual([]);
}, 90_000);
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
