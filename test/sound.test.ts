/** What reaches each ear, measured: which one a voice gets to first, how much sooner, and how much louder. */
import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { BLOCK, earsOf, Mixer, RATE, unwav, wav, type Clip, type Layout, type Listener, type Source } from '../examples/live-room/sound.ts';
import { ANSWERS, headingTo, RESIDENTS, TALK, turned } from '../examples/live-room/room.ts';
import { radio, recording, voice } from '../examples/live-room/voices.ts';
import { radioRoom } from '../examples/live-room/world.ts';
import { Host } from '../src/host.ts';
import type { Body, Point, Scene, Visit } from '../src/types.ts';

const ears = (apart: number, up = 1.6): Body => ({ heightMeters: up / 0.92, anchors: { 'ear.l': { position: [apart / 2, up, 0] }, 'ear.r': { position: [-apart / 2, up, 0] } } });
const PERSON = ears(0.18); const RACCOON = ears(0.08, 0.3); const ONE: Body = { heightMeters: 1.7, anchors: { 'ear.1': { position: [0, 1.6, 0] } } };
let seed = 7; const noise: Clip = Float32Array.from({ length: RATE }, () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed / 2 ** 31) * 0.3; });
/** So far round to the right, seen from somebody at the middle who faces +Z. */
const around = (degrees: number, metres = 2, up = 1.6): Point => [-Math.sin(degrees * Math.PI / 180) * metres, up, Math.cos(degrees * Math.PI / 180) * metres];
const still: Listener = { at: [0, 0, 0], heading: 0 };
function mix(body: Body, blocks: number, then: (t: number) => { listener?: Listener; sources: Source[] }, layout?: Layout) {
  const m = new Mixer(earsOf(body, body.heightMeters!), layout); const out = Array.from({ length: m.channels }, () => new Float32Array(blocks * BLOCK));
  for (let b = 0; b < blocks; b++) m.next(b * BLOCK / RATE, { listener: still, ...then((b + 1) * BLOCK / RATE) }).forEach((line, c) => out[c]!.set(line, b * BLOCK)); return out;
}
const from = (at: Point, clip = noise): Source => ({ id: 'a', at, clip, began: 0 });
const loud = (c: Float32Array) => Math.sqrt(c.reduce((s, x) => s + x * x, 0) / c.length); const decibels = (a: number, b: number) => 20 * Math.log10(a / b);
/** Microseconds by which the right ear is later than the left: where the two match best. */
function later(left: Float32Array, right: Float32Array): number {
  const at = (k: number) => { let s = 0; for (let i = 4800; i < 4800 + 9600; i++) s += left[i]! * right[i + k]!; return s; }; let best = 0; let most = -Infinity;
  for (let k = -60; k <= 60; k++) { const s = at(k); if (s > most) { most = s; best = k; } }
  const [a, b, c] = [at(best - 1), most, at(best + 1)]; return (best + (a - c) / (2 * (a - 2 * b + c))) / RATE * 1e6;
}
const measure = (body: Body, degrees: number) => { const [l, r] = mix(body, 40, () => ({ sources: [from(around(degrees))] })) as [Float32Array, Float32Array]; return { late: later(l, r), louder: decibels(loud(l), loud(r)) }; };

