/** The Corridor on the site, walked with the same code as the page has, by somebody with no account. */
import { afterAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { Box3 } from 'three';
import { radioRoom } from 'visit-examples/live-room/world';
import { examples } from 'visit-examples/corridor/server';
import type { Hanging } from 'visit-examples/corridor/doors';
import { Host } from 'visit/host';
import { serve } from 'visit/http';
import { openApp, type AppOptions } from '../server/app.ts';
import { drawDoor } from '../src/hall/doors3d.ts';
import { figureOf, paint } from '../src/hall/figure3d.ts';
import { placeOf } from '../src/hall/place.ts';
import type { Hall, Look } from '../src/hall/seen.ts';
import { AtDoor, lookAt, Stay } from '../src/hall/stay.ts';

const stops: (() => unknown)[] = [];
afterAll(async () => {
  for (const s of stops.reverse()) await s();
});
async function open(hanging: Hanging[], more: Partial<AppOptions> = {}) {
  let app: ReturnType<typeof openApp>;
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    idleTimeout: 60,
    fetch: (r) => app.fetch(r, '192.0.2.1'),
  });
  const origin = `http://localhost:${server.port}`;
  app = openApp({
    origin,
    secret: 's'.repeat(40),
    database: ':memory:',
    allowLocal: true,
    log: () => {},
    hanging,
    ...more,
  });
  await app.hall.lookAgain();
  const quit = app.start();
  stops.push(async () => {
    quit();
    await server.stop(true);
    app.close();
  });
  const get = async <T>(path: string) => (await fetch(`${origin}/api/${path}`)).json() as Promise<T>;
  return { origin, hall: `${origin}/v1/worlds/corridor`, get };
}

test('with no account: down a wing, through the door its world designed, and back to the same spot', async () => {
  const worlds = examples(0);
  stops.push(() => worlds.stop());
  const { origin, hall, get } = await open(worlds.doors);
  const front = await get<Hall>('corridor');
  expect(front.wings.map((w) => w.name)).toContain('the waterside wing');
  // the front step doesn't say which doors there are
  expect(JSON.stringify(front)).not.toContain('door_');

  const me = await Stay.arrive(hall, 'Pebble');
  const water = placeOf(me.scene).bays.find((b) => b.name === 'the waterside wing')!;
  expect(water.wing).toBe(true);
  expect((await me.act('go', water.id)).ok).toBe(true);
  const place = placeOf(me.scene);
  expect(place).toMatchObject({ kind: 'stretch', where: 'the waterside wing', on: true, back: true });
  const [bay] = place.bays;
  expect(bay).toMatchObject({ name: 'The Ferry Landing', wing: false });

  const look = await get<Look>(`corridor/doors/${bay!.id}`);
  expect(look).toMatchObject({ state: 'open', host: new URL(look.url).host });
  expect(look.model!.parts.some((p) => p.name === 'leaf')).toBe(true);
  const drawn = drawDoor(look);
  const { group } = drawn;
  const shut = new Box3().setFromObject(group);
  expect(shut.max.y).toBeLessThanOrEqual(3);
  expect(shut.max.x - shut.min.x).toBeLessThanOrEqual(3);
  drawn.open(1);
  group.updateMatrixWorld(true);
  expect(new Box3().setFromObject(group).max.z).toBeGreaterThan(shut.max.z + 0.5);

  const there = await lookAt(look.url);
  expect(there).toMatchObject({ name: 'The Ferry Landing', open: true, locked: false, people: true });
  const inside = await Stay.arrive(look.url, 'Pebble');
  expect(inside.scene.summary).toContain('landing');
  expect((await inside.leave()).text).not.toBe('');
  await me.look();
  expect(placeOf(me.scene).key).toBe(place.key);

  // somebody else in the hall, by any other software, is seen there
  const fern = await Stay.arrive(hall, 'Fern');
  await fern.act('go', water.id);
  await me.look();
  expect(placeOf(me.scene).figures.map((f) => f.name)).toEqual(['Fern']);
  await fern.leave();
  await me.leave();
  expect((await fetch(`${origin}/api/me`)).status).not.toBe(500);
});

