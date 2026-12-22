/**
 * What reaches somebody's ears. A voice gets to the nearer ear sooner and louder, and the head shades the other one. It is
 * worked out from where the ears are, so a raccoon's come out closer together than a person's. Nothing here knows the room.
 */
import type { Body, Point } from '../../src/types.ts';
import { add, dot, long, minus, unit } from './shapes.ts';
import { ahead, right } from './room.ts';

export const RATE = 48_000;
/** Samples in a block: 10 ms. */
export const BLOCK = 480;
const SPEED = 343;

/** One channel, 48,000 samples a second. */
export type Clip = Float32Array;
export interface Source { /** The same from block to block. */ id: string; at: Point; clip: Clip; /** When it began, in seconds. */ began: number; loops?: boolean; level?: number }
export interface Listener { at: Point; heading: number }
export type Layout = 'mono' | 'binaural';
/** From the floor under the body, when it faces +Z. */
export interface Ears { left: Point; right: Point }

// --- where a body's ears are
const HEAD = { min: 0.02, max: 0.15 };
/** Its two outermost ears, and what became of what was asked. Nothing for a body with one ear. */
export function earsOf(body: Body | undefined, height: number): { ears?: Ears; middle: Point; apart: number; fitted: boolean } {
  const anchors = body?.anchors ?? {}; const names = Object.keys(anchors).filter((k) => k.split('.')[0] === 'ear');
  const place = (name: string): Point => { const a = anchors[name]!; return a.parent && a.parent !== 'root' ? add(a.position, place(a.parent)) : a.position; };
  const all = names.length ? names.map(place).sort((a, b) => b[0] - a[0]) : [[height * 0.053, height * 0.92, 0], [-height * 0.053, height * 0.92, 0]] as Point[];
  // left is +X
  const l = all[0]!; const r = all.at(-1)!; const asked = long(minus(l, r)) / 2; const half = Math.min(HEAD.max, Math.max(HEAD.min, asked)); const up = Math.min(2.2, Math.max(0.05, (l[1] + r[1]) / 2)); const middle: Point = [0, up, 0];
  if (names.length === 1) return { middle, apart: 0, fitted: up === l[1] };
  // two ears in one place are as good as one on each side of a very small head
  const way = asked < 1e-3 ? [1, 0, 0] as Point : unit(minus(l, r));
  return { ears: { left: add(middle, way, half), right: add(middle, way, -half) }, middle, apart: half * 2, fitted: Math.abs(half - asked) < 1e-6 && names.length < 3 && up === (l[1] + r[1]) / 2 };
}

// --- one ear
interface Heard { delay: number; gain: number; shade: number }
/** With an ear on a round head of radius `r`: how late, how loud, and how much of the high notes is left (Brown and Duda, 1998). */
function reaches(source: Point, middle: Point, out: Point | undefined, r: number): Heard {
  const to = minus(source, middle); const far = long(to); if (!out) return { delay: far / SPEED, gain: 1 / Math.max(0.35, far), shade: 1 };
  const cos = Math.max(-1, Math.min(1, dot(out, to) / (far || 1))); const angle = Math.acos(cos); const path = Math.max(0, far + (cos > 0 ? -r * cos : r * (angle - Math.PI / 2)));
  return { delay: path / SPEED, gain: 1 / Math.max(0.35, path), shade: 1.05 + 0.95 * Math.cos(Math.min(Math.PI * 1.2, angle * 1.2)) };
}
/** The clip between two samples, by a curve through the four round it. */
function read(clip: Clip, at: number, loops?: boolean): number {
  const i = Math.floor(at); const f = at - i; const n = clip.length; const s = (k: number) => (loops ? clip[((k % n) + n) % n]! : clip[k] ?? 0); if (!loops && (i < -2 || i > n + 1)) return 0;
  const a = s(i - 1); const b = s(i); const c = s(i + 1); const d = s(i + 2);
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
}

