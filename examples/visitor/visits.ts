/**
 * Scripted visits to the Ferry Landing, with no AI model. Each one writes down everything it was told, with
 * ids and times replaced, so that the same visit over two connections can be compared line by line.
 */
import type { Connection } from '../../src/client.ts';
import type { Call, Event, Reply } from '../../src/types.ts';

export type Line = { said: string; heard: unknown };
type Say = (what: string, call: Omit<Call, 'world'>) => Promise<Reply>;
interface Tools { say: Say; connection: Connection; reconnect: () => Promise<Connection>; arrive: (name: string, modules?: string[]) => Promise<{ visit: string; credential: string }>; listen: (who: { visit: string; credential: string }, cursor: string, until: (e: Event) => boolean) => Promise<string>; key: (n: string) => string }

const item = (r: Reply, text: string) => { const m = r.body.scene?.menu ?? r.body.menu; const i = m.items.find((x: { text: string }) => x.text.startsWith(text)); if (!i) throw new Error(`"${text}" isn't on the menu`); return { menuId: m.id, item: i.number }; };

export const visits: Record<string, (t: Tools) => Promise<void>> = {
  async 'a whole visit'({ say, arrive, listen }) {
    const me = await arrive('Pebble');
    let r = await say('look around', { operation: 'getScene', ...me });
    r = await say('take a pebble', { operation: 'createAction', ...me, body: item(r, 'Take a pebble') });
    const from = r.body.scene.lastEventId;
    await say('ask Maud', { operation: 'createAction', ...me, body: { verb: 'say', arguments: { text: 'Whose cat is that?', recipientIds: ['maud'] } } });
    await listen(me, from, (e) => e.type === 'speech');
    r = await say('perch, or sit', { operation: 'createAction', ...me, body: { verb: ['perch', 'sit'], target: 'bench' } });
    r = await say('ring the bell', { operation: 'createAction', ...me, body: item(r, 'Ring the bell') });
    await listen(me, r.body.scene.lastEventId, (e) => e.type === 'action_updated');
    await say('see what came of it', { operation: 'getAction', ...me, action: r.body.id });
    await say('hum, which is on no menu', { operation: 'createAction', ...me, body: { verb: 'try', arguments: { text: 'hum a tune' } } });
    await say('skim the pebble, without saying that it may be lost', { operation: 'createAction', ...me, body: { verb: 'try', arguments: { text: 'skim my pebble over the river' } } });
    await say('do something impossible', { operation: 'createAction', ...me, body: { verb: 'juggle' } });
    await say('leave', { operation: 'endVisit', ...me });
    await say('read the recap', { operation: 'getRecap', ...me });
  },
  async 'sending things twice'({ say, arrive, key }) {
    const me = await arrive('Echo');
    const wave = { operation: 'createAction', ...me, idempotencyKey: key('wave'), body: { verb: 'wave', target: 'maud' } };
    await say('wave', wave); await say('wave, sent again', wave);
    await say('the same key for something else', { ...wave, body: { verb: 'sit', target: 'bench' } });
    const talk = { operation: 'createAction', ...me, idempotencyKey: key('talk'), body: { verb: 'say', arguments: { text: 'Hello.' } } };
    await say('say hello', talk); await say('say hello, sent again', talk);
    await say('say something new', { ...talk, idempotencyKey: key('more'), body: { verb: 'say', arguments: { text: 'Hello again.' } } });
    await say('leave', { operation: 'endVisit', ...me }); await say('leave, sent again', { operation: 'endVisit', ...me });
  },
  async 'picking too late'({ say, arrive }) {
    const me = await arrive('Slowcoach');
    const old = await say('look around', { operation: 'getScene', ...me });
    await say('go to the boathouse', { operation: 'createAction', ...me, body: item(old, 'Go to the boathouse') });
    await say('take a pebble, from the old menu', { operation: 'createAction', ...me, body: item(old, 'Take a pebble') });
    await say('something from a menu that never was', { operation: 'createAction', ...me, body: { menuId: 'menu_nothing', item: 1 } });
    await say('leave', { operation: 'endVisit', ...me });
  },
  async 'leaving in the middle'({ say, arrive }) {
    const me = await arrive('Hasty');
    await say('keep watching the river', { operation: 'createAction', ...me, body: { verb: 'keep', arguments: { action: { verb: 'look', target: 'river' } } } });
    await say('ring the bell', { operation: 'createAction', ...me, body: { verb: 'use', target: 'bell' } });
    await say('leave at once', { operation: 'endVisit', ...me });
    await say('ring it again', { operation: 'createAction', ...me, body: { verb: 'use', target: 'bell' } });
    await say('look around', { operation: 'getScene', ...me });
    await say('see how the visit stands', { operation: 'getVisit', ...me });
  },
  async 'losing the connection'(t) {
    const me = await t.arrive('Dropout');
    const r = await t.say('ask Maud', { operation: 'createAction', ...me, body: { verb: 'say', arguments: { text: 'Any tea?' } } });
    t.connection.close(); t.connection = await t.reconnect();
    await t.listen(me, r.body.scene.lastEventId, (e) => e.type === 'speech');
    await t.say('leave', { operation: 'endVisit', ...me });
  },
  async 'only watching'({ say, arrive }) {
    const me = await arrive('Moth@landing-at-night');
    await say('try to act', { operation: 'createAction', ...me, body: { verb: 'wave', target: 'maud' } });
    await say('leave', { operation: 'endVisit', ...me });
  },
  async 'asking for things that are wrong'({ say, arrive }) {
    await say('arrive with no name', { operation: 'createVisit', body: { character: {} } });
    await say('arrive with a short key', { operation: 'createVisit', idempotencyKey: 'short', body: { character: { name: 'X' } } });
    const me = await arrive('Clumsy');
    await say("use somebody else's token", { operation: 'getScene', ...me, credential: 'x'.repeat(43) });
    await say('use no token', { operation: 'getScene', visit: me.visit });
    await say('a visit that never was', { operation: 'getScene', ...me, visit: 'vis_nothing' });
    await say('an action with no verb', { operation: 'createAction', ...me, body: { target: 'bell' } });
    await say('events after one that never was', { operation: 'listEvents', ...me, cursor: 'evt_999' });
    await say('a recap too early', { operation: 'getRecap', ...me });
    await say('leave', { operation: 'endVisit', ...me });
  },
};

