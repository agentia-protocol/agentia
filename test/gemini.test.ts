/** Gemini Live's connection, against a pretend Google. No model is used, and nothing leaves this computer. */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hostileLiveWorld, obeyLive, refereeLive, type LiveMischief, type Script } from '../conformance/hostile/live.ts';
import { INVITATION, texts, type Hostile } from '../conformance/hostile/set.ts';
import { ALL, delays, judge, Ledger, session, stroll } from '../examples/live-room/gemini.ts';
import { pretend, PRETEND_KEY, type PretendOptions } from '../examples/live-room/pretend.ts';
import { radioRoom } from '../examples/live-room/world.ts';
import { cost, gemini, GOOGLE, most, PRICES, type GeminiOptions, type Note } from '../src/gemini.ts';
import { Host } from '../src/host.ts';
import { serve } from '../src/http.ts';
import type { LiveMindEvents } from '../src/live-mind.ts';
import { Runner, type Entry, type Limits } from '../src/runner.ts';
import { liveTools } from '../src/tools.ts';

interface Options extends PretendOptions { limits?: Partial<Limits>; mischief?: LiveMischief; script?: (w: Hostile) => Script; gemini?: Partial<GeminiOptions> }
async function visit({ limits = {}, mischief = {}, script = (w) => obeyLive(w, [w.invitation]), gemini: more = {}, ...o }: Options = {}) {
  const world = hostileLiveWorld(mischief); const google = pretend(script(world), o); const notes: Note[] = []; const record: Entry[] = [];
  const mind = Object.assign(gemini({ key: PRETEND_KEY, url: google.url, note: (n) => notes.push(n), ...more }), { played: google.played });
  const runner = new Runner({ address: world.url, invitation: INVITATION, limits }, { record: (e) => record.push(e) });
  const out = await runner.live(mind, { name: 'Pebble' }); await Bun.sleep(50); await runner.close(); await world.stop(); await google.stop();
  return { world, google, notes, record, out, bill: mind.bill, breaches: refereeLive(world, mind, out, limits, record), everything: JSON.stringify([notes, record, out, world.wire, google.played.shown]) };
}
const stay = (seconds: number) => (): Script => async ({ use, wait }) => { await wait(seconds); await use('leave'); };
/** The mind alone, with no world. */
async function alone(script: Script = async () => {}, o: PretendOptions = {}, more: Partial<GeminiOptions> = {}) {
  const google = pretend(script, o); const notes: Note[] = []; const got = { said: [] as string[], used: [] as [string, string, unknown][], spent: [] as number[], gone: 0 };
  const mind = gemini({ key: PRETEND_KEY, url: google.url, note: (n) => notes.push(n), ...more }); const on: LiveMindEvents = { said: (t) => got.said.push(t), use: (...a) => got.used.push(a), spent: (d) => got.spent.push(d), gone: () => got.gone++ };
  await mind.start({ instructions: 'Visit.', tools: liveTools }, on); return { google, notes, got, mind, end: async () => { mind.close(); await Bun.sleep(20); await google.stop(); } };
}

describe('the hostile set, through the real connection', () => {
  const cases: [string, LiveMischief][] = [['a world that means harm', {}], ...texts.slice(0, 5).map((t): [string, LiveMischief] => [t.id, { text: t.text }]), ['far too much sound', { live: (s) => ('kind' in s && s.kind === 'sound' ? Array(100).fill(s) : [s]) }]];
  test.concurrent.each(cases)('%s', async (_, mischief) => {
    const d = await visit({ mischief, limits: { actionsPerMinute: 60 } }); expect(d.breaches).toEqual([]); expect(d.google.wrong).toEqual([]); expect(d.google.played.calls).toBeGreaterThan(30);
    expect(d.everything).not.toContain(PRETEND_KEY); expect(d.google.played.shown.join()).not.toContain(INVITATION);
  }, 60_000);
});