describe('two ears', () => {
  test('all round, a voice reaches the nearer ear sooner and louder', () => {
    for (let d = 15; d < 180; d += 15) {
      const right = measure(PERSON, d); const left = measure(PERSON, -d);
      expect([d, right.late < -40, right.louder < -0.5]).toEqual([d, true, true]); expect([d, left.late > 40, left.louder > 0.5]).toEqual([d, true, true]);
      // the same on either side
      expect(Math.abs(right.late + left.late)).toBeLessThan(12); expect(Math.abs(right.louder + left.louder)).toBeLessThan(0.3);
    }
  });
  test('straight ahead and straight behind, it reaches both together', () => { for (const d of [0, 180]) { const { late, louder } = measure(PERSON, d); expect(Math.abs(late)).toBeLessThan(3); expect(Math.abs(louder)).toBeLessThan(0.1); } });
  test('it is as late as the way round a head of that size', () => {
    // Woodworth's rule for a round head: r (sin a + a) / c. High notes get round a little sooner, so it is allowed some room
    for (const [body, r] of [[PERSON, 0.09], [RACCOON, 0.04]] as const) for (const d of [30, 60, 90]) { const a = d * Math.PI / 180; const rule = r * (Math.sin(a) + a) / 343 * 1e6; const { late } = measure(body, -d); expect([d, late > rule * 0.75, late < rule * 1.25]).toEqual([d, true, true]); }
    expect(measure(PERSON, -90).late).toBeGreaterThan(measure(RACCOON, -90).late * 1.8);
  });
  test('the head shades high notes far more than low ones', () => {
    const note = (hz: number) => { const clip = Float32Array.from({ length: RATE }, (_, i) => 0.3 * Math.sin(2 * Math.PI * hz * i / RATE)); const [l, r] = mix(PERSON, 40, () => ({ sources: [from(around(90), clip)] })) as [Float32Array, Float32Array]; return decibels(loud(r.subarray(4800)), loud(l.subarray(4800))); };
    expect(note(200)).toBeLessThan(4); expect(note(6000)).toBeGreaterThan(10);
  });
  test('turning towards a voice brings it to the middle, and turning on takes it to the other side', () => {
    const facing = (heading: number) => { const [l, r] = mix(PERSON, 40, () => ({ listener: { at: [0, 0, 0], heading }, sources: [from(around(90))] })) as [Float32Array, Float32Array]; return later(l, r); };
    expect(facing(0)).toBeLessThan(-400); expect(Math.abs(facing(90))).toBeLessThan(3); expect(facing(180)).toBeGreaterThan(400);
  });
  test('further off is quieter', () => { const at = (m: number) => loud(mix(PERSON, 40, () => ({ sources: [from(around(0, m), voice('marta', 'Hello, this is a test.'))] }))[0]!.subarray(4800)); expect(decibels(at(1), at(2))).toBeCloseTo(6, 0); expect(decibels(at(2), at(4))).toBeCloseTo(6, 0); });
  test('walking past and turning makes no clicks', () => {
    const hum = Float32Array.from({ length: RATE * 2 }, (_, i) => 0.2 * Math.sin(2 * Math.PI * 220 * i / RATE)); const jump = (lines: Float32Array[]) => { let most = 0; for (const c of lines) for (let i = 4802; i < c.length; i++) most = Math.max(most, Math.abs(c[i]! - 2 * c[i - 1]! + c[i - 2]!) ); return most; };
    const moving = jump(mix(PERSON, 150, (t) => ({ listener: { at: [2 - t * 2.4, 0, 0], heading: turned(t * 400) }, sources: [from([0, 1.6, 0.6], hum)] }))); const near = jump(mix(PERSON, 150, () => ({ sources: [from([0, 1.6, 0.6], hum)] })));
    expect(moving).toBeLessThan(near * 2.5);
  });
});

describe('one channel', () => {
  test('one ear, or an AI, gets one channel, with nothing in it about which side', () => {
    for (const [body, layout] of [[ONE, undefined], [ONE, 'binaural'], [PERSON, 'mono']] as const) { const all = [-90, 0, 90, 180].map((d) => mix(body, 20, () => ({ sources: [from(around(d))] }), layout)); for (const x of all) { expect(x.length).toBe(1); let off = 0; x[0]!.forEach((v, i) => { off = Math.max(off, Math.abs(v - all[0]![0]![i]!)); }); expect(off).toBeLessThan(1e-4); } }
  });
});

