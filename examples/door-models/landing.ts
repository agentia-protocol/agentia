/** The Ferry Landing's own door: round, of tarred planks, with a brass porthole and a rope for a handle. */
import type { Game } from 'visit/host';
import { box, disc, glb, ring, slab, type Solid } from './glb.ts';

const AT: [number, number] = [0, 1.32]; const R = 1.08;
/** A round leaf of upright planks, each a little in front of or behind the next. */
const planks = (n: number): Solid[] => Array.from({ length: n }, (_, i) => {
  const [a, b] = [-R + (2 * R * i) / n + 0.006, -R + (2 * R * (i + 1)) / n - 0.006]; const half = (x: number) => Math.sqrt(Math.max(0, R * R - x * x)); const across = Array.from({ length: 7 }, (_, k) => a + ((b - a) * k) / 6); const front = i % 2 ? 0.05 : 0.065;
  const all = [...across.map((x): [number, number] => [x, AT[1] - half(x)]), ...across.toReversed().map((x): [number, number] => [x, AT[1] + half(x)])];
  return slab(all.filter((p, k) => { const q = all[(k + 1) % all.length]!; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6; }), -0.04, front);
});
export const landingDoor: NonNullable<Game['door']> = {
  look: { description: 'A round door of tarred planks, with a brass porthole and a rope for a handle.', shape: ['porthole', 'round'], colors: { leaf: '#4a3626', frame: '#6f5a3c', handle: '#c9ab73', window: '#c08a35', light: '#ffcf7a' } },
  model: glb([
    { name: 'frame', solids: [ring(AT, R + 0.01, R + 0.2, -0.16, 0.14), box([-0.62, 0, -0.2], [0.62, 0.16, 0.34]), ...[45, 90, 135, 225, 315].map((a) => disc([AT[0] + (R + 0.105) * Math.cos((a * Math.PI) / 180), AT[1] + (R + 0.105) * Math.sin((a * Math.PI) / 180)], 0.045, 0.14, 0.17, 12))] },
    { name: 'leaf', solids: planks(9), children: [
      { name: 'window', solids: [ring([0, 1.72], 0.2, 0.29, 0.06, 0.12), ...Array.from({ length: 8 }, (_, i) => disc([0.245 * Math.cos((i * Math.PI) / 4), 1.72 + 0.245 * Math.sin((i * Math.PI) / 4)], 0.018, 0.12, 0.135, 8))] },
      { name: 'light', solids: [disc([0, 1.72], 0.2, 0.05, 0.075)] },
      { name: 'handle', solids: [ring([0.62, 1.3], 0.14, 0.175, 0.065, 0.1, 200, 340, 20), disc([0.473, 1.246], 0.035, 0.05, 0.12, 12), disc([0.767, 1.246], 0.035, 0.05, 0.12, 12)] },
    ] },
    { name: 'sign', at: [0, 2.72, 0.1] },
  ]),
};
