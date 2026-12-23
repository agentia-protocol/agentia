/** Reads the shape and the bones out of a binary FBX file. Pictures, movements, scripts and the paths on its maker's computer are passed over unread. */
import { inflateSync } from 'node:zlib';
import type { Raw } from './avatar.ts';
import { ONE, put, times, type M4, type No, type P3 } from './gltf.ts';

/** A list stays packed until somebody asks for it. */
type Prop = number | string | ((most: number) => number[]);
interface Node { name: string; props: Prop[]; kids: Node[] }
const MAGIC = 'Kaydara FBX Binary  \0'; const MOST = { nodes: 300_000, deep: 40, bones: 2000 };
export const isFbx = (file: Uint8Array) => Buffer.from(file.subarray(0, 21)).toString('latin1') === MAGIC;
export const isTextFbx = (file: Uint8Array) => /^\s*;\s*FBX \d/.test(Buffer.from(file.subarray(0, 60)).toString('latin1'));

function parse(file: Uint8Array, no: No): Node[] {
  const b = Buffer.from(file.buffer, file.byteOffset, file.byteLength); const end = b.length; if (end < 40) no('ends too soon'); const long = b.readUInt32LE(23) >= 7500; const head = long ? 25 : 13; let count = 0;
  const big = (at: number) => { const n = b.readBigUInt64LE(at); return n > BigInt(end) ? no('points past its own end') : Number(n); };
  const need = (at: number, n: number, to: number) => { if (!(n >= 0) || at + n > to) no('points past its own end'); return at + n; };
  const prop = (at: number, to: number): [Prop, number] => {
    const kind = String.fromCharCode(b[need(at, 1, to) - 1]!); const v = at + 1; const one = (n: number, read: () => Prop): [Prop, number] => { const next = need(v, n, to); return [read(), next]; };
    switch (kind) {
      case 'Y': return one(2, () => b.readInt16LE(v)); case 'C': case 'B': return one(1, () => b[v]!); case 'I': return one(4, () => b.readInt32LE(v)); case 'F': return one(4, () => b.readFloatLE(v)); case 'D': return one(8, () => b.readDoubleLE(v)); case 'L': return one(8, () => String(b.readBigInt64LE(v)));
      case 'S': case 'R': { const from = need(v, 4, to); const next = need(from, b.readUInt32LE(v), to); return [kind === 'S' ? b.toString('utf8', from, Math.min(next, from + 1000)) : '', next]; }
      case 'f': case 'd': case 'l': case 'i': case 'b': case 'c': {
        const from = need(v, 12, to); const n = b.readUInt32LE(v); const packed = b.readUInt32LE(v + 4) === 1; const size = b.readUInt32LE(v + 8); const wide = kind === 'f' || kind === 'i' ? 4 : kind === 'b' || kind === 'c' ? 1 : 8; const next = need(from, packed ? size : n * wide, to);
        return [(most) => {
          if (n > most) no('has too many corners'); let raw: Buffer = b.subarray(from, next); if (packed) try { raw = inflateSync(raw, { maxOutputLength: Math.max(1, n * wide) }); } catch { return no("can't be unpacked"); } if (raw.length < n * wide) no("can't be unpacked");
          return Array.from({ length: n }, (_, i) => (kind === 'd' ? raw.readDoubleLE(i * 8) : kind === 'f' ? raw.readFloatLE(i * 4) : kind === 'i' ? raw.readInt32LE(i * 4) : kind === 'l' ? Number(raw.readBigInt64LE(i * 8)) : raw[i]!));
        }, next];
      }
      default: return no("is put together in a way that isn't known here");
    }
  };
  const nodes = (at: number, to: number, deep: number): Node[] => {
    const all: Node[] = []; if (deep > MOST.deep) no('is too deep');
    while (at + head <= to) {
      const close = long ? big(at) : b.readUInt32LE(at); if (!close) break; const n = long ? big(at + 8) : b.readUInt32LE(at + 4); const size = b[at + head - 1]!; let p = at + head + size; if (close > to || close <= at || p > close) no('points past its own end'); if (++count > MOST.nodes) no('has too much in it');
      const node: Node = { name: b.toString('latin1', at + head, p), props: [], kids: [] }; for (let i = 0; i < n; i++) { const [v, next] = prop(p, close); node.props.push(v); p = next; }
      if (p < close) node.kids = nodes(p, close, deep + 1); all.push(node); at = close;
    } return all;
  };
  return nodes(27, end, 0);
}
const RAD = Math.PI / 180;
const move = ([x, y, z]: P3, by = 1): M4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x * by, y * by, z * by, 1]; const grow = ([x, y, z]: P3): M4 => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
const spin = (v: P3, order = 'XYZ'): M4 => { // the first letter turns first
  const [X, Y, Z] = v.map((d) => [Math.cos(d * RAD), Math.sin(d * RAD)]) as [number[], number[], number[]]; const all: Record<string, M4> = { X: [1, 0, 0, 0, 0, X[0]!, X[1]!, 0, 0, -X[1]!, X[0]!, 0, 0, 0, 0, 1], Y: [Y[0]!, 0, -Y[1]!, 0, 0, 1, 0, 0, Y[1]!, 0, Y[0]!, 0, 0, 0, 0, 1], Z: [Z[0]!, Z[1]!, 0, 0, -Z[1]!, Z[0]!, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };
  return [...order].reduce((m, axis) => times(all[axis]!, m), ONE);
};
/** Of a turn alone, back again. */
const back = (m: M4): M4 => [m[0]!, m[4]!, m[8]!, 0, m[1]!, m[5]!, m[9]!, 0, m[2]!, m[6]!, m[10]!, 0, 0, 0, 0, 1];
const ORDERS = ['XYZ', 'XZY', 'YZX', 'YXZ', 'ZXY', 'ZYX'];

export function readFbx(file: Uint8Array, no: No, most: { points: number; triangles: number }): Raw {
  const top = parse(file, no); const kids = (n: Node | undefined, name: string) => (n?.kids ?? []).filter((k) => k.name === name); const at = (name: string) => top.find((n) => n.name === name);
  const settings = (n: Node | undefined) => new Map(kids(kids(n, 'Properties70')[0], 'P').map((p) => [String(p.props[0]), p.props.slice(4).map(Number)])); const objects = at('Objects') ?? no('has nothing to show');
  // the paths of pictures on its maker's disk are in most of these files. An address on the net is something else
  for (const n of [...kids(objects, 'Texture'), ...kids(objects, 'Video')]) for (const k of n.kids) if (/filename/i.test(k.name) && /^\s*(\w{2,}:|\\\\|\/\/)/.test(String(k.props[0]))) no('has a link in it. Everything has to be inside');
  const up = new Map<string, string[]>(); const down = new Map<string, string[]>(); for (const c of kids(at('Connections'), 'C')) { if (c.props[0] !== 'OO') continue; const [child, parent] = [String(c.props[1]), String(c.props[2])]; (up.get(child) ?? up.set(child, []).get(child)!).push(parent); (down.get(parent) ?? down.set(parent, []).get(parent)!).push(child); }
  const all = new Map(objects.kids.map((n) => [String(n.props[0]), n])); const models = [...all].filter(([, n]) => n.name === 'Model'); if (models.length > MOST.bones) no(`has over ${MOST.bones} nodes`);
  const P0: P3 = [0, 0, 0]; const P1: P3 = [1, 1, 1]; const known = new Map(models.map(([id, n]) => [id, settings(n)])); const v3 = (id: string, name: string, or: P3): P3 => { const v = known.get(id)!.get(name); return v && v.length >= 3 && v.slice(0, 3).every(Number.isFinite) ? (v.slice(0, 3) as P3) : or; };
  const parentOf = (id: string) => up.get(id)?.find((p) => known.has(p)); const world = new Map<string, M4>();
  const place = (id: string, deep = 0): M4 => {
    const had = world.get(id); if (had) return had; if (deep > 200) return no('goes round in circles, or too deep');
    const order = ORDERS[known.get(id)!.get('RotationOrder')?.[0] ?? 0] ?? 'XYZ'; const [turn, size] = [v3(id, 'RotationPivot', P0), v3(id, 'ScalingPivot', P0)];
    const own = [move(v3(id, 'Lcl Translation', P0)), move(v3(id, 'RotationOffset', P0)), move(turn), spin(v3(id, 'PreRotation', P0)), spin(v3(id, 'Lcl Rotation', P0), order), back(spin(v3(id, 'PostRotation', P0))), move(turn, -1), move(v3(id, 'ScalingOffset', P0)), move(size), grow(v3(id, 'Lcl Scaling', P1)), move(size, -1)].reduce(times);
    const parent = parentOf(id); const m = parent === undefined ? own : times(place(parent, deep + 1), own); world.set(id, m); return m;
  };
  const index = new Map(models.map(([id], i) => [id, i])); const nameOf = (n: Node) => String(n.props[1]).split('\0')[0]!;
  const bones: Raw['bones'] = models.map(([id, n]) => { const p = parentOf(id); return { name: nameOf(n), at: put(place(id), 0, 0, 0), ...(p === undefined ? {} : { parent: index.get(p)! }) }; });
  const out: Raw = { points: [], triangles: [], bones, held: [] };
  for (const [id, model] of models) {
    // only the finest of several, and none of the boxes that engines bump into
    if (/_LOD[1-9]|^U(CX|BX|SP|CP)_/i.test(nameOf(model))) continue; const lods = parentOf(id); if (lods && all.get(lods)!.props[2] === 'LodGroup' && down.get(lods)!.filter((c) => known.has(c))[0] !== id) continue;
    for (const g of (down.get(id) ?? []).map((c) => [c, all.get(c)] as const)) {
      const [geometry, n] = g; if (n?.name !== 'Geometry' || n.props[2] !== 'Mesh') continue; const list = (name: string, limit: number) => { const f = kids(n, name)[0]?.props[0]; return typeof f === 'function' ? f(limit) : []; };
      const flat = list('Vertices', 3 * most.points - out.points.length); const faces = list('PolygonVertexIndex', 6 * most.triangles); const from = out.points.length / 3; const count = Math.floor(flat.length / 3);
      const m = [place(id), move(v3(id, 'GeometricTranslation', P0)), spin(v3(id, 'GeometricRotation', P0)), grow(v3(id, 'GeometricScaling', P1))].reduce(times); for (let i = 0; i < count; i++) out.points.push(...put(m, flat[3 * i]!, flat[3 * i + 1]!, flat[3 * i + 2]!));
      // the last corner of each face is written as what is left of -1 without it
      let face: number[] = []; for (const f of faces) { const k = f < 0 ? -1 - f : f; if (k >= count) no('has broken triangles'); face.push(k + from); if (f >= 0) continue; for (let i = 1; i < face.length - 1; i++) out.triangles.push(face[0]!, face[i]!, face[i + 1]!); face = []; if (out.triangles.length > 3 * most.triangles) no('has too many triangles'); }
      const clusters = (down.get(geometry) ?? []).filter((c) => all.get(c)?.name === 'Deformer').flatMap((s) => down.get(s) ?? []).filter((c) => all.get(c)?.name === 'Deformer');
      for (const c of clusters) {
        const cluster = all.get(c)!; const bone = (down.get(c) ?? []).find((x) => index.has(x)); const read = (name: string, limit: number) => { const f = kids(cluster, name)[0]?.props[0]; return typeof f === 'function' ? f(limit) : []; }; if (bone === undefined) continue;
        const vertices = read('Indexes', count).filter((v) => v >= 0 && v < count).map((v) => v + from); const weights = read('Weights', count); if (vertices.length) out.held.push({ bone: index.get(bone)!, vertices, weights });
        // where the bone was when the skin was put on it, which is how the skin is here
        const rest = read('TransformLink', 16); if (rest.length === 16 && rest.every(Number.isFinite)) bones[index.get(bone)!]!.at = [rest[12]!, rest[13]!, rest[14]!];
      }
      if (!clusters.length) out.held.push({ bone: index.get(id)!, vertices: Array.from({ length: count }, (_, i) => i + from), weights: [] });
    }
  }
  const axes = settings(at('GlobalSettings')); const n = (name: string, or: number) => axes.get(name)?.[0] ?? or; const axis = (name: string, or: number) => `${n(`${name}Sign`, 1) < 0 ? '-' : ''}${'xyz'[n(name, or)] ?? 'xyz'[or]}`;
  return { ...out, metres: n('UnitScaleFactor', 1) / 100, up: axis('UpAxis', 1), facing: axis('FrontAxis', 2) };
}
