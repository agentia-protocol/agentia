/**
 * What a visitor sees from its own eyes, drawn on the processor by following a line for each pixel. It draws shapes and
 * nothing else. There is no way to put writing in a picture, so a stranger's words can't get into one.
 */
import type { Point } from '../../src/types.ts';
import { ahead, LIGHT, right } from './room.ts';
import { add, dot, faces, long, meets, minus, round, unit, type Colour, type Shape } from './shapes.ts';

/** `across`: the field of view from side to side, in degrees. */
export interface Camera { at: Point; heading: number; pitch: number; across: number }
export interface Picture { width: number; height: number; /** Red, green, blue, from the top left. */ pixels: Uint8Array; /** How many pixels each being and thing covers. */ seen: Map<string, number> }
/** The widest a flat picture can be before its edges are stretched too far to read. */
export const WIDEST = 100;

export function draw(shapes: Shape[], camera: Camera, width = 640, height = 360): Picture {
  const pixels = new Uint8Array(width * height * 3); const { at: eye } = camera; const fore = ahead(camera.heading, camera.pitch); const side = right(camera.heading);
  const wide = Math.tan(Math.min(camera.across, WIDEST) * Math.PI / 360); const tall = wide * height / width; const p = camera.pitch * Math.PI / 180; const h = camera.heading * Math.PI / 180;
  const up: Point = [Math.sin(h) * Math.sin(p), Math.cos(p), -Math.cos(h) * Math.sin(p)];
  const parts = shapes.map((s) => ({ s, ...round(s) })); const counts = new Uint32Array(parts.length);
  // what can throw a shadow: not the walls, which the lamp is inside of, and not the lamp
  const shades = parts.filter(({ s }) => !s.glows && !['floor', 'ceiling', 'wall', 'lamp'].includes(s.of));
  const passes = (list: typeof parts, o: Point, d: Point, within: number): { t: number; i: number } => {
    let t = within; let i = -1;
    for (let k = 0; k < list.length; k++) {
      const { s, at, r } = list[k]!; const x = at[0] - o[0]; const y = at[1] - o[1]; const z = at[2] - o[2];
      const b = x * d[0] + y * d[1] + z * d[2]; if (b < -r || x * x + y * y + z * z - b * b > r * r) continue;
      const m = meets(s, o, d); if (m < t) { t = m; i = k; }
    }
    return { t, i };
  };
  const d: Point = [0, 0, 0];
  for (let row = 0, n = 0; row < height; row++) {
    const v = (1 - 2 * (row + 0.5) / height) * tall;
    for (let col = 0; col < width; col++, n += 3) {
      const u = (2 * (col + 0.5) / width - 1) * wide; const l = 1 / Math.sqrt(1 + u * u + v * v);
      for (let i = 0; i < 3; i++) d[i] = (fore[i]! + side[i]! * u + up[i]! * v) * l;
      const { t, i } = passes(parts, eye, d, Infinity); if (i < 0) continue;
      counts[i]!++;
      const { s } = parts[i]!; const where = add(eye, d, t); const c = s.glows ? s.colour : lit(s, where, (o, w, far) => passes(shades, o, w, far).i >= 0);
      for (let j = 0; j < 3; j++) pixels[n + j] = Math.round(255 * Math.min(1, Math.max(0, c[j]!)) ** (1 / 2.2));
    }
  }
  const seen = new Map<string, number>(); parts.forEach(({ s }, i) => { if (counts[i]) seen.set(s.of, (seen.get(s.of) ?? 0) + counts[i]!); });
  return { width, height, pixels, seen };
}
function lit(s: Shape, p: Point, shaded: (from: Point, way: Point, far: number) => boolean): Colour {
  const n = faces(s, p); const to = minus(LIGHT, p); const far = long(to); const way = unit(to);
  const facing = dot(n, way); const lamp = facing > 0 && !shaded(add(p, n, 2e-3), way, far) ? 4.2 * facing / (1.2 + far * far) : 0;
  const soft = 0.3 + 0.12 * n[1] + 0.05 * n[2];
  // boards 16 cm wide, with a line between them
  const wood = s.boards ? (Math.abs((p[2] / 0.16) % 1) < 0.05 ? 0.6 : 0.9 + 0.2 * Math.abs(Math.sin(Math.floor(p[2] / 0.16) * 12.9 + Math.floor((p[0] + Math.floor(p[2] / 0.16) * 0.7) / 1.4) * 4.1))) : 1;
  return [s.colour[0] * wood * (soft * 0.95 + lamp), s.colour[1] * wood * (soft + lamp * 0.85), s.colour[2] * wood * (soft * 1.1 + lamp * 0.62)];
}

/** As a file: a JPEG that fits in `maxBytes`. */
export async function jpeg({ width, height, pixels }: Picture, maxBytes = 45_000): Promise<Uint8Array> {
  return new Bun.Image(bitmap({ width, height, pixels })).jpeg({ quality: 82, maxBytes }).bytes();
}
/** The pixels as a BMP, which is the plainest thing an encoder reads: blue first, and the bottom row first. */
function bitmap({ width, height, pixels }: Pick<Picture, 'width' | 'height' | 'pixels'>): Uint8Array {
  const line = Math.ceil(width * 3 / 4) * 4; const out = new Uint8Array(54 + line * height); const v = new DataView(out.buffer);
  out.set([0x42, 0x4d]); v.setUint32(2, out.length, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true); v.setInt32(18, width, true); v.setInt32(22, height, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true); v.setUint32(34, line * height, true);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const from = (y * width + x) * 3; const to = 54 + (height - 1 - y) * line + x * 3; out[to] = pixels[from + 2]!; out[to + 1] = pixels[from + 1]!; out[to + 2] = pixels[from]!; }
  return out;
}
