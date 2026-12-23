/** The Corridor's wardrobe: a few figures made of simple solids, which anybody can wear in their own colors. Metres, +Y up, facing +Z. */
import type { Rig, Wardrobe } from 'visit/avatar';
import type { Point } from 'visit/types';

interface Solid { points: Point[]; triangles: number[] }
type Turn = [axis: 0 | 1 | 2, degrees: number];
const placed = (s: Solid, at: Point, ...turns: Turn[]): Solid => ({ ...s, points: s.points.map((p) => { let q = [...p] as Point; for (const [axis, d] of turns) { const [a, b] = [(axis + 1) % 3, (axis + 2) % 3] as [0 | 1 | 2, 0 | 1 | 2]; const [c, n] = [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)]; const r = [...q] as Point; r[a] = c * q[a] - n * q[b]; r[b] = n * q[a] + c * q[b]; q = r; } return q.map((v, i) => v + at[i]!) as Point; }) });
/** Turned on a lathe: how wide it is at each height, from the bottom up. */
function lathe(profile: [y: number, r: number][], sides = 16): Solid {
  const points: Point[] = profile.flatMap(([y, r]) => Array.from({ length: sides }, (_, i): Point => { const a = (i / sides) * 2 * Math.PI; return [r * Math.sin(a), y, r * Math.cos(a)]; })); const triangles: number[] = [];
  for (let k = 0; k < profile.length - 1; k++) for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; const [a, b, c, d] = [k * sides + i, k * sides + j, (k + 1) * sides + i, (k + 1) * sides + j]; triangles.push(a, b, d, a, d, c); }
  const [low, high] = [points.length, points.length + 1]; points.push([0, profile[0]![0], 0], [0, profile.at(-1)![0], 0]); const top = (profile.length - 1) * sides; for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; triangles.push(low, j, i, high, top + i, top + j); }
  return { points, triangles };
}
const egg = (rx: number, ry: number, rz: number, sides = 16): Solid => { const s = lathe(Array.from({ length: 11 }, (_, i): [number, number] => { const a = ((i / 10) * 2 - 1) * (Math.PI / 2) * 0.985; return [Math.sin(a), Math.cos(a)]; }), sides); return { ...s, points: s.points.map(([x, y, z]) => [x * rx, y * ry, z * rz]) }; };
const rod = (long: number, low: number, high = low, sides = 10): Solid => lathe([[0, low], [long, high]], sides);
/** Each side has corners of its own, so that its edges are sharp. */
const box = (w: number, h: number, d: number): Solid => {
  const points: Point[] = []; const triangles: number[] = [];
  for (const axis of [0, 1, 2]) for (const s of [-1, 1]) { const n = points.length; for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p: number[] = [0, 0, 0]; p[axis] = s; p[(axis + 1) % 3] = u! * s; p[(axis + 2) % 3] = v!; points.push([(p[0]! * w) / 2, (p[1]! * h) / 2, (p[2]! * d) / 2]); } triangles.push(n, n + 1, n + 2, n, n + 2, n + 3); }
  return { points, triangles };
};
const both = (make: (side: 1 | -1) => Solid) => [make(1), make(-1)];
const part = (name: string, color: string, ...solids: Solid[]): Rig['parts'][number] => { const points: number[] = []; const triangles: number[] = []; for (const s of solids) { const n = points.length / 3; points.push(...s.points.flat()); triangles.push(...s.triangles.map((k) => k + n)); } return { name, color, points, triangles }; };

