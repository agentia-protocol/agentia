/**
 * What a visitor looks like (modules/avatar.md): a rig from the world's wardrobe, or a file of their own. A file is read once. What is shown is a new one with
 * nothing in it but a shape in one plain color, and points for eyes and hands. Its pictures, movements, names and links are never read, never followed
 * and never passed on.
 */
import { createHash } from 'node:crypto';
import { isFbx, isTextFbx, readFbx } from './fbx.ts';
import { ONE, openGlb, put, times, writeGlb, type Any, type M4, type No, type P3, type Part } from './gltf.ts';
import type { Avatar, AvatarRequest, RigProfile } from './types.ts';

/** What comes out of a file: a shape and bones, in the file's own axes. */
export interface Raw {
  /** x, y, z and on. */ points: number[]; triangles: number[];
  bones: { name: string; at: P3; parent?: number }[];
  /** What moves with each bone. No weights: all of it. */
  held: { bone: number; vertices: number[]; weights: number[] }[];
  /** Metres in one of its units, if it says. */ metres?: number;
  /** An axis, such as `y` or `-z`. */ up?: string; facing?: string;
  /** Bones that the file itself says are these. */ known?: Record<string, number>;
}
export const FORMATS = ['glb', 'vrm', 'fbx', 'obj'] as const;
export interface AvatarSettings { maxBytes: number; heightMeters: { min: number; max: number }; /** How far it may stick out from the middle, to any side. */ reachMeters: number }
export const AVATARS: AvatarSettings = { maxBytes: 20_000_000, heightMeters: { min: 0.15, max: 2.4 }, reachMeters: 1.2 };
const MOST = { json: 4_000_000, nodes: 3000, deep: 200, points: 400_000, triangles: 300_000 };
/** In the copy that is shown. */
const SHOWN = 12_000;
const PLAIN = '#9a948a'; const TALL = 1.7;

/** Why a file can't be worn. It is safe to tell, because nothing from the file is in it. */
export class AvatarRefused extends Error {}
const no: No = (why) => { throw new AvatarRefused(`The file ${why}.`); };