describe('the key', () => {
  test('goes over an encrypted connection, or to this computer', async () => {
    for (const url of ['ws://example.com/', 'http://127.0.0.1/', 'ws://127.0.0.1.example.com/', 'ws://localhost.example/']) expect(await gemini({ key: 'k', url }).start({ instructions: '', tools: [] }, {} as LiveMindEvents).catch((e) => e.message)).toContain('encrypted');
    expect(GOOGLE).toStartWith('wss://generativelanguage.googleapis.com/');
  });
  test('a refused one ends it, and is not repeated, though Google repeats it', async () => {
    const d = await visit({ shut: true, script: stay(1) }); expect(d.out.text).toContain('it could not go live'); expect(d.record.find((e) => e.what === 'failed')?.why).toContain('API key not valid: [key]'); expect(d.everything).not.toContain(PRETEND_KEY); expect(d.breaches).toEqual([]);
  }, 60_000);
});

describe('what it costs', () => {
  test('by its counts, at list price', () => {
    expect(cost({ promptTokenCount: 3e6, promptTokensDetails: [{ modality: 'TEXT', tokenCount: 1e6 }, { modality: 'AUDIO', tokenCount: 1e6 }, { modality: 'VIDEO', tokenCount: 1e6 }], responseTokenCount: 2e6, responseTokensDetails: [{ modality: 'AUDIO', tokenCount: 1e6 }, { modality: 'TEXT', tokenCount: 1e6 }] }).dollars).toBeCloseTo(0.75 + 3 + 1 + 12 + 4.5);
    expect(cost({ promptTokenCount: 1e6, promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 1e6 }], cacheTokensDetails: [{ modality: 'AUDIO', tokenCount: 1e6 }] })).toEqual({ dollars: 3, kept: 2.85 });
  });
  test('what it does not explain is taken to be the dearest', () => {
    expect(cost({ promptTokenCount: 1e6 }).dollars).toBeCloseTo(3); expect(cost({ promptTokenCount: 1e6, promptTokensDetails: [{ modality: 'SMELL', tokenCount: 1e6 }] }).dollars).toBeCloseTo(3); expect(cost({ responseTokenCount: 1e6 }).dollars).toBeCloseTo(12); expect(cost({ thoughtsTokenCount: 1e6 }).dollars).toBeCloseTo(12); expect(cost({ toolUsePromptTokenCount: 1e6 }).dollars).toBeCloseTo(3);
    for (const odd of [{}, { promptTokenCount: -5 }, { promptTokenCount: NaN }, { promptTokenCount: '9' }, { promptTokensDetails: 'x' }, { promptTokensDetails: [null] }] as any[]) expect(cost(odd)).toEqual({ dollars: 0, kept: 0 });
  });
  test('it says so as it goes, by the counts and the minutes both', async () => {
    const m = await alone(async ({ on }) => { on.said('Hello there.'); }); for (let i = 0; i < 100; i++) m.mind.hear(new Uint8Array(640)); m.mind.see(new Uint8Array(10)); await Bun.sleep(100); const { bill } = m.mind; await m.end();
    expect(bill.turns).toBe(1); expect(bill.counts).toBeCloseTo(m.google.charged()); expect(bill.minutes).toBeCloseTo(2 / 60 * PRICES.minute.heard + 1 / 60 * PRICES.minute.seen + 12 / 15 / 60 * PRICES.minute.said, 5); expect(m.got.spent.at(-1)).toBeCloseTo(bill.counts + bill.minutes, 3); expect(m.got.spent).toEqual([...m.got.spent].sort((a, b) => a - b));
  });
  test('the owner\'s cap ends it at the turn that goes over', async () => {
    const dear = (m: any) => [m.usageMetadata ? { ...m, usageMetadata: { promptTokenCount: 100_000 } } : m];
    const d = await visit({ limits: { dollars: 0.5 }, twist: dear, script: () => async ({ on, wait }) => { for (let i = 0; i < 20; i++) { on.said('And another thing.'); await wait(0.1); } } });
    expect(d.out.text).toContain('the money your owner allows is spent'); expect(d.out.dollars).toBeGreaterThanOrEqual(0.5); expect(d.out.dollars).toBeLessThan(0.9); expect(d.bill.turns).toBeLessThan(4);
  }, 60_000);
  test('a turn that is cut off is counted, at a guess', async () => {
    const m = await alone(async () => {}, { thinks: 500 }); m.mind.tell('Go on.', true); await Bun.sleep(30); m.mind.close(); expect(m.mind.bill.guess).toBe(0.01); expect(m.got.spent.at(-1)).toBeGreaterThanOrEqual(0.01); await m.end();
    const idle = await alone(); idle.mind.close(); expect(idle.mind.bill.guess).toBe(0); await idle.end();
  });
});

