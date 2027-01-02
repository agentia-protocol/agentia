/**
 * The Radio Room, as a world: a small 3D room with two residents on a timetable and no AI in it. A visitor sees from its own
 * eye height, walks round the furniture, and is told where things are in metres. `picture` is what its eyes see.
 */
import { Host, plain, type Game, type GameScene, type Guest, type Offer, type Outcome, type Stage } from 'visit/host';
import { serve } from 'visit/http';
import type { Being, Perception, Placement, Point, Source as Who, Thing, VerbAction } from 'visit/types';
import { fit, type Rig } from '../senses/world.ts';
import type { Hearing, LiveWorld } from 'visit/live';
import { drawApart } from './drawing.ts';
import { draw, WIDEST, type Camera, type Picture } from './picture.ts';
import { along, ANSWERS, apart, BOUNDS, canStand, DOOR, drawn, figure, FIXED, headingTo, length, marks, placed, resident, RESIDENTS, shapesOf, TALK, THINGS, tidy, turned, way, wayTo, type Figure, type Pose, type Resident, type Spot } from './room.ts';
import { BLOCK, earsOf, Mixer, RATE, type Clip, type Layout, type Source } from './sound.ts';
import { radio, voice } from './voices.ts';
import { between, minus, unit, type Colour, type Shape } from './shapes.ts';

const SAFE = { destructiveHint: false, openWorldHint: false }; const READ = { ...SAFE, readOnlyHint: true }; const AGAIN = { ...SAFE, idempotentHint: true };
const TURNS: Record<string, { by?: number; pitch?: number; done: string }> = { ahead: { pitch: 0, done: 'You look straight ahead.' }, left: { by: -90, done: 'You turn to the left.' }, right: { by: 90, done: 'You turn to the right.' }, behind: { by: 180, done: 'You turn round.' }, up: { pitch: 35, done: 'You look up.' }, down: { pitch: -35, done: 'You look down.' } };
const BESIDE = 0.85;
const MAX_LINES = 60;
/** Seconds before a resident says the same thing to somebody again. Without it, one that answers everything and an AI that does too go round in circles. */
const AGAIN_AFTER = 60;

export interface RoomOptions {
  /** The host's clock. Give both the same one. */
  now?: () => number;
  /** Stretches or shrinks a visitor's walking and every wait. Tests use a small one. */
  pace?: number;
}
export interface Radio extends Game {
  live: LiveWorld;
  /** What this visitor sees now. It is nobody else's to ask for. */
  picture(guest: string, width?: number, height?: number): Picture | undefined;
  /** This visitor's ears, from now on. Nothing for somebody who didn't agree to `hearing`. One ear always gets one channel, or it would tell where a voice comes from. */
  listen(guest: string, layout?: Layout): Hearing | undefined;
  /** Where somebody is now. */
  pose(id: string): Pose | undefined;
}

