/** The Radio Room, drawn in a browser with three.js from the same list of shapes as the pictures. */
import { ACESFilmicToneMapping, BoxGeometry, CanvasTexture, CapsuleGeometry, Color, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Object3D, PCFShadowMap, PerspectiveCamera, PointLight, Quaternion, Raycaster, RepeatWrapping, Scene, SphereGeometry, SRGBColorSpace, Vector2, Vector3, WebGLRenderer } from 'three';
import type { Placement } from '../../../src/types.ts';
import { ahead, drawn, figure, FIXED, LIGHT, RESIDENTS, type Figure, type Pose } from '../room.ts';
import type { Colour, Shape } from '../shapes.ts';

/** Where somebody was, and when. Shown a moment late, so that there is always a next one to go towards. */
const LATE = 130;
class Track {
  #seen: { t: number; p: Placement }[] = [];
  put(t: number, p: Placement) { const last = this.#seen.at(-1); if (last && t - last.t > 250) this.#seen.push({ t: t - 100, p: last.p }); this.#seen.push({ t, p }); if (this.#seen.length > 30) this.#seen.shift(); }
  /** `walking`: how fast, in metres a second. */
  at(t: number): (Pose & { speed: number }) | undefined {
    const s = this.#seen; if (!s.length) return undefined; let i = s.findIndex((x) => x.t > t); if (i < 0) i = s.length - 1; const b = s[i]!; const a = s[Math.max(0, i - 1)]!; const k = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1;
    const mix = (m: number, n: number) => m + (n - m) * k; const turn = (((b.p.headingDegrees ?? 0) - (a.p.headingDegrees ?? 0)) % 360 + 540) % 360 - 180; const far = Math.hypot(b.p.position[0] - a.p.position[0], b.p.position[2] - a.p.position[2]);
    return { at: [mix(a.p.position[0], b.p.position[0]), mix(a.p.position[2], b.p.position[2])], heading: (a.p.headingDegrees ?? 0) + turn * k, pitch: mix(a.p.pitchDegrees ?? 0, b.p.pitchDegrees ?? 0), speed: k < 1 && b.t > a.t ? far / (b.t - a.t) * 1000 : 0 };
  }
}

const UP = new Vector3(0, 1, 0);
function boards(): CanvasTexture {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d')!; const rows = 8;
  for (let r = 0; r < rows; r++) for (let x = (r * 387) % 700 - 700; x < 1024; x += 700) { const l = 200 + ((r * 53 + x * 7) % 45 + 45) % 45; g.fillStyle = `rgb(${l},${l},${l})`; g.fillRect(x, r * 64, 698, 62); g.globalAlpha = 0.06; g.fillStyle = '#000'; for (let k = 0; k < 9; k++) g.fillRect(x, r * 64 + 4 + k * 7 + (r * k) % 3, 698, 1); g.globalAlpha = 1; }
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(3, 5); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t;
}
function mesh(s: Shape): Mesh {
  const color = new Color().setRGB(...s.colour); const paint = s.glows ? new MeshBasicMaterial({ color: color.multiplyScalar(1.6) }) : new MeshStandardMaterial({ color, roughness: 0.82, ...(s.boards ? { map: boards() } : {}) });
  const m = new Mesh('box' in s ? new BoxGeometry(...([0, 1, 2].map((i) => s.box.max[i]! - s.box.min[i]!) as [number, number, number])) : 'ball' in s ? new SphereGeometry(s.ball.r, 28, 18) : new CapsuleGeometry(s.rod.r, new Vector3(...s.rod.from).distanceTo(new Vector3(...s.rod.to)), 8, 20), paint);
  // the lamp is inside its shade and the walls are round everything, so neither throws a shadow
  m.castShadow = !s.glows && !['floor', 'ceiling', 'wall', 'lamp'].includes(s.of); m.receiveShadow = !s.glows; m.name = s.of; put(m, s); return m;
}
const turnTo = new Quaternion();
function put(m: Object3D, s: Shape) {
  if ('ball' in s) return void m.position.set(...s.ball.at); const [a, b] = 'box' in s ? [s.box.min, s.box.max] : [s.rod.from, s.rod.to]; m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  if ('rod' in s) { const way = new Vector3(...b).sub(new Vector3(...a)); if (way.lengthSq() > 1e-9) m.quaternion.copy(turnTo.setFromUnitVectors(UP, way.normalize())); }
}
const CLOTHES: Colour[] = [[0.2, 0.42, 0.3], [0.45, 0.2, 0.42], [0.6, 0.5, 0.15], [0.18, 0.32, 0.55]];
function look(id: string, height: number): Figure { const r = RESIDENTS.find((x) => x.id === id); return r ? drawn(r) : { id, height, colour: CLOTHES[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % CLOTHES.length]! }; }

export class Drawn {
  readonly #three: WebGLRenderer; readonly #scene = new Scene(); readonly #camera = new PerspectiveCamera(68, 1, 0.05, 30); readonly #ray = new Raycaster(); readonly #me = new Track();
  readonly #people = new Map<string, { track: Track; group: Group; parts: Mesh[]; as: Figure }>(); #early = Infinity;
  /** Where the eyes point, if a hand is on them. Otherwise wherever the room says. */
  own?: { heading: number; pitch: number }; facing = { heading: 0, pitch: 0 };
  constructor(canvas: HTMLCanvasElement, readonly eye = 1.6) {
    const three = new WebGLRenderer({ canvas, antialias: true }); this.#three = three; three.shadowMap.enabled = true; three.shadowMap.type = PCFShadowMap; three.toneMapping = ACESFilmicToneMapping; three.toneMappingExposure = 1.15;
    this.#scene.background = new Color(0x0a0d0c); this.#scene.add(new HemisphereLight(0xcfdcd8, 0x6b5a48, 0.9)); for (const s of FIXED) this.#scene.add(mesh(s));
    const lamp = new PointLight(0xffd9a0, 15, 0, 1.8); lamp.position.set(...LIGHT); lamp.castShadow = true; lamp.shadow.mapSize.set(1024, 1024); lamp.shadow.bias = -0.002; lamp.shadow.radius = 5; this.#scene.add(lamp);
    const dial = new PointLight(0xffa550, 1.1, 2.4, 2); dial.position.set(3.1, 0.92, 2.4); this.#scene.add(dial); this.size();
  }
  size() { const { clientWidth: w, clientHeight: h } = this.#three.domElement; this.#three.setPixelRatio(Math.min(2, devicePixelRatio)); this.#three.setSize(w, h, false); this.#camera.aspect = w / h; this.#camera.fov = w < h ? 82 : 66; this.#camera.updateProjectionMatrix(); }
  /** `at`: the room's own clock, in milliseconds. */
  placements(at: number, self: Placement, beings: { id: string; placement: Placement }[]) {
    // the quickest message shows how the two clocks differ
    this.#early = Math.min(this.#early + 0.05, performance.now() - at); this.#me.put(at, self);
    for (const [id, p] of this.#people) if (!beings.some((b) => b.id === id)) { this.#scene.remove(p.group); for (const m of p.parts) { m.geometry.dispose(); (m.material as MeshStandardMaterial).dispose(); } this.#people.delete(id); }
    for (const { id, placement } of beings) { let p = this.#people.get(id); if (!p) { p = { track: new Track(), group: new Group(), parts: [], as: look(id, placement.sizeMeters?.[1] ?? 1.7) }; this.#people.set(id, p); this.#scene.add(p.group); } p.track.put(at, placement); }
  }
  /** Another session has another clock. */
  restart() { this.#early = Infinity; }
  draw() {
    const now = performance.now(); const t = now - this.#early - LATE; const me = this.#me.at(t);
    if (me) {
      if (this.own) this.facing = this.own; else { const by = ((me.heading - this.facing.heading) % 360 + 540) % 360 - 180; this.facing = { heading: this.facing.heading + by * 0.16, pitch: this.facing.pitch + (me.pitch - this.facing.pitch) * 0.16 }; }
      const bob = me.speed > 0.2 && !matchMedia('(prefers-reduced-motion: reduce)').matches ? Math.sin(now / 130) * 0.012 : 0; const from = new Vector3(me.at[0], this.eye + bob, me.at[1]); this.#camera.position.copy(from); this.#camera.lookAt(from.add(new Vector3(...ahead(this.facing.heading, this.facing.pitch))));
    }
    for (const p of this.#people.values()) {
      const at = p.track.at(t); if (!at) continue; const shapes = figure(p.as, { ...at, walking: at.speed > 0.15 }, now / 1000);
      if (!p.parts.length) { p.parts = shapes.map(mesh); p.group.add(...p.parts); } else shapes.forEach((s, i) => put(p.parts[i]!, s));
    }
    this.#three.render(this.#scene, this.#camera);
  }
  /** What is under a point on the screen, as fractions of it from -1 to 1. */
  under(x: number, y: number): string | undefined { this.#ray.setFromCamera(new Vector2(x, y), this.#camera); const hit = this.#ray.intersectObjects(this.#scene.children, true).find((h) => h.object.name)?.object.name; return hit && !['floor', 'ceiling', 'wall'].includes(hit) ? hit : undefined; }
}
