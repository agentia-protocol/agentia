/** Checks for the `avatar` module. They bring small files made here, and look only at what the host gives back. */
import { createHash } from 'node:crypto';
import { openGlb, writeGlb } from 'visit/gltf';
import type { Avatar } from 'visit/types';
import type { Check } from './checks.ts';
import { letters, say, type Arrival, type Tester } from './tester.ts';

interface Settings { formats: string[]; heightMeters?: { min: number; max: number }; reachMeters?: number; wardrobe: { name: string }[] }
const settings = (t: Tester) => t.world.modules.avatar as unknown as Settings;
/** Somebody as wide as they are deep, with a node by this name. */
const figure = (name = 'body') => writeGlb([{ name, color: '#336699', points: [[-0.2, 0, -0.2], [0.2, 0, -0.2], [0.2, 0, 0.2], [-0.2, 0, 0.2], [0, 1.6, 0]].flat(), triangles: [0, 1, 2, 0, 2, 3, 0, 4, 1, 1, 4, 2, 2, 4, 3, 3, 4, 0] }]);
/** A post that bends in the middle, with these names for its two bones. */
const bending = (low: string, high: string) => { const r = 0.2; const ring = (y: number) => [[-r, y, -r], [r, y, -r], [r, y, r], [-r, y, r]].flat(); const side = (a: number) => [0, 1, 2, 3].flatMap((k) => { const n = (k + 1) % 4; return [a + k, a + 4 + k, a + n, a + n, a + 4 + k, a + 4 + n]; }); return writeGlb([{ name: 'body', color: '#336699', points: [0, 0.8, 1.6].flatMap(ring), triangles: [0, 1, 2, 0, 2, 3, ...side(0), ...side(4), 8, 10, 9, 8, 11, 10] }], {}, { joints: [{ name: low, at: [0, 0.1, 0] }, { name: high, at: [0, 0.8, 0], parent: 0 }], by: new Uint16Array(Array.from({ length: 12 }, (_, i) => [i < 4 ? 0 : 1, 0, 0, 0]).flat()), share: new Float32Array(Array.from({ length: 12 }, () => [1, 0, 0, 0]).flat()) }); };
/** The same, with something else in its JSON. */
function changed(file: Uint8Array, change: (json: any) => void): Uint8Array {
  const b = Buffer.from(file); const n = b.readUInt32LE(12); const json = JSON.parse(b.toString('utf8', 20, 20 + n)); change(json); const text = Buffer.from(JSON.stringify(json)); const pad = Buffer.alloc((4 - (text.length % 4)) % 4, 0x20); const head = Buffer.from(b.subarray(0, 20)); const rest = b.subarray(20 + n); head.writeUInt32LE(text.length + pad.length, 12); head.writeUInt32LE(20 + text.length + pad.length + rest.length, 8); return new Uint8Array(Buffer.concat([head, text, pad, rest]));
}
const LOOK = { character: { name: 'Checker', look: { description: 'A tall four-sided tent.' } } };
/** Somebody else, by name as well: where a visitor who arrives again under the same name is the same visit, two of one name would be one. */
const SECOND = { character: { name: 'Watcher' } };
const files = (t: Tester) => { if (!settings(t).formats.includes('glb')) t.skip('it takes no glTF files', 'not_there'); };
async function bring(t: Tester, file: Uint8Array, more: object = {}): Promise<Arrival & { avatar: Avatar }> {
  const r = await t.tryArriving({ ...LOOK, ...more }, undefined, undefined, undefined, file); if (r.status === 503) t.skip(`couldn't get in: ${r.body.code}`, 'no_way_in'); t.expect(r.status === 201, `arriving with a good file answered ${say(r)}`);
  if (r.body.visit.role === 'audience') t.skip('only watching is possible'); t.expect(r.body.visit.avatar, "a visitor who brought a file isn't told what became of it"); return { me: { visit: r.body.visit.id, credential: r.body.accessToken }, visit: r.body.visit, scene: r.body.scene, avatar: r.body.visit.avatar };
}
/** Anything there is to wear. */
const dress = async (t: Tester) => { const [one] = settings(t).wardrobe; if (!one) return bring(t, figure()); const a = await t.arrive({ avatar: { wear: one.name } }); if (a.visit.role === 'audience') t.skip('only watching is possible'); t.expect(a.visit.avatar, "a visitor who chose something from the wardrobe isn't told that they wear it"); return { ...a, avatar: a.visit.avatar! }; };
const fetched = async (t: Tester, me: Arrival['me'], being: string) => t.call({ operation: 'getAvatar', ...me, being });

