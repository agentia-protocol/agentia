/** A room drawn from above, for the `sight`, `hearing` and `body` modules: what a visitor gets depends on where they face and on the body they came with. */
import { Host, type BodyFit, type Game, type Guest, type Stage } from 'visit/host';
import { serve } from 'visit/http';
import type { Being, Body, Perception, Thing } from 'visit/types';

const SAFE = { destructiveHint: false, openWorldHint: false }; const READ = { ...SAFE, readOnlyHint: true };
type Point = [x: number, z: number];
type Way = 'ahead' | 'left' | 'right' | 'behind';
const TURN: Record<Way, number> = { ahead: 0, right: 90, behind: 180, left: -90 };
const DOOR: Point = [0, 0];
/** Who is here: where, and how high their head is. Tove is in the next room, on the other side of a wall. */
const PEOPLE = [
  { id: 'ines', name: 'Ines', at: [0, 4] as Point, head: 1.1, about: 'The librarian. She is quiet, and hears everything.', activity: 'mending a book', kind: ['librarian', 'person'] },
  { id: 'pepper', name: 'Pepper', at: [-2, -1] as Point, head: 1.6, about: 'A parrot on a tall perch.', activity: 'listening', kind: ['parrot', 'animal'] },
  { id: 'tove', name: 'Tove', at: [9, 3] as Point, head: 1.7, about: 'Somebody in the next room.', activity: 'in the next room', kind: 'person' },
];
const SHELF = { id: 'shelf', name: 'the low bookcase', at: [0, 2] as Point, height: 0.9 }; const LAMP = { id: 'lamp', name: 'the reading lamp', at: [1, 0.5] as Point };
const WALL = 6;

/** What a body comes to here. */
export interface Rig { eye: number; view: number; oneEar: boolean; reach: number; fit?: BodyFit[] }
const PLAIN: Rig = { eye: 1.6, view: 180, oneEar: false, reach: 1.5 };
const near = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A line names 80 letters of parts at most, so a body with many of them gets several lines. */
function parts(all: string): string[] {
  const out: string[] = []; for (const name of all.split('+')) { const last = out.at(-1); if (last !== undefined && last.length + 1 + name.length <= 80) out[out.length - 1] = `${last}+${name}`; else out.push(name); }
  return out;
}

export function fit(body: Body | undefined): Rig {
  if (!body) return PLAIN;
  const anchors = body.anchors ?? {}; const lines: BodyFit[] = []; const say = (part: string, outcome: BodyFit['outcome'], description: string) => { for (const p of parts(part)) lines.push({ part: p, outcome, description }); };
  const height = (name: string): number => { const a = anchors[name]; return a ? a.position[1] + (a.parent && a.parent !== 'root' ? height(a.parent) : 0) : 0; };
  const named = (kind: string) => Object.keys(anchors).filter((k) => k.split('.')[0] === kind);
  const tall = near(body.heightMeters ?? 1.7, 0.2, 2.2);
  if (body.heightMeters !== undefined) say('heightMeters', tall === body.heightMeters ? 'works' : 'translated', `You are ${tall} m tall here.`);
  const eyes = named('eye'); const wanted = eyes.length ? eyes.reduce((sum, e) => sum + height(e), 0) / eyes.length : tall * 0.94; const eye = near(wanted, 0.1, tall);
  const view = near(Math.max(0, ...(body.senses ?? []).filter((s) => s.kind === 'sight').map((s) => s.fieldOfView?.horizontalDegrees ?? 0)) || PLAIN.view, 10, 360);
  if (eyes.length) say(eyes.join('+'), eye === wanted ? 'works' : 'translated', `You see from ${eye.toFixed(2)} m up, and ${view} degrees around.`);
  const ears = named('ear'); if (ears.length) say(ears.join('+'), 'works', ears.length === 1 ? "With one ear, you can't tell where a sound comes from." : 'You can tell where a sound comes from.');
  const hands = (body.effectors ?? []).filter((e) => e.kind === 'hand'); const asked = Math.max(-1, ...hands.map((h) => h.reachMeters ?? -1)); const reach = asked < 0 ? PLAIN.reach : near(asked, 0.2, 2);
  const handAt = new Set([...named('hand'), ...hands.flatMap((h) => h.anchor ?? [])]); if (hands.length || handAt.size) say([...handAt].join('+') || 'hand', reach === asked ? 'works' : 'translated', `What is within ${reach} m is close.`);
  const told = new Set(lines.flatMap((l) => l.part.split('+')));
  for (const other of [...Object.keys(anchors), ...(body.effectors ?? []).filter((e) => e.kind !== 'hand' && !(e.anchor && e.anchor in anchors)).map((e) => e.kind)]) if (!told.has(other)) { told.add(other); say(other, 'inert', 'It changes nothing here.'); }
  return { eye, view, oneEar: ears.length === 1, reach, fit: lines };
}

