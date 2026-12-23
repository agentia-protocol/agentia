/**
 * Serves the Ferry Landing, by day and by night. PORT sets the port, and HOST the address to listen on. It prints a link to
 * the page where you say who may come in. Press Enter for another. With VISIT_KEEP=<file>, all of that is still so after a
 * restart: whoever has that file, or the secret beside it, has the world. With VISIT_HOME, the address of your home
 * (modules/home.md), only the friends you share it with get in, and whoever gets past the door you set there. With
 * VISIT_CODE, whoever has that code gets in, by the world's own door (modules/door.md). With VISIT_LEADS_TO, the full address of
 * another world, a boat at the landing goes there (modules/places.md).
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { code } from 'visit/door';
import { Host, type HostOptions } from 'visit/host';
import { serve } from 'visit/http';
import { faults } from 'visit/schemas';
import { SqliteStore } from 'visit/store';
import { homepage } from '../../package.json';
import { ferryLanding, nightLanding } from './game.ts';

const { VISIT_HOME: home, VISIT_CODE: secret, VISIT_KEEP: file, VISIT_LEADS_TO: onward } = process.env;
if (onward && faults('core#WorldUrl', onward).length) throw new Error('VISIT_LEADS_TO is the full address of a world, with /worlds/ in it and no key');
const ways = onward ? [{ name: 'the ferry boat', about: 'It is going somewhere else, if you want to come.', url: onward }] : [];
let kept: Pick<HostOptions, 'store' | 'secrets'> = {};
if (file) {
  process.umask(0o077);
  const beside = `${file}.secret`;
  // (never made anew beside a file that is there: nobody on its list could get in)
  if (!existsSync(beside)) { if (existsSync(file)) throw new Error(`${beside} is missing, and ${file} is no use without it`); writeFileSync(beside, randomBytes(32).toString('base64url'), { mode: 0o600, flag: 'wx' }); }
  kept = { store: new SqliteStore(file), secrets: [readFileSync(beside, 'utf8').trim()] };
}
// (it keeps a list of who may come in, so it can't promise to keep nothing)
const world = file ? { ruleCard: { ...ferryLanding().world.ruleCard, retention: 'record' } } : {};
const games = [ferryLanding({ world, ways }), nightLanding({ world, ways })].map((g) => (home || secret ? { ...g, world: { ...g.world, access: 'invitation' as const, modules: { ...g.world.modules, door: { version: '0.1' }, ...(home ? { home: { version: '0.1' } } : {}) } } } : g));
const host = new Host(games, { log: console.error, ...kept, ...(home ? { homes: Object.fromEntries(games.map((g) => [g.world.id, home])) } : {}), ...(secret ? { doors: Object.fromEntries(games.map((g) => [g.world.id, [{ id: 'code', locks: [code({ code: secret })] }]])) } : {}) });
const { url, ownerLink, stop } = serve(host, { port: Number(process.env.PORT ?? 4100), hostname: process.env.HOST, publicUrl: process.env.PUBLIC_URL, ownerPage: true, guideUrl: `${homepage.split('#')[0]}/blob/main/guides/sending-an-ai.md` });
console.log(`The Ferry Landing is open at ${url}`);
console.log(`Who may come in: ${ownerLink()}\n(It works once, within an hour. Show it to nobody.${process.stdin.isTTY ? ' Press Enter for another.' : ''})`);
if (process.stdin.isTTY) createInterface({ input: process.stdin }).on('line', () => console.log(ownerLink()));
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, async () => { await stop(); kept.store?.close(); process.exit(0); });
