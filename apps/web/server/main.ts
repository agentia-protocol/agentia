/** Runs the site: bun run site. See ../README.md for its settings. */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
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

const app = openApp({
  origin,
  database,
  // fine on your own computer, where nobody else can ask it for anything
  secret: env.SITE_SECRET ?? 'only for trying things out on this computer',
  allowLocal: local,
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
  maxRequestBodySize: 65_536,
  fetch: (req, s) => app.fetch(req, s.requestIP(req)?.address),
});
console.log(`The site is at ${origin}`);
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    stop();
    void server.stop().then(() => {
      app.close();
      process.exit(0);
    });
  });
