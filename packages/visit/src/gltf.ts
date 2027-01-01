/** Reads a glTF 2.0 file from a stranger, as one `.glb`, and writes a plain one. Only shapes are ever read, and nothing outside the file is asked for. */
export type Any = Record<string, unknown>; export type M4 = number[]; export type P3 = [x: number, y: number, z: number];
/** Says why a file is refused. It never repeats what is in the file. */
export type No = (why: string) => never;
export const ONE: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export const times = (a: M4, b: M4): M4 => { const out = new Array<number>(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r]! * b[c * 4]! + a[4 + r]! * b[c * 4 + 1]! + a[8 + r]! * b[c * 4 + 2]! + a[12 + r]! * b[c * 4 + 3]!; return out; };
export const put = (m: M4, x: number, y: number, z: number): P3 => [m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!];

export interface Glb {
  json: Any; nodes: Any[]; meshes: Any[];
  /** The nodes that are shown first. */
  roots: number[];
  /** A list of numbers, or of threes, fours and sixteens of them. */
  read(index: unknown, type: 'SCALAR' | 'VEC3' | 'VEC4' | 'MAT4', most: number): number[];
  /** Where a node is, from the one it hangs from. */
  local(node: Any): M4;
  whole(v: unknown, or?: number): number; list(v: unknown): Any[];
}
const WIDE = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 };
/** `ignores`: extensions that it may say it needs, because nothing they change is read. */
export function openGlb(file: Uint8Array, no: No, most: { json: number; nodes: number }, ignores: (extension: string) => boolean = () => false): Glb {
  const numbers = (v: unknown, n: number, or: number[]): number[] => (v === undefined ? or : Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x) && Math.abs(x) < 1e6) ? v : no('has a place that makes no sense'));
  const whole = (v: unknown, or?: number): number => { const n = v === undefined ? or : v; return Number.isSafeInteger(n) && (n as number) >= 0 ? (n as number) : no('has a number that makes no sense'); };
  const list = (v: unknown): Any[] => (v === undefined ? [] : Array.isArray(v) && v.every((x) => x && typeof x === 'object' && !Array.isArray(x)) ? v : no('is put together wrong'));
  const d = new DataView(file.buffer, file.byteOffset, file.byteLength); if (file.length < 20 || d.getUint32(0, true) !== 0x46546c67 || d.getUint32(4, true) !== 2 || d.getUint32(8, true) !== file.length) no("isn't glTF 2.0, as one .glb");
  const size = d.getUint32(12, true); if (d.getUint32(16, true) !== 0x4e4f534a || size > most.json || 20 + size > file.length) no('begins wrong, or says too much'); const after = 20 + size;
  let bin: DataView = new DataView(new ArrayBuffer(0)); if (after + 8 <= file.length) { const n = d.getUint32(after, true); if (d.getUint32(after + 4, true) !== 0x004e4942 || after + 8 + n > file.length) no('ends wrong'); bin = new DataView(file.buffer, file.byteOffset + after + 8, n); }
  let json: Any; try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(file.subarray(20, after))) as Any; } catch { return no("can't be read"); }
  if (!json || typeof json !== 'object') no('is put together wrong');
  for (const x of [...list(json.buffers), ...list(json.images)]) if ('uri' in x) no('has a link in it. Everything has to be inside');
  const needs = Array.isArray(json.extensionsRequired) ? json.extensionsRequired.map(String).find((e) => !ignores(e)) : undefined; if (needs !== undefined) no(`needs ${needs.replace(/[^\w]/g, '').slice(0, 40)}, which isn't used here`);
  const nodes = list(json.nodes); const meshes = list(json.meshes); const accessors = list(json.accessors); const views = list(json.bufferViews); if (nodes.length > most.nodes) no(`has over ${most.nodes} nodes`);
  const scene = list(json.scenes)[whole(json.scene, 0)]; const roots = Array.isArray(scene?.nodes) ? scene.nodes.map((i) => whole(i)) : no('has nothing to show');
  return {
    json, nodes, meshes, roots, whole, list,
    read(index, type, most) {
      const a = accessors[whole(index)] ?? no('points at something that is missing'); const v = views[whole(a.bufferView)] ?? no('points at something that is missing'); if (a.sparse || a.type !== type || v.buffer !== 0) no("keeps its corners in a way that isn't used here");
      const kind = a.componentType; const wide = WIDE[type]; const float = kind === 5126 && type !== 'SCALAR'; const bytes = float ? 4 : type === 'SCALAR' || type === 'VEC4' ? ({ 5121: 1, 5123: 2, 5125: 4 } as Record<string, number>)[String(kind)] : undefined; if (!bytes) return no("keeps its corners in a way that isn't used here");
      const count = whole(a.count); if (count > most) no('has too many corners'); const from = whole(v.byteOffset, 0) + whole(a.byteOffset, 0); const step = whole(v.byteStride, bytes * wide); if (step < bytes * wide || step > 252) no("keeps its corners in a way that isn't used here");
      if (count && (whole(a.byteOffset, 0) + (count - 1) * step + bytes * wide > whole(v.byteLength) || from + (count - 1) * step + bytes * wide > bin.byteLength)) no('points past its own end');
      const share = a.normalized && !float ? (bytes === 1 ? 255 : 65_535) : 1; const out = new Array<number>(count * wide);
      for (let i = 0; i < count; i++) for (let k = 0; k < wide; k++) { const at = from + i * step + k * bytes; out[i * wide + k] = float ? bin.getFloat32(at, true) : (bytes === 1 ? bin.getUint8(at) : bytes === 2 ? bin.getUint16(at, true) : bin.getUint32(at, true)) / share; } return out;
    },
    local(n) {
      const [x, y, z, w] = numbers(n.rotation, 4, [0, 0, 0, 1]) as [number, number, number, number]; const [sx, sy, sz] = numbers(n.scale, 3, [1, 1, 1]) as P3; const t = numbers(n.translation, 3, [0, 0, 0]);
      return n.matrix !== undefined ? numbers(n.matrix, 16, ONE) : [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0, 2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, ...t, 1];
    },
  };
}

