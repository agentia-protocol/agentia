/**
 * Serves the Ferry Landing, by day and by night. PORT sets the port, and HOST the address to listen on. With VISIT_HOME, the
 * address of your home (modules/home.md), only the friends you share it with get in, and whoever gets past the door you set there.
 * With VISIT_CODE, whoever has that code gets in, by the world's own door (modules/door.md).
 */
import { code } from 'visit/door';
import { Host } from 'visit/host';
import { serve } from 'visit/http';
import { ferryLanding, nightLanding } from './game.ts';

const { VISIT_HOME: home, VISIT_CODE: secret } = process.env;
const games = [ferryLanding(), nightLanding()].map((g) => (home || secret ? { ...g, world: { ...g.world, access: 'invitation' as const, modules: { ...g.world.modules, door: { version: '0.1' }, ...(home ? { home: { version: '0.1' } } : {}) } } } : g));
const { url } = serve(new Host(games, { log: console.error, ...(home ? { homes: Object.fromEntries(games.map((g) => [g.world.id, home])) } : {}), ...(secret ? { doors: Object.fromEntries(games.map((g) => [g.world.id, [{ id: 'code', locks: [code({ code: secret })] }]])) } : {}) }), { port: Number(process.env.PORT ?? 4100), hostname: process.env.HOST, publicUrl: process.env.PUBLIC_URL });
console.log(`The Ferry Landing is open at ${url}`);