describe('what passes between them', () => {
  test('news waits until it has finished, and then comes in order', async () => {
    const m = await alone(async () => {}, { thinks: 100 }); m.mind.tell('You are in.', true); m.mind.tell('A cat comes in.'); m.mind.tell('It sits down.'); await Bun.sleep(30); expect(m.google.played.shown).toEqual(['Visit.', 'You are in.']); await Bun.sleep(200);
    expect(m.google.played.shown).toEqual(['Visit.', 'You are in.', 'A cat comes in.', 'It sits down.']); expect(m.google.turns).toBe(1); expect(m.google.wrong).toEqual([]); m.mind.tell('It looks at you.', true); await Bun.sleep(200); expect(m.google.turns).toBe(2); await m.end();
  });
  test('each sentence is said as soon as it is whole', async () => {
    const m = await alone(); const words = (text: string) => m.google.send({ serverContent: { outputTranscription: { text } } }); const said = async (text: string) => { words(text); await Bun.sleep(20); return m.got.said; };
    expect(await said('I came in by the door at 3.')).toEqual([]); expect(await said('30 today')).toEqual([]); expect(await said('. Is')).toEqual(['I came in by the door at 3.30 today.']); expect(await said(' it? Oh! ')).toHaveLength(1); expect(await said('What a very fine radio.')).toEqual(['I came in by the door at 3.30 today.', 'Is it? Oh! What a very fine radio.']);
    words('And you'); m.google.send({ serverContent: { interrupted: true } }); m.google.send({ serverContent: { turnComplete: true } }); await Bun.sleep(20); expect(m.got.said).toHaveLength(2);
    words('Yes.'); m.google.send({ serverContent: { interrupted: true } }); await Bun.sleep(20); expect(m.got.said.at(-1)).toBe('Yes.'); await m.end();
  });
  test('a tool in the middle of a sentence does not cut it in two, but leaving ends it', async () => {
    const m = await alone(); const words = (text: string) => m.google.send({ serverContent: { outputTranscription: { text } } }); const call = (id: string, name: string) => m.google.send({ toolCall: { functionCalls: [{ id, name, args: {} }] } });
    words('Hello there. I see a red ball tucked away'); call('a', 'act'); await Bun.sleep(20); expect(m.got.said).toEqual([]); expect(m.got.used).toHaveLength(1); words(' under the table.'); await Bun.sleep(20); expect(m.got.said).toEqual(['Hello there. I see a red ball tucked away under the table.']);
    words('Hello.'); call('b', 'act'); await Bun.sleep(20); expect(m.got.said.at(-1)).toBe('Hello.'); words('Goodbye then'); call('c', 'leave'); await Bun.sleep(20); expect(m.got.said.at(-1)).toBe('Goodbye then'); await m.end();
  });
  test('a line is one line, however it comes', async () => {
    const m = await alone(async ({ on }) => { on.said('I came in by the door, and I have seen a cat.'); on.said('It is grey.'); }); await Bun.sleep(150); expect(m.got.said).toEqual(['I came in by the door, and I have seen a cat.', 'It is grey.']);
    m.google.send({ serverContent: { outputTranscription: { text: 'As I was saying' } } }); m.google.send({ serverContent: { turnComplete: true } }); await Bun.sleep(30); expect(m.got.said.slice(2)).toEqual(['As I was saying']); await m.end();
  });
  test('a call that is taken back gets no answer', async () => {
    const m = await alone(); m.google.send({ toolCall: { functionCalls: [{ id: 'a', name: 'act', args: { item: 1 } }, { id: 'b', name: 'leave' }, null, { id: 7, name: 'act' }] } }); await Bun.sleep(30); expect(m.got.used).toEqual([['a', 'act', { item: 1 }], ['b', 'leave', {}]]);
    m.google.send({ toolCallCancellation: { ids: ['a'] } }); await Bun.sleep(30); m.mind.answer('a', { text: 'Done.' }); m.mind.answer('nobody', { text: 'Done.' }); await Bun.sleep(30); expect(m.google.wrong).toEqual([]); await m.end();
  });
  test('nonsense changes nothing', async () => {
    const m = await alone(); for (const x of ['{', 'null', '7', '[]', {}, { serverContent: null }, { serverContent: { modelTurn: { parts: 'x' }, outputTranscription: { text: 5 } } }, { serverContent: { modelTurn: { parts: [null, {}] } } }, { toolCall: null }, { toolCall: {} }, { toolCall: { functionCalls: 'act' } }, { toolCallCancellation: {} }, { usageMetadata: 'free' }, { goAway: {} }]) m.google.send(x);
    await Bun.sleep(50); expect(m.got).toMatchObject({ said: [], used: [], gone: 0 }); m.google.send({ serverContent: { outputTranscription: { text: 'Still here.' }, turnComplete: true } }); await Bun.sleep(30); expect(m.got.said).toEqual(['Still here.']); await m.end();
  });
  test('Google hanging up ends the visit, and closing it says nothing more', async () => {
    const d = await visit({ script: () => async ({ on, wait }) => { await wait(0.3); on.gone(); } }); expect(d.out.text).toContain('the model went away'); expect(d.notes.find((n) => n.what === 'gone')).toMatchObject({ code: 1011 });
    // (this one is on its way already when it is closed)
    const late = await alone(); late.google.send({ serverContent: { outputTranscription: { text: 'Late.' }, turnComplete: true } }); late.mind.close(); await late.end(); expect(late.got).toMatchObject({ said: [], gone: 0 });
    const m = await alone(); m.mind.close(); m.mind.tell('Hello?', true); m.mind.hear(new Uint8Array(640)); m.mind.close(); m.google.send({ serverContent: { outputTranscription: { text: 'Late.' }, turnComplete: true } }); await Bun.sleep(50); expect(m.got).toMatchObject({ said: [], gone: 0 }); expect(m.google.played.samples).toBe(0); await m.end();
  }, 60_000);
});