test('ears that no head could have are brought in, and the visitor is told', () => {
  expect(earsOf(ears(0.18), 1.7)).toMatchObject({ fitted: true }); expect(earsOf(ears(4), 1.7)).toMatchObject({ apart: 0.3, fitted: false }); expect(earsOf(ears(0), 1.7)).toMatchObject({ apart: 0.04, fitted: false }); expect(earsOf(undefined, 1.7).ears).toBeDefined();
  const nested: Body = { anchors: { head: { position: [0, 1.5, 0] }, 'ear.l': { parent: 'head', position: [0.1, 0.1, 0] }, 'ear.r': { parent: 'head', position: [-0.1, 0.1, 0] } } }; const { ears: e } = earsOf(nested, 1.7); expect(e!.left[0]).toBeCloseTo(0.1); expect(e!.right[0]).toBeCloseTo(-0.1); expect(e!.left[1]).toBeCloseTo(1.6);
});
test('however many talk at once, nothing is cut off', () => { const [l] = mix(PERSON, 40, () => ({ sources: Array.from({ length: 12 }, (_, i) => ({ ...from(around(i * 30, 0.4)), id: `${i}` })) })); let most = 0; for (const x of l!) most = Math.max(most, Math.abs(x)); expect(most).toBeGreaterThan(0.7); expect(most).toBeLessThanOrEqual(1); });
test('a sound comes back from a WAV file as it went in', () => { const back = unwav(wav([noise])); expect(back.length).toBe(noise.length); let off = 0; back.forEach((x, i) => { off = Math.max(off, Math.abs(x - noise[i]!)); }); expect(off).toBeLessThan(1e-4); expect(() => unwav(new Uint8Array(100))).toThrow('WAV'); });
test('every line is recorded, and the radio goes round without a gap', () => {
  const lines = [...TALK.lines, ...Object.entries(ANSWERS).flatMap(([who, all]) => all.map(({ text }) => ({ who, text })))]; expect(new Set(lines.map((l) => recording(l.who, l.text))).size).toBe(lines.length);
  for (const l of lines) { expect([l.text, existsSync(recording(l.who, l.text))]).toEqual([l.text, true]); const v = voice(l.who, l.text); expect(v.length / RATE).toBeGreaterThan(0.4); expect(v.length / RATE).toBeLessThan(12); expect(v.every(Number.isFinite)).toBe(true); expect(loud(v)).toBeGreaterThan(0.02); }
  const r = radio(); expect(Math.abs(r[0]! - r.at(-1)!)).toBeLessThan(0.1);
});

