/**
 * Takes a door's file apart, and keeps only its shape: where its corners are, and which part each belongs to. Pictures, materials, scripts and movements
 * are never read, and nothing outside the file is ever asked for. What comes out is written anew, so whatever wasn't understood is gone. A file that isn't
 * what modules/places.md says is refused whole.
 */
import { ONE, openGlb, put, times, type M4 } from 'visit/gltf';

export type PartName = 'frame' | 'leaf' | 'leaf.l' | 'leaf.r' | 'handle' | 'knocker' | 'light' | 'window';
export interface Part { name: PartName; /** The leaf it moves with. */ on?: 'leaf' | 'leaf.l' | 'leaf.r'; /** Millimetres: x, y, z, and on. */ points: number[]; /** Three points for each triangle. */ triangles: number[] }
export interface Shape { parts: Part[]; /** Where there is room for the name, in millimetres. */ sign?: [number, number, number] }
export const MOST = { nodes: 400, deep: 24, triangles: 20_000, points: 30_000, json: 500_000 };
/** The bay, in metres, with a hair to spare. */
const BAY = [[-1.501, 1.501], [-0.001, 3.001], [-0.501, 0.501]] as const;
const LEAVES = ['leaf', 'leaf.l', 'leaf.r'] as const; const PARTS: readonly string[] = ['frame', ...LEAVES, 'handle', 'knocker', 'light', 'window'];
const no = (why: string): never => { throw new Error(`the door's file ${why}`); };
export function shapeOf(file: Uint8Array): Shape {
  const { nodes, meshes, roots, read, local, whole, list } = openGlb(file, no, MOST);
  const found: { name: PartName; on?: Part['on']; points: [number, number, number][]; triangles: number[] }[] = []; let sign: [number, number, number] | undefined; let floor: [number, number, number] = [0, 0, 0]; let points = 0; let triangles = 0; const been = new Set<number>();
  const walk = (i: number, above: M4, name: PartName, on: Part['on'], deep: number) => {
    const n = nodes[i] ?? no('points at something that is missing'); if (been.has(i) || deep > MOST.deep) no('goes round in circles, or too deep'); been.add(i);
    const called = typeof n.name === 'string' ? n.name : ''; const part = (PARTS.includes(called) ? called : name) as PartName; const leaf = LEAVES.find((l) => l === called) ?? on;
    const here = times(above, local(n)); if (called === 'sign') sign = put(here, 0, 0, 0); if (called === 'threshold') floor = put(here, 0, 0, 0);
    if (n.mesh !== undefined) for (const p of list((meshes[whole(n.mesh)] ?? no('points at something that is missing')).primitives)) {
      if (p.mode !== undefined && p.mode !== 4) continue; const flat = read((p.attributes as { POSITION?: unknown } | undefined)?.POSITION, 'VEC3', MOST.points - points); const all: [number, number, number][] = []; for (let k = 0; k < flat.length; k += 3) all.push(put(here, flat[k]!, flat[k + 1]!, flat[k + 2]!)); points += all.length;
      const index = p.indices === undefined ? all.map((_, k) => k) : read(p.indices, 'SCALAR', 3 * (MOST.triangles - triangles)); triangles += index.length / 3; if (index.length % 3 || triangles > MOST.triangles || index.some((k) => k >= all.length)) no('has too many triangles, or broken ones');
      found.push({ name: part, ...(leaf ? { on: leaf } : {}), points: all, triangles: index });
    }
    for (const c of Array.isArray(n.children) ? n.children : []) walk(whole(c), here, part, leaf, deep + 1);
  };
  for (const i of roots) walk(i, ONE, 'frame', undefined, 0); if (!triangles) no('has nothing to show');
  const mm = (p: [number, number, number]) => p.map((v, i) => { const at = v - floor[i]!; if (!(at >= BAY[i]![0] && at <= BAY[i]![1])) no('sticks out of its bay, 3 m wide, 3 m high and 1 m deep'); return Math.round(at * 1000); });
  const parts = new Map<string, Part>();
  for (const f of found) { const key = `${f.name} ${f.on}`; const p = parts.get(key) ?? { name: f.name, ...(f.on ? { on: f.on } : {}), points: [], triangles: [] }; parts.set(key, p); const n = p.points.length / 3; for (const at of f.points) p.points.push(...mm(at)); for (const k of f.triangles) p.triangles.push(k + n); }
  return { parts: [...parts.values()], ...(sign ? { sign: mm(sign) as [number, number, number] } : {}) };
}
