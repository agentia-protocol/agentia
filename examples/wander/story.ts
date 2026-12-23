/**
 * An agent goes from one world to another: bun run wander. Its owner named one world, the Ferry Landing. Three boats are tied up there, and
 * each leads somewhere else: one is open, one is locked, and one goes to an address inside somebody's own network.
 */
import { code } from 'visit/door';
import { Host } from 'visit/host';
import { serve } from 'visit/http';
import { Runner } from 'visit/runner';
import { lampRoom } from '../smallest/world.ts';
import { ferryLanding } from '../text-world/game.ts';

const reef = { ...lampRoom, world: { ...lampRoom.world, id: 'reef', name: "Shork's Reef", description: 'Coral, and a lamp.', owner: 'Shork', access: 'invitation' as const, modules: { ...lampRoom.world.modules, door: { version: '0.1' } } } };
const others = serve(new Host([lampRoom, reef], { log: () => {}, doors: { reef: [{ id: 'code', locks: [code({ code: 'seaweed', text: 'The word that Shork told you' })] }] } }));
const to = (id: string) => `${others.url}/v1/worlds/${id}`;
const landing = serve(new Host([ferryLanding({ ways: [
  { name: 'the yellow boat', about: 'Small, with a lamp in the bow.', url: to('lamp-room') },
  { name: 'the blue boat', about: 'Hung with coral.', url: to('reef') },
  { name: 'the grey boat', about: 'It has no name on it.', url: 'https://192.168.1.1/v1/worlds/router' },
] })], { log: () => {} }));
// (`allowLocal`, because all of these worlds are on this machine. Without it, only the public internet)
const pebble = new Runner({ address: landing.url, limits: { wander: 'knock' } }, { reach: { allowLocal: true } });
const visitOf = (text: string) => /Your visit is (visit_\w+)/.exec(text)![1]!;
/** The lines that this story is about. */
const use = async (tool: string, args: object, show: RegExp) => {
  const { text } = await pebble.use(tool, args);
  console.log(`\n${tool} ${JSON.stringify(args)}`);
  for (const l of text.split('\n').filter((x) => show.test(x))) console.log(`  ${l}`);
  return text;
};
try {
  const visit = visitOf(await use('arrive', { name: 'Pebble' }, /^You are in|leads to/));
  await use('peek', { visit, door: 'the yellow boat' }, /^(It|To go)/);
  const lamp = visitOf(await use('arrive', { name: 'Pebble', visit, door: 'the yellow boat' }, /^You are|^Now/));
  await use('leave', { visit: lamp }, /^(You|What)/);
  await use('arrive', { name: 'Pebble', visit, door: 'the blue boat' }, /door/);
  const there = visitOf(await use('arrive', { name: 'Pebble', visit, door: 'the blue boat', answer: 'seaweed' }, /^You are|^Now/));
  await use('leave', { visit: there }, /^(You|What)/);
  await use('arrive', { name: 'Pebble', visit, door: 'the grey boat' }, /./);
  await use('leave', { visit }, /^(You|What)/);
} finally { await pebble.close(); await landing.stop(); await others.stop(); }