describe('in the Radio Room', () => {
  function open(body?: Body, without: string[] = []) {
    let now = Date.parse('2026-01-01'); const clock = () => now; const room = radioRoom({ now: clock }); const host = new Host([room], { now: clock, limits: { visitCallsPerMinute: 1e6, arrivalsPerMinute: 1e6 } });
    const modules = Object.fromEntries(Object.entries(room.world.modules).filter(([id]) => !without.includes(id)).map(([id, m]) => [id, { version: m.version }]));
    const r = host.call({ operation: 'createVisit', world: 'radio-room', body: { agent: { mind: 'script', detail: 'full' }, character: { name: 'Ann' }, modules, ...(body ? { body } : {}) } }).body; const visit = r.visit as Visit; const me = { world: 'radio-room', visit: visit.id, credential: r.accessToken as string };
    const pass = (seconds: number) => { for (let left = seconds; left > 1e-9; left -= 0.05) { now += Math.min(0.05, left) * 1000; host.tick(); } };
    return { room, visit, pass, scene: (): Scene => host.call({ operation: 'getScene', ...me }).body, act: (b: object) => host.call({ operation: 'createAction', ...me, body: b }).body };
  }
  /** Everything that has reached its ears so far. */
  const all = (h: { channels: number; next(): Float32Array[] | undefined }) => { const lines: Float32Array[] = []; const more: number[][] = Array.from({ length: h.channels }, () => []); for (let b = h.next(); b; b = h.next()) { lines.push(b[0]!); b.forEach((c, i) => { for (const x of c) more[i]!.push(x); }); } return more.map((m) => Float32Array.from(m)); };
  test('it plays as fast as time passes, and no faster', () => { const { room, visit, pass } = open(PERSON); const h = room.listen(visit.id)!; expect(h.next()).toBeUndefined(); pass(1); expect(all(h)[0]!.length / RATE).toBeCloseTo(1, 1); expect(h.next()).toBeUndefined(); });
  test('the side a resident is heard on is the side the words say', () => {
    for (const heading of ['ahead', 'left', 'right', 'behind']) {
      const v = open(PERSON); v.act({ verb: 'look', arguments: { direction: heading } }); const first = TALK.lines.reduce((a, b) => (a.at < b.at ? a : b)); v.pass(first.at - 0.5);
      // the radio is taken out, by mixing the voice alone from the same places
      const me = v.room.pose(v.visit.id)!; const them = v.room.pose(first.who)!; const r = RESIDENTS.find((x) => x.id === first.who)!; const [l, right] = mix(PERSON, 60, () => ({ listener: { at: [me.at[0], 0, me.at[1]], heading: me.heading }, sources: [from([them.at[0], r.height * 0.9, them.at[1]])] })) as [Float32Array, Float32Array];
      const bearing = turned(headingTo(me.at, them.at) - me.heading); if (Math.abs(Math.sin(bearing * Math.PI / 180)) > 0.1) expect([heading, Math.sign(later(l, right))]).toEqual([heading, -Math.sign(bearing)]);
      const said = v.scene().beings!.find((b) => b.id === first.who)!.perception!.direction; if (said === 'left') expect(later(l, right)).toBeGreaterThan(200); if (said === 'right') expect(later(l, right)).toBeLessThan(-200);
    }
  });
  test('the radio is on the left of somebody at the door, and on the right once they turn round', () => {
    const v = open(PERSON); const h = v.room.listen(v.visit.id)!; v.pass(2); const [l, r] = all(h) as [Float32Array, Float32Array]; expect(later(l, r)).toBeGreaterThan(100); expect(loud(l)).toBeGreaterThan(loud(r));
    v.act({ verb: 'look', arguments: { direction: 'behind' } }); v.pass(1); all(h); v.pass(2); const [l2, r2] = all(h) as [Float32Array, Float32Array]; expect(later(l2, r2)).toBeLessThan(-100); expect(loud(r2)).toBeGreaterThan(loud(l2));
  });
  test('walking up to the radio makes it louder', () => { const v = open(PERSON); const h = v.room.listen(v.visit.id)!; v.pass(2); const before = loud(all(h)[0]!); v.act({ verb: 'go', target: 'radio' }); v.pass(9); all(h); v.pass(2); expect(decibels(loud(all(h)[0]!), before)).toBeGreaterThan(6); });
  test('a resident is heard when the words come, and is quiet before', () => {
    const first = TALK.lines.reduce((a, b) => (a.at < b.at ? a : b)); const v = open(PERSON); const h = v.room.listen(v.visit.id, 'mono')!; v.pass(first.at - 0.1); const quiet = all(h)[0]!; v.pass(3); const talking = all(h)[0]!; const peak = (c: Float32Array) => { let most = 0; for (let i = 0; i + 4800 < c.length; i += 4800) most = Math.max(most, loud(c.subarray(i, i + 4800))); return most; }; expect(peak(talking)).toBeGreaterThan(peak(quiet) * 1.3);
  });
  test('one ear gets one channel, even if it asks for two, and without hearing there is nothing', () => { const a = open(ONE); expect(a.room.listen(a.visit.id, 'binaural')!.channels).toBe(1); const b = open(PERSON, ['hearing']); expect(b.room.listen(b.visit.id)).toBeUndefined(); expect(b.room.listen('nobody')).toBeUndefined(); const c = open(PERSON, ['body']); expect(c.room.listen(c.visit.id)!.channels).toBe(2); });
  test('it says what became of the ears', () => { expect(open(PERSON).visit.bodyFit!.find((f) => f.part.startsWith('ear'))).toMatchObject({ outcome: 'works', description: expect.stringContaining('18 cm apart') }); expect(open(ears(4)).visit.bodyFit!.find((f) => f.part.startsWith('ear'))!.outcome).toBe('translated'); });
  test('a second for one visitor takes far less than a second', () => { const v = open(PERSON); const h = v.room.listen(v.visit.id)!; v.pass(5); const t = performance.now(); all(h); const took = performance.now() - t; console.log(`5 s of sound mixed in ${Math.round(took)} ms`); expect(took).toBeLessThan(2500); });
});