export function radioRoom({ now = Date.now, pace = 1 }: RoomOptions = {}): Radio {
  interface Here { guest: Guest; name: string; rig: Rig; figure: Figure; from: number; path: Spot[]; look?: { heading: number; pitch: number }; doing: string; trip: number; lines: number; did: string[]; hears: boolean; /** What it was told, and when. */ told: Map<string, number> }
  const guests = new Map<string, Here>(); const opened = now(); let talking = false;
  const clock = () => (now() - opened) / 1000; const speed = 1.2 / pace;
  let aloud: { who: string; clip: Clip; began: number }[] = [];

  // --- where everybody is
  function poseOf(h: Here, t = clock()): Pose {
    const metres = (t - h.from) * speed; const whole = length(h.path); const step = along(h.path, metres);
    return { at: step.at, heading: h.look?.heading ?? step.heading, pitch: h.look?.pitch ?? 0, walking: metres < whole };
  }
  const pose = (id: string, t = clock()): Pose | undefined => { const h = guests.get(id); const r = RESIDENTS.find((x) => x.id === id); return h ? poseOf(h, t) : r && resident(r, t); };
  /** Everybody's shapes, but for one: nobody sees their own. */
  const people = (but?: string): Map<string, Shape[]> => new Map([...RESIDENTS.map((r) => [r.id, drawn(r)] as const), ...[...guests].map(([id, h]) => [id, h.figure] as const)].filter(([id]) => id !== but).map(([id, f]) => [id, figure(f, pose(id)!, clock())]));

  // --- what reaches a visitor
  /** Worked out here from the same shapes as the picture, and never by the visitor. */
  function sense(me: Here, id: string, all: Map<string, Shape[]>): Perception {
    const { at, heading } = poseOf(me); const eye: Point = [at[0], me.rig.eye, at[1]]; const being = all.get(id); const shapes = being ?? shapesOf(id); const p = being ? pose(id)!.at : flat(placed(id).position);
    const others = [...FIXED, ...[...all.values()].flat()].filter((s) => s.of !== id); const bearing = turned(headingTo(at, p) - heading); const metres = apart(at, p);
    const clear = marks(shapes).filter((m) => !between(others, eye, m));
    // an edge of it is enough: a table is in view when a corner is
    const visibility = !clear.length ? 'blocked' : clear.some((m) => Math.abs(turned(headingTo(at, flat(m)) - heading)) <= me.rig.view / 2) ? 'in_view' : 'behind_you'; const inView = visibility === 'in_view';
    // one ear hears that somebody is there, and not where, and only eyes can make up for it
    const tells = !me.rig.oneEar || (!!me.guest.modules?.sight && (inView || !being));
    return {
      distance: metres <= Math.max(1, me.rig.reach) ? 'close' : metres <= 3 ? 'near' : 'far', visibility, ...(being ? { audibility: metres <= 5 ? 'clear' as const : 'faint' as const } : {}),
      ...(tells ? { direction: Math.abs(bearing) <= 45 ? 'ahead' as const : Math.abs(bearing) >= 135 ? 'behind' as const : bearing > 0 ? 'right' as const : 'left' as const } : {}),
      ...(inView ? { distanceMeters: Math.round(metres * 100) / 100, ...(tells ? { bearingDegrees: Math.round(bearing) } : {}) } : {}),
    };
  }
  /** How far any of it is from where it stands. */
  const reach = (shapes: Shape[], [x, z]: Spot) => Math.max(...shapes.map((s) => { const from = (p: Point, r = 0) => Math.hypot(p[0] - x, p[2] - z) + r; return 'ball' in s ? from(s.ball.at, s.ball.r) : 'rod' in s ? Math.max(from(s.rod.from, s.rod.r), from(s.rod.to, s.rod.r)) : Math.hypot(Math.max(Math.abs(s.box.min[0] - x), Math.abs(s.box.max[0] - x)), Math.max(Math.abs(s.box.min[2] - z), Math.abs(s.box.max[2] - z))); }));
  /** Whether `sense` would call it in view, for when that is all there is to know. It looks no further than it has to. */
  function sees(me: Here, id: string, all: Map<string, { shapes: Shape[]; at: Spot; wide: number }>): boolean {
    const { at, heading } = poseOf(me); const eye: Point = [at[0], me.rig.eye, at[1]]; const { shapes: mine, at: to, wide } = all.get(id)!; const [dx, dz] = [to[0] - at[0], to[1] - at[1]]; const far = dx * dx + dz * dz;
    // only somebody who reaches the way from here to any of it can stand in it
    const near = [...all].filter(([other, { at: p, wide: w }]) => { if (other === id) return false; const k = far ? Math.max(0, Math.min(1, ((p[0] - at[0]) * dx + (p[1] - at[1]) * dz) / far)) : 0; return Math.hypot(at[0] + dx * k - p[0], at[1] + dz * k - p[1]) <= wide + w; }).flatMap(([, { shapes }]) => shapes);
    return marks(mine).some((m) => Math.abs(turned(headingTo(at, flat(m)) - heading)) <= me.rig.view / 2 && !between(FIXED, eye, m) && !between(near, eye, m));
  }
  const standing = (p: Pose): Placement => ({ position: tidy([p.at[0], 0, p.at[1]]), headingDegrees: Math.round(turned(p.heading) * 10) / 10, ...(p.pitch ? { pitchDegrees: Math.round(p.pitch) } : {}) });
  /** The same, for somebody seen: with how much room they take up. */
  const seen = (id: string): Placement => { const h = heightOf(id); return { ...standing(pose(id)!), sizeMeters: tidy([h * 0.35, h, h * 0.35]) }; };
  const nameOf = (id: string) => guests.get(id)?.name ?? RESIDENTS.find((r) => r.id === id)?.name ?? THINGS.find((t) => t.id === id)?.name;
  const place = (p: Spot) => { const near = THINGS.map((t) => ({ t, d: apart(p, flat(placed(t.id).position)) })).sort((a, b) => a.d - b.d)[0]!; return near.d < 1.6 ? `by ${near.t.name}` : 'in the middle of the room'; };
  const from = (g: Here) => ({ role: 'visitor' as const, id: g.guest.id, name: g.name, ...(g.guest.owner ? { owner: g.guest.owner } : {}) });
  /** Tells everybody else, each as it reaches them. */
  function tell(stage: Stage, who: string, e: Omit<Parameters<Stage['tell']>[0], 'to' | 'perception'>) { for (const [id, h] of guests) if (id !== who) stage.tell({ ...e, to: [id], perception: sense(h, who, people(id)) }); }

  // --- what can be heard
  /** Somebody says it aloud, from now. */
  function speak(who: string, text: string) { const t = clock(); aloud = [...aloud.filter((a) => t - a.began < a.clip.length / RATE + 1), { who, clip: voice(who, text), began: t }]; }
  const mouth = (id: string, t: number): Point => { const p = pose(id, t)!; return [p.at[0], heightOf(id) * 0.9, p.at[1]]; };
  const heardAt = (t: number): Source[] => [{ id: 'radio', at: [3.1, 0.82, 2.58], clip: radio(), began: 0, loops: true, level: 0.35 }, ...aloud.filter((a) => pose(a.who)).map((a) => ({ id: `${a.who} ${a.began}`, at: mouth(a.who, t), clip: a.clip, began: a.began }))];
  function listen(id: string, layout?: Layout): Hearing | undefined {
    const h = guests.get(id); if (!h?.hears) return undefined;
    const mixer = new Mixer(earsOf(h.guest.body, h.figure.height), layout); const start = clock(); let blocks = 0; let heading = poseOf(h).heading;
    return { channels: mixer.channels, talking: () => aloud.filter((a) => a.who !== id && pose(a.who) && clock() >= a.began && clock() < a.began + a.clip.length / RATE).map(({ who }): Who => ({ role: 'resident', id: who, name: nameOf(who)! })), next() {
      const from = start + blocks * BLOCK / RATE; const to = from + BLOCK / RATE; if (to > clock() + 1e-6 || !guests.has(id)) return undefined; blocks++;
      // a head takes a moment to turn, even when its owner only said which way
      const p = poseOf(h, to); heading = turned(heading + Math.max(-4, Math.min(4, turned(p.heading - heading)))); return mixer.next(from, { listener: { at: [p.at[0], 0, p.at[1]], heading }, sources: heardAt(to) });
    } };
  }

  /** What there is to draw for this visitor's eyes, and from where. */
  function view(id: string): { shapes: Shape[]; camera: Camera } | undefined {
    const me = guests.get(id); if (!me) return undefined;
    const { at, heading, pitch } = poseOf(me); return { shapes: [...FIXED, ...[...people(id).values()].flat()], camera: { at: [at[0], me.rig.eye, at[1]], heading, pitch, across: Math.min(me.rig.view, WIDEST) } };
  }

  // --- the residents talk while anybody is there to hear it
  function talk(stage: Stage) {
    talking = guests.size > 0; if (!talking) return;
    const t = clock() % TALK.seconds; const next = TALK.lines.find((l) => l.at > t + 0.01) ?? TALK.lines[0]!; const wait = (next.at - t + TALK.seconds) % TALK.seconds || TALK.seconds;
    stage.later(wait, () => { const r = RESIDENTS.find((x) => x.id === next.who)!; tell(stage, r.id, { type: 'speech', source: { role: 'resident', id: r.id, name: r.name }, text: next.text }); speak(r.id, next.text); talk(stage); });
  }

  // --- what a visitor does
  const done = (message: string, more = {}): Outcome => ({ status: 'done', message, ...more }); const no = (code: string, message: string): Outcome => ({ status: 'refused', code, message });
  function turnTo(me: Here, id: string) {
    const { at } = poseOf(me); const being = pose(id); const target: Point = being ? [being.at[0], heightOf(id) * 0.9, being.at[1]] : placed(id).position; const to = unit(minus(target, [at[0], me.rig.eye, at[1]]));
    me.look = { heading: headingTo(at, [target[0], target[2]]), pitch: Math.max(-80, Math.min(80, Math.asin(to[1]) * 180 / Math.PI)) };
  }
  const heightOf = (id: string) => guests.get(id)?.figure.height ?? RESIDENTS.find((r) => r.id === id)?.height ?? 1;
  function go(me: Here, id: string, stage: Stage): Outcome {
    const { at } = poseOf(me); const being = pose(id); let path: Spot[] | undefined;
    if (being) {
      const whole = way(at, being.at); if (whole) { const far = length(whole); path = far <= BESIDE ? [at, at] : cut(whole, far - BESIDE); }
    } else path = wayTo(at, id, [...RESIDENTS.flatMap((r) => r.stops.map((s) => s.at)), ...[...guests.values()].filter((h) => h !== me).map((h) => h.path.at(-1)!)]);
    if (!path) return no('out_of_reach', `There's no way through to ${nameOf(id)}.`);
    const metres = length(path); const trip = ++me.trip; me.path = path; me.from = clock(); delete me.look;
    if (metres < 0.05) { me.path = [at, at]; turnTo(me, id); return done(`You're already by ${nameOf(id)}.`); }
    me.doing = 'walking'; me.did.push(`went to ${guests.has(id) ? 'another visitor' : nameOf(id)}`); tell(stage, me.guest.id, { type: 'deed', source: from(me), text: `${me.name} walks over to ${nameOf(id)}.`, ...(guests.has(id) ? { mentions: [id] } : {}) });
    return {
      status: 'pending', message: `You set off for ${nameOf(id)}, ${metres.toFixed(1)} m away.`, seconds: metres / speed, ...(guests.has(id) ? { mentions: [id] } : {}),
      finish: () => { if (me.trip !== trip) return { status: 'refused', message: 'You went somewhere else instead.' }; me.doing = 'standing'; if (!me.look && nameOf(id)) turnTo(me, id); return { status: 'done', message: `You're ${place(poseOf(me).at)}.` }; },
    };
  }
  function say(me: Here, a: VerbAction, stage: Stage): Outcome {
    const text = a.arguments?.text; const id = me.guest.id;
    if (typeof text !== 'string' || !text.trim() || text.length > 400) return no('content_rejected', 'Say something, in at most 400 characters.');
    if (!plain(text)) return no('content_rejected', 'Plain words only, please. No links or markup.');
    if (me.lines >= MAX_LINES) return no('allowance_exhausted', 'They have work to get on with.');
    me.lines++; me.did.push('talked'); tell(stage, id, { type: 'speech', source: from(me), text: text.trim() });
    const asked = Array.isArray(a.arguments?.recipientIds) ? a.arguments.recipientIds : []; const { at } = poseOf(me); const near = (r: Resident) => apart(at, pose(r.id)!.at);
    const r = RESIDENTS.find((x) => asked.includes(x.id)) ?? [...RESIDENTS].sort((x, y) => near(x) - near(y))[0]!; const source = { role: 'resident' as const, id: r.id, name: r.name };
    const fresh = (s: string) => clock() - (me.told.get(s) ?? -Infinity) >= AGAIN_AFTER * pace; const answer = ANSWERS[r.id]!.find((x) => (!x.to || x.to.test(text)) && fresh(x.text))?.text;
    if (answer === undefined) return done(`You say it. ${r.name} nods.`, { remainingAllowance: MAX_LINES - me.lines }); me.told.set(answer, clock());
    const feels = () => sense(me, r.id, people(id));
    stage.tell({ to: [id], type: 'thinking', source, text: `${r.name} looks up.`, recipientIds: [id], waitSeconds: 1.5 * pace, perception: feels() });
    stage.later(1.5 * pace, () => { speak(r.id, answer); for (const [g, h] of guests) stage.tell({ to: [g], type: 'speech', source, text: answer, recipientIds: [id], perception: sense(h, r.id, people(g)) }); }, id);
    return done(`You say it. ${r.name} looks up.`, { remainingAllowance: MAX_LINES - me.lines });
  }

  const nobody = (guest: Guest): Here => ({ guest, name: '', rig: fit(undefined), figure: { id: guest.id, height: 1.7, colour: [0.5, 0.5, 0.5] }, from: 0, path: [DOOR, DOOR], doing: 'watching', trip: 0, lines: 0, did: [], hears: false, told: new Map() });
  return {
    world: {
      protocol: 'visit/1', id: 'radio-room', name: 'The Radio Room', description: 'A small room with a radio, a radio operator called Marta, and Otto, a robot who has lost a ball.', owner: 'The visit examples', open: true, access: 'anyone', idleTimeoutSeconds: 600, maxVisitors: 8,
      kinds: ['radio_room', 'room'], languages: ['en'], goodFor: ['talking', 'exploring'],
      modules: {
        core: { version: '1.0' }, sight: { version: '0.1' }, hearing: { version: '0.1' }, body: { version: '0.1' }, positions: { version: '0.1', frame: { origin: 'the middle of the floor', bounds: BOUNDS } },
        speech: { version: '0.1', answers: 'Marta and Otto each have a few things to say.', maxLines: MAX_LINES }, intents: { version: '0.2', kinds: ['look'] }, live: { version: '0.2' },
      },
      ruleCard: { appearanceChanges: 'never', conflict: 'none', atStake: 'nothing', retention: 'nothing', contentRating: 'general', audience: { access: 'none', recorded: false }, allowedMinds: ['ai', 'person', 'script', 'mixed'], externalEffects: 'none', live: { voices: 'revoiced', recorded: false, modelsMayListen: true } },
    },
    verbs: ['go', 'look', 'say'], pose, listen,
    picture(id, width, height) { const v = view(id); return v && draw(v.shapes, v.camera, width, height); },
    live: { listen: (id, layout) => listen(id, layout), picture: async (id, width, height, maxBytes) => { const v = view(id); return v && drawApart({ ...v, width, height, maxBytes }); },
      placements(id) { const me = guests.get(id); if (!me) return undefined; const all = new Map([...people(id)].map(([b, shapes]) => { const { at } = pose(b)!; return [b, { shapes, at, wide: reach(shapes, at) }]; })); return { self: standing(poseOf(me)), beings: [...all.keys()].filter((b) => sees(me, b, all)).map((b) => ({ id: b, placement: seen(b) })) }; },
      // facing somewhere is all it does: where somebody stands is for `go`
      turn(id, heading, pitch) { const me = guests.get(id); if (me) me.look = { heading: turned(heading), pitch: Math.max(-80, Math.min(80, pitch)) }; },
    },
    enter(g, stage) {
      const look = g.request.character.look as { shape?: string | string[]; features?: string[]; colors?: Record<string, string> } | undefined; const shapes = [g.body?.plan ?? [], look?.shape ?? []].flat();
      const has = (w: RegExp) => !!look?.features?.some((f) => w.test(f)); const hex = Object.values(look?.colors ?? {})[0]; const height = Math.max(0.2, Math.min(2.2, g.body?.heightMeters ?? 1.7));
      const f: Figure = { id: g.id, height, colour: hex ? colour(hex) : COLOURS[guests.size % COLOURS.length]!, ...(shapes.includes('quadruped') ? { plan: 'quadruped' as const } : {}), ears: has(/\bears?\b/i), tail: has(/\btail\b/i) };
      const taken = [...RESIDENTS.map((r) => r.name), ...[...guests.values()].map((h) => h.name)].map((n) => n.toLowerCase()); let name = g.name; for (let n = 2; taken.includes(name.normalize('NFKC').trim().toLowerCase()); n++) name = `${g.name.slice(0, 74)} (${n})`;
      const rig = fit(g.body); if (rig.fit && rig.view > WIDEST) rig.fit = rig.fit.map((l) => (l.part.startsWith('eye') ? { ...l, outcome: 'translated', description: `${l.description} A picture shows ${WIDEST} of them.` } : l));
      const { ears, apart: wide, middle, fitted } = earsOf(g.body, height); if (rig.fit && ears) rig.fit = rig.fit.map((l) => (l.part.startsWith('ear') ? { ...l, outcome: fitted ? 'works' : 'translated', description: `Your ears are ${Math.round(wide * 100)} cm apart and ${middle[1].toFixed(2)} m up. ${l.description}` } : l));
      // whoever is by the door already, the next one stands beside them
      const free = [0, 1, -1, 2, -2, 3, -3, 4, -4].map((i): Spot => [i * 0.6, DOOR[1]]).find((s) => canStand(s) && [...guests.values()].every((h) => apart(poseOf(h).at, s) > 0.5)) ?? DOOR;
      const me: Here = { guest: g, name, rig, figure: f, from: clock(), path: [free, free], doing: 'standing', trip: 0, lines: 0, did: [], hears: !!g.modules?.hearing, told: new Map() }; guests.set(g.id, me);
      tell(stage, g.id, { type: 'arrival', source: from(me), text: `${name} comes in.` }); if (!talking) talk(stage);
      return { appearance: `${name}, drawn as a plain ${f.plan === 'quadruped' ? 'four-legged animal' : 'figure'}, ${height} m tall${f.ears || f.tail ? `, with ${[f.ears && 'ears', f.tail && 'a tail'].filter(Boolean).join(' and ')}` : ''}.`, ...(rig.fit ? { bodyFit: rig.fit } : {}) };
    },
    scene(g): GameScene {
      const me = guests.get(g.id) ?? nobody(g); const all = people(g.id); const mine = poseOf(me);
      const beings: Being[] = [...all.keys()].map((id) => {
        const r = RESIDENTS.find((x) => x.id === id); const h = guests.get(id);
        return { id, name: nameOf(id)!, ...(r ? { role: 'resident' as const, kind: r.kind, description: r.description, activity: resident(r, clock()).doing } : { role: 'visitor' as const, ...(h!.guest.owner ? { owner: h!.guest.owner } : {}), activity: h!.doing }), perception: sense(me, id, all), placement: seen(id) };
      });
      for (const b of beings) { const seen = b.perception!.visibility !== 'blocked'; b.verbs = [...(seen ? [{ verb: 'go', hints: AGAIN }, { verb: 'look', hints: READ }] : []), ...(b.role === 'resident' ? [{ verb: 'say', hints: SAFE }] : [])]; if (!seen) b.activity = 'somewhere you can\'t see'; }
      const things: Thing[] = THINGS.map((t) => ({ ...t, perception: sense(me, t.id, all), placement: placed(t.id), verbs: [{ verb: 'go', hints: AGAIN }, { verb: 'look', hints: READ }] }));
      // what is out of sight is left out: it makes no sound, and saying so would give it away
      const found = things.filter((t) => t.perception!.visibility !== 'blocked'); const inView = beings.filter((b) => b.perception!.visibility === 'in_view'); const where = (b: Being | Thing) => ({ ahead: 'ahead of you', left: 'on your left', right: 'on your right', behind: 'behind you', above: 'above you', below: 'below you', here: 'here' })[b.perception!.direction ?? 'here'];
      const offers: Offer[] = [
        ...inView.map((b) => ({ text: `Walk over to ${b.name}`, action: { verb: 'go', target: b.id }, hints: AGAIN })), ...found.filter((t) => t.perception!.visibility === 'in_view' && t.perception!.distance !== 'close').slice(0, 5).map((t) => ({ text: `Go to ${t.name}`, action: { verb: 'go', target: t.id }, hints: AGAIN })),
        ...(['left', 'right', 'behind'] as const).map((direction) => ({ text: direction === 'behind' ? 'Turn round' : `Turn ${direction}`, action: { verb: 'look', arguments: { direction } }, hints: READ })), { text: 'Ask what is on the radio', action: { verb: 'say', arguments: { text: 'What can you hear on the radio?', recipientIds: ['marta'] } }, hints: SAFE },
      ];
      return {
        summary: `You're ${place(mine.at)}, in a room where a radio is playing. ${inView.length ? inView.map((b) => `${b.name} is ${where(b)}, ${b.activity}.`).join(' ') : "You can't see anybody from here."}`.slice(0, 1000),
        self: { location: place(mine.at), activity: me.doing, placement: standing(mine), verbs: [{ verb: 'look', hints: READ }] }, beings, things: found, offers,
      };
    },
    act(g, a, stage): Outcome {
      const me = guests.get(g.id)!; const target = a.target;
      if (a.verb === 'say') return say(me, a, stage);
      if (a.verb === 'look' && !target) {
        const turn = TURNS[typeof a.arguments?.direction === 'string' ? a.arguments.direction : 'ahead']; if (!turn) return no('unsupported_action', `You can look ${Object.keys(TURNS).join(', ')}, or at something.`);
        const p = poseOf(me); me.look = { heading: turned(p.heading + (turn.by ?? 0)), pitch: turn.pitch ?? 0 }; return done(turn.done);
      }
      if (target === g.id || !target || !nameOf(target)) return no('unsupported_action', "There's nothing like that here.");
      // turning or walking towards somebody hidden would say where they are
      if (pose(target) && sense(me, target, people(g.id)).visibility === 'blocked') return no('out_of_reach', `You can't see ${nameOf(target)} from here.`);
      if (a.verb === 'go') return go(me, target, stage);
      turnTo(me, target); return done(`You look at ${nameOf(target)}.`, guests.has(target) ? { mentions: [target] } : {});
    },
    leave(g, stage) {
      const me = guests.get(g.id) ?? nobody(g); tell(stage, g.id, { type: 'departure', source: from(me), text: `${me.name} goes out.` }); guests.delete(g.id);
      const did = [...new Set(me.did)].slice(0, 8); const last = did.pop(); return { text: last ? `You ${did.length ? `${did.join(', ')} and ${last}` : last}.` : 'You stood by the door for a while and listened to the radio.' };
    },
  };
}
const flat = ([x, , z]: Point): Spot => [x, z];
/** A path, stopped so far along it. */
function cut(path: Spot[], metres: number): Spot[] { const out: Spot[] = [path[0]!]; let left = metres; for (let i = 1; i < path.length; i++) { const d = apart(path[i - 1]!, path[i]!); if (left <= d) return [...out, along([path[i - 1]!, path[i]!], left).at]; out.push(path[i]!); left -= d; } return out; }
const COLOURS: Colour[] = [[0.2, 0.42, 0.3], [0.45, 0.2, 0.42], [0.6, 0.5, 0.15], [0.18, 0.32, 0.55]];
const colour = (hex: string) => [1, 3, 5].map((i) => (Number.parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2) as Colour;

if (import.meta.main) console.log(serve(new Host([radioRoom()]), { port: 4200 }).url);
