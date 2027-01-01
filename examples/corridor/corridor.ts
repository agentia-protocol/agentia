/**
 * A corridor: a long hall with a door for every world on a list, in words. It is an ordinary world, open to everyone, with no AI in it. It shows doors.
 * It guards none of them, decides nothing for the worlds behind them, and isn't told who goes through. What it says of a world is what that world says
 * of itself, and it never makes up a door, a light or a visitor to seem busier.
 */
import { randomBytes } from 'node:crypto';
import { plain, type Attempt, type Game, type GameScene, type Guest, type Offer, type Outcome, type Stage } from 'visit/host';
import type { Being, Thing, Verb, VerbAction } from 'visit/types';
import type { Door, Doors } from './doors.ts';
import { find } from './find.ts';
import { wardrobe } from '../avatars/wardrobe.ts';

interface Wing { id: string; name: string; /** What it is like there. */ feel: string; /** The kinds of world whose doors hang here. */ kinds: string[] }
/** A world hangs by the first of its `kinds` that is known here. */
export const WINGS: Wing[] = [
  { id: 'new', name: 'the new wing', feel: 'It smells of fresh paint. Doors hang here for their first week.', kinds: [] },
  { id: 'water', name: 'the waterside wing', feel: 'The boards are damp, and it smells of rope.', kinds: ['ferry_landing', 'lighthouse', 'harbour', 'harbor', 'boat', 'ship', 'beach', 'reef', 'island', 'river', 'lake'] },
  { id: 'hearth', name: 'the tavern wing', feel: 'The lamps are low, and the floor is worn in the middle.', kinds: ['tavern', 'inn', 'cafe', 'bar', 'pub', 'restaurant', 'kitchen', 'shop', 'market'] },
  { id: 'quiet', name: 'the reading wing', feel: 'The carpet is thick here, and steps make no sound.', kinds: ['library', 'museum', 'gallery', 'school', 'study', 'garden', 'temple', 'park'] },
  { id: 'games', name: 'the games wing', feel: 'The floor is laid in squares, black and white.', kinds: ['game', 'text_adventure', 'arena', 'dungeon', 'puzzle', 'arcade', 'stadium'] },
  { id: 'works', name: 'the workshop wing', feel: 'It hums a little, and the lamps are bright.', kinds: ['workshop', 'studio', 'lab', 'laboratory', 'radio_room', 'office', 'factory', 'ship_yard'] },
  { id: 'homes', name: 'the house wing', feel: 'There are mats on the floor, and hooks for coats.', kinds: ['home', 'apartment', 'house', 'bedroom', 'street', 'village'] },
  { id: 'long', name: 'the long wing', feel: 'The lamps are further apart, and the carpet changes colour more than once.', kinds: [] },
];
const WIDE = 6; const DAY = 86_400_000; const WEEK = 7 * DAY;
/** In one copy of a stretch. The next to come are in another, and can't see these. */
const CROWD = 12;
/** The most letters there may be in what comes of an action (`message`). */
const SAID = 600;
const LINES = 20; const CHALK = { letters: 80, /** Beside one door. The oldest goes. */ marks: 5, /** By one visitor. */ each: 3 };
const REPORTS = 5; const REMEMBERED = 3;
const SAFE = { destructiveHint: false, openWorldHint: false }; const READ = { ...SAFE, readOnlyHint: true }; const AGAIN = { ...SAFE, idempotentHint: true };
const HELP = 'You could say what kind of place you want ("find somewhere quiet to talk"), name a door ("find The Ferry Landing"), walk on, walk back, or go to a wing.';

