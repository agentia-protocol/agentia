/** Doors, drawn: from a world's own shape if it has one, and otherwise from the Corridor's set, in the world's words and colours. */
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Shape,
  ShapeGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three';
import type { Look } from './seen.ts';

export interface Drawn {
  group: Group;
  /** 0 is shut, and 1 is open. */
  open(how: number): void;
}
const PLAIN: Record<string, string> = {
  leaf: '#8b8578',
  frame: '#6a6559',
  handle: '#b9a77a',
  knocker: '#b9a77a',
  light: '#ffcf7a',
  window: '#8f8a7c',
};
/** What is seen through it once it is open, until you are through. */
const BEYOND = '#ffe2b0';

/** The hole a leaf leaves: the outline of it from the front, with nothing between its boards. */
function outline(m: Mesh) {
  m.updateMatrix();
  const at = m.geometry.getAttribute('position');
  const p = Array.from({ length: at.count }, (_, i) => new Vector3().fromBufferAttribute(at, i).applyMatrix4(m.matrix));
  p.sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (points: Vector3[]) => {
    const out: Vector3[] = [];
    for (const c of points) {
      while (out.length > 1) {
        const [a, b] = [out.at(-2)!, out.at(-1)!];
        if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0) break;
        out.pop();
      }
      out.push(c);
    }
    return out.slice(0, -1);
  };
  return new ShapeGeometry(new Shape([...half(p), ...half(p.toReversed())].map((v) => new Vector2(v.x, v.y))));
}

