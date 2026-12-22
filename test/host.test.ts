/** What the testing tool can't see from outside: time passing, and what a host does when things go wrong. */
import { expect, test } from 'bun:test';
import { ferryLanding } from '../examples/text-world/game.ts';
import { Host, type Game, type HostOptions } from '../src/host.ts';
import type { Event, World } from '../src/types.ts';

function open(o: HostOptions = {}, world: Partial<World> = {}, change: (g: Game) => Game = (g) => g) {
  let now = Date.parse('2026-12-22T09:00:00Z'); const host = new Host([change(ferryLanding({ world }))], { now: () => now, ...o });
  const arrive = (name = 'Pebble') => { const { body } = host.call({ operation: 'createVisit', world: 'landing', body: { agent: { detail: 'full' }, character: { name }, modules: { core: { version: '1.0' }, speech: { version: '0.1' }, intents: { version: '0.1' } } } }); return { world: 'landing', visit: body.visit.id as string, credential: body.accessToken as string }; };
  const act = (me: object, body: object, idempotencyKey?: string) => host.call({ operation: 'createAction', ...me, body, ...(idempotencyKey ? { idempotencyKey } : {}) });
  const events = (me: object, cursor = 'evt_0'): Event[] => host.call({ operation: 'listEvents', ...me, cursor, limit: 100 }).body.items;
  return { host, arrive, act, events, wait: (s: number) => { now += s * 1000; host.tick(); } };
}

