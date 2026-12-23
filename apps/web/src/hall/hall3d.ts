/** The hall, drawn in 3D and walked through. It knows of nothing but what `Place` says is there. */
import {
  BoxGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Raycaster,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
} from 'three';
import { drawDoor, type Drawn } from './doors3d.ts';
import { feelOf, type Feel } from './looks.ts';
import { figureOf } from './figure3d.ts';
import type { Bay, Figure, Place } from './place.ts';
import type { Look } from './seen.ts';

/** Metres. The walls are at ±HALF, and a bay goes DEEP into them. */
const HALF = 2.1;
const DEEP = 1;
const HIGH = 3.3;
const PITCH = 3.8;
const OPENING = 3.02;
const EYE = 1.6;
const SPEED = 2.9;
/** Past the last bays, before the hall goes on. */
const REST = 1.7;
const FONT = "'Bricolage Grotesque Variable', system-ui, sans-serif";
const WHITE = '#eef0ec';

export interface Handlers {
  /** What they are standing in front of, if anything. */
  near(id: string | undefined): void;
  /** They walked out of one end. */
  edge(way: 'on' | 'back'): void;
  /** The file of what somebody looks like. */
  drawing(id: string): Promise<ArrayBuffer>;
}
type From = 'start' | 'end' | { bay: string };
interface To {
  /** Down on the bench. */
  sit?: boolean;
  /** The bay they are on their way to. */
  id?: string;
  x: number;
  z: number;
  way?: number;
  done?: () => void;
}
interface Spot {
  bay: Bay;
  x: number;
  z: number;
  side: -1 | 1;
  group: Group;
  drawn?: Drawn;
}

const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
};
const texture = (c: HTMLCanvasElement) => {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};
/** Always the same for the same number, so that a floor doesn't change under your feet. */
const chance = (n: number) => {
  const x = Math.sin(n * 127.1) * 43_758.5453;
  return x - Math.floor(x);
};
function floorOf({ pattern, floor: [a, b] }: Feel) {
  const [c, g] = canvas(512, 512);
  g.fillStyle = a;
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = b;
  if (pattern === 'squares')
    for (const [x, y] of [
      [0, 0],
      [1, 1],
    ])
      g.fillRect(x! * 256, y! * 256, 256, 256);
  if (pattern === 'boards')
    for (let i = 0; i < 8; i++) {
      g.globalAlpha = 0.25 + 0.75 * chance(i);
      g.fillRect(i * 64, 0, 62, 512);
      g.globalAlpha = 0.6;
      g.fillStyle = '#1a120c';
      g.fillRect(i * 64 + 62, 0, 2, 512);
      g.fillRect(i * 64, Math.floor(chance(i + 9) * 500), 62, 2);
      g.fillStyle = b;
    }
  if (pattern === 'carpet')
    for (let x = 0; x < 4; x++)
      for (let y = 0; y < 4; y++) {
        const [cx, cy] = [x * 128 + 64, y * 128 + 64];
        g.strokeStyle = b;
        g.lineWidth = 9;
        g.beginPath();
        g.moveTo(cx, cy - 54);
        g.lineTo(cx + 54, cy);
        g.lineTo(cx, cy + 54);
        g.lineTo(cx - 54, cy);
        g.closePath();
        g.stroke();
        g.beginPath();
        g.arc(cx, cy, 13, 0, 7);
        g.fill();
      }
  // a little wear, so that it isn't flat
  for (let i = 0; i < 2600; i++) {
    g.globalAlpha = 0.05;
    g.fillStyle = i % 2 ? '#000' : '#fff';
    g.fillRect(chance(i) * 512, chance(i + 5000) * 512, 3, 3);
  }
  const t = texture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}