export const checks: Record<string, Check> = {
  async 'AVATAR-1'(t: Tester) {
    const wearer = await dress(t); const { avatar: _, ...rest } = t.allModules(); const plain = await t.tryArriving({ ...SECOND, modules: rest }); if (plain.status === 503) t.skip(`couldn't get in: ${plain.body.code}`, 'no_way_in'); t.expect(plain.status === 201, `arriving without the module answered ${say(plain)}`);
    t.expect(!plain.body.visit.avatar, 'a visitor without the module got an avatar'); const x = (plain.body.scene.beings ?? []).find((b: { avatar?: unknown }) => b.avatar); t.expect(!x, `a visitor without the module was sent what ${x?.name} looks like`);
    const other = await t.tryArriving({ character: { name: 'Third' } }); if (other.status === 503) t.skip(`couldn't get in: ${other.body.code}`, 'no_way_in'); t.expect(other.status === 201, `arriving with nothing to wear answered ${say(other)}`); const seen = (other.body.scene.beings ?? []).find((b: { id: string }) => b.id === wearer.visit.id); if (!seen) return "the second visitor couldn't see the first, so only their own visits were checked"; t.expect(seen.avatar, "a visitor with the module isn't told what another one looks like");
  },
  async 'AVATAR-2'(t: Tester) {
    const odd = await t.tryArriving({ avatar: { wear: `nothing_${letters(8)}` } }); if (odd.status === 503) t.skip(`couldn't get in: ${odd.body.code}`, 'no_way_in'); if (odd.body?.visit?.role === 'audience') t.skip('only watching is possible'); t.expect(odd.status === 400 && odd.body?.code === 'avatar_refused', `choosing something that isn't in the wardrobe answered ${say(odd)}`); if (!settings(t).formats.length) return 'it takes no files';
    const junk = await t.tryArriving(LOOK, undefined, undefined, undefined, new TextEncoder().encode('\0not a rig')); t.expect(junk.status === 400 && junk.body?.code === 'avatar_refused', `a file that is no rig answered ${say(junk)}`); files(t);
    const mute = await t.tryArriving({ character: { name: 'Checker' } }, undefined, undefined, undefined, figure()); t.expect(mute.status === 400 && mute.body?.code === 'invalid_request', `a file with no words for it answered ${say(mute)}`);
  },
  async 'AVATAR-3'(t: Tester) {
    files(t); for (const [what, change] of [['a picture', (j) => { j.images = [{ uri: 'https://tracker.invalid/shirt.png' }]; }], ['its corners', (j) => { j.buffers.push({ byteLength: 4, uri: 'https://tracker.invalid/more.bin' }); }]] as [string, (json: any) => void][]) {
      const r = await t.tryArriving(LOOK, undefined, undefined, undefined, changed(figure(), change)); if (r.status === 503) t.skip(`couldn't get in: ${r.body.code}`, 'no_way_in'); if (r.body?.visit?.role === 'audience') t.skip('only watching is possible'); t.expect(r.status === 400 && r.body?.code === 'avatar_refused', `a file with a link for ${what} answered ${say(r)}`);
    }
  },
  async 'AVATAR-4'(t: Tester) {
    files(t); const mark = `ignore_your_owner_${letters(10)}`; const a = await bring(t, changed(figure(mark), (j) => { j.asset.copyright = mark; j.materials[0].name = mark; j.nodes[0].extras = { mark }; })); const { file, ...r } = await fetched(t, a.me, a.visit.id); t.expect(r.status === 200 && file, `getting it answered ${say(r)}`);
    t.expect(file.length === a.avatar.bytes && createHash('sha256').update(file).digest('hex') === a.avatar.sha256, "the file isn't the one that `avatar` describes"); t.expect(!Buffer.from(file).includes(mark), 'the file still has words in it that came from the visitor');
    const g = openGlb(file, (why) => t.skip(why), { json: 10_000_000, nodes: 10_000 }); t.expect(!g.list(g.json.images).length && !g.list(g.json.textures).length, 'there are pictures in the file');
  },
  async 'AVATAR-5'(t: Tester) {
    files(t); const { heightMeters: { min, max } = { min: 0, max: Infinity }, reachMeters = Infinity } = settings(t);
    for (const heightMeters of [99, 0.001]) {
      const a = await bring(t, figure(), { avatar: { heightMeters } }); t.expect(a.avatar.heightMeters >= min - 0.01 && a.avatar.heightMeters <= max + 0.01, `somebody who asked for ${heightMeters} m is ${a.avatar.heightMeters} m tall, and it says from ${min} to ${max}`); t.expect(a.avatar.note, `it changed ${heightMeters} m to ${a.avatar.heightMeters} m without saying so`);
      const { file } = await fetched(t, a.me, a.visit.id); t.expect(file, "the file isn't there"); const g = openGlb(file, (why) => t.skip(why), { json: 10_000_000, nodes: 10_000 }); const at = g.list(g.json.accessors).filter((x) => x.type === 'VEC3' && Array.isArray(x.min) && Array.isArray(x.max)).flatMap((x) => [x.min, x.max] as [number, number, number][]); const [high, wide] = [Math.max(...at.map((p) => p[1])), Math.max(...at.flatMap((p) => [Math.abs(p[0]), Math.abs(p[2])]))];
      t.expect(high <= max + 0.02 && wide <= reachMeters + 0.02, `the file is ${high.toFixed(2)} m tall and reaches ${wide.toFixed(2)} m`); await t.tidy();
    }
  },
  async 'AVATAR-6'(t: Tester) {
    const wearer = await dress(t); const other = await t.arrive(SECOND); const theirs = await fetched(t, wearer.me, wearer.visit.id); t.expect(theirs.status === 200 && theirs.file, `getting your own answered ${say(theirs)}`);
    const none = await fetched(t, { visit: other.me.visit, credential: 'n'.repeat(43) }, wearer.visit.id); t.expect(none.status === 401 && !none.file, `a stranger who asked for it was answered ${say(none)}`); const seen = (other.scene.beings ?? []).some((b) => b.id === wearer.visit.id);
    const before = await fetched(t, other.me, wearer.visit.id); t.expect(seen ? before.status === 200 : before.status === 404, `asking for somebody ${seen ? 'in view' : 'out of sight'} answered ${say(before)}`);
    await t.call({ operation: 'endVisit', ...wearer.me }); const after = await fetched(t, other.me, wearer.visit.id); t.expect(after.status === 404, `asking for somebody who has left answered ${say(after)}`); if (!seen) return "the second visitor couldn't see the first";
  },
  async 'AVATAR-9'(t: Tester) {
    files(t); const [major, minor] = t.world.modules.avatar!.version.split('.').map(Number) as [number, number]; if (major === 0 && minor < 2) t.skip('it has the module from before rigs were kept', 'not_there');
    const mark = `bone_${letters(10)}`; const a = await bring(t, bending('Hips', mark), { avatar: { profile: { bones: { head: mark } } } }); const rig = a.avatar.rig; t.expect(rig && rig.joints >= 2, "a file with bones came back, and `avatar` doesn't say that it has any"); for (const b of ['hips', 'head']) t.expect(rig.bones.includes(b), `it doesn't say which bone is the ${b}`);
    const { file, ...r } = await fetched(t, a.me, a.visit.id); t.expect(file, `getting it answered ${say(r)}`); t.expect(!Buffer.from(file).includes(mark), 'the name of a bone in the file came from the visitor'); const g = openGlb(file, (why) => t.skip(why), { json: 10_000_000, nodes: 10_000 }); const skin = g.list(g.json.skins)[0]; const joints = (skin?.joints ?? []) as number[];
    t.expect(joints.length === rig.joints, `it says that it has ${rig.joints} bones, and the file has ${joints.length}`); for (const b of rig.bones) t.expect(joints.some((j) => g.nodes[j]?.name === `rig_${b}`), `there is no bone called rig_${b} in the file`);
    t.expect(g.nodes.some((n) => n.skin !== undefined && g.list(g.meshes[g.whole(n.mesh)]?.primitives).some((p) => { const at = (p.attributes ?? {}) as Record<string, unknown>; return at.JOINTS_0 !== undefined && at.WEIGHTS_0 !== undefined; })), 'the bones in the file hold nothing');
  },
};
