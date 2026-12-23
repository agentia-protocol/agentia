/**
 * One friend, invited once: bun run seal. They come back without the link, whoever else has it stays outside, and when the owner removes them
 * they can't return.
 */
import { Host } from 'visit/host';
import { serve } from 'visit/http';
import { invitationLink } from 'visit/owner';
import { Runner } from 'visit/runner';
import { newSeal } from 'visit/seal';
import { lampRoom } from '../smallest/world.ts';

const world = { ...lampRoom.world, access: 'invitation' as const, modules: { ...lampRoom.world.modules, seal: { version: '0.1' } } };
const host = new Host([{ ...lampRoom, world }], { log: () => {} });
const server = serve(host, { tickMs: 50 });
const owner = host.owner(world.id);
const at = `${server.url}/v1/worlds/${world.id}`;
const visitor = (seal: string, address = at) => new Runner({ address }, { seal });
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
  const link = invitationLink(at, key);
  console.log('Owner  invites Shork, once.');
  await arrive('Pebble', visitor(shork, link));
  await arrive('Grit', visitor(somebody, link));
  await arrive('Pebble', visitor(shork));
  owner.remove(invitation.id);
  console.log('Owner  removes Shork.');
  await arrive('Pebble', visitor(shork));
} finally {
  for (const r of all) await r.close();
  await server.stop();
}