const fit = (g: CanvasRenderingContext2D, s: string, wide: number, size: number, weight: number): string => {
  for (let px = size; px >= size * 0.6; px -= 2) {
    g.font = `${weight} ${px}px ${FONT}`;
    if (g.measureText(s).width <= wide) return s;
  }
  let short = s;
  while (short && g.measureText(`${short}…`).width > wide) short = short.slice(0, -1);
  return `${short}…`;
};
const SAYS = { open: 'Open', locked: 'Locked', closed: 'Closed', dark: 'Dark' };
/** The hall's own plate over a door: its name, where it really leads, and whether it is open (PLACES-6). */
function plate(bay: Bay) {
  const [c, g] = canvas(1024, 256);
  const { look } = bay;
  g.fillStyle = '#141a17';
  g.beginPath();
  g.roundRect(4, 4, 1016, 248, 26);
  g.fill();
  g.textBaseline = 'middle';
  if (!look) {
    g.fillStyle = '#e8ece6';
    g.textAlign = 'center';
    g.fillText(fit(g, bay.wing ? bay.name.replace(/^the /, 'The ') : bay.name, 940, 92, 650), 512, 130);
    return texture(c);
  }
  g.fillStyle = '#f1f3ee';
  g.fillText(fit(g, look.name, 920, 88, 650), 52, 92);
  g.lineWidth = 7;
  g.strokeStyle = g.fillStyle = look.state === 'open' ? '#ffb938' : '#a9b3ac';
  g.beginPath();
  g.arc(70, 188, 15, 0, 7);
  if (look.state === 'open') g.fill();
  else g.stroke();
  g.fillText(fit(g, SAYS[look.state], 200, 46, 600), 104, 190);
  const at = 104 + g.measureText(SAYS[look.state]).width + 34;
  g.fillStyle = '#a9b3ac';
  g.fillText(fit(g, look.host, 972 - at, 44, 420), at, 190);
  return texture(c);
}
function tag(name: string) {
  const [c, g] = canvas(512, 96);
  g.font = `600 48px ${FONT}`;
  const w = Math.min(500, g.measureText(name).width + 44);
  g.fillStyle = 'rgb(16 22 19 / .8)';
  g.beginPath();
  g.roundRect((512 - w) / 2, 8, w, 80, 40);
  g.fill();
  g.fillStyle = '#eef2ee';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(fit(g, name, 460, 48, 600), 256, 50);
  return texture(c);
}
const drop = (o: Object3D) =>
  o.traverse((x) => {
    // (somebody's avatar is kept, for as long as the hall is open)
    if (x.userData.kept) return;
    const m = x as Mesh;
    m.geometry?.dispose();
    for (const one of [m.material ?? []].flat() as Material[]) {
      (one as MeshBasicMaterial).map?.dispose();
      one.dispose();
    }
  });
const CLOTHES = ['#8a5a44', '#4c6e7f', '#6f6a96', '#5e7d56', '#a07c3e', '#7f4a63'];
const turn = (by: number) => Math.atan2(Math.sin(by), Math.cos(by));

export class Hall3D {
  readonly #three: WebGLRenderer;
  readonly #scene = new Scene();
  readonly #camera = new PerspectiveCamera(66, 1, 0.05, 60);
  readonly #ray = new Raycaster();
  readonly #keys = new Set<string>();
  readonly #still = matchMedia('(prefers-reduced-motion: reduce)');
  readonly #stop = new AbortController();
  #room = new Group();
  #people = new Group();
  #spots: Spot[] = [];
  #place: Place | undefined;
  #frame = 0;
  #then = 0;
  /** Where they stand, and which way they look. 0 is down the hall, and right is positive. */
  #at = { x: 0, z: 0, way: 0, tilt: 0 };
  #to: To | undefined;
  #ends = { first: 0, last: 0 };
  #near: string | undefined;
  #left = false;
  #eye = EYE;
  /** How high their own eyes are, on their feet. */
  eyes = EYE;
  /** What people look like, by what the file is. */
  readonly #drawings = new Map<string, Promise<Group>>();
  /** Their own figure, a few steps ahead of them, to look at. */
  #mirror: Group | undefined;
  #sitting = false;
  #opening: { spot: Spot; since: number; done: () => void } | undefined;
  /** Somebody only looks on, from outside. */
  held = true;

