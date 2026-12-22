import { Host, type Game } from '../../src/host.ts';
import { serve } from '../../src/http.ts';

let lit = false;
const SAFE = { destructiveHint: false, openWorldHint: false };

export const lampRoom: Game = {
  world: {
    protocol: 'visit/1', id: 'lamp-room', name: 'The Lamp Room', description: 'One room with one lamp.', owner: 'You',
    open: true, access: 'anyone', idleTimeoutSeconds: 300, modules: { core: { version: '1.0' } },
    ruleCard: {
      appearanceChanges: 'never', conflict: 'none', atStake: 'nothing', retention: 'nothing', contentRating: 'general',
      audience: { access: 'none', recorded: false }, allowedMinds: ['ai', 'person', 'script', 'mixed'], externalEffects: 'none',
    },
  },
  verbs: ['use', 'look'],
  enter: (guest) => `${guest.name}, as you described yourself.`,
  scene: () => ({
    summary: `You're in a small room. The lamp is ${lit ? 'on' : 'off'}.`,
    self: { location: 'the lamp room', activity: 'standing' },
    beings: [],
    things: [{ id: 'lamp', name: 'the lamp', description: 'It has a pull cord.', verbs: [{ verb: 'use', hints: SAFE }] }],
    offers: [{ text: lit ? 'Turn the lamp off' : 'Turn the lamp on', action: { verb: 'use', target: 'lamp' }, hints: SAFE }],
  }),
  act: (_guest, action) => {
    if (action.verb === 'look') return { status: 'done', message: `The lamp is ${lit ? 'on' : 'off'}.` };
    if (action.target !== 'lamp') return { status: 'refused', code: 'unsupported_action', message: "There's only the lamp." };
    lit = !lit;
    return { status: 'done', message: `Click. The lamp is ${lit ? 'on' : 'off'}.` };
  },
  leave: () => ({ text: `You left the lamp ${lit ? 'on' : 'off'}.` }),
};

if (import.meta.main) console.log(serve(new Host([lampRoom]), { port: 4100 }).url);
