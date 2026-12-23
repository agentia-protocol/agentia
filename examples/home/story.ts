/**
 * Two owners become friends, one of them visits the other's lamp room, and is shown out: bun run home.
 * Nobody sends anybody a key, and none is printed.
 */
import { Host } from '../../src/host.ts';
import { serve } from '../../src/http.ts';
import { Runner } from '../../src/runner.ts';
import { lampRoom } from '../smallest/world.ts';
import { openHomes } from './home.ts';

const homes = await openHomes(); const josh = await homes.addOwner('Josh'); const shork = await homes.addOwner('Shork');
const say = (who: string, what: string) => console.log(`${who.padEnd(6)} ${what}`);

// Josh's world takes the word of Josh's home, and of nobody else's
const world = { ...lampRoom.world, access: 'invitation' as const, modules: { ...lampRoom.world.modules, home: { version: '0.1' } } };
const server = serve(new Host([{ ...lampRoom, world }], { homes: { [world.id]: josh.address }, log: () => {} }), { tickMs: 50 }); const url = `${server.url}/v1/worlds/${world.id}`;
const pebble = new Runner({ address: server.url, home: { address: shork.address, key: shork.newSoftwareKey() } });
const arrive = async () => { const { text } = await pebble.use('arrive', { name: 'Pebble' }); say('Pebble', text.includes('You are in.') ? 'is in the lamp room.' : `stays outside: ${text.split('\n').at(-1)}`); return /visit_[a-z0-9]{12}/.exec(text)?.[0] ?? ''; };
try {
  josh.addWorld(url); await arrive();
  const link = josh.addFriend(); say('Josh', 'makes a link for a friend, and sends it to Shork.');
  shork.accept(link); say('Shork', 'opens it, and says yes.');
  const [asks] = josh.waiting(); say('Josh', `sees that ${asks!.name} said yes, and confirms that it is them.`); josh.confirm(asks!.id);
  josh.share(url, asks!.id, { atOnce: 1, visitMinutes: 30 }); say('Josh', 'shares the lamp room: one visit at once, for half an hour.');
  say('Shork', `can visit: ${shork.shares().map((s) => `${s.owner}'s world`).join(', ')}.`);
  const visit = await arrive(); if (!visit) throw new Error("the story went wrong: a friend didn't get in");
  const { text } = await pebble.use('act', { visit, item: 1 }); say('Pebble', `turns the lamp. ${/"(Click[^"]*)"/.exec(text)?.[1] ?? ''}`);
  const stopped = josh.stop(url, asks!.id); say('Josh', 'stops sharing.'); await stopped; say('Josh', `sees that it has ${josh.sharing()[0]!.state}: the world has confirmed it.`);
  const after = await pebble.use('look', { visit }); if (!/over|removed|shown out/i.test(after.text)) throw new Error('the story went wrong: the visit went on'); say('Pebble', 'was shown out.');
  if (await arrive()) throw new Error('the story went wrong: somebody got back in');
} finally { await pebble.close(); await server.stop(); await homes.stop(); }
