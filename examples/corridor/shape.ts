/**
 * Takes a door's file apart, and keeps only its shape: where its corners are, and which part each belongs to. Pictures, materials, scripts and movements
 * are never read, and nothing outside the file is ever asked for. What comes out is written anew, so whatever wasn't understood is gone. A file that isn't
 * what modules/places.md says is refused whole.
 */
export type PartName = 'frame' | 'leaf' | 'leaf.l' | 'leaf.r' | 'handle' | 'knocker' | 'light' | 'window';
export interface Part { name: PartName; /** The leaf it moves with. */ on?: 'leaf' | 'leaf.l' | 'leaf.r'; /** Millimetres: x, y, z, and on. */ points: number[]; /** Three points for each triangle. */ triangles: number[] }
export interface Shape { parts: Part[]; /** Where there is room for the name, in millimetres. */ sign?: [number, number, number] }
export const MOST = { nodes: 400, deep: 24, triangles: 20_000, points: 30_000, json: 500_000 };
/** The bay, in metres, with a hair to spare. */
const BAY = [[-1.501, 1.501], [-0.001, 3.001], [-0.501, 0.501]] as const;
const LEAVES = ['leaf', 'leaf.l', 'leaf.r'] as const; const PARTS: readonly string[] = ['frame', ...LEAVES, 'handle', 'knocker', 'light', 'window'];
const no = (why: string): never => { throw new Error(`the door's file ${why}`); };
type Any = Record<string, unknown>; type M4 = number[];
const ONE: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const times = (a: M4, b: M4): M4 => Array.from({ length: 16 }, (_, i) => { const c = Math.floor(i / 4); const r = i % 4; return [0, 1, 2, 3].reduce((n, k) => n + a[k * 4 + r]! * b[c * 4 + k]!, 0); });
const put = (m: M4, [x, y, z]: number[]): [number, number, number] => [0, 1, 2].map((r) => m[r]! * x! + m[4 + r]! * y! + m[8 + r]! * z! + m[12 + r]!) as [number, number, number];
const numbers = (v: unknown, n: number, or: number[]): number[] => (v === undefined ? or : Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x) && Math.abs(x) < 1e6) ? v : no('has a place that makes no sense'));
const whole = (v: unknown, or?: number): number => { const n = v === undefined ? or : v; return Number.isSafeInteger(n) && (n as number) >= 0 ? (n as number) : no('has a number that makes no sense'); };
const list = (v: unknown): Any[] => (v === undefined ? [] : Array.isArray(v) && v.every((x) => x && typeof x === 'object' && !Array.isArray(x)) ? v : no('is put together wrong'));