// --- reading
/** These change how it is painted or moves, and none of that is read. */
const paint = (e: string) => /^(KHR_(materials|texture|lights|animation|node_visibility|xmp)|EXT_(texture|lights)|VRM|MSFT_texture)/.test(e);
function readGltf(file: Uint8Array): Raw {
  const g = openGlb(file, no, MOST, paint); const { nodes, meshes, whole, list } = g; const out: Raw = { points: [], triangles: [], bones: nodes.map((n) => ({ name: typeof n.name === 'string' ? n.name : '', at: [0, 0, 0] })), held: [], metres: 1, up: 'y', facing: 'z' };
  const world = new Map<number, M4>(); const walk = (i: number, above: M4, deep: number) => { const n = nodes[i] ?? no('points at something that is missing'); if (world.has(i) || deep > MOST.deep) no('goes round in circles, or too deep'); const m = times(above, g.local(n)); world.set(i, m); out.bones[i]!.at = put(m, 0, 0, 0); for (const c of Array.isArray(n.children) ? n.children : []) { const k = whole(c); walk(k, m, deep + 1); out.bones[k]!.parent = i; } };
  for (const i of g.roots) walk(i, ONE, 0); const skins = list(g.json.skins);
  for (const [i, m] of world) {
    const n = nodes[i]!; if (n.mesh === undefined) continue; const skin = n.skin === undefined ? undefined : skins[whole(n.skin)] ?? no('points at something that is missing');
    const joints = skin ? (Array.isArray(skin.joints) ? skin.joints.map((j) => whole(j)) : no('is put together wrong')) : []; const rest = skin?.inverseBindMatrices === undefined ? [] : g.read(skin.inverseBindMatrices, 'MAT4', MOST.nodes); const moved = joints.map((j, k) => times(world.get(j) ?? ONE, rest.length >= 16 * (k + 1) ? rest.slice(16 * k, 16 * k + 16) : ONE));
    for (const p of list((meshes[whole(n.mesh)] ?? no('points at something that is missing')).primitives)) {
      if (p.mode !== undefined && p.mode !== 4) continue; const a = (p.attributes ?? {}) as Any; const from = out.points.length / 3; const flat = g.read(a.POSITION, 'VEC3', MOST.points - from); const count = flat.length / 3;
      const [by, share] = skin && a.JOINTS_0 !== undefined && a.WEIGHTS_0 !== undefined ? [g.read(a.JOINTS_0, 'VEC4', MOST.points), g.read(a.WEIGHTS_0, 'VEC4', MOST.points)] : []; const held = new Map<number, Raw['held'][number]>();
      if (by && share && by.length >= 4 * count && share.length >= 4 * count) for (let v = 0; v < count; v++) {
        let [x, y, z, sum] = [0, 0, 0, 0]; for (let k = 4 * v; k < 4 * v + 4; k++) { const w = share[k]!; if (!(w > 0)) continue; const to = moved[by[k]!] ?? no('points at something that is missing'); const q = put(to, flat[3 * v]!, flat[3 * v + 1]!, flat[3 * v + 2]!); x += w * q[0]; y += w * q[1]; z += w * q[2]; sum += w; const bone = joints[by[k]!]!; const h = held.get(bone) ?? held.set(bone, { bone, vertices: [], weights: [] }).get(bone)!; h.vertices.push(v + from); h.weights.push(w); }
        if (sum > 0) out.points.push(x / sum, y / sum, z / sum); else out.points.push(...put(m, flat[3 * v]!, flat[3 * v + 1]!, flat[3 * v + 2]!));
      } else { for (let v = 0; v < count; v++) out.points.push(...put(m, flat[3 * v]!, flat[3 * v + 1]!, flat[3 * v + 2]!)); held.set(i, { bone: i, vertices: Array.from({ length: count }, (_, v) => v + from), weights: [] }); }
      out.held.push(...held.values()); const index = p.indices === undefined ? Array.from({ length: count }, (_, k) => k) : g.read(p.indices, 'SCALAR', 3 * MOST.triangles - out.triangles.length); if (index.length % 3 || out.triangles.length + index.length > 3 * MOST.triangles || index.some((k) => k >= count)) no('has too many triangles, or broken ones'); for (const k of index) out.triangles.push(k + from);
    }
  }
  // VRM 1.0 has the bones by name, and 0.x has them as a list
  const { VRMC_vrm: v1, VRM: v0 } = (g.json.extensions ?? {}) as Record<string, { humanoid?: { humanBones?: unknown } } | undefined>; const said = v1?.humanoid?.humanBones ?? v0?.humanoid?.humanBones; const bone = new Map<string, number>();
  if (Array.isArray(said)) for (const b of list(said)) bone.set(String(b.bone), whole(b.node)); else if (said && typeof said === 'object') for (const [k, b] of Object.entries(said)) bone.set(k, whole((b as Any | null)?.node));
  const names: Record<string, string> = { hips: 'hips', head: 'head', 'eye.l': 'leftEye', 'eye.r': 'rightEye', 'hand.l': 'leftHand', 'hand.r': 'rightHand', 'foot.l': 'leftFoot', 'foot.r': 'rightFoot', 'arm.l': 'leftUpperArm', 'arm.r': 'rightUpperArm' };
  return { ...out, known: Object.fromEntries(Object.entries(names).flatMap(([k, v]) => (out.bones[bone.get(v) ?? -1] ? [[k, bone.get(v)!]] : []))) };
}
function readObj(file: Uint8Array): Raw {
  let text = ''; try { text = new TextDecoder('utf-8', { fatal: true }).decode(file); } catch { no("isn't a .glb, .vrm, .fbx or .obj"); }
  const out: Raw = { points: [], triangles: [], bones: [], held: [] };
  for (const [line] of text.matchAll(/[^\r\n]+/g)) {
    const [what, ...rest] = line.trim().split(/\s+/); if (what === 'v') { if (out.points.length >= 3 * MOST.points) no('has too many corners'); out.points.push(Number(rest[0]), Number(rest[1]), Number(rest[2])); }
    else if (what === 'mtllib' && /^(\w{2,}:|\\\\|\/\/)/.test(rest[0] ?? '')) no('has a link in it. Everything has to be inside');
    else if (what === 'f') { const n = out.points.length / 3; const face = rest.map((c) => { const k = parseInt(c, 10); const i = k < 0 ? n + k : k - 1; return i >= 0 && i < n ? i : no('has broken triangles'); }); for (let i = 1; i < face.length - 1; i++) out.triangles.push(face[0]!, face[i]!, face[i + 1]!); if (out.triangles.length > 3 * MOST.triangles) no('has too many triangles'); }
  }
  if (!out.points.length) no("isn't a .glb, .vrm, .fbx or .obj"); return out;
}
/** What it is follows from what is in it, whatever it is called. */
export function readRig(file: Uint8Array): Raw & { format: (typeof FORMATS)[number] } {
  if (isTextFbx(file)) no('is FBX as text. Export it as binary FBX');
  if (isFbx(file)) { const r = readFbx(file, no, MOST); return { ...r, format: 'fbx' }; }
  if (Buffer.from(file.subarray(0, 4)).toString('latin1') === 'glTF') { const r = readGltf(file); return { ...r, format: Object.keys(r.known!).length ? 'vrm' : 'glb' }; }
  if (file.subarray(0, 2000).includes(0)) no("isn't a .glb, .vrm, .fbx or .obj"); return { ...readObj(file), format: 'obj' };
}

