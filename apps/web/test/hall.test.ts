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
