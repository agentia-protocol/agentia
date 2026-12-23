/**
 * The Radio Room: what is in it, who lives there, and how to walk round it. One list of shapes serves the pictures,
 * what hides what, and where nobody can walk. Everything follows from the time, so the same moment is always the same.
 */
import type { Placement, Point } from '../../src/types.ts';
import { add, round, type Colour, type Shape } from './shapes.ts';

export type Spot = [x: number, z: number];
/** Where somebody stands, and which way they look. */
export interface Pose { at: Spot; heading: number; pitch: number; walking?: boolean }

export const BOUNDS: { min: Point; max: Point } = { min: [-4, 0, -3], max: [4, 2.7, 3] };
export const DOOR: Spot = [0, -2.4];

// --- directions, as modules/positions.md has them: 0 is +Z, and right is positive
export const turned = (degrees: number) => ((degrees % 360) + 540) % 360 - 180;
const rad = Math.PI / 180;
export const ahead = (heading: number, pitch = 0): Point => [-Math.sin(heading * rad) * Math.cos(pitch * rad), Math.sin(pitch * rad), Math.cos(heading * rad) * Math.cos(pitch * rad)];
export const right = (heading: number): Point => [-Math.cos(heading * rad), 0, -Math.sin(heading * rad)];
export const headingTo = ([x, z]: Spot, [tx, tz]: Spot) => (x === tx && z === tz ? 0 : Math.atan2(x - tx, tz - z) / rad);
export const apart = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// --- the furniture
const WOOD: Colour = [0.42, 0.25, 0.13]; const DARK: Colour = [0.16, 0.12, 0.1]; const PLASTER: Colour = [0.72, 0.66, 0.55]; const BRASS: Colour = [0.7, 0.5, 0.2];
const box = (of: string, colour: Colour, min: Point, max: Point, more: Partial<Shape> = {}): Shape => ({ of, colour, box: { min, max }, ...more });
const ball = (of: string, colour: Colour, at: Point, r: number, more: Partial<Shape> = {}): Shape => ({ of, colour, ball: { at, r }, ...more });
const rod = (of: string, colour: Colour, from: Point, to: Point, r: number): Shape => ({ of, colour, rod: { from, to, r } });