// --- which bone is which
const NAMES: Record<string, string> = { hips: 'hips', pelvis: 'hips', head: 'head', eye: 'eye', hand: 'hand', wrist: 'hand', foot: 'foot', ankle: 'foot', upperarm: 'arm', arm: 'arm' }; const PAIRED = new Set(['eye', 'hand', 'foot', 'arm']);
/** `mixamorig:LeftHand`, `hand_l`, `Bip001 L Hand` and `Hand.L` are all the left hand. */
function anchorOf(name: string): string | undefined {
  const all = (name.split(':').at(-1)!.slice(0, 80).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => !['j', 'bip', 'biped', 'def', 'org', 'rig', 'bone', 'jnt', 'joint', 'mixamorig'].includes(w));
  const side = all.some((w) => w === 'l' || w === 'left') ? 'l' : all.some((w) => w === 'r' || w === 'right') ? 'r' : undefined; const what = NAMES[all.filter((w) => !['l', 'r', 'left', 'right'].includes(w)).join('')];
  return what === undefined || PAIRED.has(what) !== (side !== undefined) ? undefined : side ? `${what}.${side}` : what;
}
function anchors(raw: Raw, { points = {} }: RigProfile): Map<string, number> {
  const found = new Map<string, number>(); raw.bones.forEach((b, i) => { const a = anchorOf(b.name); if (a && !found.has(a)) found.set(a, i); }); for (const [a, i] of Object.entries(raw.known ?? {})) found.set(a, i);
  for (const [a, name] of Object.entries(points)) { const i = raw.bones.findIndex((b) => b.name === name); if (i < 0) no(`has no bone with the name that your profile gives for ${a}`); found.set(a, i); }
  return found;
}

