/**
 * Serves a corridor: bun run corridor [doors.yaml] [--local]. The file is a list of worlds (see doors.yaml). Without one, it starts our own example worlds on
 * this machine and hangs their doors. PORT, HOST and PUBLIC_URL say where it is. VISIT_KEEP=<file> keeps it through a restart. VISIT_CHALK=on lets
 * visitors leave a few words beside a door, which somebody should then look at. With --local, doors may lead to worlds on this machine, to try things out.
 */
import { parseArgs } from 'node:util';
import { question } from 'visit/door';
import { Host, type Game } from 'visit/host';
import { serve } from 'visit/http';
import { radioRoom } from '../live-room/world.ts';
import { keptIn } from '../keep.ts';
import { readingRoom } from '../senses/world.ts';
import { lampRoom } from '../smallest/world.ts';
import { ferryLanding } from '../text-world/game.ts';
import { landingDoor } from '../door-models/landing.ts';
import { corridor } from './corridor.ts';
import { Doors, readDoors, type Hanging } from './doors.ts';

/** Our example worlds, one of them behind a question. */
export function examples(port = 0) {
  const cellar = { ...lampRoom, world: { ...lampRoom.world, id: 'cellar', name: 'The Cellar', description: 'It is under something. There is a lamp.', owner: 'The visit examples', kinds: ['cellar'], access: 'invitation' as const, modules: { ...lampRoom.world.modules, door: { version: '0.1' } } } };
  const lamp = { ...lampRoom, world: { ...lampRoom.world, owner: 'The visit examples', kinds: ['room'], languages: ['en'] } }; // one has a door made as a file, and the others say in words and colours what theirs look like. The lamp room says nothing, so it gets a plain one
  const games: Game[] = [
    { ...ferryLanding(), door: landingDoor }, { ...readingRoom(), door: { look: { description: 'A heavy green curtain, on brass rings.', shape: ['curtain'], colors: { leaf: '#2f5a43', frame: '#8c6f3f' } } } },
    { ...radioRoom(), door: { look: { description: 'A steel hatch with a wheel, painted grey more than once.', shape: ['hatch'], colors: { leaf: '#77828a', frame: '#4a5358', handle: '#b5482f' } } } }, lamp,
    { ...cellar, door: { look: { description: 'Two old boards that meet in the middle, with light between them.', shape: ['double', 'plain'], colors: { leaf: '#5b4632', frame: '#3a3027' } } } },
  ];
  const s = serve(new Host(games, { doors: { cellar: [{ id: 'q', locks: [question({ question: 'What do you need in a cellar?', answers: ['a lamp', 'lamp', 'light', 'a light'] })] }] } }), { port });
  return { ...s, doors: games.map((g): Hanging => ({ url: `${s.url}/v1/worlds/${g.world.id}`, settled: true })) };
}
export async function open(list: Hanging[], o: { port?: number; hostname?: string; publicUrl?: string; local?: boolean; keep?: string; chalk?: boolean; ownerPage?: boolean } = {}) {
  const port = o.port ?? 4100; const root = o.publicUrl ?? `http://${o.hostname ?? '127.0.0.1'}:${port}`; const doors = new Doors(list, { log: console.error, self: `${root}/v1/worlds/corridor`, ...(o.local ? { reach: { allowLocal: true } } : {}) });
  const kept = o.keep ? keptIn(o.keep) : undefined; await doors.look(); const host = new Host([corridor(doors, { ...(o.chalk ? { chalk: true } : {}) })], { log: console.error, ...kept });
  const s = serve(host, { port, ...(o.hostname ? { hostname: o.hostname } : {}), publicUrl: root, ...(o.ownerPage ? { ownerPage: true } : {}) }); const rest = doors.keepLooking();
  return { ...s, doors, stop: async () => { rest(); await s.stop(); kept?.store.close(); } };
}
if (import.meta.main) {
  const { values: { local }, positionals: [file] } = parseArgs({ args: process.argv.slice(2), allowPositionals: true, options: { local: { type: 'boolean' } } }); const { PORT, HOST: hostname, PUBLIC_URL: publicUrl, VISIT_KEEP: keep, VISIT_CHALK: chalk } = process.env;
  const own = file ? undefined : examples(); const s = await open(own?.doors ?? readDoors(file!), { port: Number(PORT ?? 4100), ...(hostname ? { hostname } : {}), ...(publicUrl ? { publicUrl } : {}), local: !!local || !!own, ...(keep ? { keep } : {}), chalk: chalk === 'on', ownerPage: true });
  console.log(`The corridor is open at ${s.url}, with ${s.doors.up().length} doors.${own ? ' They lead to worlds on this machine.' : ''}`); console.log(`Who is in it, and showing them out: ${s.ownerLink()}\n(It works once, within an hour. Show it to nobody.)`);
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, async () => { await s.stop(); await own?.stop(); process.exit(0); });
}