export function drawDoor(look: Look | undefined): Drawn {
  const color = (part: string) => new Color(look?.colors[part] ?? PLAIN[part] ?? PLAIN.frame);
  const paint = (part: string) => {
    const metal = part === 'handle' || part === 'knocker' || part === 'window';
    // light in a door would say that somebody is in, and nobody has said so. It is only glass here
    const c = part === 'light' ? color(part).multiplyScalar(0.3) : color(part);
    return new MeshStandardMaterial({
      color: c,
      roughness: metal ? 0.4 : 0.78,
      metalness: metal ? 0.45 : 0.02,
      side: DoubleSide,
    });
  };
  const group = new Group();
  const leaves: { hinge: Group; go: (how: number) => void }[] = [];
  const holes: MeshBasicMaterial[] = [];
  /** Something that opens. Behind it is a hole of just its shape. */
  const leaf = (parts: Mesh[], at: number, how: 'swing' | 'slide' | 'part', side = 1, hole = parts[0]) => {
    const hinge = new Group();
    hinge.position.x = at;
    const shape = hole && outline(hole);
    for (const m of parts) {
      m.position.x -= at;
      hinge.add(m);
    }
    group.add(hinge);
    if (shape) {
      const dark = new MeshBasicMaterial({ color: 0x050505 });
      const h = new Mesh(shape, dark);
      h.position.z = -0.09;
      holes.push(dark);
      group.add(h);
    }
    leaves.push({
      hinge,
      go: (k) => {
        if (how === 'swing') hinge.rotation.y = -1.75 * k * side;
        else if (how === 'slide') hinge.position.x = at + side * k * 0.62;
        else hinge.scale.x = 1 - 0.82 * k;
      },
    });
  };
  const box = (part: string, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new Mesh(new BoxGeometry(w, h, d), paint(part));
    m.position.set(x, y, z);
    return m;
  };
  const rod = (part: string, r: number, long: number, x: number, y: number, z: number, way: 'x' | 'y' | 'z') => {
    const m = new Mesh(new CylinderGeometry(r, r, long, 16), paint(part));
    if (way === 'x') m.rotation.z = Math.PI / 2;
    if (way === 'z') m.rotation.x = Math.PI / 2;
    m.position.set(x, y, z);
    return m;
  };
  const ringOf = (part: string, r: number, thick: number, x: number, y: number, z: number) => {
    const m = new Mesh(new TorusGeometry(r, thick, 10, 32), paint(part));
    m.position.set(x, y, z);
    return m;
  };
  const frame = (w: number, h: number) => {
    group.add(box('frame', 0.12, h + 0.12, 0.3, -w / 2 - 0.06, (h + 0.12) / 2, 0));
    group.add(box('frame', 0.12, h + 0.12, 0.3, w / 2 + 0.06, (h + 0.12) / 2, 0));
    group.add(box('frame', w, 0.12, 0.3, 0, h + 0.06, 0));
  };
  const panels = (x: number, w: number) => [0.6, 1.5].map((y) => box('leaf', w - 0.3, 0.68, 0.09, x, y, 0));
  /** Straight sides, and round on top. */
  const arch = (w: number, h: number, thick: number) => {
    const s = new Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(w / 2, h - w / 2);
    s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false);
    s.lineTo(-w / 2, 0);
    return new ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: 24 });
  };

  const sets: Record<string, () => void> = {
    plain() {
      frame(1.04, 2.16);
      leaf(
        [
          box('leaf', 1.02, 2.15, 0.06, 0, 1.075, 0),
          ...panels(0, 1.02),
          rod('handle', 0.035, 0.1, 0.4, 1.05, 0.08, 'z'),
        ],
        -0.51,
        'swing',
      );
    },
    round() {
      const body = new Mesh(arch(1.16, 2.3, 0.07), paint('leaf'));
      const rim = new Mesh(arch(1.44, 2.44, 0.2), paint('frame'));
      // the leaf fills all of the middle, so the frame can be whole
      rim.position.z = -0.3;
      group.add(rim);
      const bands = [0.55, 1.45].map((y) => box('handle', 1.0, 0.07, 0.03, -0.04, y, 0.09));
      leaf([body, ...bands, ringOf('handle', 0.08, 0.018, 0.42, 1.05, 0.12)], -0.58, 'swing');
    },
    porthole() {
      frame(1.04, 2.16);
      const glass = rod('light', 0.2, 0.02, 0, 1.55, 0.045, 'z');
      leaf(
        [
          box('leaf', 1.02, 2.15, 0.07, 0, 1.075, 0),
          glass,
          ringOf('window', 0.22, 0.035, 0, 1.55, 0.05),
          rod('handle', 0.035, 0.1, 0.4, 1.0, 0.08, 'z'),
        ],
        -0.51,
        'swing',
      );
    },
    double() {
      frame(1.6, 2.16);
      for (const s of [-1, 1])
        leaf(
          [
            box('leaf', 0.785, 2.15, 0.06, s * 0.4, 1.075, 0),
            ...panels(s * 0.4, 0.785),
            rod('handle', 0.03, 0.1, s * 0.09, 1.05, 0.08, 'z'),
          ],
          s * 0.8,
          'swing',
          -s,
        );
    },
    hatch() {
      frame(1.2, 2.06);
      const bolts = [0.2, 1.0, 1.85].flatMap((y) => [-0.5, 0.5].map((x) => rod('frame', 0.035, 0.05, x, y, 0.08, 'z')));
      const wheel = [ringOf('handle', 0.2, 0.025, 0, 1.12, 0.17), rod('handle', 0.04, 0.12, 0, 1.12, 0.12, 'z')];
      const spokes = [rod('handle', 0.016, 0.4, 0, 1.12, 0.17, 'x'), rod('handle', 0.016, 0.4, 0, 1.12, 0.17, 'y')];
      leaf(
        [
          box('leaf', 1.18, 2.04, 0.12, 0, 1.03, 0),
          box('leaf', 0.86, 1.7, 0.16, 0, 1.03, 0),
          ...bolts,
          ...wheel,
          ...spokes,
        ],
        -0.59,
        'swing',
      );
    },
    curtain() {
      group.add(rod('frame', 0.028, 1.9, 0, 2.3, 0.06, 'x'));
      for (const s of [-1, 1]) {
        const cloth = new PlaneGeometry(0.86, 2.24, 60, 1);
        const at = cloth.getAttribute('position');
        for (let i = 0; i < at.count; i++) at.setZ(i, Math.sin(at.getX(i) * 44) * 0.045);
        cloth.computeVertexNormals();
        const m = new Mesh(cloth, paint('leaf'));
        m.position.set(s * 0.42, 1.15, 0.06);
        const rings = Array.from({ length: 7 }, (_, i) =>
          ringOf('frame', 0.04, 0.008, s * (0.06 + i * 0.125), 2.3, 0.06),
        );
        for (const r of rings) r.rotation.y = Math.PI / 2;
        leaf([m, ...rings], s * 0.86, 'part', s);
      }
    },
    gate() {
      frame(1.2, 2.0);
      const bars = Array.from({ length: 7 }, (_, i) =>
        rod('leaf', 0.022, 1.85 + 0.12 * Math.sin((i / 6) * Math.PI), -0.51 + i * 0.17, 0.98, 0, 'y'),
      );
      leaf(
        [
          ...bars,
          ...[0.3, 1.6].map((y) => rod('leaf', 0.026, 1.14, 0, y, 0, 'x')),
          rod('handle', 0.03, 0.12, 0.5, 1.0, 0.05, 'z'),
        ],
        -0.6,
        'swing',
        1,
        box('leaf', 1.2, 2, 0.05, 0, 1, 0),
      );
    },
    lift() {
      frame(1.4, 2.16);
      group.add(box('window', 0.5, 0.1, 0.02, 0, 2.22, 0.16));
      for (const s of [-1, 1]) leaf([box('leaf', 0.695, 2.15, 0.04, s * 0.35, 1.075, -0.04)], s * 0.35, 'slide', s);
      group.add(box('handle', 0.09, 0.16, 0.03, 0.85, 1.1, 0.06));
    },
  };

  if (look?.model) {
    const own: Record<string, Mesh[]> = {};
    for (const p of look.model.parts) {
      const g = new BufferGeometry();
      const at = p.triangles.flatMap((i) => [
        p.points[i * 3]! / 1000,
        p.points[i * 3 + 1]! / 1000,
        p.points[i * 3 + 2]! / 1000,
      ]);
      g.setAttribute('position', new Float32BufferAttribute(at, 3));
      g.computeVertexNormals();
      const m = new Mesh(g, paint(p.name));
      if (p.on) (own[p.on] ??= [])[p.name === p.on ? 'unshift' : 'push'](m);
      else group.add(m);
    }
    for (const [name, parts] of Object.entries(own)) {
      const size = parts[0]!.geometry;
      size.computeBoundingBox();
      const right = name === 'leaf.r';
      leaf(parts, right ? size.boundingBox!.max.x : size.boundingBox!.min.x, 'swing', right ? -1 : 1);
    }
  } else {
    const known = look?.shape.find((s) => Object.hasOwn(sets, s));
    sets[known ?? 'plain']!();
  }
  const lit = new Color(BEYOND);
  return {
    group,
    open(how) {
      for (const l of leaves) l.go(how);
      for (const h of holes) h.color.set(0x050505).lerp(lit, how);
    },
  };
}