/** The lamp's light comes from here. */
export const LIGHT: Point = [-3.2, 1.62, -1.6];
const WALLS: Shape[] = [
  box('floor', [0.45, 0.3, 0.18], [-4.2, -0.2, -3.2], [4.2, 0, 3.2], { boards: true }), box('ceiling', [0.75, 0.73, 0.68], [-4.2, 2.7, -3.2], [4.2, 2.9, 3.2]),
  box('wall', PLASTER, [-4.2, 0, -3.2], [-4, 2.7, 3.2]), box('wall', PLASTER, [4, 0, -3.2], [4.2, 2.7, 3.2]), box('wall', [0.4, 0.5, 0.48], [-4.2, 0, 3], [4.2, 2.7, 3.2]), box('wall', PLASTER, [-4.2, 0, -3.2], [4.2, 2.7, -3]),
];
const FURNITURE: Shape[] = [
  box('door', [0.25, 0.32, 0.3], [-0.5, 0, -3], [0.5, 2.05, -2.96]), ball('door', BRASS, [0.4, 1, -2.93], 0.035),
  // the cloth hangs down on the door's side
  box('table', WOOD, [-0.8, 0.72, -0.15], [0.8, 0.77, 0.75]), box('table', [0.7, 0.68, 0.62], [-0.72, 0.4, -0.17], [0.72, 0.775, -0.15]),
  ...([[-0.75, -0.1], [0.75, -0.1], [-0.75, 0.7], [0.75, 0.7]] as Spot[]).map(([x, z]) => box('table', WOOD, [x - 0.03, 0, z - 0.03], [x + 0.03, 0.72, z + 0.03])),
  rod('cup', [0.15, 0.35, 0.65], [0.1, 0.79, 0.5], [0.1, 0.83, 0.5], 0.035), ball('ball', [0.75, 0.08, 0.06], [-0.15, 0.1, 0.55], 0.1),
  rod('lamp', DARK, [-3.2, 0.02, -1.6], [-3.2, 0.04, -1.6], 0.16), rod('lamp', DARK, [-3.2, 0.05, -1.6], [-3.2, 1.5, -1.6], 0.018), ball('lamp', [1, 0.86, 0.6], LIGHT, 0.17, { glows: true }),
  box('cabinet', WOOD, [2.5, 0, 2.5], [3.7, 0.65, 2.95]),
  box('radio', DARK, [2.8, 0.65, 2.6], [3.4, 1, 2.85]), ...([2.9, 3.3] as const).map((x) => ball('radio', BRASS, [x, 0.75, 2.59], 0.035)), box('radio', [1, 0.72, 0.35], [2.98, 0.84, 2.585], [3.22, 0.92, 2.6], { glows: true }),
  box('screen', [0.32, 0.42, 0.28], [-2.02, 0, 0.6], [-1.98, 1.35, 2.2]),
  box('mat', [0.1, 0.1, 0.12], [-3.4, 0, 1.1], [-2.8, 0.015, 1.7]),
  box('chair', [0.5, 0.16, 0.14], [3.1, 0.15, -1.6], [3.8, 0.42, -0.9]), box('chair', [0.5, 0.16, 0.14], [3.65, 0.42, -1.6], [3.85, 1, -0.9]),
];
export const FIXED: Shape[] = [...WALLS, ...FURNITURE];
export interface Found { id: string; name: string; description: string }
export const THINGS: Found[] = [
  { id: 'door', name: 'the door', description: 'The way you came in.' },
  { id: 'table', name: 'the table', description: 'Wooden, and 77 cm high. A cloth hangs down on the side by the door.' },
  { id: 'cup', name: 'the blue cup', description: 'It is on the table. Half a cup of cold tea.' },
  { id: 'ball', name: 'the red ball', description: 'It has rolled under the table.' },
  { id: 'lamp', name: 'the lamp', description: 'A tall lamp, and the only light that casts shadows.' },
  { id: 'cabinet', name: 'the cabinet', description: 'A low one, with the radio on it.' },
  { id: 'radio', name: 'the radio', description: 'An old set with two brass knobs and a lit dial.' },
  { id: 'screen', name: 'the folding screen', description: 'It is 1.35 m high, and hides a corner.' },
  { id: 'mat', name: 'the charging mat', description: 'Where Otto rests.' },
  { id: 'chair', name: 'the red chair', description: 'Low, and worn.' },
];
export const shapesOf = (id: string) => FURNITURE.filter((s) => s.of === id);
/** The box round a thing. */
export function placed(id: string): Placement & { sizeMeters: Point } {
  const corners = shapesOf(id).flatMap((s): Point[] => { if ('box' in s) return [s.box.min, s.box.max]; const ends = 'ball' in s ? [s.ball.at] : [s.rod.from, s.rod.to]; const r = 'ball' in s ? s.ball.r : s.rod.r; return ends.flatMap((p): Point[] => [add(p, [r, r, r], -1), add(p, [r, r, r])]); });
  const side = (f: (...n: number[]) => number, floor = -Infinity) => [0, 1, 2].map((i) => Math.max(i === 1 ? floor : -Infinity, f(...corners.map((c) => c[i]!)))) as Point;
  const min = side(Math.min, 0); const max = side(Math.max);
  return { position: tidy([(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]), sizeMeters: tidy([max[0] - min[0], max[1] - min[1], max[2] - min[2]]) };
}
export const tidy = (p: Point) => p.map((n) => Math.round(n * 1000) / 1000 + 0) as Point;

// --- walking
interface Patch { id: string; min: Spot; max: Spot }
/** What can't be walked through. The cup, the ball and the radio are on or under something that is here already. */
const SOLID: Patch[] = ['table', 'lamp', 'cabinet', 'screen', 'chair'].map((id) => { const { position: [x, , z], sizeMeters: [w, , d] } = placed(id); return { id, min: [x - w / 2, z - d / 2], max: [x + w / 2, z + d / 2] }; });
const ROOM = 0.28;
const inside = ([x, z]: Spot, by = ROOM) => SOLID.find((p) => x > p.min[0] - by && x < p.max[0] + by && z > p.min[1] - by && z < p.max[1] + by);
export const canStand = (s: Spot, by = ROOM) => !inside(s, by) && Math.abs(s[0]) <= 4 - by && Math.abs(s[1]) <= 3 - by;
function clear(a: Spot, b: Spot): boolean {
  return !SOLID.some((p) => {
    let from = 0; let to = 1;
    for (const i of [0, 1] as const) {
      const d = b[i] - a[i]; const lo = p.min[i] - ROOM; const hi = p.max[i] + ROOM;
      if (Math.abs(d) < 1e-9) { if (a[i] <= lo || a[i] >= hi) return false; continue; }
      const [s, e] = d > 0 ? [(lo - a[i]) / d, (hi - a[i]) / d] : [(hi - a[i]) / d, (lo - a[i]) / d]; from = Math.max(from, s); to = Math.min(to, e);
    }
    return to - from > 1e-6;
  });
}
const CORNERS: Spot[] = SOLID.flatMap(({ min, max }): Spot[] => { const by = ROOM + 0.02; return [[min[0] - by, min[1] - by], [min[0] - by, max[1] + by], [max[0] + by, min[1] - by], [max[0] + by, max[1] + by]]; }).filter((s) => canStand(s));
/** The shortest way round the furniture. Nothing if there is none. */
export function way(from: Spot, to: Spot): Spot[] | undefined {
  if (clear(from, to)) return [from, to];
  const all = [from, ...CORNERS, to]; const best = all.map((_, i) => (i ? Infinity : 0)); const before: number[] = []; const left = new Set(all.keys());
  while (left.size) {
    const i = [...left].reduce((a, b) => (best[b]! < best[a]! ? b : a)); left.delete(i);
    if (best[i] === Infinity) return undefined;
    if (i === all.length - 1) { const path: Spot[] = []; for (let k: number | undefined = i; k !== undefined; k = before[k]) path.unshift(all[k]!); return path; }
    for (const j of left) { const d = best[i]! + apart(all[i]!, all[j]!); if (d < best[j]! && clear(all[i]!, all[j]!)) { best[j] = d; before[j] = i; } }
  }
  return undefined;
}
export const length = (path: Spot[]) => path.slice(1).reduce((n, p, i) => n + apart(path[i]!, p), 0);
/** So many metres along a path, and which way it goes there. */
export function along(path: Spot[], metres: number): { at: Spot; heading: number } {
  let left = Math.max(0, metres); let heading = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!; const b = path[i]!; const d = apart(a, b); if (d > 1e-6) heading = headingTo(a, b);
    if (left < d) return { at: [a[0] + (b[0] - a[0]) * left / d, a[1] + (b[1] - a[1]) * left / d], heading };
    left -= d;
  }
  return { at: path.at(-1)!, heading };
}
/** The way to somewhere beside a thing, from which it can be reached, and where nobody else stands if there's a choice. */
export function wayTo(from: Spot, id: string, taken: Spot[] = []): Spot[] | undefined {
  const { position: [x, , z], sizeMeters: [w, , d] } = placed(id); const base = inside([x, z], 0); const [min, max]: [Spot, Spot] = base ? [base.min, base.max] : [[x - w / 2, z - d / 2], [x + w / 2, z + d / 2]];
  const by = ROOM + 0.07; const near = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  // the nearest place on each side, and a few steps along from it
  const beside = [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8].flatMap((step): Spot[] => { const [px, pz] = [near(x, min[0], max[0]) + step, near(z, min[1], max[1]) + step]; return [[min[0] - by, pz], [max[0] + by, pz], [px, min[1] - by], [px, max[1] + by]]; }).filter((s) => canStand(s));
  const free = beside.filter((s) => taken.every((t) => apart(s, t) > 0.6));
  // a long way round is worth it only if it ends nearer to the thing itself
  return (free.length ? free : beside).map((s) => way(from, s)).filter((p) => p !== undefined).sort((a, b) => length(a) + 2 * apart(a.at(-1)!, [x, z]) - length(b) - 2 * apart(b.at(-1)!, [x, z]))[0];
}

