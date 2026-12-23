/** Makes a door as a glTF file, out of a few simple solids. Any 3D program can do the same: what counts is the names of the nodes (modules/places.md). */
import type { Point } from 'visit/types';

/** Points, and three of them for each triangle, counter-clockwise from outside. */
export interface Solid { points: Point[]; triangles: [number, number, number][] }
export interface Node { name: string; solids?: Solid[]; at?: Point; children?: Node[] }
type Flat = [x: number, y: number];

/** A flat outline, counter-clockwise as seen from the front, with a front and a back. It has to be one that bulges everywhere. */
export function slab(outline: Flat[], back: number, front: number): Solid {
  const n = outline.length; const points = [front, back].flatMap((z) => outline.map(([x, y]): Point => [x, y, z])); const triangles: Solid['triangles'] = [];
  for (let i = 1; i < n - 1; i++) triangles.push([0, i, i + 1], [n, n + i + 1, n + i]); for (let i = 0; i < n; i++) { const j = (i + 1) % n; triangles.push([i, n + i, n + j], [i, n + j, j]); }
  return { points, triangles };
}
export const box = ([x0, y0, z0]: Point, [x1, y1, z1]: Point): Solid => slab([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z0, z1);
const around = ([x, y]: Flat, r: number, a: number): Flat => [x + r * Math.cos(a), y + r * Math.sin(a)];
export const disc = (at: Flat, r: number, back: number, front: number, sides = 32): Solid => slab(Array.from({ length: sides }, (_, i) => around(at, r, (i / sides) * 2 * Math.PI)), back, front);
/** Part of a flat ring, from one angle to another, in degrees from the right. */
export function ring(at: Flat, inner: number, outer: number, back: number, front: number, from = 0, to = 360, sides = 48): Solid {
  const parts = Array.from({ length: sides }, (_, i) => { const [a, b] = [i, i + 1].map((k) => ((from + ((to - from) * k) / sides) * Math.PI) / 180) as [number, number]; return slab([around(at, inner, a), around(at, outer, a), around(at, outer, b), around(at, inner, b)], back, front); });
  return join(parts);
}
export function join(all: Solid[]): Solid { const points: Point[] = []; const triangles: Solid['triangles'] = []; for (const s of all) { const n = points.length; points.push(...s.points); triangles.push(...s.triangles.map(([a, b, c]): [number, number, number] => [a + n, b + n, c + n])); } return { points, triangles }; }

export function glb(nodes: Node[]): Uint8Array {
  const json = { asset: { version: '2.0', generator: 'visit-examples' }, scene: 0, scenes: [{ nodes: [] as number[] }], nodes: [] as object[], meshes: [] as object[], accessors: [] as object[], bufferViews: [] as object[], buffers: [{ byteLength: 0 }] }; const bin: Buffer[] = []; let at = 0;
  const view = (data: Float32Array | Uint32Array) => { const b = Buffer.from(data.buffer); json.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: b.length }); bin.push(b); at += b.length; return json.bufferViews.length - 1; };
  const add = (n: Node): number => {
    let mesh: number | undefined;
    if (n.solids?.length) {
      const { points, triangles } = join(n.solids); const ends = (pick: (...v: number[]) => number) => [0, 1, 2].map((i) => pick(...points.map((p) => Math.fround(p[i]!))));
      json.accessors.push({ bufferView: view(new Float32Array(points.flat())), componentType: 5126, count: points.length, type: 'VEC3', min: ends(Math.min), max: ends(Math.max) }, { bufferView: view(new Uint32Array(triangles.flat())), componentType: 5125, count: triangles.length * 3, type: 'SCALAR' });
      mesh = json.meshes.push({ primitives: [{ attributes: { POSITION: json.accessors.length - 2 }, indices: json.accessors.length - 1 }] }) - 1;
    }
    const children = n.children?.map(add); return json.nodes.push({ name: n.name, ...(mesh === undefined ? {} : { mesh }), ...(n.at ? { translation: n.at } : {}), ...(children?.length ? { children } : {}) }) - 1;
  };
  json.scenes[0]!.nodes = nodes.map(add); json.buffers[0]!.byteLength = at;
  const chunk = (type: number, data: Buffer, fill: number) => { const pad = Buffer.alloc((4 - (data.length % 4)) % 4, fill); const head = Buffer.alloc(8); head.writeUInt32LE(data.length + pad.length, 0); head.writeUInt32LE(type, 4); return Buffer.concat([head, data, pad]); };
  const body = Buffer.concat([chunk(0x4e4f534a, Buffer.from(JSON.stringify(json)), 0x20), chunk(0x004e4942, Buffer.concat(bin), 0)]); const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + body.length, 8);
  return new Uint8Array(Buffer.concat([head, body]));
}
