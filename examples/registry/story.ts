/** Worlds get into a registry, and a visitor finds one: bun run registry. Everything is on this machine. */
import { Host } from 'visit/host';
import { serve } from 'visit/http';
import type { Listing } from 'visit/registry';
import { lampRoom } from '../smallest/world.ts';
import { open } from './server.ts';

const registry = open();
const room = (id: string, name: string, more: object) => ({ ...lampRoom, world: { ...lampRoom.world, id, name, ...more } });
const quiet = room('lamp-room', 'The Lamp Room', { registries: [registry.url], kinds: ['room'], languages: ['en-GB'], goodFor: ['talking'] });
// its owner never asked for this
const shy = room('attic', 'The Attic', {});
const worlds = serve(new Host([quiet, shy], { log: () => {} }));
const at = (id: string) => `${worlds.url}/v1/worlds/${id}`;
const call = async (path: string, body?: object) => { const r = await fetch(`${registry.url}${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}); return { status: r.status, location: r.headers.get('location'), body: await r.json() }; };
const say = (l: Listing) => `${l.status}${l.reason ? `, because ${l.reason}. ${l.detail}` : ''}${l.check ? `. It was seen to keep ${l.check.passed} rules` : ''}`;
try {
  for (const id of ['lamp-room', 'attic']) {
    const asked = await call('/listings', { url: at(id) });
    console.log(`\nLook at ${id}, please.\n  ${say(asked.body)}`);
    await registry.registry.idle();
    console.log(`  Then: ${say(await fetch(asked.location!).then((r) => r.json()))}`);
  }
  const { items } = (await call('/listings?goodFor=talking&language=en&mind=ai')).body as { items: Listing[] };
  console.log(`\nA visitor looks for somewhere to talk, in English, that lets in an AI:`);
  for (const l of items) console.log(`  "${l.world!.name}", at ${new URL(l.url).host}. It says: "${l.world!.description}"`);
  const world = await fetch(items[0]!.url).then((r) => r.json());
  const arrived = await fetch(`${world.url}/visits`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify({ character: { name: 'Pebble' } }) }).then((r) => r.json());
  console.log(`  It reads the world's own description, and goes in. "${arrived.scene.summary}"`);
} finally { await worlds.stop(); await registry.stop(); }