export function readingRoom(): Game {
  interface Here { facing: number; rig: Rig }
  const guests = new Map<string, Here>(); const of = (g: Guest) => guests.get(g.id) ?? { facing: 0, rig: PLAIN };
  const eyes = (g: Guest) => !!g.modules?.sight;
  /** Worked out here, and never by the visitor. `head` is given for somebody, who can be heard and can be hidden. */
  const sense = (g: Guest, at: Point, head?: number): Perception => {
    const { facing, rig } = of(g); const metres = Math.hypot(at[0] - DOOR[0], at[1] - DOOR[1]);
    const bearing = ((Math.atan2(at[0], at[1]) * 180 / Math.PI - facing + 540) % 360) - 180; const wall = at[0] > WALL;
    // the line from the eyes to the head, where it crosses the bookcase
    const hidden = head !== undefined && at[0] === SHELF.at[0] && at[1] > SHELF.at[1] && rig.eye + (head - rig.eye) * (SHELF.at[1] / at[1]) < SHELF.height;
    const visibility = wall || hidden ? 'blocked' : Math.abs(bearing) <= rig.view / 2 ? 'in_view' : 'behind_you';
    const direction = Math.abs(bearing) <= 45 ? 'ahead' : Math.abs(bearing) >= 135 ? 'behind' : bearing > 0 ? 'right' : 'left';
    return {
      distance: wall || metres > 6 ? 'far' : metres <= rig.reach ? 'close' : 'near', visibility, ...(head === undefined ? {} : { audibility: wall ? 'inaudible' as const : 'clear' as const }),
      // one ear hears that somebody is there, and not where, and only eyes can make up for it
      ...(rig.oneEar && !(eyes(g) && (head === undefined || visibility === 'in_view')) ? {} : { direction }),
    };
  };
  return {
    world: {
      protocol: 'visit/1', id: 'reading-room', name: 'The Reading Room', description: 'A quiet library, with a librarian behind a low bookcase and a parrot by the door.', owner: 'The visit examples', open: true, access: 'anyone', idleTimeoutSeconds: 600,
      kinds: ['library', 'room'], languages: ['en'], goodFor: ['talking'],
      modules: { core: { version: '1.0' }, sight: { version: '0.1' }, hearing: { version: '0.1' }, body: { version: '0.1' }, speech: { version: '0.1', answers: 'The parrot repeats you.', maxLines: 20 }, intents: { version: '0.2', kinds: ['look'] } },
      ruleCard: { appearanceChanges: 'never', conflict: 'none', atStake: 'nothing', retention: 'nothing', contentRating: 'general', audience: { access: 'none', recorded: false }, allowedMinds: ['ai', 'person', 'script', 'mixed'], externalEffects: 'none' },
    },
    verbs: ['look', 'say'],
    enter: (g) => { const rig = fit(g.body); guests.set(g.id, { facing: 0, rig }); return { appearance: `${g.name}, as a plain figure seen from above.`, ...(rig.fit ? { bodyFit: rig.fit } : {}) }; },
    scene(g) {
      const beings: Being[] = PEOPLE.map((p) => ({ id: p.id, name: p.name, role: 'resident', kind: p.kind, description: p.about, activity: p.activity, perception: sense(g, p.at, p.head) }));
      const things: Thing[] = [SHELF, LAMP].map((t) => ({ id: t.id, name: t.name, description: t === SHELF ? 'It is 90 cm high.' : 'It is on.', perception: sense(g, t.at) }));
      const [there, how, none] = eyes(g) ? [beings.filter((b) => b.perception!.visibility === 'in_view'), 'see', "You can't see anybody from here."] : g.modules?.hearing ? [beings.filter((b) => b.perception!.audibility !== 'inaudible'), 'hear', "You can't hear anybody from here."] : [[], '', '']; const names = there.map((b) => b.name);
      return {
        summary: `You're by the door of a library. ${names.length ? `You can ${how} ${names.join(' and ')}.` : none}`.trim(), self: { location: 'by the door', activity: 'standing', verbs: [{ verb: 'look', hints: READ }] }, beings, things,
        offers: (['left', 'right', 'behind'] as const).map((direction) => ({ text: direction === 'behind' ? 'Turn round' : `Turn ${direction}`, action: { verb: 'look', arguments: { direction } }, hints: READ })),
      };
    },
    act(g, a, stage: Stage) {
      const me = of(g);
      if (a.verb === 'look') { const way = a.arguments?.direction; if (typeof way === 'string' && way in TURN) me.facing = (me.facing + TURN[way as Way]) % 360; return { status: 'done', message: 'You look around.' }; }
      const text = a.arguments?.text; if (typeof text !== 'string' || !text.trim() || text.length > 400) return { status: 'refused', code: 'content_rejected', message: 'Say it in 1 to 400 characters.' };
      const parrot = PEOPLE[1]!; stage.tell({ to: [g.id], type: 'speech', source: { role: 'resident', id: parrot.id, name: parrot.name }, text: 'Hello! Hello!', perception: sense(g, parrot.at, parrot.head) });
      return { status: 'done', message: 'You say it quietly.', remainingAllowance: 20 };
    },
    leave: (g) => { guests.delete(g.id); return { text: 'You stood in the library for a while.' }; },
    save: () => [...guests],
    restore(state) { for (const [id, h] of state as [string, Here][]) guests.set(id, h); },
  };
}

if (import.meta.main) console.log(serve(new Host([readingRoom()]), { port: 4100 }).url);