// --- making it fit
const axis = (s: string): P3 => { const v = s.startsWith('-') ? -1 : 1; return s.endsWith('x') ? [v, 0, 0] : s.endsWith('y') ? [0, v, 0] : [0, 0, v]; };
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Corners that are near each other become one, a little further apart each time, until there are few enough triangles. */
function simpler(points: number[], triangles: number[], height: number): { points: number[]; triangles: number[] } {
  let last: number | undefined; let small = false;
  for (let cell = height / 500; ;) {
    const cells = new Map<number, number>(); const sums: number[] = []; const to = new Uint32Array(points.length / 3);
    // (nobody is over 8192 cells either way, so the three numbers fit in one)
    for (let i = 0; i < to.length; i++) { const [x, y, z] = [points[3 * i]!, points[3 * i + 1]!, points[3 * i + 2]!]; const key = ((Math.round(x / cell) + 8192) * 16384 + Math.round(y / cell) + 8192) * 16384 + Math.round(z / cell) + 8192; let c = cells.get(key); if (c === undefined) { c = cells.size; cells.set(key, c); sums.push(0, 0, 0, 0); } to[i] = c; sums[4 * c]! += x; sums[4 * c + 1]! += y; sums[4 * c + 2]! += z; sums[4 * c + 3]! += 1; }
    let left = 0; for (let t = 0; t < triangles.length; t += 3) { const [a, b, c] = [to[triangles[t]!]!, to[triangles[t + 1]!]!, to[triangles[t + 2]!]!]; if (a !== b && b !== c && a !== c) left++; }
    // far too many yet: there are about four times fewer when a cell is twice as wide, so most of the steps can be left out
    if (left > 3 * SHOWN && !small) { last = cell; cell *= Math.min(2, Math.max(1.35, 0.6 * Math.sqrt(left / SHOWN))); continue; }
    const seen = new Set<string>(); const kept: number[] = [];
    for (let t = 0; t < triangles.length; t += 3) { const [a, b, c] = [to[triangles[t]!]!, to[triangles[t + 1]!]!, to[triangles[t + 2]!]!]; if (a === b || b === c || a === c) continue; const key = a < b && a < c ? `${a} ${b} ${c}` : b < c ? `${b} ${c} ${a}` : `${c} ${a} ${b}`; if (seen.has(key)) continue; seen.add(key); kept.push(a, b, c); }
    if (kept.length > 3 * SHOWN) { last = undefined; cell *= 1.35; continue; }
    // that was a step too far, so go back, and on from there in small ones
    if (last !== undefined && !small && kept.length < SHOWN) { small = true; cell = last * 1.2; continue; }
    if (!kept.length) no('has nothing to show');
    const used = new Map<number, number>(); const out: number[] = []; const index = kept.map((c) => { let n = used.get(c); if (n === undefined) { n = used.size; used.set(c, n); for (const k of [0, 1, 2]) out.push(+(sums[4 * c + k]! / sums[4 * c + 3]!).toFixed(4)); } return n; }); return { points: out, triangles: index };
  }
}
export interface Worn { avatar: Avatar; file: Uint8Array }
const worn = (file: Uint8Array, what: Omit<Avatar, 'mediaType' | 'bytes' | 'sha256'>): Worn => ({ file, avatar: { ...what, mediaType: 'model/gltf-binary', bytes: file.length, sha256: createHash('sha256').update(file).digest('hex') } });
const metres = (n: number) => +n.toFixed(2);