/** Mixes everything there is to hear for one pair of ears, a block at a time. */
export class Mixer {
  readonly channels: 1 | 2;
  readonly #outs: (Point | undefined)[]; readonly #middle: Point; readonly #r: number;
  readonly #kept = new Map<string, { from: Heard; x: number; y: number }[]>();
  constructor({ ears, middle }: { ears?: Ears; middle: Point }, layout: Layout = 'binaural') {
    const two = ears && layout === 'binaural' ? ears : undefined; this.#middle = middle; this.#outs = two ? [unit(minus(two.left, middle)), unit(minus(two.right, middle))] : [undefined];
    this.#r = two ? long(minus(two.left, two.right)) / 2 : 0; this.channels = two ? 2 : 1;
  }
  /** The block that starts at `from` seconds. `then`: who is where when it ends. */
  next(from: number, then: { listener: Listener; sources: Source[] }): Float32Array[] {
    const out = this.#outs.map(() => new Float32Array(BLOCK)); const { listener: { at, heading }, sources } = then; const fore = ahead(heading); const side = right(heading);
    /** From the body's own directions to the world's. */
    const turn = (p: Point): Point => add(add([0, p[1], 0], side, -p[0]), fore, p[2]); const middle = add(at, turn(this.#middle)); const pole = 2 * SPEED / (this.#r || 1); const a0 = pole + 2 * RATE; const a1 = (pole - 2 * RATE) / a0;
    for (const s of sources) {
      const now = this.#outs.map((o) => reaches(s.at, middle, o && turn(o), this.#r)); let kept = this.#kept.get(s.id); if (!kept) this.#kept.set(s.id, kept = now.map((h) => ({ from: h, x: 0, y: 0 })));
      const start = (from - s.began) * RATE; const level = s.level ?? 1;
      now.forEach((to, e) => {
        const k = kept[e]!; const line = out[e]!; const step = { delay: (to.delay - k.from.delay) / BLOCK, gain: (to.gain - k.from.gain) / BLOCK, shade: (to.shade - k.from.shade) / BLOCK };
        for (let n = 0; n < BLOCK; n++) {
          const x = read(s.clip, start + n - (k.from.delay + step.delay * n) * RATE, s.loops); let y = x;
          if (this.#r) { const shade = (k.from.shade + step.shade * n) * 2 * RATE; y = (pole + shade) / a0 * x + (pole - shade) / a0 * k.x - a1 * k.y; k.x = x; k.y = y; }
          line[n]! += y * (k.from.gain + step.gain * n) * level;
        }
        k.from = to;
      });
    }
    const here = new Set(sources.map((s) => s.id)); for (const id of this.#kept.keys()) if (!here.has(id)) this.#kept.delete(id);
    // loud things are pressed flat near the top, and never cut off
    for (const line of out) for (let n = 0; n < BLOCK; n++) { const v = line[n]!; const size = Math.abs(v); if (size > 0.7) line[n] = Math.sign(v) * (0.7 + 0.3 * Math.tanh((size - 0.7) / 0.3)); }
    return out;
  }
}

/** As a WAV file. `every`: keep one sample in so many, once what is too high for that is taken out. */
export function wav(channels: Float32Array[], every = 1): Uint8Array {
  const lines = every === 1 ? channels : channels.map((c) => thin(c, every)); const n = lines[0]!.length; const wide = lines.length * 2; const out = new Uint8Array(44 + n * wide); const v = new DataView(out.buffer); const rate = RATE / every;
  const word = (at: number, s: string) => out.set(new TextEncoder().encode(s), at);
  word(0, 'RIFF'); v.setUint32(4, 36 + n * wide, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, lines.length, true); v.setUint32(24, rate, true); v.setUint32(28, rate * wide, true); v.setUint16(32, wide, true); v.setUint16(34, 16, true); word(36, 'data'); v.setUint32(40, n * wide, true);
  for (let i = 0, at = 44; i < n; i++) for (const line of lines) { v.setInt16(at, Math.round(Math.max(-1, Math.min(1, line[i]!)) * 32767), true); at += 2; }
  return out;
}
/** Takes out what is too high for the new rate, and then keeps one in `every`. */
function thin(c: Float32Array, every: number): Float32Array {
  const half = 16 * every; const taps = Array.from({ length: 2 * half + 1 }, (_, i) => { const x = (i - half) * 0.92 / every; return (x ? Math.sin(Math.PI * x) / (Math.PI * x) : 1) * (0.5 + 0.5 * Math.cos(Math.PI * (i - half) / half)); }); const sum = taps.reduce((a, b) => a + b, 0);
  return Float32Array.from({ length: Math.floor(c.length / every) }, (_, i) => taps.reduce((y, w, k) => y + w * (c[i * every + k - half] ?? 0), 0) / sum);
}
/** Reads a WAV of 16-bit samples, with one channel and any rate, as a clip. */
export function unwav(file: Uint8Array): Clip {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength); const word = (at: number) => String.fromCharCode(...file.subarray(at, at + 4)); if (word(0) !== 'RIFF' || word(8) !== 'WAVE') throw new Error('That is not a WAV file');
  let rate = 0;
  for (let at = 12; at + 8 <= file.length;) {
    const size = v.getUint32(at + 4, true); const body = at + 8;
    if (word(at) === 'fmt ') { if (v.getUint16(body, true) !== 1 || v.getUint16(body + 2, true) !== 1 || v.getUint16(body + 14, true) !== 16) throw new Error('It has to be one channel of 16-bit samples'); rate = v.getUint32(body + 4, true); }
    if (word(at) === 'data') { const n = Math.floor(Math.min(size, file.length - body) / 2); const raw = Float32Array.from({ length: n }, (_, i) => v.getInt16(body + i * 2, true) / 32768); return Float32Array.from({ length: Math.floor(n * RATE / rate) }, (_, i) => read(raw, i * rate / RATE)); }
    at = body + size + (size % 2);
  }
  throw new Error('There is no sound in it');
}