test('VISIT-12: an idle visit ends on time, and no sooner', () => {
  const { host, arrive, act, wait } = open(); const me = arrive();
  wait(599); expect(host.call({ operation: 'getVisit', ...me }).body.status).toBe('active');
  act(me, { verb: 'wave', target: 'maud' }); wait(599); expect(host.call({ operation: 'getVisit', ...me }).body.status).toBe('active');
  wait(1); expect(host.call({ operation: 'getVisit', ...me }).body).toMatchObject({ status: 'ended', endReason: 'idle_timeout' });
});
test('a visit has a longest length', () => {
  const { host, arrive, wait } = open({}, { maxVisitSeconds: 700 }); const me = arrive();
  wait(500); host.call({ operation: 'getScene', ...me }); wait(200);
  expect(host.call({ operation: 'getVisit', ...me }).body.endReason).toBe('time_limit');
});
test('VISIT-9: a visit that is over can be read for an hour, and then not', () => {
  const { host, arrive, wait } = open(); const me = arrive(); host.call({ operation: 'endVisit', ...me });
  wait(3600); expect(host.call({ operation: 'getRecap', ...me }).status).toBe(200);
  wait(1); expect(host.call({ operation: 'getRecap', ...me }).status).toBe(404);
});
test('VISIT-11: nothing goes on after leaving', () => {
  const { host, arrive, act, events, wait } = open(); const me = arrive('Hasty'); const other = arrive('Witness');
  const bell = act(me, { verb: 'use', target: 'bell' }); act(me, { verb: 'say', arguments: { text: 'When is the ferry?' } }); const keep = act(me, { verb: 'keep', arguments: { action: { verb: 'look', target: 'river' } } });
  expect([bell.status, keep.body.status]).toEqual([202, 'running']);
  host.call({ operation: 'endVisit', ...me }); const from = events(other).at(-1)!; expect(from.type).toBe('departure');
  wait(60); expect(events(other, from.id)).toEqual([]);
});
test('ACTION-3: a repeated key costs nothing, and Maud answers once', () => {
  const { arrive, act, events, wait } = open(); const me = arrive(); const hello = { verb: 'say', arguments: { text: 'Hello.' } };
  const a = act(me, hello, 'k1'); const b = act(me, hello, 'k1'); wait(5);
  expect(b.body).toEqual(a.body); expect(a.body.remainingAllowance).toBe(19);
  expect(events(me).filter((e) => e.type === 'speech')).toHaveLength(1);
});
test('ACTION-5: what was pending follows', () => {
  const { host, arrive, act, events, wait } = open(); const me = arrive(); const a = act(me, { verb: 'use', target: 'bell' });
  expect(a.body.status).toBe('pending'); wait(3);
  expect(events(me).find((e) => e.type === 'action_updated')).toMatchObject({ actionId: a.body.id, actionStatus: 'done' });
  expect(host.call({ operation: 'getAction', ...me, action: a.body.id }).body.status).toBe('done');
});
test('a keep ends when the visitor goes somewhere else', () => {
  const { host, arrive, act } = open(); const me = arrive(); const a = act(me, { verb: 'keep', arguments: { action: { verb: 'look', target: 'river' } } });
  act(me, { verb: 'go', target: 'boathouse' });
  expect(host.call({ operation: 'getAction', ...me, action: a.body.id }).body.status).toBe('stopped');
});
test('INTENTS-5: a try goes no further than was allowed, and nothing happens first', () => {
  const { host, arrive, act, events } = open(); const me = arrive(); const other = arrive('Witness'); act(me, { verb: 'take', target: 'pebbles' }); const from = events(other).at(-1)?.id;
  const skim = (allowedEffects?: string[]) => act(me, { verb: 'try', arguments: { text: 'skim my pebble', ...(allowedEffects ? { allowedEffects } : {}) } }).body;
  for (const allowed of [undefined, [], ['stakes', 'external_effects'], ['everything']]) expect(skim(allowed)).toMatchObject({ status: 'refused', code: 'effect_not_allowed', neededEffects: ['irreversible'] });
  expect(events(other, from)).toEqual([]); expect(host.call({ operation: 'getScene', ...me }).body.summary).toContain('with a pebble');
  expect(skim(['irreversible'])).toMatchObject({ status: 'done' }); expect(host.call({ operation: 'getScene', ...me }).body.summary).not.toContain('with a pebble'); expect(skim(['irreversible'])).toMatchObject({ status: 'refused', code: 'not_now' });
});
test('INTENTS-4: what was tried is told to nobody else', () => {
  const { arrive, act, events } = open(); const me = arrive(); const other = arrive('Witness'); act(me, { verb: 'try', arguments: { text: 'hum a song about SECRETS' } }); act(me, { verb: 'try', arguments: { text: 'SECRETS' } });
  expect(events(other).at(-1)!.text).toBe('Pebble hums a tune.'); expect(JSON.stringify(events(other))).not.toContain('SECRETS');
});
test('a kind the world does not list is not taken, even by a game that could', () => {
  const { arrive, act } = open({}, { modules: { core: { version: '1.0' }, intents: { version: '0.2', kinds: ['look'] } } }); const me = arrive();
  for (const body of [{ verb: 'try', arguments: { text: 'hum' } }, { verb: 'keep', arguments: { action: { verb: 'look', target: 'river' } } }]) expect(act(me, body).body).toMatchObject({ status: 'refused', code: 'unsupported_action' });
  expect(act(me, { verb: 'look' }).body.status).toBe('done'); expect(act(me, { verb: 'keep', arguments: { action: { verb: 'try', arguments: { text: 'hum' } } } }).body.status).toBe('refused');
});
test('SCENE-6: what can be done is listed where it can be done, and only for whoever may', () => {
  const { host, arrive } = open(); const s = host.call({ operation: 'getScene', ...arrive() }).body;
  expect(s.self.verbs.map((v: { verb: string }) => v.verb)).toEqual(['look']); expect(s.things.find((t: { id: string }) => t.id === 'boathouse').verbs[0].verb).toBe('go');
  const plain = host.call({ operation: 'createVisit', world: 'landing', body: { character: { name: 'Core' } } }).body.scene; expect(plain.self.verbs).toBeUndefined();
});
test('a keep ends when what is tried takes the visitor somewhere else', () => {
  const { host, arrive, act } = open(); const me = arrive(); const a = act(me, { verb: 'keep', arguments: { action: { verb: 'look', target: 'river' } } }); const status = () => host.call({ operation: 'getAction', ...me, action: a.body.id }).body.status;
  act(me, { verb: 'try', arguments: { text: 'hum' } }); expect(status()).toBe('running'); act(me, { verb: 'try', arguments: { text: 'walk to the boathouse' } }); expect(status()).toBe('stopped');
});
test('EVENT-3: a visitor who fell too far behind is told', () => {
  const { arrive, act, events } = open({ eventsKept: 5 }); const me = arrive(); const other = arrive('Busy');
  for (let i = 0; i < 9; i++) act(other, { verb: 'wave', target: 'maud' });
  const got = events(me); expect(got[0]!.type).toBe('gap'); expect(got).toHaveLength(6);
  expect(events(me, got[0]!.id)).toEqual(got.slice(1)); expect(events(me, got[1]!.id).some((e) => e.type === 'gap')).toBe(false);
});
test('a host that breaks says so, and keeps what went wrong to itself', () => {
  const lines: string[] = []; const { arrive, act, host } = open({ log: (l) => lines.push(l) }, {}, (g) => ({ ...g, act: () => { throw new Error('secret path /etc'); } })); const me = arrive();
  const r = act(me, { verb: 'wave', target: 'maud' });
  expect([r.status, r.body.code]).toEqual([500, 'host_failed']); expect(JSON.stringify(r.body)).not.toContain('secret'); expect(lines[0]).toContain(r.requestId);
  expect(host.call({ operation: 'endVisit', ...me }).status).toBe(200);
});
test('too many calls are turned away, and leaving never is', () => {
  const { host, arrive, act, wait } = open({ limits: { visitCallsPerMinute: 3 } }); const me = arrive();
  for (let i = 0; i < 3; i++) expect(act(me, { verb: 'wave', target: 'maud' }).status).toBe(201);
  const r = act(me, { verb: 'wave', target: 'maud' }); expect(r).toMatchObject({ status: 429, retryAfterSeconds: 60 });
  wait(60); expect(act(me, { verb: 'wave', target: 'maud' }).status).toBe(201);
  act(me, { verb: 'look' }); act(me, { verb: 'look' }); expect(act(me, { verb: 'look' }).status).toBe(429); expect(host.call({ operation: 'endVisit', ...me }).status).toBe(200);
});
test('SPEECH-3: links and markup go no further', () => {
  const { arrive, act, events } = open(); const me = arrive(); const other = arrive('Witness'); const from = events(other).at(-1)?.id;
  for (const text of ['see https://example.com', '<b>hi</b>', 'a\u0000b']) expect(act(me, { verb: 'say', arguments: { text } }).body).toMatchObject({ status: 'refused', code: 'content_rejected' });
  expect(events(other, from)).toEqual([]);
});
