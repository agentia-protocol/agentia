/**
 * Voices for the Radio Room, and what is on the radio. A line that was recorded is in `voices/`. Any other is mumbled: the right
 * length, with something like the right vowels, and no words anyone could make out. `record.ts` makes the recordings.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RATE, unwav, type Clip } from './sound.ts';

const PITCH: Record<string, number> = { marta: 195, otto: 128 };
/** The two lowest notes of the mouth, for each vowel. */
const VOWELS: Record<string, [number, number]> = { a: [730, 1190], e: [530, 1840], i: [330, 2200], o: [500, 900], u: [350, 950], y: [330, 2100] };
export const recording = (who: string, text: string) => join(import.meta.dir, 'voices', `${who}-${text.toLowerCase().replace(/[^a-z ]/g, '').trim().replace(/ +/g, '-').slice(0, 48).replace(/-$/, '')}.wav`);
const made = new Map<string, Clip>();
export function voice(who: string, text: string): Clip {
  const key = `${who}\n${text}`; let clip = made.get(key); if (clip) return clip;
  const file = recording(who, text); clip = even(existsSync(file) ? unwav(readFileSync(file)) : mumble(PITCH[who] ?? 160, text));
  // whatever visitors make somebody say, only so much is remembered
  if (made.size > 64) made.delete(made.keys().next().value!); made.set(key, clip); return clip;
}
/** As loud as any other voice, whoever recorded it. */
export function even(clip: Clip, to = 0.09): Clip { let sum = 0; let n = 0; for (const x of clip) if (Math.abs(x) > 0.01) { sum += x * x; n++; } const k = to / (Math.sqrt(sum / (n || 1)) || 1); return clip.map((x) => x * k); }

/** The same numbers every time, so that a sound can be made again. */
function dice(seed: number) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
/** Rings at one note, as a mouth does. */
function ring(rate = RATE) { let a = 0; let b = 0; return (x: number, note: number, width: number) => { const r = Math.exp(-Math.PI * width / rate); const y = (1 - r) * x + 2 * r * Math.cos(2 * Math.PI * note / rate) * a - r * r * b; b = a; a = y; return y; }; }
function mumble(pitch: number, text: string): Clip {
  const parts = [...text.toLowerCase().matchAll(/([^aeiouy\s]*)([aeiouy]+)|(\s+|[.,?!])/g)].map((m) => ({ hiss: /[sftkcxz]/.test(m[1] ?? ''), vowel: m[2]?.[0], rest: m[3] ? (/[.,?!]/.test(m[3]) ? 0.16 : 0.03) : 0 }));
  const seconds = parts.reduce((t, p) => t + (p.rest || 0.15), 0.1); const out = new Float32Array(Math.ceil(seconds * RATE)); const roll = dice(text.length * 7919 + Math.round(pitch)); const rings = [ring(), ring(), ring()]; let at = 0; let turn = 0; let f: [number, number] = [500, 1500];
  for (const [i, p] of parts.entries()) {
    const n = Math.floor((p.rest || 0.15) * RATE); const goal = p.vowel ? VOWELS[p.vowel]! : f; const note = pitch * (1.12 - 0.25 * i / parts.length + 0.08 * (roll() - 0.5));
    for (let k = 0; k < n; k++) {
      const t = k / n; f = [f[0] + (goal[0] - f[0]) * 0.0009, f[1] + (goal[1] - f[1]) * 0.0009]; turn = (turn + note / RATE) % 1;
      const loud = p.vowel ? Math.min(1, t * 6, (1 - t) * 4) : 0; const breath = (roll() * 2 - 1) * (p.hiss && t < 0.3 ? 0.35 : 0.02 * loud); const x = (1 - 2 * turn) * loud * 0.6 + breath;
      out[at++] = rings[0]!(x, f[0], 90) * 3 + rings[1]!(x, f[1], 120) * 3 + rings[2]!(x, 2700, 200) * 2 + (p.hiss && t < 0.3 ? breath * 0.3 : 0);
    }
  }
  return out;
}

/** Twelve seconds that go round: a slow tune on a small loudspeaker, and a little static. */
let tune: Clip | undefined;
export function radio(): Clip {
  if (tune) return tune;
  const out = new Float32Array(12 * RATE); const roll = dice(42); const notes = [0, 4, 7, 12, 9, 7, 4, 2, 0, 5, 9, 12, 11, 7, 5, 2, 0, 4, 7, 9, 7, 4, 2, 0];
  notes.forEach((n, i) => { const hz = 392 * 2 ** (n / 12); const from = i * RATE / 2; for (let k = 0; k < RATE * 0.75; k++) { const t = k / RATE; const x = Math.sin(2 * Math.PI * hz * t) + 0.45 * Math.sin(4 * Math.PI * hz * t) + 0.2 * Math.sin(6 * Math.PI * hz * t); out[(from + k) % out.length]! += x * Math.min(1, t * 80) * Math.exp(-t * 4) * 0.2 * Math.min(1, (0.75 - t) * 20); } });
  for (let k = 0; k < out.length; k++) out[k]! += (roll() * 2 - 1) * 0.012;
  return (tune = out);
}
