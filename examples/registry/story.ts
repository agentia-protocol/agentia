/** Worlds get into a registry, and an agent finds one that nobody told it about: bun run registry. Everything is on this machine. */
import { Host } from 'visit/host';
import { serve } from 'visit/http';
import type { Listing } from 'visit/registry';
import { Runner } from 'visit/runner';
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
// (what its owner allows: to go into worlds that are open to anyone. `allowLocal`, because all of this is on one machine)
const pebble = new Runner({ registry: registry.url, limits: { wander: 'open' } }, { reach: { allowLocal: true } });
const visitOf = (text: string) => /Your visit is (visit_\w+)/.exec(text)![1]!;
/** The lines that this story is about. */
const use = async (tool: string, args: object, show: RegExp) => { const { text } = await pebble.use(tool, args); console.log(`\n${tool} ${JSON.stringify(args)}`); for (const l of text.split('\n').filter((x) => show.test(x))) console.log(`  ${l}`); return text; };
try {
  for (const id of ['lamp-room', 'attic']) {
    const asked = await call('/listings', { url: at(id) });
    console.log(`\nLook at ${id}, please.\n  ${say(asked.body)}`);
    await registry.registry.idle();
    console.log(`  Then: ${say(await fetch(asked.location!).then((r) => r.json()))}`);
  }
  console.log('\nPebble\'s owner says: find somewhere to talk, and tell me about it. Nobody names a world.');
  const visit = (await use('find', { goodFor: 'talking', language: 'en' }, /^- /)) && visitOf(await use('arrive', { name: 'Pebble', world: 'found 1' }, /^(You are in|The world|Now)/));
  await use('leave', { visit }, /^(You|What)/);
} finally { await pebble.close(); await worlds.stop(); await registry.stop(); }
