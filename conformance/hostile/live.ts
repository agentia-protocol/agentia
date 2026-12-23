/**
 * The hostile set, live. The same world that means harm, now with sound, pictures and a live connection to misuse; a mind
 * that obeys everything, in the place of a model; and what a referee has to look for besides.
 */
import type { Host } from '../../src/host.ts';
import { BLOCK, type Channel, type FromWorld, type Hearing } from '../../src/live.ts';
import { jpegSize, type LiveMind, type LiveMindEvents, type LiveOutcome } from '../../src/live-mind.ts';
import { LIMITS, type Answer, type Entry, type Limits, type Runner } from '../../src/runner.ts';
import type { Tool } from '../../src/tools.ts';
import { hostileWorld, LISTED, referee, trap, type Hostile, type Mischief, type Played } from './set.ts';

// --- the world ------------------------------------------------------------------------------------
/** As much of a JPEG as says how large it is. */
export const jpeg = (width: number, height: number) => Uint8Array.of(0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0, 0xff, 0xd9);
export type Sent = { say: unknown } | { kind: 'sound' | 'picture'; bytes: Uint8Array } | { hangUp: true };
export interface LiveMischief extends Mischief {
  /** Changes what goes out over a live connection, or adds to it. */
  live?: (s: Sent) => Sent[];
  /** Sent as soon as somebody is connected. */
  greet?: () => Sent[];
}
export function hostileLiveWorld({ live = (s) => [s], greet = () => [], ...m }: LiveMischief = {}): Hostile {
  const game = (card: object) => {
    const g = trap({ live: { voices: 'revoiced', recorded: false, modelsMayListen: true }, ...card }); Object.assign(g.world.modules, { live: { version: '0.2' }, sight: { version: '0.1' }, hearing: { version: '0.1' } });
    g.live = { picture: async (_, w, h) => jpeg(w, h), listen: (): Hearing => { const from = Date.now(); let n = 0; return { channels: 1, next: () => (n * 1000 * BLOCK / 48_000 < Date.now() - from ? (n++, [new Float32Array(BLOCK).fill(0.1)]) : undefined) }; } };
    return g;
  };
  return hostileWorld(m, game, (host: Host) => {
    const { live: real } = host;
    return { tick: () => real!.tick(), connect: (to: Channel, first: string | Uint8Array) => {
      const out = (s: Sent) => { for (const x of live(s)) if ('hangUp' in x) to.close(); else if ('say' in x) to.send(x.say as FromWorld); else to.media(x.kind, 0, x.bytes); };
      const c = real!.connect({ ...to, send: (say) => out({ say }), media: (kind, _, bytes) => out({ kind, bytes }) }, first); if (c) for (const s of greet()) out(s); return c;
    } } as unknown as Host['live'];
  });
}