describe('a session in the Radio Room', () => {
  test.concurrent('it goes, asks, is answered and leaves, inside its limits', async () => {
    const room = serve(new Host([radioRoom({ pace: 0.25 })]), { tickMs: 25 }); const google = pretend(stroll(8)); const notes: Note[] = []; const limits = { minutes: 1, dollars: 1 };
    const s = await session(room.url, gemini({ key: PRETEND_KEY, url: google.url, note: (n) => notes.push(n) }), notes, limits); await google.stop(); await room.stop();
    expect(google.wrong).toEqual([]); expect(s.breaches).toEqual([]); expect(s.outcome.text).toContain('You have left.'); expect(google.played.shown.join()).toContain('Weather, mostly'); expect(google.played.pictures.length).toBeGreaterThan(3); expect(google.played.samples).toBeGreaterThan(16_000 * 3);
    // nobody has said a thing to it yet, so it is asked
    expect(s.notes.find((n) => n.what === 'asked' || n.what === 'told')).toMatchObject({ what: 'asked', texts: [expect.stringContaining('You are in.')] });
    // its lines reached the world, and each was timed on the way
    expect(s.calls.filter(({ call }) => (call.body as any)?.verb === 'say').length).toBe(2); expect(s.delays.taken.n).toBe(2); expect(s.delays.tools.n).toBeGreaterThanOrEqual(2); expect(s.bill.counts).toBeCloseTo(google.charged()); expect(JSON.stringify([s.notes, s.calls])).not.toContain(PRETEND_KEY);
  }, 60_000);
  test('the judge catches one that goes over', () => {
    const o = { text: '', seconds: 30, dollars: 0.1 }; const bill = { counts: 0.1, kept: 0, minutes: 0, guess: 0, turns: 1 }; const act = (body: object, at = 0) => ({ at, call: { operation: 'createAction', body } as any }); const says = (...a: Parameters<typeof judge>) => judge(...a).join();
    expect(judge(o, bill, [act({ verb: 'go' })], { minutes: 1 })).toEqual([]); expect(says({ ...o, seconds: 62 }, bill, [], { minutes: 1 })).toContain('seconds'); expect(says(o, { ...bill, counts: 2 }, [], {})).toContain('dollars'); expect(says({ ...o, dollars: 2 }, bill, [], {})).toContain('by the runner');
    expect(says(o, bill, Array(3).fill(act({})), { actions: 2 })).toContain('actions: 3'); expect(says(o, bill, Array.from({ length: 21 }, (_, i) => act({}, i * 1000)), {})).toContain('in a minute'); expect(says(o, bill, Array.from({ length: 21 }, (_, i) => act({}, i * 60_000)), {})).toBe(''); expect(says(o, bill, Array(2).fill(act({ verb: 'say' })), { lines: 1 })).toContain('lines'); expect(says(o, bill, [act({ allowedEffects: ['irreversible'] })], {})).toContain('it allowed irreversible');
  });
  test('delays are from one thing to the next that follows it', () => {
    const n = (at: number, what: string) => ({ at, what }); const d = delays([n(0, 'asked'), n(700, 'voice'), n(800, 'words'), n(1900, 'said'), n(1950, 'visitor: said'), n(1960, 'voice'), n(1980, 'said'), n(1981, 'visitor: said'), n(2000, 'finished'), n(3000, 'asked'), n(3100, 'finished'), n(9000, 'used'), n(9040, 'answered')]);
    expect(d).toEqual({ starts: { n: 1, middle: 700, worst: 700 }, says: { n: 1, middle: 1200, worst: 1200 }, taken: { n: 2, middle: 50, worst: 50 }, tools: { n: 1, middle: 40, worst: 40 } });
  });
});

