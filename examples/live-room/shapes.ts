/** Boxes, balls and rods, and where a line meets them. Metres, +Y up, as in modules/positions.md. */
import type { Point } from '../../src/types.ts';

export type Colour = [r: number, g: number, b: number];
type Form =
  | { box: { min: Point; max: Point } }
  | { ball: { at: Point; r: number } }
  /** Round, with round ends. */
  | { rod: { from: Point; to: Point; r: number } };
export type Shape = Form & { /** The thing or being it is part of. */ of: string; colour: Colour; /** Gives light, so nothing shades it. */ glows?: boolean; /** Boards, drawn in the picture. */ boards?: boolean };

export const add = (a: Point, b: Point, k = 1): Point => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const long = (a: Point) => Math.sqrt(dot(a, a));
export const unit = (a: Point): Point => { const l = long(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** A ball round the whole shape. */
export function round(s: Shape): { at: Point; r: number } {
  if ('ball' in s) return s.ball;
  const [a, b, r] = 'box' in s ? [s.box.min, s.box.max, 0] : [s.rod.from, s.rod.to, s.rod.r];
  return { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], r: long(minus(b, a)) / 2 + r };
}

function ball(at: Point, r: number, o: Point, d: Point): number {
  const x = o[0] - at[0]; const y = o[1] - at[1]; const z = o[2] - at[2];
  const b = x * d[0] + y * d[1] + z * d[2]; const h = b * b - (x * x + y * y + z * z - r * r);
  return h < 0 ? Infinity : -b - Math.sqrt(h);
}
/** How far along the line from `o` towards `d` (one metre long) the shape begins. Infinity if it isn't met. A line that starts inside doesn't meet it. */
export function meets(s: Shape, o: Point, d: Point): number {
  let t: number;
  if ('ball' in s) t = ball(s.ball.at, s.ball.r, o, d);
  else if ('box' in s) {
    let near = -Infinity; let far = Infinity; const { min, max } = s.box;
    for (let i = 0; i < 3; i++) {
      const a = (min[i]! - o[i]!) / d[i]!; const b = (max[i]! - o[i]!) / d[i]!;
      // along the face exactly: neither side is ever crossed
      if (d[i] === 0) { if (o[i]! < min[i]! || o[i]! > max[i]!) return Infinity; continue; }
      near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
    }
    t = near <= far ? near : Infinity;
  } else {
    const { from, to, r } = s.rod; const ba = minus(to, from); const oa = minus(o, from); const baba = dot(ba, ba);
    if (baba < 1e-9) return ball(from, r, o, d) > 1e-4 ? ball(from, r, o, d) : Infinity;
    const bard = dot(ba, d); const baoa = dot(ba, oa); const a = baba - bard * bard; const b = baba * dot(d, oa) - baoa * bard; const c = baba * dot(oa, oa) - baoa * baoa - r * r * baba;
    const h = b * b - a * c; t = Infinity;
    if (a > 1e-9 && h >= 0) { const side = (-b - Math.sqrt(h)) / a; const along = baoa + side * bard; if (along > 0 && along < baba) t = side; }
    if (t === Infinity) t = Math.min(ball(from, r, o, d), ball(to, r, o, d));
  }
  return t > 1e-4 ? t : Infinity;
}
/** Which way the surface faces at a point on it. */
export function faces(s: Shape, p: Point): Point {
  if ('ball' in s) return unit(minus(p, s.ball.at));
  if ('rod' in s) { const { from, to } = s.rod; const ba = minus(to, from); const k = Math.max(0, Math.min(1, dot(minus(p, from), ba) / (dot(ba, ba) || 1))); return unit(minus(p, add(from, ba, k))); }
  const { min, max } = s.box; let best = Infinity; let n: Point = [0, 1, 0];
  for (let i = 0; i < 3; i++) for (const [at, way] of [[min[i]!, -1], [max[i]!, 1]] as const) { const off = Math.abs(p[i]! - at); if (off < best) { best = off; n = [0, 0, 0]; n[i] = way; } }
  return n;
}
/** Whether anything stands between two points. */
export function between(shapes: Shape[], a: Point, b: Point): boolean {
  const way = minus(b, a); const far = long(way); const d = unit(way);
  return shapes.some((s) => meets(s, a, d) < far - 1e-3);
}