  constructor(
    readonly view: HTMLCanvasElement,
    readonly on: Handlers,
  ) {
    this.#three = new WebGLRenderer({ canvas: view, antialias: true, powerPreference: 'low-power' });
    this.#scene.add(this.#room, this.#people);
    this.#listen();
    this.size();
    this.#frame = requestAnimationFrame(this.#tick);
  }

  size() {
    const { clientWidth: w, clientHeight: h } = this.view;
    if (!w || !h) return;
    this.#three.setPixelRatio(Math.min(2, devicePixelRatio));
    this.#three.setSize(w, h, false);
    this.#camera.aspect = w / h;
    this.#camera.fov = w < h ? 84 : 66;
    this.#camera.updateProjectionMatrix();
  }
  close() {
    cancelAnimationFrame(this.#frame);
    this.#stop.abort();
    drop(this.#scene);
    for (const d of this.#drawings.values())
      void d.then(
        (g) => {
          g.traverse((o) => (o.userData.kept = false));
          drop(g);
        },
        () => {},
      );
    this.#three.dispose();
  }

  // --- what is there
  /** Builds a place, and puts them in it. The same place again only changes what is on its doors. */
  show(place: Place, from: From = 'start') {
    const same = this.#place?.key === place.key;
    const before = this.#place;
    this.#place = place;
    if (!same) {
      this.#build(place, before?.where ?? '');
      this.#stand(from);
    }
    this.#company(place);
  }
  /** What one door looks like, once it is known. */
  hang(id: string, look: Look) {
    const spot = this.#spots.find((s) => s.bay.id === id);
    if (!spot) return;
    const same = JSON.stringify(spot.bay.look) === JSON.stringify(look);
    if (same) return;
    spot.bay = { ...spot.bay, look };
    drop(spot.group);
    spot.group.clear();
    this.#door(spot);
  }
  #build(place: Place, _from: string) {
    drop(this.#room);
    this.#room.clear();
    this.#spots = [];
    const feel = feelOf(place.where);
    const end = place.kind === 'end';
    const far = new Color(end ? WHITE : feel.far);
    this.#scene.background = far;
    this.#scene.fog = new Fog(far, end ? 3 : 7, end ? 13 : 22);
    const rows = end ? 0 : Math.max(2, Math.ceil(place.bays.length / 2));
    const long = rows * PITCH;
    // it goes on into the dark at an end you can walk out of
    const start = place.back ? 9 : REST;
    const stop = end ? 0 : place.on ? -long - 12 : -long - REST;
    this.#ends = {
      first: place.back ? 1.2 : REST - 0.7,
      last: end ? -5.6 : place.on ? -long - 1.4 : -long - REST + 0.7,
    };
    this.#shell(feel, start, stop, place, rows);
    place.bays.forEach((bay, i) => {
      const side = i % 2 ? 1 : -1;
      const group = new Group();
      const spot: Spot = { bay, side, x: side * (HALF + DEEP - 0.5), z: -PITCH * (Math.floor(i / 2) + 0.5), group };
      group.position.set(spot.x, 0, spot.z);
      group.rotation.y = (-side * Math.PI) / 2;
      this.#room.add(group);
      this.#spots.push(spot);
      if (bay.wing) this.#arch(spot);
      else this.#door(spot);
    });
    if (place.kind === 'crossing') this.#bench(-long - REST + 0.35);
    if (end) this.#blank();
  }
  #solid(color: string, w: number, h: number, d: number, x: number, y: number, z: number, more: object = {}) {
    const m = new Mesh(new BoxGeometry(w, h, d), new MeshStandardMaterial({ color, roughness: 0.92, ...more }));
    m.position.set(x, y, z);
    this.#room.add(m);
    return m;
  }
  #shell(feel: Feel, start: number, stop: number, place: Place, rows: number) {
    const long = start - stop;
    const mid = (start + stop) / 2;
    const ground = floorOf(feel);
    ground.repeat.set((HALF + DEEP) / 1.2, long / 2.4);
    const floor = new Mesh(
      new PlaneGeometry(2 * (HALF + DEEP), long),
      new MeshStandardMaterial({ map: ground, roughness: 0.95 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, mid);
    this.#room.add(floor);
    this.#solid(feel.ceiling, 2 * (HALF + DEEP), 0.1, long, 0, HIGH + 0.05, mid);
    for (const side of [-1, 1]) {
      // the wall in pieces, with a bay between each and the next
      const bays = place.bays
        .map((_, i) => i)
        .filter((i) => (i % 2 ? 1 : -1) === side)
        .map((i) => -PITCH * (Math.floor(i / 2) + 0.5));
      const cuts = [start, ...bays.flatMap((z) => [z + OPENING / 2, z - OPENING / 2]), stop];
      for (let i = 0; i < cuts.length; i += 2) {
        const [a, b] = [cuts[i]!, cuts[i + 1]!];
        const x = side * (HALF + DEEP / 2);
        this.#solid(feel.wall, DEEP, HIGH, a - b, x, HIGH / 2, (a + b) / 2);
        this.#solid(feel.low, 0.03, 0.95, a - b + 0.012, side * (HALF - 0.012), 0.475, (a + b) / 2);
        this.#solid(feel.low, 0.055, 0.05, a - b + 0.03, side * (HALF - 0.02), 0.97, (a + b) / 2);
      }
      for (const [k, z] of bays.entries()) {
        this.#solid(feel.wall, DEEP, HIGH - 3, OPENING, side * (HALF + DEEP / 2), (HIGH + 3) / 2, z);
        // (the way into a wing has nothing at the back of it)
        if (!place.bays[k * 2 + (side > 0 ? 1 : 0)]?.wing)
          this.#solid(feel.low, 0.1, 3, OPENING, side * (HALF + DEEP + 0.05), 1.5, z);
      }
    }
    const wall = (z: number) => {
      this.#solid(feel.wall, 2 * (HALF + DEEP), HIGH, 0.1, 0, HIGH / 2, z);
      this.#solid(feel.low, 2 * HALF, 0.95, 0.04, 0, 0.475, z + (z > 0 ? -0.06 : 0.06));
    };
    if (!place.back) wall(start);
    if (!place.on && place.kind !== 'end') wall(stop);

    this.#room.add(
      new HemisphereLight(
        new Color(feel.light),
        new Color(feel.floor[0]),
        place.kind === 'end' ? 2.2 : 1.7 * feel.bright,
      ),
    );
    const last = place.kind === 'end' ? 1 : -rows * PITCH;
    let lit = 0;
    for (let z = place.kind === 'end' ? 5 : -PITCH / 2; z > last - 0.1; z -= feel.lamps * (PITCH / 3.6)) {
      const tube = new Mesh(new BoxGeometry(1.3, 0.05, 0.28), new MeshBasicMaterial({ color: new Color(feel.light) }));
      tube.position.set(0, HIGH - 0.03, z);
      this.#room.add(tube);
      // each one is dear to draw, so there are only a few
      if (lit++ > 4) continue;
      const lamp = new PointLight(new Color(feel.light), 11 * feel.bright, 9, 1.6);
      lamp.position.set(0, HIGH - 0.45, z);
      this.#room.add(lamp);
    }
  }
  #sign(spot: Spot, y: number) {
    const m = new Mesh(
      new PlaneGeometry(1.72, 0.43),
      new MeshBasicMaterial({ map: plate(spot.bay), transparent: true, toneMapped: false }),
    );
    // in front of anything a door may have on it
    m.position.set(0, y, 0.52);
    m.name = spot.bay.id;
    spot.group.add(m);
  }
  #door(spot: Spot) {
    const { look } = spot.bay;
    spot.drawn = drawDoor(look);
    spot.drawn.group.traverse((o) => (o.name = spot.bay.id));
    spot.group.add(spot.drawn.group);
    const y = look?.model?.sign ? look.model.sign[1] / 1000 : 2.62;
    this.#sign(spot, Math.min(2.76, Math.max(2.4, y)));
  }
  /** Into a wing: an opening, with that wing's own light at the end of it. */
  #arch(spot: Spot) {
    const feel = feelOf(spot.bay.name);
    const add = (o: Mesh, x: number, y: number, z: number) => {
      o.position.set(x, y, z);
      o.name = spot.bay.id;
      spot.group.add(o);
    };
    const stuff = (color: string) =>
      new MeshStandardMaterial({ color, roughness: 0.95, emissive: color, emissiveIntensity: 0.32 });
    for (const s of [-1, 1]) {
      add(new Mesh(new BoxGeometry(0.5, 2.99, 4), stuff(feel.wall)), s * 1.255, 1.495, -1.52);
      add(new Mesh(new BoxGeometry(0.02, 0.95, 4), stuff(feel.low)), s * 1.005, 0.475, -1.5);
    }
    add(new Mesh(new BoxGeometry(2.02, 0.58, 4), stuff(feel.ceiling)), 0, 2.7, -1.53);
    const ground = floorOf(feel);
    ground.repeat.set(0.85, 1.7);
    const floor = new Mesh(new PlaneGeometry(2.05, 4), new MeshStandardMaterial({ map: ground, roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    add(floor, 0, 0.01, -1.5);
    add(
      new Mesh(
        new PlaneGeometry(2.1, 2.5),
        new MeshBasicMaterial({ color: new Color(feel.light).multiplyScalar(0.8) }),
      ),
      0,
      1.25,
      -3.4,
    );
    this.#sign(spot, 2.68);
  }
  #bench(z: number) {
    this.#solid('#6b4a30', 2.2, 0.07, 0.45, 0, 0.46, z + 0.2);
    this.#solid('#6b4a30', 2.2, 0.3, 0.05, 0, 0.78, z);
    for (const x of [-0.95, 0.95]) this.#solid('#3b2a1e', 0.07, 0.45, 0.4, x, 0.225, z + 0.2);
  }
  /** Nothing yet: an empty frame, standing in the white. */
  #blank() {
    const color = '#c9cdc6';
    for (const x of [-0.56, 0.56]) this.#solid(color, 0.1, 2.2, 0.16, x, 1.1, -7);
    this.#solid(color, 1.22, 0.1, 0.16, 0, 2.25, -7);
  }
  /** One for everybody who wears the same. */
  #drawing({ id, avatar }: Figure): Promise<Group> {
    let d = this.#drawings.get(avatar!.sha256);
    if (!d) {
      d = this.on.drawing(id).then(figureOf);
      d.then(
        (g) => g.traverse((o) => (o.userData.kept = true)),
        () => this.#drawings.delete(avatar!.sha256),
      );
      this.#drawings.set(avatar!.sha256, d);
    }
    return d;
  }
  /** Shows them themselves, or takes that away again. */
  mirror(figure?: Group) {
    // on a narrow screen the sheet has the lower half, so what is on the floor moves up over it
    const { clientWidth: w, clientHeight: h } = this.view;
    if (figure && this.held && w < h) this.#camera.setViewOffset(w, h, 0, h * 0.42, w, h);
    else this.#camera.clearViewOffset();
    if (this.#mirror) {
      this.#scene.remove(this.#mirror);
      drop(this.#mirror);
    }
    this.#mirror = figure;
    if (!figure) return;
    const { x, z, way } = this.#at;
    // clear of the sheet on the front step, and straight ahead inside
    const [far, aside] = this.held ? [3.3, this.#camera.aspect > 1.2 ? 0.8 : 0] : [2.9, 0];
    figure.position.set(
      x + Math.sin(way) * far + Math.cos(way) * aside,
      0,
      z - Math.cos(way) * far + Math.sin(way) * aside,
    );
    figure.rotation.y = -way;
    this.#scene.add(figure);
  }
  #company(place: Place) {
    drop(this.#people);
    this.#people.clear();
    const taken = new Map<string, number>();
    for (const f of place.figures) {
      const n = Array.from(f.id).reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 9973, 7);
      const spot = this.#spots.find((s) => s.bay.id === f.at);
      const beside = taken.get(f.at ?? '') ?? 0;
      taken.set(f.at ?? '', beside + 1);
      // the hall says who is here and what they are doing, and not where they stand. So they stand out of the way
      const [x, z] = f.sitting
        ? [-0.7 + (n % 3) * 0.7, this.#ends.last + 0.05]
        : spot
          ? [spot.side * 1.1, spot.z + (beside % 2 ? -1 : 1) * (0.55 + 0.35 * beside)]
          : [
              (n % 2 ? 1 : -1) * 1.55,
              place.kind === 'end'
                ? 0.5 + (n % 4)
                : -PITCH * (1 + (n % Math.max(1, Math.ceil(place.bays.length / 2) || 1))) + ((n % 5) - 2) * 0.12,
            ];
      const g = new Group();
      const cloth = new MeshStandardMaterial(
        // somebody is there, and that is all there is to see of them
        f.hidden
          ? { color: '#8b918d', roughness: 1, transparent: true, opacity: 0.35 }
          : { color: CLOTHES[n % CLOTHES.length]!, roughness: 0.9 },
      );
      const body = new Mesh(new CapsuleGeometry(0.19, 0.86, 6, 16), cloth);
      const head = new Mesh(new SphereGeometry(0.15, 20, 14), cloth);
      const neck = new Mesh(new CylinderGeometry(0.07, 0.09, 0.1, 12), cloth);
      // somebody low sits on top of the bench
      const down = !f.sitting ? 0 : f.avatar && f.avatar.height < 0.95 ? -0.5 : 0.2;
      body.position.y = 0.62 - down;
      neck.position.y = 1.3 - down;
      head.position.y = 1.47 - down;
      g.add(body, neck, head);
      if (!f.hidden) {
        const label = new Sprite(
          new SpriteMaterial({ map: tag(f.name), transparent: true, toneMapped: false, depthWrite: false }),
        );
        label.scale.set(0.96, 0.18, 1);
        label.position.y = (f.avatar ? f.avatar.height + 0.2 : 1.86) - down;
        g.add(label);
      }
      if (f.avatar) {
        // until it is here, as big as they are
        const plain = [body, neck, head];
        for (const p of plain) {
          p.scale.setScalar(f.avatar.height / 1.62);
          p.position.y = (p.position.y + down) * (f.avatar.height / 1.62) - down;
        }
        this.#drawing(f).then(
          (kept) => {
            // (they have moved on, or the hall has)
            if (g.parent !== this.#people) return;
            for (const p of plain) {
              g.remove(p);
              drop(p);
            }
            const own = kept.clone();
            own.position.y = -down;
            // to the door they are reading, or to whoever walks by
            own.rotation.y = f.sitting ? 0 : ((spot ? spot.side : x > 0 ? -1 : 1) * Math.PI) / 2;
            g.add(own);
          },
          () => {},
        );
      }
      g.position.set(x, 0, z);
      this.#people.add(g);
    }
  }

  // --- getting about
  #stand(from: From) {
    this.#sitting = false;
    this.#to = undefined;
    this.#left = false;
    this.#opening = undefined;
    const spot = typeof from === 'object' ? this.#spots.find((s) => s.bay.id === from.bay) : undefined;
    if (spot) this.#at = { x: spot.side * -0.75, z: spot.z, way: (spot.side * Math.PI) / 2, tilt: this.#up };
    else if (from === 'end') this.#at = { x: 0, z: this.#ends.last + 0.5, way: Math.PI, tilt: 0 };
    else this.#at = { x: 0, z: this.#ends.first - 0.5, way: 0, tilt: 0 };
    this.#tellNear();
  }
  /** Somebody low looks up at a door. */
  get #up() {
    return this.eyes < 1.2 ? Math.atan((1.35 - this.eyes) / 2.35) : 0;
  }
  /** Walks up to a door, or into the way to a wing. */
  walkTo(id: string, done?: () => void) {
    const s = this.#spots.find((x) => x.bay.id === id);
    if (!s) return done?.();
    this.#go({ id, x: s.side * -0.75, z: s.z, way: (s.side * Math.PI) / 2, ...(done ? { done } : {}) });
  }
  /** Takes a seat on the bench at the crossing. */
  sit() {
    this.#go({ x: 0, z: this.#ends.last + 0.15, way: Math.PI, sit: true });
  }
  #go(to: To) {
    this.#sitting = false;
    if (!this.#still.matches) {
      this.#to = to;
      return this.#tellNear();
    }
    this.#at = { ...this.#at, x: to.x, z: to.z, way: to.way ?? this.#at.way, tilt: to.id ? this.#up : 0 };
    this.#sitting = !!to.sit;
    this.#tellNear();
    to.done?.();
  }
  /** Opens a door, and goes through it. */
  through(id: string): Promise<void> {
    return new Promise((done) => {
      const spot = this.#spots.find((s) => s.bay.id === id);
      if (!spot) return done();
      this.walkTo(id, () => {
        if (!this.#still.matches && document.visibilityState === 'visible')
          this.#opening = { spot, since: performance.now(), done };
        else done();
      });
      // nobody waits for a page that isn't being drawn
      setTimeout(done, 6000);
    });
  }
  /** Back out of a door they had gone through. */
  backAt(id: string) {
    for (const s of this.#spots) s.drawn?.open(0);
    this.#stand({ bay: id });
  }
  #listen() {
    const { signal } = this.#stop;
    const WALK = /^(Key[WASDQE]|Arrow(Up|Down|Left|Right))$/;
    window.addEventListener(
      'keydown',
      (e) => {
        const busy = (e.target as Element | null)?.closest?.('input, textarea, dialog, [role=log]');
        if (busy || e.metaKey || e.ctrlKey || e.altKey || !WALK.test(e.code) || this.held) return;
        e.preventDefault();
        this.#keys.add(e.code);
        this.#to = undefined;
      },
      { signal },
    );
    window.addEventListener('keyup', (e) => this.#keys.delete(e.code), { signal });
    window.addEventListener('blur', () => this.#keys.clear(), { signal });
    new ResizeObserver(() => this.size()).observe(this.view);
    let last: { x: number; y: number; moved: number } | undefined;
    this.view.addEventListener(
      'pointerdown',
      (e) => {
        if (this.held) return;
        last = { x: e.clientX, y: e.clientY, moved: 0 };
        this.view.setPointerCapture(e.pointerId);
      },
      { signal },
    );
    this.view.addEventListener(
      'pointermove',
      (e) => {
        if (!last) return;
        const [dx, dy] = [e.clientX - last.x, e.clientY - last.y];
        last = { x: e.clientX, y: e.clientY, moved: last.moved + Math.abs(dx) + Math.abs(dy) };
        if (last.moved < 6 || this.#opening) return;
        // the hall is dragged along, as a map is
        this.#at.way -= dx * 0.0042;
        this.#at.tilt = Math.min(0.9, Math.max(-0.9, this.#at.tilt + dy * 0.0032));
        if (this.#to) delete this.#to.way;
      },
      { signal },
    );
    const up = (e: PointerEvent) => {
      const tap = last && last.moved < 6;
      last = undefined;
      if (tap && e.type === 'pointerup' && !this.#opening) this.#tap(e);
    };
    this.view.addEventListener('pointerup', up, { signal });
    this.view.addEventListener('pointercancel', up, { signal });
  }
  #tap(e: PointerEvent) {
    const r = this.view.getBoundingClientRect();
    this.#ray.setFromCamera(
      new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2),
      this.#camera,
    );
    const hit = this.#ray.intersectObjects(this.#room.children, true)[0];
    const ahead = this.#ray.ray.direction;
    if (hit?.object.name) return this.walkTo(hit.object.name);
    if (hit) return this.#go({ x: hit.point.x, z: hit.point.z });
    this.#go({ x: this.#at.x + ahead.x * 5, z: this.#at.z + ahead.z * 5 });
  }
  readonly #tick = (now: number) => {
    this.#frame = requestAnimationFrame(this.#tick);
    const dt = Math.min(0.05, (now - this.#then) / 1000);
    this.#then = now;
    if (this.#place) this.#step(dt, now);
    this.#three.render(this.#scene, this.#camera);
  };
  #step(dt: number, now: number) {
    const at = this.#at;
    const has = (...k: string[]) => Number(k.some((x) => this.#keys.has(x)));
    if (this.#opening) {
      const { spot, since, done } = this.#opening;
      const t = (now - since) / 1000;
      spot.drawn?.open(Math.min(1, t / 0.7) ** 0.7);
      at.x = spot.side * (-0.75 + Math.max(0, t - 0.4) * 3.4);
      if (t > 1.35) {
        this.#opening = undefined;
        done();
      }
    } else {
      at.way += (has('ArrowRight', 'KeyE') - has('ArrowLeft', 'KeyQ')) * 2 * dt;
      const [go, aside] = [has('ArrowUp', 'KeyW') - has('ArrowDown', 'KeyS'), has('KeyD') - has('KeyA')];
      let [dx, dz] = [
        Math.sin(at.way) * go + Math.cos(at.way) * aside,
        -Math.cos(at.way) * go + Math.sin(at.way) * aside,
      ];
      if (this.#to) {
        const [tx, tz] = [this.#to.x - at.x, this.#to.z - at.z];
        const left = Math.hypot(tx, tz);
        const by = this.#to.way === undefined ? 0 : turn(this.#to.way - at.way);
        at.way += by * Math.min(1, dt * 4);
        at.tilt += ((this.#to.id ? this.#up : 0) - at.tilt) * Math.min(1, dt * 4);
        if (left > 0.05) [dx, dz] = [tx / left, tz / left];
        else if (Math.abs(by) < 0.05) {
          const { done, sit } = this.#to;
          this.#sitting = !!sit;
          this.#to = undefined;
          done?.();
        }
        const step = Math.min(SPEED * dt, left);
        at.x += dx * step * Number(left > 0.05);
        at.z += dz * step * Number(left > 0.05);
      } else {
        const fast = Math.hypot(dx, dz) || 1;
        if (dx || dz) this.#sitting = false;
        at.x += (dx / fast) * SPEED * dt;
        at.z += (dz / fast) * SPEED * dt;
      }
      const wide = this.#place!.kind === 'end' && at.z < -0.2 ? 4 : 1.45;
      const x = Math.min(wide, Math.max(-wide, at.x));
      const { first, last } = this.#ends;
      const z = Math.min(first, Math.max(last, at.z));
      if (z !== at.z && !this.#left && !this.held) {
        const way = at.z < last ? 'on' : 'back';
        if (this.#place![way]) {
          this.#left = true;
          this.on.edge(way);
        }
      }
      // as far as they could get is far enough
      if (this.#to && (x !== at.x || z !== at.z)) this.#to = { ...this.#to, x, z };
      at.x = x;
      at.z = z;
      this.#tellNear();
    }
    if (this.#mirror && this.held && !this.#still.matches)
      this.#mirror.rotation.y = -at.way + Math.sin(now / 2400) * 0.7;
    const seated = this.eyes < 0.85 ? 0.5 + this.eyes : this.eyes * 0.72;
    this.#eye += ((this.#sitting ? seated : this.eyes) - this.#eye) * Math.min(1, dt * 5);
    const c = this.#camera;
    c.position.set(at.x, this.#eye, at.z);
    c.lookAt(new Vector3(at.x + Math.sin(at.way), this.#eye + Math.tan(at.tilt), at.z - Math.cos(at.way)));
  }
  /** They didn't get further after all. */
  stay() {
    this.#left = false;
    this.#at.z = Math.min(this.#ends.first - 0.6, Math.max(this.#ends.last + 0.6, this.#at.z));
  }
  #tellNear() {
    let best: { id: string; off: number } | undefined;
    for (const s of this.#spots) {
      const [dx, dz] = [s.side * HALF - this.#at.x, s.z - this.#at.z];
      const off = Math.abs(turn(Math.atan2(dx, -dz) - this.#at.way));
      if (Math.hypot(dx, dz) < 3.2 && off < 0.75 && (!best || off < best.off)) best = { id: s.bay.id, off };
    }
    // on the way to a door, that is the one they mean, and not each one they pass
    const near = this.#to?.id ?? best?.id;
    if (near === this.#near) return;
    this.#near = near;
    this.on.near(this.#near);
  }
}
