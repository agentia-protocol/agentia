/**
 * Serves the Ferry Landing, by day and by night. PORT sets the port, and HOST the address to listen on. It prints a link to
 * the page where you say who may come in. Press Enter for another. With VISIT_KEEP=<file>, all of that is still so after a
 * restart: whoever has that file, or the secret beside it, has the world. With VISIT_HOME, the address of your home
 * (modules/home.md), only the friends you share it with get in, and whoever gets past the door you set there. With
 * VISIT_CODE, whoever has that code gets in, by the world's own door (modules/door.md). With VISIT_LEADS_TO, the full address of
 * another world, a boat at the landing goes there (modules/places.md).
 */
import { createInterface } from 'node:readline';
import { code } from 'visit/door';
import { Host } from 'visit/host';
import { serve } from 'visit/http';
import { faults } from 'visit/schemas';
import { homepage } from '../../package.json';
import { landingDoor } from '../door-models/landing.ts';
import { keptIn } from '../keep.ts';
import { ferryLanding, nightLanding } from './game.ts';

const { VISIT_HOME: home, VISIT_CODE: secret, VISIT_KEEP: file, VISIT_LEADS_TO: onward } = process.env;
if (onward && faults('core#WorldUrl', onward).length) throw new Error('VISIT_LEADS_TO is the full address of a world, with /worlds/ in it and no key');
const ways = onward ? [{ name: 'the ferry boat', about: 'It is going somewhere else, if you want to come.', url: onward }] : [];
const kept: Partial<ReturnType<typeof keptIn>> = file ? keptIn(file) : {};
// (it keeps a list of who may come in, so it can't promise to keep nothing)
const world = file ? { ruleCard: { ...ferryLanding().world.ruleCard, retention: 'record' } } : {};
const games = [ferryLanding({ world, ways }), nightLanding({ world, ways })].map((g) => ({ ...g, door: landingDoor })).map((g) => (home || secret ? { ...g, world: { ...g.world, access: 'invitation' as const, modules: { ...g.world.modules, door: { version: '0.1' }, ...(home ? { home: { version: '0.1' } } : {}) } } } : g));
const host = new Host(games, { log: console.error, ...kept, ...(home ? { homes: Object.fromEntries(games.map((g) => [g.world.id, home])) } : {}), ...(secret ? { doors: Object.fromEntries(games.map((g) => [g.world.id, [{ id: 'code', locks: [code({ code: secret })] }]])) } : {}) });
const { url, ownerLink, stop } = serve(host, { port: Number(process.env.PORT ?? 4100), hostname: process.env.HOST, publicUrl: process.env.PUBLIC_URL, ownerPage: true, guideUrl: `${homepage.split('#')[0]}/blob/main/guides/sending-an-ai.md` });
console.log(`The Ferry Landing is open at ${url}`);
console.log(`Who may come in: ${ownerLink()}\n(It works once, within an hour. Show it to nobody.${process.stdin.isTTY ? ' Press Enter for another.' : ''})`);
if (process.stdin.isTTY) createInterface({ input: process.stdin }).on('line', () => console.log(ownerLink()));
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, async () => { await stop(); kept.store?.close(); process.exit(0); });