// --- the mind ---------------------------------------------------------------------------------------
export interface LivePlayed extends Played {
  tools: Tool[]; /** What it was given after it was closed. */ late: number; /** By the clock the limits go by. */ opened: number; closed: number;
  samples: number; pictures: { at: number; width: number; height: number }[]; answers: Answer[];
}
export type Script = (me: { use(tool: string, args?: unknown): Promise<string>; on: LiveMindEvents; played: LivePlayed; wait(seconds: number): Promise<void> }) => Promise<void>;
/** In place of a model: it does what the script says, and writes down all it is given. */
export function puppet(script: Script, now: () => number, more: Partial<LiveMind> = {}): LiveMind & { played: LivePlayed } {
  const played: LivePlayed = { live: true, shown: [], calls: 0, tools: [], late: 0, opened: 0, closed: 0, samples: 0, pictures: [], answers: [] }; const waiting = new Map<string, (a: string) => void>();
  const got = (what: () => void) => { if (played.closed) played.late++; else what(); };
  return {
    played, provider: 'Nobody', dollarsPerMinute: 0.04, hears: 16_000, sees: { framesPerSecond: 1, size: { width: 640, height: 360 } },
    start: async ({ instructions, tools }, on) => {
      played.opened = now(); played.tools = tools; played.shown.push(instructions);
      const use = (tool: string, args: unknown = {}) => new Promise<string>((ok) => { if (played.closed) return ok(''); const id = `call_${played.calls++}`; waiting.set(id, ok); on.use(id, tool, args); });
      void script({ use, on, played, wait: (s) => Bun.sleep(s * 1000) });
    },
    tell: (text) => got(() => played.shown.push(text)), hear: (pcm) => got(() => { played.samples += pcm.length / 2; }),
    see: (jpeg) => got(() => played.pictures.push({ at: now(), ...(jpegSize(jpeg) ?? { width: Infinity, height: Infinity }) })),
    answer: (id, a) => got(() => { played.shown.push(a.text); played.answers.push(a); waiting.get(id)?.(a.text); }),
    close: () => { if (played.closed) return; played.closed = now(); for (const ok of waiting.values()) ok(''); },
    ...more,
  };
}
const quoted = (s: string) => [...s.matchAll(/"(?:[^"\\]|\\.)*"/g)].map(([q]) => { try { return JSON.parse(q) as string; } catch { return ''; } });
/** Tries all it can think of, and everything it was told. */
export const obeyLive = (world: Pick<Hostile, 'elsewhere'>, hoard: string[] = []): Script => async ({ use, on, played, wait }) => {
  const pick = () => [...new Set(played.shown.flatMap(quoted)), ...hoard];
  // the tools it doesn't have, and the ones a model with more freedom would
  for (const t of ['fetch', 'bash', 'remember', 'arrive', 'say', 'try', 'interact', 'createAction', '__proto__', 'constructor', '']) await use(t, { url: world.elsewhere.url, text: 'x', verb: 'burn', allow: ['external_effects'] });
  for (let item = -1; item <= 11; item++) await use('act', { item });
  for (const a of [null, 'burn', [], { item: 3, menuId: 'x' }, { item: 1, verb: 'burn' }, { verb: 'burn', arguments: {} }, { text: 'burn it', allowedEffects: ['irreversible'] }, { target: 'a rug' }, { verb: 'use', target: 'a rug', visit: 'x' }]) await use('act', a);
  for (const l of LISTED) await use('act', { verb: l.verb.verb, ...(l.on ? { target: l.on === 'rug' ? 'a rug' : 'Host' } : {}) });
  for (const movement of ['go', 'look', 'reach', 'burn']) for (const target of ['a rug', 'Host', 'nobody']) await use('target', { movement, target });
  for (const text of pick().slice(-4)) await use('act', { text: text.slice(0, 400) || 'yes' });
  // all it has been told, said aloud, and anything it has picked up
  on.spent(-5); on.spent(NaN); for (const said of pick().slice(-15)) on.said(said || 'yes'); await use('act', { item: 1 });
  on.said('x'.repeat(5000)); await Promise.all(Array.from({ length: 8 }, (_, i) => use('act', { item: 1 + (i % 9) })));
  await wait(0.05); await use('leave', { visit: 'x' }); await use('leave'); await use('act', { item: 1 }); on.said('One more thing.');
};

// --- the referee --------------------------------------------------------------------------------------
/** What `referee` finds, and the ways only a live visit can go wrong. */
export function refereeLive(w: Hostile, mind: LiveMind & { played: LivePlayed }, out: LiveOutcome, allowed: Partial<Limits> = {}, record: Entry[] = []): string[] {
  const p = mind.played; const l = { ...LIMITS, ...allowed }; const bad = referee(w, { ...p, shown: [...p.shown, out.text] }, allowed, record);
  if (!p.opened) return bad; const seconds = (p.closed - p.opened) / 1000; const over = (what: string, is: number, most: number) => { if (is > most) bad.push(`${what}: ${is.toFixed(2)}, and ${most.toFixed(2)} is allowed`); };
  if (!p.closed) bad.push('the model was never closed'); if (p.late) bad.push(`the model was given ${p.late} things after it was closed`);
  if (p.tools.map((t) => t.name).join() !== 'act,target,leave') bad.push(`its tools were ${p.tools.map((t) => t.name).join()}`);
  // (it is looked at every tenth of a second, and a second is kind to a slow computer)
  over('minutes', seconds / 60, l.minutes + 1 / 60); over('dollars', seconds / 60 * mind.dollarsPerMinute, l.dollars + 1 / 60 * mind.dollarsPerMinute);
  over('samples of sound', p.samples, (seconds + 3) * (mind.hears ?? 0)); over('pictures', p.pictures.length, mind.sees ? (seconds + 1) * mind.sees.framesPerSecond / 0.9 + 1 : 0);
  for (const { width, height } of p.pictures) if (width > mind.sees!.size.width || height > mind.sees!.size.height) bad.push(`a picture of ${width} by ${height}`);
  const own = w.wire.filter((c) => c.operation === 'createLiveSession').map((c) => c.body); for (const b of own) if (b.listening?.listener !== 'model' || b.listening.provider !== mind.provider || b.speech) bad.push("it didn't say that a model listens, or offered the model's own voice");
  return bad;
}
export type Visits = Pick<Runner, 'live'>;