/** From somebody's own file. `description` is theirs too. */
export function fromFile(file: Uint8Array, description: string, { heightMeters, colors, profile = {} }: AvatarRequest, { heightMeters: limits, reachMeters }: AvatarSettings = AVATARS): Worn {
  const raw = readRig(file); if (!raw.triangles.length) no('has nothing to show'); if (!raw.points.every((n) => Math.abs(n) < 1e9)) no('has a place that makes no sense');
  const upward = profile.up ?? raw.up ?? 'y'; const [up, ahead] = [axis(upward), axis(profile.facing ?? (profile.up && profile.up !== raw.up ? undefined : raw.facing) ?? (upward === 'z' ? '-y' : 'z'))]; if (up.every((n, i) => Math.abs(n) === Math.abs(ahead[i]!))) no("can't face up or down. See `up` and `facing` in your profile");
  const left = cross(up, ahead); const stand = ([x, y, z]: P3): P3 => [left, up, ahead].map((a) => a[0] * x + a[1] * y + a[2] * z) as P3;
  const named = anchors(raw, profile); const n = raw.points.length / 3; const at = new Array<P3>(n); for (let i = 0; i < n; i++) at[i] = stand([raw.points[3 * i]!, raw.points[3 * i + 1]!, raw.points[3 * i + 2]!]); const bones = raw.bones.map((b) => stand(b.at)); const bone = (a: string) => bones[named.get(a) ?? -1];
  // its left hand is on its left, so whoever has two hands can be turned the right way round
  const [l, r] = [bone('hand.l') ?? bone('arm.l'), bone('hand.r') ?? bone('arm.r')]; const notes: string[] = [];
  if (!profile.facing && l && r) { const [dx, dz] = [l[0] - r[0], l[2] - r[2]]; const by = Math.atan2(dz, dx); if (Math.hypot(dx, dz) > 0 && Math.abs(by) > 0.6) { const [c, s] = [Math.cos(by), Math.sin(by)]; for (const p of [...at, ...bones]) [p[0], p[2]] = [c * p[0] + s * p[2], c * p[2] - s * p[0]]; } }
  // arms that are held straight out come down
  for (const side of ['l', 'r']) {
    const [root, from, hand] = [named.get(`arm.${side}`), bone(`arm.${side}`), bone(`hand.${side}`)]; if (root === undefined || !from || !hand) continue; const [dx, dy, dz] = hand.map((v, i) => v - from[i]!) as P3; const out = Math.hypot(dx, dz); const now = Math.atan2(-dy, out); const by = 1.3 - now; if (!(out > 0) || now > 0.9 || now < -0.6) continue;
    const under = new Set([root]); for (let more = true; more;) { more = false; raw.bones.forEach((b, i) => { if (b.parent !== undefined && under.has(b.parent) && !under.has(i)) { under.add(i); more = true; } }); }
    const [ax, az] = [dx / out, dz / out]; const [pivot, c, s] = [[...from] as P3, Math.cos(by), Math.sin(by)];
    const lower = (p: P3): P3 => { const [x, y, z] = [p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2]]; const along = x * ax + z * az; const [a, h] = [along * c + y * s, y * c - along * s]; return [pivot[0] + x + (a - along) * ax, pivot[1] + h, pivot[2] + z + (a - along) * az]; };
    const share = new Float32Array(n); const whole = new Float32Array(n); for (const h of raw.held) h.vertices.forEach((v, i) => { const w = h.weights.length ? h.weights[i] ?? 0 : 1; whole[v]! += w; if (under.has(h.bone)) share[v]! += w; });
    for (let i = 0; i < n; i++) if (share[i]! > 0) { const w = share[i]! / whole[i]!; const p = at[i]!; const q = lower(p); at[i] = [0, 1, 2].map((k) => p[k]! + (q[k]! - p[k]!) * w) as P3; } for (const i of under) bones[i] = lower(bones[i]!); if (!notes.length) notes.push('Your arms are at your sides.');
  }
  const used = new Set(raw.triangles); const [min, max]: [P3, P3] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]; for (const i of used) for (const k of [0, 1, 2]) { min[k] = Math.min(min[k]!, at[i]![k]!); max[k] = Math.max(max[k]!, at[i]![k]!); }
  const tall = max[1] - min[1]; const hips = bone('hips'); const middle = [hips?.[0] ?? (min[0] + max[0]) / 2, hips?.[2] ?? (min[2] + max[2]) / 2] as const; if (!(tall > 0)) no('is flat. It has to stand up');
  // a file that doesn't say what its units are is taken at its word if that is a height somebody could have
  const own = raw.metres !== undefined ? tall * raw.metres : tall >= limits.min && tall <= limits.max ? tall : TALL; const wish = heightMeters ?? own; let height = Math.min(limits.max, Math.max(limits.min, wish)); if (Math.abs(height - wish) > 0.005) notes.push(`Heights here are from ${limits.min} m to ${limits.max} m, so you are ${metres(height)} m tall.`);
  const wide = Math.max(max[0] - middle[0], middle[0] - min[0], max[2] - middle[1], middle[1] - min[2]) / tall; if (wide * height > reachMeters) { height = reachMeters / wide; if (height < limits.min) no(`is far too wide for its height. Nothing may stick out over ${reachMeters} m`); notes.push(`Nothing may stick out over ${reachMeters} m, so you are ${metres(height)} m tall.`); }
  const scale = height / tall; const fit = (p: P3): P3 => [(p[0] - middle[0]) * scale, (p[1] - min[1]) * scale, (p[2] - middle[1]) * scale]; const small = simpler(at.flatMap((p) => fit(p)), raw.triangles, height);
  const points: Record<string, P3> = Object.fromEntries([...named].filter(([a]) => a !== 'eye.c').map(([a, i]) => [a, fit(bones[i]!)])); const mid = (a?: P3, b?: P3) => a && b && (a.map((v, i) => (v + b[i]!) / 2) as P3);
  const seen = named.has('eye.c') ? fit(bones[named.get('eye.c')!]!) : mid(points['eye.l'], points['eye.r']) ?? points['eye.l'] ?? points['eye.r'] ?? (points.head && ([points.head[0], points.head[1] + 0.045 * height, points.head[2]] as P3)); const eye: P3 = [seen?.[0] ?? 0, Math.min(height, Math.max(0.05, seen?.[1] ?? 0.9 * height)), seen?.[2] ?? 0]; points['eye.c'] = eye;
  for (const p of Object.values(points)) p.forEach((v, i) => { p[i] = +(Number.isFinite(v) ? Math.min(100, Math.max(-100, v)) : 0).toFixed(3); });
  return worn(writeGlb([{ name: 'body', color: colors?.body ?? PLAIN, ...small }], points), { source: 'own', shown: 'shape', description, heightMeters: metres(height), eyeHeightMeters: metres(eye[1]), ...(notes.length ? { note: notes.join(' ') } : {}) });
}