// --- who lives there: a round of stops, walked for ever
interface Stop { at: Spot; seconds: number; doing: string; faces: string }
export interface Resident { id: string; name: string; description: string; kind: string[]; height: number; speed: number; stops: Stop[] }
export const RESIDENTS: Resident[] = [
  { id: 'marta', name: 'Marta', description: 'She keeps the radio going.', kind: ['operator', 'person'], height: 1.66, speed: 0.9, stops: [
    { at: [3.05, 2.05], seconds: 20, doing: 'tuning the radio', faces: 'radio' }, { at: [0.3, 1.25], seconds: 16, doing: 'writing at the table', faces: 'cup' }, { at: [2.7, -1.25], seconds: 12, doing: 'stretching by the chair', faces: 'chair' }] },
  { id: 'otto', name: 'Otto', description: 'A small round robot, as high as the table.', kind: ['robot', 'machine'], height: 0.8, speed: 0.6, stops: [
    { at: [-3.1, 1.4], seconds: 25, doing: 'charging on his mat', faces: 'screen' }, { at: [-2.6, -1.5], seconds: 10, doing: 'dusting the lamp', faces: 'lamp' }, { at: [-1.15, 0.3], seconds: 14, doing: 'looking for the ball', faces: 'ball' }] },
];
interface Leg { from: number; to: number; stop?: Stop; path?: Spot[]; next: Stop }
const middle = (id: string): Spot => { const { position: [x, , z] } = placed(id); return [x, z]; };
const ROUNDS = new Map(RESIDENTS.map((r) => {
  let t = 0; const legs: Leg[] = [];
  r.stops.forEach((stop, i) => {
    const next = r.stops[(i + 1) % r.stops.length]!; legs.push({ from: t, to: t += stop.seconds, stop, next });
    const path = way(stop.at, next.at); if (!path) throw new Error(`${r.name} can't get to ${next.doing}`);
    legs.push({ from: t, to: t += length(path) / r.speed, path, next });
  });
  return [r.id, { legs, seconds: t }];
}));
/** Where a resident is, so many seconds after the room opened. */
export function resident(r: Resident, seconds: number): Pose & { doing: string } {
  const round = ROUNDS.get(r.id)!; const t = ((seconds % round.seconds) + round.seconds) % round.seconds; const leg = round.legs.find((l) => t < l.to) ?? round.legs.at(-1)!;
  if (leg.stop) return { at: leg.stop.at, heading: headingTo(leg.stop.at, middle(leg.stop.faces)), pitch: 0, doing: leg.stop.doing };
  return { ...along(leg.path!, (t - leg.from) * r.speed), pitch: 0, walking: true, doing: 'walking across the room' };
}
/** What they say, and when, in a round of its own. */
export const TALK = { seconds: 60, lines: [
  { at: 4, who: 'marta', text: 'There it is. A little to the left of where I had it.' }, { at: 9, who: 'otto', text: 'I have looked for the ball in all the places I can see.' },
  { at: 25, who: 'marta', text: 'Have you looked in the places you can\'t?' }, { at: 30, who: 'otto', text: 'That is a much longer list.' },
  { at: 47, who: 'marta', text: 'Rain by the evening, it says.' },
] };
/** What they answer: the first that fits what was said. The last fits anything. */
export const ANSWERS: Record<string, { to?: RegExp; text: string }[]> = {
  marta: [{ to: /radio|hear|station/i, text: 'Weather, mostly. And a man who reads out the tides.' }, { to: /ball/i, text: "It's under the table. Don't tell him, he's enjoying himself." }, { text: 'Mind the cup, would you?' }],
  otto: [{ to: /ball/i, text: 'Is it lower than me? I do not look lower than me.' }, { text: 'Hello. I am working. It is going well.' }],
};