/** One part, in one color. `points` are x, y, z and on, in metres. */
export interface Part { name: string; color: string; points: number[]; triangles: number[] }
/** As the light comes off it, which is how glTF counts. */
const linear = (hex: string) => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return +(c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).toFixed(4); });
/** Bones for the first part. Nothing is turned where it stands, so every bone's axes are the file's own. */
export interface Skeleton {
  /** A bone comes after the one it hangs from. `at` is from the origin, in metres. */ joints: { name: string; at: P3; parent?: number }[];
  /** Four for each corner. The shares of a corner add up to one. */ by: Uint16Array; share: Float32Array;
}
/** A `.glb` with these parts, a plain color on each, named points, and bones if there are any. There is nothing else in it. */
export function writeGlb(parts: Part[], points: Record<string, P3> = {}, skeleton?: Skeleton): Uint8Array {
  const accessors: object[] = []; const views: object[] = []; const bin: Buffer[] = []; let at = 0;
  const view = (data: Float32Array | Uint32Array | Uint16Array, target?: number) => { const b = Buffer.from(data.buffer); views.push({ buffer: 0, byteOffset: at, byteLength: b.length, ...(target ? { target } : {}) }); const pad = (4 - (b.length % 4)) % 4; bin.push(b, Buffer.alloc(pad)); at += b.length + pad; return views.length - 1; };
  const meshes = parts.map((p, i) => {
    const flat = new Float32Array(p.points); const min = [Infinity, Infinity, Infinity]; const max = [-Infinity, -Infinity, -Infinity]; flat.forEach((v, k) => { min[k % 3] = Math.min(min[k % 3]!, v); max[k % 3] = Math.max(max[k % 3]!, v); });
    const count = flat.length / 3; const small = count < 65_535; accessors.push({ bufferView: view(flat, 34_962), componentType: 5126, count, type: 'VEC3', min, max }, { bufferView: view(small ? new Uint16Array(p.triangles) : new Uint32Array(p.triangles), 34_963), componentType: small ? 5123 : 5125, count: p.triangles.length, type: 'SCALAR' });
    const [position, indices] = [accessors.length - 2, accessors.length - 1]; if (i || !skeleton) return { primitives: [{ attributes: { POSITION: position }, indices, material: i }] };
    accessors.push({ bufferView: view(skeleton.by, 34_962), componentType: 5123, count, type: 'VEC4' }, { bufferView: view(skeleton.share, 34_962), componentType: 5126, count, type: 'VEC4' });
    return { primitives: [{ attributes: { POSITION: position, JOINTS_0: accessors.length - 2, WEIGHTS_0: accessors.length - 1 }, indices, material: i }] };
  });
  const nodes: Any[] = [...parts.map((p, mesh) => ({ name: p.name, mesh })), ...Object.entries(points).map(([name, translation]) => ({ name, translation }))]; const roots = nodes.map((_, i) => i); let skins: object[] | undefined;
  if (skeleton) {
    const { joints } = skeleton; const top = nodes.length; const first = top + 1; const under = (of?: number) => joints.flatMap((j, i) => (j.parent === of ? [first + i] : [])); const near = (v: number) => +v.toFixed(4);
    accessors.push({ bufferView: view(new Float32Array(joints.flatMap(({ at: [x, y, z] }) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1]))), componentType: 5126, count: joints.length, type: 'MAT4' });
    roots.push(top); nodes[0]!.skin = 0; nodes.push({ name: 'rig', children: under() }); skins = [{ skeleton: top, joints: joints.map((_, i) => first + i), inverseBindMatrices: accessors.length - 1 }];
    joints.forEach((j, i) => { const from = j.parent === undefined ? [0, 0, 0] : joints[j.parent]!.at; const children = under(i); nodes.push({ name: j.name, translation: j.at.map((v, k) => near(v - from[k]!)), ...(children.length ? { children } : {}) }); });
  }
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: roots }], nodes, meshes, ...(skins ? { skins } : {}), materials: parts.map((p) => ({ pbrMetallicRoughness: { baseColorFactor: [...linear(p.color), 1], metallicFactor: 0, roughnessFactor: 0.9 } })), accessors, bufferViews: views, buffers: [{ byteLength: at }] };
  const chunk = (type: number, data: Buffer, fill: number) => { const pad = Buffer.alloc((4 - (data.length % 4)) % 4, fill); const head = Buffer.alloc(8); head.writeUInt32LE(data.length + pad.length, 0); head.writeUInt32LE(type, 4); return Buffer.concat([head, data, pad]); };
  const body = Buffer.concat([chunk(0x4e4f534a, Buffer.from(JSON.stringify(json)), 0x20), chunk(0x004e4942, Buffer.concat(bin), 0)]); const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + body.length, 8);
  return new Uint8Array(Buffer.concat([head, body]));
}
