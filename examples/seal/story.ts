/**
 * One friend, invited once: bun run seal. They come back without the key, whoever else has it stays outside, and when the owner removes them
 * they can't return.
 */
import { Host } from 'visit/host';
import { serve } from 'visit/http';
import { Runner } from 'visit/runner';
import { newSeal } from 'visit/seal';
import { lampRoom } from '../smallest/world.ts';

const world = { ...lampRoom.world, access: 'invitation' as const, modules: { ...lampRoom.world.modules, seal: { version: '0.1' } } };
const host = new Host([{ ...lampRoom, world }], { log: () => {} });
const server = serve(host, { tickMs: 50 });
const owner = host.owner(world.id);
const visitor = (seal: string, invitation?: string) => new Runner({ address: server.url, ...(invitation ? { invitation } : {}) }, { seal });
const all: Runner[] = [];
/** Each time is a new run of the software, with nothing but its seal. */
const arrive = async (who: string, r: Runner) => {
  all.push(r);
  const { text } = await r.use('arrive', { name: who });
  console.log(`${who.padEnd(6)} ${text.includes('You are in.') ? 'is in the lamp room.' : `stays outside. ${text.split('\n')[0]}`}`);
};
try {
  const [shork, somebody] = [newSeal(), newSeal()];
  await arrive('Pebble', visitor(shork));
  const { invitation, key } = owner.invite('Shork');
  console.log('Owner  invites Shork, once.');
  await arrive('Pebble', visitor(shork, key));
  await arrive('Grit', visitor(somebody, key));
  await arrive('Pebble', visitor(shork));
  owner.remove(invitation.id);
  console.log('Owner  removes Shork.');
  await arrive('Pebble', visitor(shork));
} finally {
  for (const r of all) await r.close();
  await server.stop();
}