export const wardrobe: Wardrobe = {
  fox: {
    description: 'A small fox with dark legs and a white tip to its tail.', heightMeters: 0.62, eyeHeightMeters: 0.47,
    parts: [
      part('coat', '#c8622d', placed(egg(0.095, 0.105, 0.24), [0, 0.3, -0.02]), placed(rod(0.2, 0.075, 0.055), [0, 0.32, 0.13], [0, 35]), placed(egg(0.09, 0.08, 0.095), [0, 0.47, 0.25]), ...both((s) => placed(rod(0.13, 0.04, 0.004, 6), [s * 0.055, 0.51, 0.23], [2, -s * 12])), placed(egg(0.06, 0.06, 0.2), [0, 0.3, -0.38], [0, 28])),
      part('legs', '#33241d', ...both((s) => placed(rod(0.24, 0.02, 0.034), [s * 0.055, 0, 0.13])), ...both((s) => placed(rod(0.24, 0.02, 0.04), [s * 0.055, 0, -0.17]))),
      part('tip', '#f1e9dc', placed(egg(0.05, 0.05, 0.09), [0, 0.378, -0.527], [0, 28]), placed(lathe([[0, 0.052], [0.13, 0.014]], 12), [0, 0.455, 0.31], [0, 98]), placed(egg(0.055, 0.09, 0.04), [0, 0.35, 0.2], [0, 25])),
      part('eyes', '#15110f', ...both((s) => placed(egg(0.012, 0.014, 0.01, 8), [s * 0.042, 0.492, 0.328])), placed(egg(0.015, 0.012, 0.012, 8), [0, 0.442, 0.445])),
    ],
  },
  robot: {
    description: 'A tall robot of painted steel, with a lamp for a face.', heightMeters: 1.9, eyeHeightMeters: 1.66,
    parts: [
      part('shell', '#5f7f8c', placed(box(0.5, 0.56, 0.3), [0, 1.14, 0]), placed(box(0.34, 0.27, 0.27), [0, 1.65, 0]), ...both((s) => placed(box(0.13, 0.34, 0.15), [s * 0.34, 1.21, 0])), ...both((s) => placed(box(0.12, 0.32, 0.14), [s * 0.34, 0.84, 0.03], [0, -8])), ...both((s) => placed(box(0.16, 0.36, 0.18), [s * 0.13, 0.31, 0])), ...both((s) => placed(box(0.19, 0.09, 0.31), [s * 0.13, 0.045, 0.04]))),
      part('joints', '#2c3338', placed(rod(0.12, 0.06), [0, 1.41, 0]), placed(box(0.36, 0.15, 0.22), [0, 0.79, 0]), ...both((s) => placed(rod(0.28, 0.055), [s * 0.13, 0.46, 0])), ...both((s) => placed(egg(0.085, 0.085, 0.085), [s * 0.3, 1.36, 0])), ...both((s) => placed(egg(0.06, 0.06, 0.06), [s * 0.34, 1.02, 0])), ...both((s) => placed(box(0.09, 0.12, 0.11), [s * 0.34, 0.63, 0.05])), placed(rod(0.12, 0.008), [0.1, 1.77, 0])),
      part('lamp', '#ffc65c', placed(box(0.26, 0.09, 0.02), [0, 1.665, 0.14]), placed(egg(0.022, 0.022, 0.022, 10), [0.1, 1.88, 0]), placed(box(0.1, 0.03, 0.01), [0.14, 1.29, 0.153])),
    ],
  },
  cloud: {
    description: 'A low cloud with one eye, a hand’s breadth off the floor.', heightMeters: 1.2, eyeHeightMeters: 0.86,
    parts: [
      part('mist', '#dfe5ea', placed(egg(0.42, 0.3, 0.3, 20), [0, 0.5, 0]), placed(egg(0.27, 0.27, 0.25, 18), [-0.3, 0.6, -0.02]), placed(egg(0.29, 0.29, 0.26, 18), [0.27, 0.62, 0.02]), placed(egg(0.32, 0.36, 0.3, 20), [0.02, 0.84, 0]), placed(egg(0.2, 0.17, 0.2), [-0.44, 0.42, 0.04]), placed(egg(0.2, 0.17, 0.2), [0.46, 0.43, 0])),
      part('eye', '#fbfbf7', placed(egg(0.12, 0.12, 0.06), [0.02, 0.86, 0.275])), part('pupil', '#26303a', placed(egg(0.05, 0.058, 0.025, 14), [0.02, 0.86, 0.325])),
    ],
  },
  heron: {
    description: 'A grey heron on thin legs, with a long neck and a longer beak.', heightMeters: 1.25, eyeHeightMeters: 1.16,
    parts: [
      part('feathers', '#8794a1', placed(egg(0.13, 0.15, 0.27), [0, 0.68, -0.05], [0, -14]), placed(egg(0.06, 0.035, 0.14), [0, 0.59, -0.33], [0, -24])),
      part('neck', '#e6e6e1', placed(rod(0.22, 0.06, 0.04), [0, 0.74, 0.14], [0, 28]), placed(rod(0.25, 0.04, 0.033), [0, 0.92, 0.23], [0, -14]), placed(egg(0.052, 0.05, 0.085), [0, 1.17, 0.2])),
      part('beak', '#d9a13f', placed(rod(0.24, 0.022, 0.003, 8), [0, 1.16, 0.27], [0, 95])), part('legs', '#6b6350', ...both((s) => placed(rod(0.56, 0.011), [s * 0.05, 0, 0])), ...both((s) => placed(box(0.05, 0.012, 0.14), [s * 0.05, 0.006, 0.04]))),
      part('eyes', '#17191c', ...both((s) => placed(egg(0.009, 0.011, 0.011, 8), [s * 0.046, 1.18, 0.23])), placed(rod(0.15, 0.012, 0.003, 6), [0, 1.2, 0.15], [0, -118])),
    ],
  },
};