// --- drawing somebody. A body is as high as it says, faces where it faces, and has no writing on it.
export interface Figure { id: string; height: number; colour: Colour; plan?: 'robot' | 'quadruped'; ears?: boolean; tail?: boolean }
/** What a resident looks like. */
export const drawn = (r: Resident): Figure => ({ id: r.id, height: r.height, ...(r.id === 'otto' ? { colour: [0.35, 0.45, 0.5], plan: 'robot' } : { colour: [0.55, 0.3, 0.15] }) });
export function figure(f: Figure, { at: [x, z], heading, walking }: Pose, seconds: number): Shape[] {
  const k = f.height; const fore = ahead(heading); const side = right(heading); const dark = f.colour.map((c) => c * 0.55) as Colour; const skin = f.colour.map((c) => 0.35 + c * 0.5) as Colour;
  /** Up, forward and to the right, in heights of the body. */
  const p = (up: number, forward = 0, r = 0): Point => add(add([x, up * k, z], fore, forward * k), side, r * k);
  const swing = walking ? Math.sin(seconds * 7) * 0.1 : 0; const both = [-1, 1] as const; const part = (colour: Colour, from: Point, to: Point, r: number) => rod(f.id, colour, from, to, r * k);
  const eyes = (up: number, forward: number, apartBy: number, r: number) => both.map((s) => ball(f.id, [0.02, 0.02, 0.03], p(up, forward, s * apartBy), r * k));
  const tops = (up: number, forward: number, apartBy: number) => (f.ears ? both.map((s) => part(dark, p(up, forward, s * apartBy), p(up + 0.035, forward, s * apartBy * 1.15), 0.028)) : []);
  if (f.plan === 'robot') return [part(f.colour, p(0.26), p(0.52), 0.24), part(dark, p(0.06), p(0.1), 0.055), ball(f.id, skin, p(0.82), 0.17 * k), ball(f.id, [0.3, 0.9, 1], p(0.84, 0.14), 0.055 * k, { glows: true })];
  if (f.plan === 'quadruped') return [
    part(f.colour, p(0.52, -0.35), p(0.55, 0.3), 0.17), ...both.flatMap((s) => [[-0.35, s], [0.3, -s]].map(([forward, w]) => part(dark, p(0.45, forward, s * 0.11), p(0.05, forward! + swing * w!, s * 0.11), 0.05))),
    ball(f.id, skin, p(0.82, 0.48), 0.17 * k), part(skin, p(0.76, 0.56), p(0.75, 0.68), 0.07), ...eyes(0.86, 0.62, 0.075, 0.028), ...(f.ears ? both.map((s) => part(dark, p(0.95, 0.45, s * 0.12), p(0.97, 0.45, s * 0.13), 0.05)) : []), ...(f.tail ? [part(dark, p(0.55, -0.5), p(0.75, -0.85), 0.06)] : []),
  ];
  return [
    part(f.colour, p(0.52), p(0.74), 0.085), ...both.map((s) => part(dark, p(0.47, 0, s * 0.045), p(0.03, swing * s, s * 0.05), 0.032)), ...both.map((s) => part(f.colour, p(0.76, 0, s * 0.11), p(0.47, -swing * s, s * 0.14), 0.025)),
    ball(f.id, skin, p(0.925), 0.072 * k), ...eyes(0.935, 0.066, 0.026, 0.011), ...tops(0.98, 0, 0.05), ...(f.tail ? [part(dark, p(0.48, -0.08), p(0.3, -0.24), 0.03)] : []),
  ];
}
/** Points that show whether any of a being or thing can be seen. */
export function marks(shapes: Shape[]): Point[] {
  return shapes.flatMap((s): Point[] => {
    const { at } = round(s);
    // round things have sides: somebody's shoulder may be in view when their middle isn't
    const sides = ([x, y, z]: Point, r: number): Point[] => { const e = r * 0.95; const c = e * Math.SQRT1_2; return [[x, y, z], [x, y + e, z], [x, y - e, z], ...[[e, 0], [-e, 0], [0, e], [0, -e], [c, c], [c, -c], [-c, c], [-c, -c]].map(([dx, dz]): Point => [x + dx!, y, z + dz!])]; };
    if ('ball' in s) return sides(s.ball.at, s.ball.r); if ('rod' in s) return [at, s.rod.from, s.rod.to].flatMap((p) => sides(p, s.rod.r));
    // near every corner, and at least every 40 cm between, or the middle of something long would be missed
    const { min, max } = s.box; const along = [0, 1, 2].map((i) => { const far = max[i]! - min[i]!; const n = Math.max(1, Math.ceil(far / 0.4)); return Array.from({ length: n + 1 }, (_, k) => min[i]! + far * (0.03 + 0.94 * k / n)); }) as [number[], number[], number[]];
    return [at, ...along[0].flatMap((x) => along[1].flatMap((y) => along[2].map((z): Point => [x, y, z])))];
  });
}