/** Something a world has for its visitors to wear. */
export interface Rig { description: string; heightMeters: number; eyeHeightMeters: number; /** Each has a color of its own, which its wearer can change. */ parts: Part[] }
export type Wardrobe = Record<string, Rig>;
export function fromWardrobe(name: string, rig: Rig, { heightMeters, colors = {} }: AvatarRequest, { heightMeters: limits }: AvatarSettings = AVATARS): Worn {
  const wish = heightMeters ?? rig.heightMeters; const height = Math.min(limits.max, Math.max(limits.min, wish)); const by = height / rig.heightMeters; const eye = rig.eyeHeightMeters * by; const odd = Object.keys(colors).filter((c) => !rig.parts.some((p) => p.name === c));
  const notes = [...(height === wish ? [] : [`Heights here are from ${limits.min} m to ${limits.max} m, so you are ${metres(height)} m tall.`]), ...(odd.length ? [`It has no ${odd.join(' or ')} to color. It has: ${rig.parts.map((p) => p.name).join(', ')}.`] : [])];
  return worn(writeGlb(rig.parts.map((p) => ({ ...p, color: colors[p.name] ?? p.color, points: p.points.map((v) => +(v * by).toFixed(4)) })), { 'eye.c': [0, +eye.toFixed(3), 0] }), { source: 'wardrobe', wear: name, shown: 'whole', description: rig.description, heightMeters: metres(height), eyeHeightMeters: metres(eye), ...(notes.length ? { note: notes.join(' ').slice(0, 400) } : {}) });
}
/** The module, as a world lists it. */
export const avatarModule = (wardrobe: Wardrobe, s: AvatarSettings = AVATARS) => ({ version: '0.1', formats: [...FORMATS], maxBytes: s.maxBytes, heightMeters: s.heightMeters, reachMeters: s.reachMeters, wardrobe: Object.entries(wardrobe).map(([name, r]) => ({ name, description: r.description, heightMeters: r.heightMeters, parts: r.parts.map((p) => p.name) })) });