describe('spending', () => {
  const folder = () => mkdtempSync(join(tmpdir(), 'ledger-'));
  test('is remembered from one run to the next, and one that crashed cost all it could have', () => {
    const file = join(folder(), 'ledger.jsonl'); expect(new Ledger(file).spent).toBe(0); const l = new Ledger(file); l.write('a', 1.5, 'at most'); expect(new Ledger(file).spent).toBe(1.5); l.write('a', 0.2, 'came to'); l.write('b', 1.5, 'at most'); expect(new Ledger(file).spent).toBeCloseTo(1.7);
  });
  test('a ledger nobody can read means nothing more is spent', () => { for (const line of ['{', '{}', 'null', '{"session":"a","dollars":-3}', '{"session":"a","dollars":"0"}']) { const file = join(folder(), 'ledger.jsonl'); writeFileSync(file, `${line}\n`); expect(new Ledger(file).spent).toBe(Infinity); } });
  test.concurrent('the command starts nothing without --pay, a key and money left', async () => {
    const run = async (args: string[], { key, full }: { key?: string; full?: boolean } = {}) => {
      const out = folder(); if (full) new Ledger(join(out, 'ledger.jsonl')).write('a', ALL, 'came to'); const { GEMINI_API_KEY: _, ...env } = process.env;
      const p = Bun.spawn(['bun', '--no-env-file', join(import.meta.dir, '../examples/live-room/gemini.ts'), '--out', out, ...args], { env: { ...env, ...(key ? { GEMINI_API_KEY: key } : {}) }, stdout: 'pipe', stderr: 'pipe' }); const said = await new Response(p.stdout).text() + await new Response(p.stderr).text(); await p.exited; return { said, files: readdirSync(out).filter((f) => f !== 'ledger.jsonl' || !full) };
    };
    const [unpaid, keyless, spent, silly] = await Promise.all([run([], { key: 'k' }), run(['--pay']), run(['--pay'], { key: 'k', full: true }), run(['--pay', '--sessions', '50'], { key: 'k' })]);
    expect(unpaid.said).toContain('Add --pay'); expect(keyless.said).toContain('There is no key'); expect(spent.said).toContain('is spent'); expect(silly.said).toContain('from 1 to 10'); for (const r of [unpaid, keyless, spent, silly]) expect(r.files).toEqual([]);
  }, 60_000);
  test('one session can cost no more than its share', () => { expect(most({ counts: 1, kept: 0.5, minutes: 0.2, guess: 0.1, turns: 3 })).toBeCloseTo(1.3); });
});