export function shapeOf(file: Uint8Array): Shape {
  const d = new DataView(file.buffer, file.byteOffset, file.byteLength); if (file.length < 20 || d.getUint32(0, true) !== 0x46546c67 || d.getUint32(4, true) !== 2 || d.getUint32(8, true) !== file.length) no("isn't glTF 2.0, as one .glb");
  const size = d.getUint32(12, true); if (d.getUint32(16, true) !== 0x4e4f534a || size > MOST.json || 20 + size > file.length) no('begins wrong, or says too much'); const after = 20 + size;
  let bin: DataView = new DataView(new ArrayBuffer(0)); if (after + 8 <= file.length) { const n = d.getUint32(after, true); if (d.getUint32(after + 4, true) !== 0x004e4942 || after + 8 + n > file.length) no('ends wrong'); bin = new DataView(file.buffer, file.byteOffset + after + 8, n); }
  let g: Any; try { g = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(file.subarray(20, after))) as Any; } catch { return no("can't be read"); }
  if (!g || typeof g !== 'object') no('is put together wrong');
  for (const x of [...list(g.buffers), ...list(g.images)]) if ('uri' in x) no('has a link in it. Everything has to be inside'); if (Array.isArray(g.extensionsRequired) && g.extensionsRequired.length) no(`needs ${String(g.extensionsRequired[0]).replace(/[^\w]/g, '').slice(0, 40)}, which isn't used here`);
  const nodes = list(g.nodes); const meshes = list(g.meshes); const accessors = list(g.accessors); const views = list(g.bufferViews); if (nodes.length > MOST.nodes) no(`has over ${MOST.nodes} nodes`);

  const read = (index: unknown, type: 'VEC3' | 'SCALAR', most: number): number[] => {
    const a = accessors[whole(index)] ?? no('points at something that is missing'); const v = views[whole(a.bufferView)] ?? no('points at something that is missing'); if (a.sparse || a.type !== type || v.buffer !== 0) no("keeps its corners in a way that isn't used here");
    const kind = a.componentType; const bytes = kind === 5126 && type === 'VEC3' ? 4 : type === 'SCALAR' ? ({ 5121: 1, 5123: 2, 5125: 4 } as Record<string, number>)[String(kind)] : undefined; if (!bytes) return no("keeps its corners in a way that isn't used here");
    const wide = type === 'VEC3' ? 3 : 1; const count = whole(a.count); if (count > most) no('has too many corners'); const from = whole(v.byteOffset, 0) + whole(a.byteOffset, 0); const step = whole(v.byteStride, bytes * wide); if (step < bytes * wide || step > 252) no("keeps its corners in a way that isn't used here");
    if (count && (whole(a.byteOffset, 0) + (count - 1) * step + bytes * wide > whole(v.byteLength) || from + (count - 1) * step + bytes * wide > bin.byteLength)) no('points past its own end');
    const out: number[] = []; for (let i = 0; i < count; i++) for (let k = 0; k < wide; k++) { const at = from + i * step + k * bytes; out.push(kind === 5126 ? bin.getFloat32(at, true) : bytes === 1 ? bin.getUint8(at) : bytes === 2 ? bin.getUint16(at, true) : bin.getUint32(at, true)); } return out;
  };
  const found: { name: PartName; on?: Part['on']; points: [number, number, number][]; triangles: number[] }[] = []; let sign: [number, number, number] | undefined; let floor: [number, number, number] = [0, 0, 0]; let points = 0; let triangles = 0; const been = new Set<number>();
  const walk = (i: number, above: M4, name: PartName, on: Part['on'], deep: number) => {
    const n = nodes[i] ?? no('points at something that is missing'); if (been.has(i) || deep > MOST.deep) no('goes round in circles, or too deep'); been.add(i);
    const called = typeof n.name === 'string' ? n.name : ''; const part = (PARTS.includes(called) ? called : name) as PartName; const leaf = LEAVES.find((l) => l === called) ?? on;
    const [x, y, z, w] = numbers(n.rotation, 4, [0, 0, 0, 1]) as [number, number, number, number]; const [sx, sy, sz] = numbers(n.scale, 3, [1, 1, 1]) as [number, number, number]; const t = numbers(n.translation, 3, [0, 0, 0]);
    const own = n.matrix !== undefined ? numbers(n.matrix, 16, ONE) : [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0, 2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, ...t, 1];
    const here = times(above, own); if (called === 'sign') sign = put(here, [0, 0, 0]); if (called === 'threshold') floor = put(here, [0, 0, 0]);
    if (n.mesh !== undefined) for (const p of list((meshes[whole(n.mesh)] ?? no('points at something that is missing')).primitives)) {
      if (p.mode !== undefined && p.mode !== 4) continue; const flat = read((p.attributes as Any | undefined)?.POSITION, 'VEC3', MOST.points - points); const all: [number, number, number][] = []; for (let k = 0; k < flat.length; k += 3) all.push(put(here, flat.slice(k, k + 3))); points += all.length;
      const index = p.indices === undefined ? all.map((_, k) => k) : read(p.indices, 'SCALAR', 3 * (MOST.triangles - triangles)); triangles += index.length / 3; if (index.length % 3 || triangles > MOST.triangles || index.some((k) => k >= all.length)) no('has too many triangles, or broken ones');
      found.push({ name: part, ...(leaf ? { on: leaf } : {}), points: all, triangles: index });
    }
    for (const c of Array.isArray(n.children) ? n.children : []) walk(whole(c), here, part, leaf, deep + 1);
  };
  const scene = list(g.scenes)[whole(g.scene, 0)]; for (const i of Array.isArray(scene?.nodes) ? scene.nodes : no('has nothing to show')) walk(whole(i), ONE, 'frame', undefined, 0); if (!triangles) no('has nothing to show');
  const mm = (p: [number, number, number]) => p.map((v, i) => { const at = v - floor[i]!; if (!(at >= BAY[i]![0] && at <= BAY[i]![1])) no('sticks out of its bay, 3 m wide, 3 m high and 1 m deep'); return Math.round(at * 1000); });
  const parts = new Map<string, Part>();
  for (const f of found) { const key = `${f.name} ${f.on}`; const p = parts.get(key) ?? { name: f.name, ...(f.on ? { on: f.on } : {}), points: [], triangles: [] }; parts.set(key, p); const n = p.points.length / 3; for (const at of f.points) p.points.push(...mm(at)); for (const k of f.triangles) p.triangles.push(k + n); }
  return { parts: [...parts.values()], ...(sign ? { sign: mm(sign) as [number, number, number] } : {}) };
}
