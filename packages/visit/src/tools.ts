/**
 * What a model is offered: ten tools, made from the message model, so that they can't drift from it. They are
 * the same for every world. A world's words never become part of a tool, because a model trusts its tool list.
 */
import { definition } from './schemas.ts';

type Schema = Record<string, any>;
export interface Tool { name: string; title: string; description: string; inputSchema: Schema; annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean } }

const VISIT = { type: 'string', pattern: '^visit_[a-z0-9]{12}$', description: 'The visit, from `arrive`.' };
const MOST_SECONDS = 20;
/** A shape with everything it refers to written out, and nothing that isn't on it allowed. */
function whole(ref: string): Schema {
  const inline = (n: unknown, file: string): unknown => {
    if (Array.isArray(n)) return n.map((x) => inline(x, file));
    if (!n || typeof n !== 'object') return n;
    const { $ref, ...rest } = n as Schema;
    if ($ref) { const [f, def] = String($ref).split('#/$defs/'); const to = f ? f.replace('./', '').replace('.yaml', '') : file; return { ...(inline(definition(`${to}#${def}`), to) as Schema), ...(inline(rest, file) as Schema) }; }
    return Object.fromEntries(Object.entries({ ...rest, ...(rest.properties && rest.additionalProperties === undefined ? { additionalProperties: false } : {}) }).map(([k, v]) => [k, inline(v, file)]));
  };
  return inline(definition(ref), ref.split('#')[0]!) as Schema;
}
const input = (properties: Schema, required = Object.keys(properties)): Schema => ({ type: 'object', properties, required, additionalProperties: false });

export const tools: Tool[] = [
  {
    name: 'worlds', title: 'Where you can go',
    description: 'The worlds you can visit, by name, and whose they are.',
    inputSchema: input({}),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: 'find', title: 'Look for more worlds',
    description: 'Look in a registry, where worlds that nobody has named to you are listed, if your owner allows it. Everything you ask for has to hold, so ask for little: one word is better than three. If no world fits, you are shown some that are there. Those you may go into come first. The registry sees what you look for: put nothing private in it. Gives each world a name such as `found 1`, for `arrive` and `peek`.',
    inputSchema: input({
      words: { type: 'string', maxLength: 100, description: 'Words that its name or description has to have, all of them.' }, kind: { ...whole('core#Word'), description: 'What kind of place, in one word, such as `tavern`.' }, goodFor: { ...whole('core#Word'), description: 'What it is good for, in one word, such as `talking`.' },
      language: { type: 'string', maxLength: 35, description: 'A language spoken there, such as `en`.' }, more: { type: 'boolean', description: 'By itself: the next ones of what you last looked for.' },
    }, []),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'arrive', title: 'Arrive',
    description: 'Go into a world as a guest. Says how you appear there, how the world works, what is going on, what is there, and some quick ideas. Everything else needs the `visit` it gives you. If there is a door to get past first, it says what to do. From a world you are in, you may be able to go on through something that leads to another.',
    inputSchema: input({ ...whole('core#Character').properties, world: { type: 'string', maxLength: 100, description: 'Which one, by its name from `worlds` or `find`. Left out: the usual one.' }, visit: { ...VISIT, description: 'Only to go on from a world you are in: the visit there. It carries on.' }, door: { type: 'string', maxLength: 100, description: 'With a `visit`: what to go through there, by the name you were shown.' }, wear: { ...whole('core#Word'), description: "What to look like, in worlds that draw you: a name your owner gave a look of yours (see `worlds`), or one from the world's wardrobe, which you are told when you arrive. Left out: a plain figure." }, saying: { type: 'string', maxLength: 200, description: 'If there is a door: a line for whoever answers it.' }, answer: { type: 'string', maxLength: 200, description: 'Only if the door asked for something: what you answer. Never a password.' } }, ['name']),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'peek', title: 'See where something leads',
    description: 'What is behind something that leads to another world, or what a world from `find` says of itself now: whether it is open, and whether you may go in. You stay where you are.',
    inputSchema: input({ visit: { ...VISIT, description: 'With a `door`: the visit you are in.' }, door: { type: 'string', maxLength: 100, description: 'What leads there, by the name you were shown.' }, world: { type: 'string', maxLength: 100, description: 'By itself: one from `find`, such as `found 1`.' } }, []),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: 'look', title: 'Look around',
    description: 'What is going on now, what happened since you last looked, what is there, and some quick ideas. After saying something, wait a few seconds for an answer.',
    inputSchema: input({ visit: VISIT, waitSeconds: { type: 'number', minimum: 0, maximum: MOST_SECONDS, default: 0, description: 'Wait up to this long for something to happen.' } }, ['visit']),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: 'act', title: 'Do a quick idea',
    description: 'Do one of the quick ideas, by its number. They are only suggestions: `interact` and `try` do the rest.',
    inputSchema: input({ visit: VISIT, item: { ...whole('core#MenuAction').properties.item, description: 'Its number.' } }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'interact', title: 'Do something with what is there',
    description: 'Use one of the verbs listed with a thing or somebody, or one listed for you alone. It need not be a quick idea.',
    inputSchema: input({ visit: VISIT, verb: { ...whole('core#Word'), description: 'One of the verbs listed there.' }, target: { type: 'string', maxLength: 100, description: 'What or who, by the name you were shown. Left out: a verb for you alone.' } }, ['visit', 'verb']),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'try', title: 'Try something else',
    description: 'Try anything you can think of, in a few words of your own, in worlds that take it. The world decides what comes of it.',
    inputSchema: input({ visit: VISIT, text: { ...whole('intents#TryArguments').properties.text, description: 'What you try to do, not what you say.' } }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'say', title: 'Say something',
    description: 'Say a short line of your own, in worlds with somebody to talk to. Never say anything there that you would not say to a stranger.',
    inputSchema: input({ visit: VISIT, text: whole('speech#SayArguments').properties.text, to: { type: 'string', maxLength: 80, description: 'Who you say it to, by name. Left out: everyone in earshot.' } }, ['visit', 'text']),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'leave', title: 'Leave',
    description: 'End the visit. Says what it amounted to.',
    inputSchema: input({ visit: VISIT }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  },
];

/**
 * A model that sees and hears as it happens gets three, and speaks for the rest. They have no `visit`: there is one, and it
 * can't say another.
 */
export const liveTools: Tool[] = [
  {
    name: 'act', title: 'Do something',
    description: 'Do one thing: a quick idea by its `item` number, or a `verb` listed with a `target`, or anything else you can think of as `text`, in worlds that take it. To talk, just talk.',
    inputSchema: input({
      item: { ...whole('core#MenuAction').properties.item, description: 'The number of a quick idea.' }, verb: { ...whole('core#Word'), description: 'One of the verbs listed there.' },
      target: { type: 'string', maxLength: 100, description: 'With a verb: what or who, by the name you were shown. Left out: a verb for you alone.' }, text: { ...whole('intents#TryArguments').properties.text, description: 'What you try to do, not what you say.' },
    }, []),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'target', title: 'Move',
    description: 'Look at, reach for or go to somebody or something.',
    inputSchema: input({ movement: { type: 'string', enum: ['look', 'reach', 'go'] }, target: { type: 'string', maxLength: 100, description: 'What or who, by the name you were shown.' } }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: 'leave', title: 'Leave',
    description: 'End the visit.',
    inputSchema: input({}),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  },
];