/** What the corridor says of a door, whatever the world has drawn on it. */
export const stateOf = (d: Door): 'dark' | 'closed' | 'open' | 'locked' => (d.dark ? 'dark' : !d.world.open ? 'closed' : d.world.access === 'anyone' ? 'open' : 'locked');
interface Mark { door: string; text: string; by: string; at: number }
interface Spot { /** Left out: the crossing. `asked`: the doors they asked for. */ wing?: string; at: number }
interface Here extends Spot { copy: number; back?: Spot; asked?: string[]; name: string; owner?: string; doing: string; lines: number; muted: string[]; wings: string[]; read: string[]; asks: number; chalked: number; /** What they look like, in words. */ look?: string; /** Where their eyes are, in metres. */ eyes?: number; /** What they said last, for a report. */ said: string[]; /** Whom and what they have reported. */ reported: string[]; /** Somebody reported them, so everybody sees a plain figure. */ plain?: boolean }
interface Kept { guests: [string, Here][]; marks: Mark[]; since: [string, number][] }
/** For a person to look at. `lines`: the last few things that somebody said here. */
export type Report = { words?: string } & ({ kind: 'door'; url: string; name: string } | { kind: 'visitor'; id: string; name: string; look?: string; lines: string[] });
export interface CorridorOptions {
  now?: () => number;
  /** Visitors may leave a few words beside a door for a week. Every AI that reads the door reads them, so somebody has to look at them. */
  chalk?: boolean;
  /** Somebody reported a door or a visitor. Only give this if a person looks at what comes in. Without it there is nothing to report with. */
  report?: (r: Report) => void;
  /** Settles the order of the doors, with the day. Left out: another each time it starts. */
  salt?: string;
  world?: Partial<Game['world']>;
}

