/**
 * Serves a corridor: bun run corridor [doors.yaml] [--local]. The file is a list of worlds (see doors.yaml). Without one, it starts our own example worlds on
 * this machine and hangs their doors. PORT, HOST and PUBLIC_URL say where it is. VISIT_KEEP=<file> keeps it through a restart. VISIT_CHALK=on lets
 * visitors leave a few words beside a door, which somebody should then look at. With --local, doors may lead to worlds on this machine, to try things out.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';
import { question } from 'visit/door';
import { Host } from 'visit/host';
import { serve } from 'visit/http';
import { radioRoom } from '../live-room/world.ts';
import { keptIn } from '../keep.ts';
import { readingRoom } from '../senses/world.ts';
import { lampRoom } from '../smallest/world.ts';
import { ferryLanding } from '../text-world/game.ts';
import { corridor } from './corridor.ts';
import { Doors, type Hanging } from './doors.ts';

/** Our example worlds, one of them behind a question. */
export function examples(port = 0) {
  const cellar = { ...lampRoom, world: { ...lampRoom.world, id: 'cellar', name: 'The Cellar', description: 'It is under something. There is a lamp.', owner: 'The visit examples', kinds: ['cellar'], access: 'invitation' as const, modules: { ...lampRoom.world.modules, door: { version: '0.1' } } } };
  const lamp = { ...lampRoom, world: { ...lampRoom.world, owner: 'The visit examples', kinds: ['room'], languages: ['en'] } }; const games = [ferryLanding(), readingRoom(), radioRoom(), lamp, cellar];
  const s = serve(new Host(games, { doors: { cellar: [{ id: 'q', locks: [question({ question: 'What do you need in a cellar?', answers: ['a lamp', 'lamp', 'light', 'a light'] })] }] } }), { port });
  return { ...s, doors: games.map((g): Hanging => ({ url: `${s.url}/v1/worlds/${g.world.id}`, settled: true })) };
}
export async function open(list: Hanging[], o: { port?: number; hostname?: string; publicUrl?: string; local?: boolean; keep?: string; chalk?: boolean; ownerPage?: boolean } = {}) {
  const port = o.port ?? 4100; const root = o.publicUrl ?? `http://${o.hostname ?? '127.0.0.1'}:${port}`; const doors = new Doors(list, { self: `${root}/v1/worlds/corridor`, ...(o.local ? { reach: { allowLocal: true } } : {}) });
  const kept = o.keep ? keptIn(o.keep) : undefined; await doors.look(); const host = new Host([corridor(doors, { ...(o.chalk ? { chalk: true } : {}) })], { log: console.error, ...kept });
  const s = serve(host, { port, ...(o.hostname ? { hostname: o.hostname } : {}), publicUrl: root, ...(o.ownerPage ? { ownerPage: true } : {}) }); const rest = doors.keepLooking();
  return { ...s, doors, stop: async () => { rest(); await s.stop(); kept?.store.close(); } };
}
if (import.meta.main) {
  const { values: { local }, positionals: [file] } = parseArgs({ args: process.argv.slice(2), allowPositionals: true, options: { local: { type: 'boolean' } } }); const { PORT, HOST: hostname, PUBLIC_URL: publicUrl, VISIT_KEEP: keep, VISIT_CHALK: chalk } = process.env;
  const own = file ? undefined : examples(); const s = await open(own?.doors ?? parse(readFileSync(file!, 'utf8')), { port: Number(PORT ?? 4100), ...(hostname ? { hostname } : {}), ...(publicUrl ? { publicUrl } : {}), local: !!local || !!own, ...(keep ? { keep } : {}), chalk: chalk === 'on', ownerPage: true });
  console.log(`The corridor is open at ${s.url}, with ${s.doors.up().length} doors.${own ? ' They lead to worlds on this machine.' : ''}`); console.log(`Who is in it, and showing them out: ${s.ownerLink()}\n(It works once, within an hour. Show it to nobody.)`);
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, async () => { await s.stop(); await own?.stop(); process.exit(0); });
}