test('somebody can be hidden, and then they are neither heard nor seen, and be shown again', async () => {
  const { hall, get } = await open([]);
  const me = await Stay.arrive(hall, 'Pebble');
  const them = await Stay.arrive(hall, 'Moss', '', { wear: (await get<Hall>('corridor')).wardrobe.figures[0]!.name });
  stops.push(
    () => me.leave(),
    () => them.leave(),
  );
  const heard: string[] = [];
  void me.follow(
    (e) => heard.push(e.text),
    () => {},
  );
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 100 && !ok(); i++) await Bun.sleep(20);
    expect(ok()).toBe(true);
  };
  const figure = async () => {
    await me.look();
    return placeOf(me.scene).figures[0]!;
  };
  const moss = await figure();
  expect(moss).toMatchObject({ name: 'Moss', hidden: false, reports: false, avatar: { sha256: expect.any(String) } });
  await them.act('say', undefined, { text: 'one' });
  await until(() => heard.includes('one'));

  expect((await me.act('mute', moss.id)).ok).toBe(true);
  expect(placeOf(me.scene).figures).toMatchObject([{ name: 'Moss', hidden: true }]);
  expect((await figure()).avatar).toBeUndefined();
  await expect(me.drawing(moss.id)).rejects.toThrow('They have gone');
  await them.act('say', undefined, { text: 'two' });

  expect((await me.act('unmute', moss.id)).ok).toBe(true);
  expect(await figure()).toMatchObject({ hidden: false, avatar: { sha256: moss.avatar!.sha256 } });
  await them.act('say', undefined, { text: 'three' });
  await until(() => heard.includes('three'));
  expect(heard).not.toContain('two');
  // nobody looks at reports here, so there is no such thing
  expect((await me.act('report', moss.id)).ok).toBe(false);
});
test('a locked door is knocked at from the hall, and says why not', async () => {
  const worlds = examples(0);
  stops.push(() => worlds.stop());
  const cellar = worlds.doors.find((d) => d.url.endsWith('/cellar'))!;
  expect((await lookAt(cellar.url)).locked).toBe(true);
  const door = await AtDoor.knock(cellar.url, 'Pebble');
  expect(door.now.ask!.text).toContain('cellar');
  const [field] = door.now.ask!.fields;
  expect((await door.answer({ [field!.name]: 'a spoon' })).ask!.problem).toBe('That isn’t the answer.');
  expect((await door.answer({ [field!.name]: 'a lamp' })).status).toBe('open');
  const inside = await Stay.arrive(cellar.url, 'Pebble', door.entry);
  expect(inside.scene.things.map((t) => t.id)).toEqual(['lamp']);
  await inside.leave();
});

test('a world whose door file isn’t what it said gets a plain door, and nobody is told of a door that isn’t there', async () => {
  const room = radioRoom();
  const bad = { ...room, door: { look: { description: 'A door.' }, model: new TextEncoder().encode('not a door') } };
  const s = serve(new Host([bad]), { port: 0 });
  stops.push(() => s.stop());
  const { hall, get, origin } = await open([{ url: `${s.url}/v1/worlds/${room.world.id}`, settled: true }]);
  const me = await Stay.arrive(hall, 'Pebble');
  await me.act('find', undefined, { text: 'the radio room' });
  const [bay] = placeOf(me.scene).bays;
  const look = await get<Look>(`corridor/doors/${bay!.id}`);
  expect(look.model).toBeUndefined();
  expect(look.description).toBe('A door.');
  expect(drawDoor(look).group.children.length).toBeGreaterThan(0);
  expect((await fetch(`${origin}/api/corridor/doors/door_nothing`)).status).toBe(404);
  await me.leave();
});

test('only the hall may call other addresses, and the page with accounts on it may not', async () => {
  const { origin } = await open([], { pages: join(import.meta.dir, '..') });
  const rules = async (path: string) => (await fetch(origin + path)).headers.get('Content-Security-Policy') ?? '';
  const [hall, home] = [await rules('/'), await rules('/home')];
  expect(hall).toContain("connect-src 'self' https:");
  expect(home).toContain("connect-src 'self';");
  for (const r of [hall, home]) expect(r).toContain("script-src 'self';");
});

test('two people come as something, see each other and themselves, and a file is only taken where files belong', async () => {
  const { origin, hall, get } = await open([]);
  const { wardrobe } = await get<Hall>('corridor');
  const [fox] = wardrobe.figures;
  expect(fox).toMatchObject({ name: 'fox', heightMeters: 0.62 });
  const tried = await figureOf(await (await fetch(`${origin}/api/corridor/wardrobe/fox`)).arrayBuffer());
  paint(tried, { coat: '#0000ff' });
  expect(new Box3().setFromObject(tried).max.y).toBeCloseTo(0.64, 1);
  expect((await fetch(`${origin}/api/corridor/wardrobe/constructor`)).status).toBe(404);

  const me = await Stay.arrive(hall, 'Rust', '', { wear: 'fox', colors: { coat: '#0000ff' }, heightMeters: 0.5 });
  expect(me.avatar).toMatchObject({ height: 0.5, note: '' });
  const tent = new File(['v -1 0 -1\nv 1 0 -1\nv 0 0 1\nv 0 2 0\nf 1 2 3\nf 1 4 2\nf 2 4 3\nf 3 4 1\n'], 'tent.obj');
  const other = await Stay.arrive(hall, 'Canvas', '', {
    own: true,
    file: tent,
    description: 'A tent.',
    heightMeters: 9,
  });
  expect(other.avatar!.note).toContain('you are 2.4 m tall');
  await me.look();
  const [seen] = placeOf(me.scene).figures;
  expect(seen).toMatchObject({ name: 'Canvas', avatar: { height: 2.4, about: 'A tent.' } });
  expect(new Box3().setFromObject(await figureOf(await me.drawing(seen!.id))).max.y).toBeCloseTo(2.4, 2);
  expect(new Box3().setFromObject(await figureOf(await me.drawing())).max.y).toBeCloseTo(0.51, 1);
  const odd = { own: true, file: new File(['hello'], 'me.glb'), description: 'Something.' };
  await expect(Stay.arrive(hall, 'X', '', odd)).rejects.toThrow("isn't a .glb");
  await other.leave();
  await expect(me.drawing(seen!.id)).rejects.toThrow();
  await me.leave();

  const big = await fetch(`${origin}/api/me`, { method: 'POST', body: 'x'.repeat(70_000) });
  expect(big.status).toBe(413);
});
