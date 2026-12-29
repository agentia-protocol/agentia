/** Runs the site: bun run site. See ../README.md for its settings. */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { SqliteStore } from 'visit/store';
import { readDoors } from 'visit-examples/corridor/doors';
import { openApp } from './app.ts';

const env = process.env;
const port = Number(env.PORT ?? 4200);
const origin = env.SITE_URL ?? `http://localhost:${port}`;
const local = new URL(origin).hostname === 'localhost';
if (!local && !env.SITE_SECRET)
  throw new Error('Set SITE_SECRET to 32 characters or more, and keep it. Make one: openssl rand -hex 32');
if (!local && !origin.startsWith('https:'))
  throw new Error('SITE_URL has to be HTTPS. Passkeys and passes both need it.');
const database = env.SITE_DATABASE ?? join(import.meta.dir, '../data/site.sqlite');
mkdirSync(dirname(database), { recursive: true });

// on your own computer, with no list of doors, there are our example worlds to go to
const examples = local && !env.CORRIDOR_DOORS ? (await import('visit-examples/corridor/server')).examples() : undefined;
const hall = new SqliteStore(join(dirname(database), 'corridor.sqlite'));
const registry = new SqliteStore(join(dirname(database), 'registry.sqlite'));

const app = openApp({
  origin,
  database,
  // fine on your own computer, where nobody else can ask it for anything
  secret: env.SITE_SECRET ?? 'only for trying things out on this computer',
  allowLocal: local,
  hanging: examples?.doors ?? (env.CORRIDOR_DOORS ? readDoors(env.CORRIDOR_DOORS) : []),
  hallStore: hall,
  registryStore: registry,
  // on your own computer everybody is you
  keepers:
    local && !env.SITE_KEEPERS
      ? 'everybody'
      : (env.SITE_KEEPERS ?? '').split(',').flatMap((k) => k.trim().split('/h/').at(-1) || []),
  pages: join(import.meta.dir, '../dist'),
  ...(env.SITE_NAME ? { siteName: env.SITE_NAME } : {}),
  ...(env.CLIENT_ADDRESS_HEADER ? { clientAddressHeader: env.CLIENT_ADDRESS_HEADER } : {}),
  ...(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET
    ? { discord: { clientId: env.DISCORD_CLIENT_ID, clientSecret: env.DISCORD_CLIENT_SECRET } }
    : {}),
});
const stop = app.start();
const server = Bun.serve({
  port,
  hostname: env.HOST ?? (local ? '127.0.0.1' : '0.0.0.0'),
  // somebody may walk into the hall with a file to look like. Everything else is held to far less, in app.ts
  maxRequestBodySize: 21_000_000,
  // somebody in the hall is told what happens there as it happens, and may hear nothing for a while
  idleTimeout: 60,
  fetch: (req, s) => app.fetch(req, s.requestIP(req)?.address),
});
console.log(`The site is at ${origin}`);
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    stop();
    void server.stop(true).then(() => {
      app.close();
      hall.close();
      registry.close();
      void examples?.stop();
      process.exit(0);
    });
  });