/** Makes one visit and writes it down. */
export async function record(name: string, open: () => Promise<Connection>): Promise<Line[]> {
  const lines: Line[] = []; const tidy = tidier(); const salt = crypto.randomUUID();
  let world = 'landing';
  const t: Tools = {
    connection: await open(), reconnect: open, key: (n) => `${n}-${salt}`,
    async say(what, call) {
      const r = await t.connection.call({ world, ...call });
      lines.push({ said: what, heard: tidy({ status: r.status, location: r.location, wait: r.retryAfterSeconds, body: r.body }) });
      return r;
    },
    async arrive(who, modules = ['core', 'speech', 'intents']) {
      const [name, at] = who.split('@'); if (at) world = at;
      const r = await t.say(`arrive as ${name}`, { operation: 'createVisit', idempotencyKey: t.key('arrive'), body: { agent: { mind: 'script', detail: 'full' }, character: { name }, modules: Object.fromEntries(modules.map((m) => [m, { version: m === 'core' ? '1.0' : '0.1' }])) } });
      if (r.status !== 201) throw new Error(`could not arrive: ${JSON.stringify(r.body)}`);
      return { visit: r.body.visit.id, credential: r.body.accessToken };
    },
    async listen(who, cursor, until) {
      let last = cursor; const heard: unknown[] = [];
      let enough = () => {}; const found = new Promise<void>((ok) => { enough = ok; });
      const f = await t.connection.follow({ operation: 'listEvents', world, ...who, cursor }, (e) => { heard.push(tidy(e)); last = e.id; if (until(e)) enough(); });
      if (f.reply.status !== 200) throw new Error(`could not follow: ${JSON.stringify(f.reply.body)}`);
      const late = setTimeout(() => { lines.push({ said: 'listen', heard: 'nothing came in 10 seconds' }); enough(); }, 10_000);
      await Promise.race([found, f.done]); clearTimeout(late); f.stop();
      lines.push({ said: 'listen', heard });
      return last;
    },
  };
  try { await visits[name]!(t); } finally { t.connection.close(); }
  return lines;
}

/** Replaces ids with the order they were first seen in, and drops what differs every time. */
function tidier() {
  const seen = new Map<string, string>();
  const walk = (v: unknown, k = ''): unknown => {
    if (Array.isArray(v)) return v.map((x) => walk(x));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([a, x]) => [a, walk(x, a)]));
    if (typeof v !== 'string') return v;
    if (/At$/.test(k)) return '<time>';
    if (k === 'code' || k === 'endReason') return v;
    if (k === 'requestId' || k === 'accessToken') return `<${k}>`;
    return v.replace(/\b(vis|act|menu)_[A-Za-z0-9_-]+/g, (id, kind) => { if (!seen.has(id)) seen.set(id, `<${kind} ${[...seen.values()].filter((x) => x.startsWith(`<${kind}`)).length + 1}>`); return seen.get(id)!; });
  };
  return walk;
}