export function corridor(doors: Doors, { now = Date.now, chalk = false, report, salt = randomBytes(16).toString('hex'), world: changes = {} }: CorridorOptions = {}): Game {
  const world: Game['world'] = {
    protocol: 'visit/1', id: 'corridor', name: 'The Corridor', description: 'A long hall between worlds, with a door for each. It is nobody’s destination, and every door leads somewhere.', owner: 'The visit examples', open: true, access: 'anyone',
    kinds: ['corridor', 'hall'], languages: ['en'], goodFor: ['exploring', 'talking'], idleTimeoutSeconds: 900, maxVisitors: 200,
    modules: { core: { version: '1.0' }, speech: { version: '0.1', answers: 'Only other visitors, if any are near. Nobody lives here.', maxLines: LINES }, intents: { version: '0.2', kinds: ['look', 'try'] }, places: { version: '0.1' } },
    ruleCard: { appearanceChanges: 'never', conflict: 'none', atStake: 'nothing', retention: chalk ? 'creations' : report ? 'record' : 'nothing', contentRating: 'general', audience: { access: 'none', recorded: false }, allowedMinds: ['ai', 'person', 'script', 'mixed'], externalEffects: 'none' },
    rules: [
      `Doors hang about ${WIDE} to a stretch, in wings. They keep their places for the day, and change them overnight, by chance.`, 'To find a door, try asking for it: "find somewhere quiet to talk", or its name.',
      'You can come as something from the wardrobe, or bring a file of your own to look like. To change, leave and come in again.', 'What a door says is what the world behind it says of itself. The corridor has nothing to do with what goes on in there.', ...(chalk ? [`You can chalk up to ${CHALK.letters} letters beside a door, such as: "chalk on The Ferry Landing: the cat bites". It is gone in a week.`] : []),
      ...(report ? [`Mute hides somebody from you. Report tells the person who looks after the hall. Whoever is reported is a plain figure to everybody until they leave, and their name, their own words for how they look and the last ${REMEMBERED} things they said are kept for up to 30 days.`] : []),
    ],
    entrance: { kind: 'walk_in', text: 'You are in the hall, where it divides.' }, tempo: { mode: 'real_time', responseSeconds: { typical: 0.1, max: 5 } }, ...changes,
  };
  const guests = new Map<string, Here>(); let marks: Mark[] = [];
  const nobody: Here = { at: 0, copy: 0, name: '', doing: 'watching', lines: 0, muted: [], wings: [], read: [], asks: 0, chalked: 0, said: [], reported: [] };
  const of = (g: Guest) => guests.get(g.id) ?? nobody;

  // --- where the doors are
  let day = -1; let hung = new Map<string, string[]>();
  const chance = (d: Door) => new Bun.CryptoHasher('sha256').update(`${salt} ${day} ${d.url}`).digest('hex');
  const wingFor = (d: Door) => (!d.settled && now() - d.since < WEEK ? 'new' : [d.world.kinds ?? []].flat().map((k) => WINGS.find((w) => w.kinds.includes(k))?.id).find(Boolean) ?? 'long');
  /** Every door that is up, by wing, in the order of the day. One that goes up in the daytime goes at the end, so that nothing else moves. */
  function layout(): Map<string, Door[]> {
    const today = Math.floor(now() / DAY); if (today !== day) { day = today; hung = new Map(); }
    const up = new Map(doors.up().map((d) => [d.url, d])); const placed = new Set([...hung.values()].flat());
    for (const d of [...up.values()].filter((x) => !placed.has(x.url)).map((d) => ({ d, by: chance(d) })).sort((a, b) => (a.by < b.by ? -1 : 1)).map((x) => x.d)) { const w = wingFor(d); hung.set(w, [...(hung.get(w) ?? []), d.url]); }
    return new Map(WINGS.flatMap((w) => { const here = (hung.get(w.id) ?? []).flatMap((u) => up.get(u) ?? []); return here.length ? [[w.id, here] as const] : []; }));
  }
  /** What is where somebody stands. `last`: the wing runs out here. A wing whose doors are all gone is all Whitespace. */
  function place(me: Here): { wing?: Wing; at: number; of: number; doors: Door[]; last: boolean } {
    const all = layout();
    if (me.wing === 'asked') { const up = new Map([...all.values()].flat().map((d) => [d.url, d])); return { at: 0, of: 1, doors: (me.asked ?? []).flatMap((u) => up.get(u) ?? []), last: false }; }
    const wing = WINGS.find((w) => w.id === me.wing); if (!wing) return { at: 0, of: 1, doors: [], last: false };
    const here = all.get(wing.id) ?? []; const stretches = Math.ceil(here.length / WIDE); const at = Math.min(me.at, stretches);
    return { wing, at, of: stretches, doors: here.slice(at * WIDE, (at + 1) * WIDE), last: at === stretches };
  }
  const spot = (id: string, me: Here) => (me.wing === 'asked' ? `asked ${id}` : `${me.wing ?? 'crossing'} ${me.wing ? place(me).at : 0}`);
  const near = (id: string, me: Here) => { const at = spot(id, me); return [...guests].filter(([i, h]) => i !== id && h.copy === me.copy && spot(i, h) === at); };

  // --- what is told
  const done = (message: string, more = {}): Outcome => ({ status: 'done', message, ...more });
  const no = (code: string, message: string): Outcome => ({ status: 'refused', code, message });
  const from = (id: string, h: Here) => ({ role: 'visitor' as const, id, name: h.name, ...(h.owner ? { owner: h.owner } : {}) });
  /** To whoever is near and hasn't muted them. */
  const tell = (stage: Stage, id: string, me: Here, type: string, text: string) => { const to = near(id, me).filter(([, h]) => !h.muted.includes(id)).map(([i]) => i); if (to.length) stage.tell({ to, type, source: from(id, me), text }); return to.length; };
  function move(stage: Stage, id: string, me: Here, to: Spot, more: Partial<Here> = {}) {
    if (me.name) tell(stage, id, me, 'deed', `${me.name} walks on.`);
    Object.assign(me, { wing: undefined, back: undefined, asked: undefined, copy: 0, doing: 'standing', ...to, ...more });
    while (near(id, me).length >= CROWD) me.copy++;
    if (me.wing && me.wing !== 'asked' && !me.wings.includes(me.wing)) me.wings.push(me.wing);
    tell(stage, id, me, 'deed', `${me.name} comes along the hall.`);
  }
  const unseen = (me: Here, id: string, h: Here) => me.muted.includes(id) || !!h.plain;
  const reporting = (me: Here, about: string): Verb[] => (report && !me.reported.includes(about) && me.reported.length < REPORTS ? [{ verb: 'report', description: 'Tell the person who looks after the hall what is wrong with it', argumentsSchema: { type: 'object', properties: { text: { type: 'string', maxLength: 200 } } }, hints: SAFE }] : []);
  /** The seat is at 46 cm. */
  const under = (h: Here) => (h.eyes ?? 9) < 0.42;
  /** A world's own words, which are quoted here and can't end the quote themselves. */
  const clean = (s = '') => (plain(s) ? s.trim().replace(/[“”"]/g, '’') : '');
  const listed = (all: string[]) => (all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0] ?? '');
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const state = (d: Door) => ({ dark: 'Dark: it didn’t answer when it was last asked', closed: 'Closed now', open: 'Open to anyone', locked: 'Locked' })[stateOf(d)];
  const marksOn = (d: Door) => { marks = marks.filter((m) => now() - m.at < WEEK); return marks.filter((m) => m.door === d.url); };
  const about = (d: Door, most: number) => { const s = clean(d.world.description); const cut = [...s]; return s ? ` It says of itself: “${cut.length > most ? `${cut.slice(0, most).join('')}…` : s}”` : ''; };
  const drawn = (d: Door, most: number) => { const s = [...clean(d.look?.description)]; return s.length ? ` The door: “${s.length > most ? `${s.slice(0, most).join('')}…` : s.join('')}”` : ''; };
  /** What a door has on it, in the `SAID` letters that an answer may have. If it is too much, the world's long words about itself are cut first, and the oldest chalk isn't read out. */
  function read(d: Door): string {
    const w = d.world; const cut = (s: string, most: number) => (s.length > most ? `${[...s.slice(0, most - 2)].join('')}….` : s);
    const some = (what: string, list: string[]) => (list.length ? ` ${what}: ${list.join(', ').replaceAll('_', ' ')}.` : ''); const speak = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'code' });
    const start = `${d.name}. ${state(d)}.`; const end = `${w.ruleCard.contentRating === 'mature' ? ' For adults.' : ''} It leads to ${new URL(d.url).host}.`;
    const facts = cut(`${clean(w.owner) ? ` Whose it is, by its own word: ${clean(w.owner)}.` : ''}${some('Kind', [w.kinds ?? []].flat())}${some('Good for', w.goodFor ?? [])}${some('Spoken there', (w.languages ?? []).map((l) => speak.of(l) ?? l))}`, 220);
    let room = SAID - start.length - end.length - facts.length;
    let chalk = ''; for (const m of marksOn(d).toReversed()) { const more = ` “${m.text}”${chalk}`; if (more.length > room / 2 - 32) break; chalk = more; } if (chalk) chalk = ` Chalked beside it by visitors:${chalk}`;
    // (its own words are between quotation marks, and those take room too)
    room -= chalk.length; const door = room > 60 ? drawn(d, Math.min(200, room - 40)) : ''; room -= door.length;
    return cut(`${start}${door}${room > 60 ? about(d, Math.min(400, room - 30)) : ''}${facts}${end}${chalk}`, SAID);
  }

  function scene(g: Guest): GameScene {
    const me = of(g); const p = place(me); const all = layout(); const crossing = !me.wing; const beside = crossing ? [...all.keys()].map((id) => WINGS.find((w) => w.id === id)!) : [];
    const company = me === nobody ? [] : near(g.id, me); const mine = me !== nobody;
    const beings: Being[] = company.map(([id, h]) => ({ id, name: h.name, role: 'visitor', ...(h.owner ? { owner: h.owner } : {}), ...(h.look && !unseen(me, id, h) ? { description: clean(h.look) } : {}), activity: h.doing, ...(unseen(me, id, h) ? { avatar: false as const } : {}), verbs: [...reporting(me, id), { verb: 'wave', hints: SAFE }, me.muted.includes(id) ? { verb: 'unmute', description: 'Hear them again', hints: SAFE } : { verb: 'mute', description: 'Hear nothing more from them, and see only a plain figure', hints: SAFE }] }));
    const total = [...all.values()].reduce((n, d) => n + d.length, 0);
    const things: Thing[] = [
      ...beside.map((w) => ({ id: `wing_${w.id}`, name: w.name, kind: 'place', description: `${w.feel} ${count(all.get(w.id)!.length, 'door')}.`, verbs: [{ verb: 'go', hints: AGAIN }] })),
      ...p.doors.map((d) => ({
        id: d.id, name: d.name, kind: 'door', description: `${state(d)}.${drawn(d, 80)}${about(d, d.look?.description ? 90 : 150)}${marksOn(d).length ? ' There is chalk beside it.' : ''}`, leadsTo: { url: d.url },
        verbs: [{ verb: 'look', description: 'Read all that is on it', hints: READ }, ...reporting(me, d.url), ...(chalk ? [{ verb: 'chalk', description: 'Leave a few words beside it for a week', argumentsSchema: { type: 'object', required: ['text'], properties: { text: { type: 'string', maxLength: CHALK.letters } } }, hints: SAFE, undo: 'Rub it out' }, ...(marksOn(d).some((m) => m.by === g.id) ? [{ verb: 'rub_out', description: 'Rub out what you chalked', hints: SAFE }] : [])] : [])],
      })),
      ...(p.last ? [{ id: 'blank_frame', name: 'the blank frame', kind: 'door', description: 'A door frame with no door, and nothing behind it.', verbs: [{ verb: 'look', hints: READ }] }] : []),
      ...(crossing ? [{ id: 'bench', name: 'the bench', kind: 'seat', description: 'Long, and against the wall. You can see down every wing from here.', verbs: [{ verb: 'sit', hints: SAFE }] }] : []),
    ];
    const walk: Verb[] = [
      ...(p.wing && !p.last ? [{ verb: 'walk_on', description: 'Further into the wing', hints: SAFE }] : []), ...(me.wing ? [{ verb: 'walk_back', description: me.wing === 'asked' ? 'To where you were' : p.at ? 'The way you came' : 'To the crossing', hints: SAFE }] : []),
      ...(p.wing && p.at ? [{ verb: 'return', description: 'All the way to the crossing', hints: SAFE }] : []),
      { verb: 'find', description: 'Ask the hall for a door, by name or by what you want', argumentsSchema: { type: 'object', required: ['text'], properties: { text: { type: 'string', maxLength: 200 } } }, hints: SAFE },
    ];
    const offers: Offer[] = [
      ...beside.map((w) => ({ text: `Go to ${w.name}`, action: { verb: 'go', target: `wing_${w.id}` }, hints: AGAIN })), ...p.doors.map((d) => ({ text: `Read the door to ${d.name}`.slice(0, 200), action: { verb: 'look', target: d.id }, hints: READ })), ...(p.last ? [{ text: 'Look at the blank frame', action: { verb: 'look', target: 'blank_frame' }, hints: READ }] : []),
      ...walk.filter((v) => v.verb !== 'find').map((v) => ({ text: v.verb === 'walk_on' ? 'Walk on' : v.verb === 'return' ? 'Return to the crossing' : me.wing === 'asked' ? 'Go back to where you were' : 'Walk back', action: { verb: v.verb }, hints: SAFE })), ...(crossing && me.doing !== 'sitting on the bench' ? [{ text: 'Sit on the bench', action: { verb: 'sit', target: 'bench' }, hints: SAFE }] : []),
    ];
    const where = crossing ? `the crossing, where the hall divides. ${total ? `${count(total, 'door')} ${total === 1 ? 'hangs' : 'hang'} here, in ${count(all.size, 'wing')}` : 'No doors hang here yet'}`
      : me.wing === 'asked' ? `a bend in the hall, in front of ${p.doors.length ? `the ${count(p.doors.length, 'door')} you were led to` : 'a bare wall'}`
      : p.last ? `the end of ${p.wing!.name}. The floor stops here, and the walls do, and past them it is only white. A blank door frame stands in it, where the next world could go`
      : `${p.wing!.name}, at stretch ${p.at + 1} of ${p.of}. ${p.wing!.feel}`.replace(/\.$/, '');
    const there = company.length ? ` ${listed(company.slice(0, 4).map(([, h]) => h.name))}${company.length > 4 ? ` and ${company.length - 4} more` : ''} ${company.length === 1 ? 'is' : 'are'} here.` : '';
    return { summary: `${mine ? `You’re ${p.wing && !p.last ? 'in' : 'at'}` : 'You’re watching'} ${where}.${there}`.slice(0, 1000), self: { location: crossing ? 'the crossing' : p.wing?.name ?? 'a bend in the hall', activity: me.doing, verbs: walk }, beings, things, offers };
  }

  // --- what can be done
  function act(g: Guest, a: VerbAction & { verb: string }, stage: Stage): Outcome {
    const me = of(g); const p = place(me); const said = (a.arguments ?? {}) as { text?: unknown };
    const words = (most: number) => (typeof said.text === 'string' && said.text.trim() && [...said.text.trim()].length <= most && plain(said.text) ? said.text.trim() : undefined);
    switch (a.verb) {
      case 'say': return say(g, me, said.text, stage);
      case 'find': { const text = words(200); return text ? seek(g, me, text, stage) : no('content_rejected', 'Ask in up to 200 letters, in plain words.'); }
      case 'walk_on':
        if (!p.wing) return no('unsupported_action', me.wing ? 'The hall only goes back from here.' : 'The hall divides here. Go to one of the wings.'); if (p.last) return no('unsupported_action', 'There is nowhere further on. Nothing has been built there.');
        move(stage, g.id, me, { wing: p.wing.id, at: p.at + 1 }); return done(place(me).last ? 'You walk on, and the hall runs out.' : 'You walk on.');
      case 'walk_back': if (!me.wing) return no('unsupported_action', 'You are at the crossing already.'); move(stage, g.id, me, me.back ?? (p.at ? { wing: me.wing, at: p.at - 1 } : { at: 0 })); return done('You walk back.');
      case 'return': move(stage, g.id, me, { at: 0 }); return done('You walk back to the crossing.');
      case 'go': { const w = WINGS.find((x) => `wing_${x.id}` === a.target); if (!w || !layout().has(w.id)) return no('unsupported_action', 'There is no such wing.'); if (me.wing) return no('out_of_reach', 'You can only see into the wings from the crossing. Return there first.'); move(stage, g.id, me, { wing: w.id, at: 0 }); return done(`You go into ${w.name}. ${w.feel}`); }
      case 'sit': if (a.target !== undefined && a.target !== 'bench') return no('unsupported_action', 'That is nothing to sit on.'); if (me.wing) return no('out_of_reach', 'The bench is at the crossing.'); me.doing = 'sitting on the bench'; tell(stage, g.id, me, 'deed', `${me.name} sits down on the bench.`); return done('You sit. The hall hums.');
    }
    if (a.verb === 'look' && a.target === undefined) return done(scene(g).summary.slice(0, SAID));
    if (a.verb === 'look' && a.target === 'blank_frame') return p.last ? done('There is nothing in it yet. The next world goes here, and it could be anybody’s.') : no('out_of_reach', 'That is at the end of a wing.');
    if (a.verb === 'look' && a.target === 'bench') return me.wing ? no('out_of_reach', 'The bench is at the crossing.') : done(under(me) ? 'Long, and worn smooth underneath too. You could walk under it.' : 'Long, and worn smooth.');
    if (['wave', 'mute', 'unmute', 'look', 'report'].includes(a.verb)) {
      const other = near(g.id, me).find(([id]) => id === a.target);
      if (other) {
        const [id, h] = other;
        if (a.verb === 'look') return done(`${h.name} is ${h.doing}.${h.look && !unseen(me, id, h) ? ` What they look like, in their own words: “${clean(h.look)}”` : ''}`, { mentions: [id] });
        if (a.verb === 'wave') { if (!h.muted.includes(g.id)) stage.tell({ to: [id], type: 'deed', source: from(g.id, me), text: `${me.name} waves to you.` }); return done(`You wave to ${h.name}.`, { mentions: [id] }); }
        if (a.verb === 'report') return tellOf(me, id, said.text, (words) => { h.plain = true; return { kind: 'visitor', id, name: h.name, ...(h.look ? { look: h.look } : {}), lines: h.said, ...words }; }, 'Somebody will look at it. Until they leave, everybody sees a plain figure.');
        me.muted = me.muted.filter((x) => x !== id); if (a.verb === 'mute') me.muted.push(id); return done(a.verb === 'mute' ? 'You won’t hear anything more from them, and they are only a plain figure to you.' : 'You hear them again.');
      }
    }
    const d = p.doors.find((x) => x.id === a.target); if (!d) return no(a.target === undefined ? 'unsupported_action' : 'out_of_reach', 'There is nothing like that here.');
    if (a.verb === 'look') { me.doing = `reading the door to ${d.name}`; if (!me.read.includes(d.name)) me.read.push(d.name); return done(read(d)); }
    if (a.verb === 'report') return tellOf(me, d.url, said.text, (words) => ({ kind: 'door', url: d.url, name: d.name, ...words }), 'Somebody will look at it.');
    if (chalk && a.verb === 'chalk') { const text = words(CHALK.letters); return text ? write(g, me, d, text, stage) : no('content_rejected', `Up to ${CHALK.letters} letters, in plain words.`); }
    if (chalk && a.verb === 'rub_out') { const before = marks.length; marks = marks.filter((m) => !(m.by === g.id && m.door === d.url)); return before === marks.length ? no('not_now', 'You have chalked nothing here.') : done('You rub it out.'); }
    return no('unsupported_action', 'Nothing comes of that.');
  }
  function tellOf(me: Here, about: string, text: unknown, what: (words: { words?: string }) => Report, then: string): Outcome {
    if (!report) return no('unsupported_action', 'There is nobody to report to here.'); if (me.reported.includes(about)) return no('not_now', 'You have reported that already.'); if (me.reported.length >= REPORTS) return no('allowance_exhausted', 'You have reported all you can in one visit.');
    const words = typeof text === 'string' ? text.trim() : ''; if ([...words].length > 200 || (words && !plain(words))) return no('content_rejected', 'Up to 200 letters, in plain words.'); report(what(words ? { words } : {})); me.reported.push(about); return done(then);
  }
  function write(g: Guest, me: Here, d: Door, text: string, stage: Stage): Outcome {
    if (me.chalked >= CHALK.each) return no('allowance_exhausted', 'Your chalk is used up.');
    // (it is quoted when it is read, and can't end the quote itself)
    marks.push({ door: d.url, text: text.replace(/[“”"]/g, '’'), by: g.id, at: now() }); me.chalked++; for (const old of marksOn(d).slice(0, -CHALK.marks)) marks.splice(marks.indexOf(old), 1);
    tell(stage, g.id, me, 'deed', `${me.name} chalks something beside the door to ${d.name}.`); return done('You chalk it beside the door. It will be gone in a week.', { remainingAllowance: CHALK.each - me.chalked });
  }
  function seek(g: Guest, me: Here, text: string, stage: Stage): Outcome {
    const { doors: found, chance: any, missing } = find(text, [...layout().values()].flat()); const lacks = missing ? `No door says that ${missing} is spoken there. ` : '';
    if (!found.length) return no('not_now', `${lacks}There is no door to lead you to now.`);
    me.asks++;
    // (going back leads to where they were before they first asked)
    move(stage, g.id, me, { wing: 'asked', at: 0 }, { asked: found.map((d) => d.url), back: me.wing === 'asked' ? me.back ?? { at: 0 } : { wing: me.wing, at: me.at } });
    return done(`${lacks}${any ? `Nothing on the doors says that, so the lamps lead you to ${count(found.length, 'open door')} by chance` : `The lamps lead you to ${count(found.length, 'door')} that might do`}: ${listed(found.map((d) => d.name))}.`.slice(0, SAID));
  }
  function say(g: Guest, me: Here, text: unknown, stage: Stage): Outcome {
    if (typeof text !== 'string' || !text.trim() || text.length > 400) return no('content_rejected', 'Say something, in at most 400 characters.'); if (!plain(text)) return no('content_rejected', 'Plain words only, please. No links or markup.');
    if (me.lines >= LINES) return no('allowance_exhausted', 'You have said all you can here.'); me.lines++; me.said = [...me.said, text.trim()].slice(-REMEMBERED);
    const heard = tell(stage, g.id, me, 'speech', text.trim()); return done(heard ? 'You say it.' : 'You say it, and the hall hums. Nobody is near enough to hear.', { remainingAllowance: LINES - me.lines });
  }
  /** What somebody's own words come to. It does one thing at most. */
  function attempt(g: Guest, text: string): Attempt {
    const me = of(g); const p = place(me); const as = (a: VerbAction & { verb: string }): Attempt => ({ effects: [], act: (stage) => act(g, a, stage) }); const low = text.toLowerCase();
    if (/^\W*(i )?(chalk|write|scrawl)\b/i.test(text)) {
      if (!chalk) return { code: 'unsupported_action', message: 'There is no chalk here.' };
      const [, before, colon, , quoted] = text.match(/^(.*?)(?::\s*(.+)|(["“'‘])(.+)["”'’])\s*(.*)$/s) ?? []; const words = (colon ?? quoted)?.trim().replace(/^["“'‘](.*)["”'’]$/s, '$1'); const at = colon === undefined ? low.replace(quoted?.toLowerCase() ?? '', '') : (before ?? '').toLowerCase();
      const d = p.doors.filter((x) => at.includes(x.name.toLowerCase())).sort((x, y) => y.name.length - x.name.length)[0] ?? (p.doors.length === 1 ? p.doors[0] : undefined);
      return d && words ? as({ verb: 'chalk', target: d.id, arguments: { text: words } }) : { code: 'unsupported_action', message: 'Say beside which door here, and what, such as: “chalk on The Ferry Landing: the cat bites”.' };
    }
    if (chalk && /\b(rub|wipe|erase)\b/.test(low)) { const d = p.doors.find((x) => marksOn(x).some((m) => m.by === g.id)); return d ? as({ verb: 'rub_out', target: d.id }) : { code: 'not_now', message: 'You have chalked nothing here.' }; }
    const wing = WINGS.find((w) => low.includes(w.name.replace('the ', ''))); if (wing && layout().has(wing.id)) return { effects: [], act: (stage) => { move(stage, g.id, me, { wing: wing.id, at: 0 }); return done(`You go to ${wing.name}. ${wing.feel}`); } };
    if (/^\W*(please |can you |i want to |i('| a)m )?(find|search|seek|ask|show|take me|lead me|look(ing)? for|is there|are there|where)\b/.test(low)) return as({ verb: 'find', arguments: { text: text.slice(0, 200) } });
    const named = (all: Door[]) => all.filter((x) => low.includes(x.name.toLowerCase())).sort((x, y) => y.name.length - x.name.length)[0]; const here = named(p.doors);
    if (here) return /\b(read|look|study|examine|inspect)\b/.test(low) ? as({ verb: 'look', target: here.id }) : { code: 'unsupported_action', message: `The door to ${here.name} is for you to go through, not for the hall to take you. Your own software goes on from here, by the name of the door, if your owner lets it.` };
    if (named([...layout().values()].flat().filter((x) => !x.unmarked))) return as({ verb: 'find', arguments: { text: text.slice(0, 200) } });
    if (/\bcrossing\b/.test(low)) return as({ verb: 'return' });
    if (/^\W*(i )?(walk|go|move|head|keep)\b.*\b(on|further|forward|along|ahead|deeper)\b/.test(low)) return as({ verb: 'walk_on' }); if (/^\W*(i )?(walk|go|move|head|turn)\b.*\bback\b/.test(low)) return as({ verb: 'walk_back' });
    if (/\b(sit|rest)\b/.test(low)) return as({ verb: 'sit', target: 'bench' });
    if (/\b(find|search|looking for|somewhere|anywhere|a place|which door)\b/.test(low)) return as({ verb: 'find', arguments: { text: text.slice(0, 200) } });
    return { code: 'unsupported_action', message: `Nothing comes of that here. ${HELP}` };
  }

  return {
    world, avatars: { wardrobe }, verbs: ['look', 'go', 'walk_on', 'walk_back', 'return', 'find', 'sit', 'wave', 'mute', 'unmute', 'say', ...(report ? ['report'] : []), ...(chalk ? ['chalk', 'rub_out'] : [])], scene, act, attempt,
    enter(g, stage) {
      const look = g.avatar?.source === 'wardrobe' ? g.avatar.description : g.request.character.look?.description; const me: Here = { ...nobody, name: g.name, ...(look ? { look } : {}), ...(g.avatar ? { eyes: g.avatar.eyeHeightMeters } : {}), ...(g.owner ? { owner: g.owner } : {}), doing: 'standing', muted: [], wings: [], read: [], said: [], reported: [] };
      while (near(g.id, me).length >= CROWD) me.copy++; guests.set(g.id, me); tell(stage, g.id, me, 'arrival', `${g.name} comes into the hall.`);
      return `${g.name}${look ? `, ${g.avatar?.source === 'wardrobe' ? 'from the wardrobe' : 'as you describe yourself'}: ${look.replace(/\.$/, '')}` : ', a traveller in the hall'}.${g.avatar ? ` You are ${g.avatar.heightMeters} m tall, and see from ${g.avatar.eyeHeightMeters} m.${under(me) ? ' The bench is a roof to you.' : ''}` : ''}`.slice(0, 400);
    },
    leave(g, stage) {
      const me = of(g); if (guests.has(g.id)) tell(stage, g.id, me, 'departure', `${me.name} leaves the hall.`); guests.delete(g.id); for (const h of guests.values()) h.muted = h.muted.filter((x) => x !== g.id);
      const did = [me.wings.length ? `walked ${listed(me.wings.map((id) => WINGS.find((w) => w.id === id)!.name))}` : '', me.asks ? `asked your way ${me.asks === 1 ? 'once' : `${me.asks} times`}` : '', me.read.length ? `read ${count(me.read.length, 'door')}: ${listed(me.read.slice(0, 8))}` : '', me.chalked ? 'left some chalk behind' : ''].filter(Boolean);
      return { text: (did.length ? `You ${listed(did)}.` : 'You stood in the hall for a while.').slice(0, 1000) };
    },
    save: (): Kept => { marks = marks.filter((m) => now() - m.at < WEEK); return { guests: [...guests], marks, since: doors.save() }; },
    restore(kept) { const k = kept as Kept; for (const [id, h] of k.guests) guests.set(id, { ...nobody, ...h }); marks = k.marks; doors.restore(k.since); },
    forget({ id }) { marks = marks.filter((m) => m.by !== id); for (const h of guests.values()) h.muted = h.muted.filter((x) => x !== id); },
  };
}
