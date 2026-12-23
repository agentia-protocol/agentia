/**
 * A room with three ways in, and three who try them: bun run door. The locks are a code, a question with a yes from the owner after
 * it, and a rule of the owner's own, which is that it only opens to names with an even number of letters.
 */
import { approval, code, question, type Lock } from 'visit/door';
import { Host } from 'visit/host';
import { serve } from 'visit/http';
import { Runner } from 'visit/runner';
import { lampRoom } from '../smallest/world.ts';

/** Anything can be a lock, if it says what it takes and what it learns. */
const even: Lock = {
  kind: 'com.example/even_name', text: 'A name with an even number of letters', learns: ['The name of your character'], basis: 'even',
  begin: ({ character }) => (character.length % 2 ? { refused: `${character} has ${character.length} letters.` } : { open: {} }),
};
const say = (who: string, what: string) => console.log(`${who.padEnd(6)} ${what}`);
const world = { ...lampRoom.world, veiled: true, access: 'invitation' as const, modules: { ...lampRoom.world.modules, door: { version: '0.1' } } };
const host = new Host([{ ...lampRoom, world }], {
  log: () => {},
  doors: {
    [world.id]: [
      { id: 'code', locks: [code({ code: 'low-tide-7' })] },
      { id: 'ask', locks: [question({ question: 'What do you do with a lamp?', answers: ['turn it on', 'light it'] }), approval()] },
      { id: 'even', locks: [even], limits: { visitMinutes: 10 } },
    ],
  },
});
const server = serve(host, { tickMs: 50 });
const visitor = (way: string) => new Runner({ address: server.url, door: { way } });
const last = (text: string) => (text.includes('You are in.') ? 'is in the lamp room.' : `is at the door. ${/(?:wants|says): "[^"]*"/.exec(text)?.[0] ?? text}`);
const all = [visitor('code'), visitor('ask'), visitor('even'), visitor('even')] as const;
try {
  const arrive = async (r: Runner, name: string, answer?: string) => say(name, last((await r.use('arrive', { name, ...(answer ? { answer } : {}) })).text));
  await arrive(all[0], 'Pebble'); await arrive(all[0], 'Pebble', 'high-tide'); await arrive(all[0], 'Pebble', 'low-tide-7');
  await arrive(all[1], 'Grit', 'Light it!');
  const [asks] = host.doors.waiting(world.id); say('Owner', `sees that ${asks!.character} is waiting, and says yes.`); await host.doors.decide(world.id, asks!.id, true); await arrive(all[1], 'Grit');
  await arrive(all[2], 'Flint'); await arrive(all[3], 'Slates');
} finally { for (const r of all) await r.close(); await server.stop(); }
