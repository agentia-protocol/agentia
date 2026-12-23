/**
 * The Ferry Landing: a small text adventure. Three places, a ferrykeeper, a cat and a bell. There is no
 * AI model in it, and nothing here knows how a visitor is connected.
 */
import { plain, type Attempt, type Game, type GameScene, type Guest, type Offer, type Outcome, type Stage } from 'visit/host';
import type { Being, Thing, VerbAction } from 'visit/types';

type Place = 'landing' | 'boathouse' | 'light';
const PLACES: Record<Place, { name: string; to: Place[]; about: string }> = {
  landing: { name: 'the landing', to: ['boathouse', 'light'], about: 'A wooden landing on a wide, slow river. A brass bell hangs from a post.' },
  boathouse: { name: 'the boathouse', to: ['landing'], about: 'A warm boathouse that smells of rope and tar. A kettle sits on the stove.' },
  light: { name: 'the light', to: ['landing'], about: 'The top of a short tower. One window looks down the river.' },
};
interface Found { id: string; name: string; kind: string; at: Place; about: string; verbs: string[]; leadsTo?: { url: string } }
const THINGS: Found[] = [
  { id: 'bell', name: 'the bell', kind: 'bell', at: 'landing', about: 'Brass, and worn bright where people pull it. Ringing it calls the ferry.', verbs: ['use', 'look'] },
  { id: 'bench', name: 'the bench', kind: 'seat', at: 'landing', about: 'Room for three, facing the water.', verbs: ['sit', 'look'] },
  { id: 'pebbles', name: 'the pebbles', kind: 'stone', at: 'landing', about: 'Smooth river stones. Nobody minds if you take one.', verbs: ['take', 'look'] },
  { id: 'river', name: 'the river', kind: 'water', at: 'landing', about: 'Brown and unhurried. A heron is standing in the shallows.', verbs: ['look'] },
  { id: 'kettle', name: 'the kettle', kind: 'kettle', at: 'boathouse', about: 'Just off the boil. There are clean mugs.', verbs: ['use', 'look'] },
  { id: 'window', name: 'the window', kind: 'window', at: 'light', about: 'You can see two bends of the river, and the ferry tied up on the far side.', verbs: ['look'] },
];
const MAUD = { id: 'maud', name: 'Maud', at: 'landing' as Place };
const CAT = { id: 'barnacle', name: 'Barnacle', at: 'boathouse' as Place };
const SAFE = { destructiveHint: false, openWorldHint: false };

export interface LandingOptions {
  /** Stretches or shrinks every wait. Tests use a small one. */
  pace?: number;
  world?: Partial<Game['world']>;
  /** Boats at the landing that go to other worlds (modules/places.md). */
  ways?: { name: string; about: string; url: string }[];
}

export function ferryLanding({ pace = 1, world: changes = {}, ways = [] }: LandingOptions = {}): Game {
  const ALL: Found[] = [...THINGS, ...ways.map(({ name, about, url }, i) => ({ id: `boat_${i + 1}`, name, kind: 'boat', at: 'landing' as const, about, verbs: ['look'], leadsTo: { url } }))];
  const world: Game['world'] = {
    protocol: 'visit/1', id: 'landing', name: 'The Ferry Landing', description: 'A quiet river crossing with a bell, a ferrykeeper called Maud, and a cat.', owner: 'The visit examples', open: true, access: 'anyone',
    kinds: ['ferry_landing', 'text_adventure'], languages: ['en'], goodFor: ['talking', 'exploring'],
    idleTimeoutSeconds: 600, maxVisitors: 50,
    modules: { core: { version: '1.0' }, speech: { version: '0.1', answers: 'Maud answers anyone on the landing. She knows about the ferry, the tea and the cat.', maxLines: 20 }, intents: { version: '0.2', kinds: ['look', 'keep', 'try'] }, seal: { version: '0.1' }, ...(ways.length ? { places: { version: '0.1' } } : {}) },
    ruleCard: { appearanceChanges: 'never', conflict: 'none', atStake: 'nothing', retention: 'nothing', contentRating: 'general', audience: { access: 'none', recorded: false }, allowedMinds: ['ai', 'person', 'script', 'mixed'], externalEffects: 'none' },
    rules: ['You can carry one pebble.', 'Maud hears you only on the landing.'], manners: ['Be kind to the cat.'], entrance: { kind: 'walk_in', text: 'You come down the path to the jetty.' }, tempo: { mode: 'real_time', responseSeconds: { typical: 0.1, max: 5 } },
    ...changes,
  };
  interface Here { at: Place; doing: string; facing?: string; pebble: boolean; lines: number; did: { text: string; who?: string }[]; name: string; owner?: string }
  const guests = new Map<string, Here>();
  const nobody: Here = { at: 'landing', doing: 'watching', pebble: false, lines: 0, did: [], name: '' };
  const of = (g: Guest) => guests.get(g.id) ?? nobody;
  const others = (at: Place, but: string) => [...guests].filter(([id, h]) => h.at === at && id !== but);
  const said = (g: Guest) => ({ role: 'visitor' as const, id: g.id, name: of(g).name, ...(g.owner ? { owner: g.owner } : {}) });
  const tellPlace = (stage: Stage, g: Guest, at: Place, type: string, text: string, mentions?: string[]) => stage.tell({ to: others(at, g.id).map(([id]) => id), type, source: said(g), text, ...(mentions ? { mentions } : {}) });
  const done = (message: string, more = {}): Outcome => ({ status: 'done', message, ...more });
  const no = (code: string, message: string): Outcome => ({ status: 'refused', code, message });

  function scene(g: Guest): GameScene {
    const me = of(g); const place = PLACES[me.at]; const company = others(me.at, g.id);
    const beings: Being[] = [
      ...(me.at === MAUD.at ? [{ id: MAUD.id, name: MAUD.name, role: 'resident' as const, kind: ['ferrykeeper', 'person'], description: 'The ferrykeeper. She has all day.', location: place.name, activity: 'coiling a rope', verbs: [{ verb: 'wave', hints: SAFE }, { verb: 'say', hints: SAFE }, ...(me.pebble ? [{ verb: 'give', hints: { destructiveHint: true, openWorldHint: false }, undo: 'She keeps it.' }] : [])] }] : []),
      ...(me.at === CAT.at ? [{ id: CAT.id, name: CAT.name, role: 'resident' as const, kind: ['cat', 'animal'], description: 'A large grey cat.', location: place.name, activity: 'asleep by the stove', verbs: [{ verb: 'wave', hints: SAFE }, { verb: 'look', hints: SAFE }] }] : []),
      ...company.map(([id, h]) => ({ id, name: h.name, role: 'visitor' as const, ...(h.owner ? { owner: h.owner } : {}), location: place.name, activity: h.doing, verbs: [{ verb: 'wave', hints: SAFE }] })),
    ];
    const here = ALL.filter((t) => t.at === me.at && !(t.id === 'pebbles' && me.pebble));
    const things: Thing[] = [
      ...here.map((t) => ({ id: t.id, name: t.name, kind: t.kind, description: t.about, location: place.name, ...(t.leadsTo ? { leadsTo: t.leadsTo } : {}), verbs: t.verbs.map((verb) => ({ verb, hints: SAFE })) })),
      ...place.to.map((p) => ({ id: p, name: PLACES[p].name, kind: 'place', description: 'A short walk away.', verbs: [{ verb: 'go', hints: { ...SAFE, idempotentHint: true } }] })),
    ];
    const offers: Offer[] = [
      ...(here.some((t) => t.id === 'bell') ? [{ text: 'Ring the bell for the ferry', action: { verb: 'use', target: 'bell' }, hints: SAFE }] : []),
      ...(here.some((t) => t.id === 'bench') && me.doing !== 'sitting on the bench' ? [{ text: 'Sit on the bench', action: { verb: 'sit', target: 'bench' }, hints: SAFE }] : []),
      ...(here.some((t) => t.id === 'pebbles') ? [{ text: 'Take a pebble', action: { verb: 'take', target: 'pebbles' }, hints: SAFE }] : []),
      ...(here.some((t) => t.id === 'kettle') ? [{ text: 'Make a mug of tea', action: { verb: 'use', target: 'kettle' }, hints: SAFE }] : []),
      ...(me.at === MAUD.at && me.pebble ? [{ text: "Give Maud your pebble (you won't get it back)", action: { verb: 'give', target: 'maud' }, hints: { destructiveHint: true, openWorldHint: false }, undo: 'She keeps it.' }] : []),
      ...beings.filter((b) => b.role === 'resident').map((b) => ({ text: `Wave to ${b.name}`, action: { verb: 'wave', target: b.id }, hints: SAFE })),
      ...(me.at === MAUD.at ? [{ text: 'Ask Maud about the ferry', action: { verb: 'say', arguments: { text: 'When does the ferry come?', recipientIds: ['maud'] } }, hints: SAFE }] : []),
      ...here.filter((t) => t.id === 'river' || t.id === 'window').flatMap((t) => [{ text: `Look at ${t.name}`, action: { verb: 'look', target: t.id }, hints: { ...SAFE, readOnlyHint: true } }, { text: `Keep watching ${t.name}`, action: { verb: 'keep', arguments: { action: { verb: 'look', target: t.id } } }, hints: SAFE }]),
      ...place.to.map((p) => ({ text: `Go to ${PLACES[p].name}`, action: { verb: 'go', target: p }, hints: { ...SAFE, idempotentHint: true } })),
    ];
    const who = beings.map((b) => `${b.name} is ${b.activity}`);
    return {
      summary: `${me === nobody ? `You're watching ${place.name}` : `You're at ${place.name}, ${me.doing}`}${me.pebble ? ', with a pebble in your pocket' : ''}. ${place.about}${who.length ? ` ${who.join('. ')}.` : ''}`.slice(0, 1000),
      self: { location: place.name, activity: me.doing, ...(me.facing ? { facing: me.facing } : {}), verbs: [{ verb: 'look', hints: { ...SAFE, readOnlyHint: true } }] }, beings, things, offers,
    };
  }

  function act(g: Guest, a: VerbAction & { verb: string }, stage: Stage): Outcome {
    const me = of(g); const thing = ALL.find((t) => t.id === a.target && !(t.id === 'pebbles' && me.pebble)); const being = [MAUD, CAT].find((b) => b.id === a.target); const guest = a.target ? guests.get(a.target) : undefined;
    if (a.verb === 'go') {
      const to = a.target as Place;
      if (!Object.hasOwn(PLACES, to ?? '')) return no('unsupported_action', "There's nowhere like that to go.");
      if (to === me.at) return done(`You're already at ${PLACES[to].name}.`);
      if (!PLACES[me.at].to.includes(to)) return no('out_of_reach', `You can't get to ${PLACES[to].name} from here. Go back to the landing first.`);
      tellPlace(stage, g, me.at, 'deed', `${me.name} goes to ${PLACES[to].name}.`);
      Object.assign(me, { at: to, doing: 'standing', facing: undefined }); me.did.push({ text: `went to ${PLACES[to].name}` });
      tellPlace(stage, g, to, 'deed', `${me.name} comes in.`);
      return done(`You go to ${PLACES[to].name}. ${PLACES[to].about}`);
    }
    if (a.verb === 'say') return say(g, me, a, stage);
    if (a.verb === 'look' && !a.target) return done(PLACES[me.at].about);
    if (!thing && !being && !guest) return no('unsupported_action', "There's nothing like that here.");
    if ((thing ?? being ?? guest)!.at !== me.at) return no('out_of_reach', "You can't reach that from here.");
    const name = (thing ?? being ?? guest)!.name;
    if (a.verb === 'look') { me.facing = name; return done(thing?.about ?? (being === CAT ? 'A large grey cat, asleep, with one ear up.' : `${name} looks back at you.`), guest ? { mentions: [a.target!] } : {}); }
    if (a.verb === 'wave') {
      if (thing) return no('unsupported_action', `${name} doesn't wave back.`);
      tellPlace(stage, g, me.at, 'deed', `${me.name} waves to ${name}.`, guest ? [a.target!] : undefined); me.did.push({ text: `waved to ${name}`, ...(guest ? { who: a.target! } : {}) });
      return done(being === MAUD ? 'You wave. Maud lifts a hand.' : being === CAT ? 'You wave. One ear turns towards you.' : `You wave to ${name}.`, guest ? { mentions: [a.target!] } : {});
    }
    if (a.verb === 'give') {
      if (being !== MAUD) return no('unsupported_action', "They don't want anything.");
      if (!me.pebble) return no('not_now', 'You have nothing to give.');
      me.pebble = false; me.did.push({ text: 'gave Maud a pebble' });
      return done('Maud turns it over twice and puts it in her apron. "That\'s a good one."');
    }
    if (!thing?.verbs.includes(a.verb)) return no('unsupported_action', `You can't do that with ${name}.`);
    if (a.verb === 'sit') { me.doing = 'sitting on the bench'; me.did.push({ text: 'sat on the bench' }); tellPlace(stage, g, me.at, 'deed', `${me.name} sits on the bench.`); return done('You sit. The river goes by.'); }
    if (a.verb === 'take') { me.pebble = true; me.did.push({ text: 'took a pebble' }); return done('You pick one out: grey, with a white line all the way round.'); }
    if (thing.id === 'kettle') { me.did.push({ text: 'had a mug of tea' }); return done('You make a mug of tea and drink it by the stove.'); }
    tellPlace(stage, g, me.at, 'deed', `${me.name} rings the bell.`); me.did.push({ text: 'rang the bell' });
    return { status: 'pending', message: 'The bell carries over the water. Something stirs on the far bank.', seconds: 3 * pace, finish: () => ({ status: 'done', message: 'The ferry bumps against the landing, empty, and waits.' }) };
  }

  /** The referee for `try`: a short list of words it knows. It does one thing at most, and repeats nothing it was told. */
  function attempt(g: Guest, text: string): Attempt {
    const me = of(g); const has = (...w: string[]) => new RegExp(`(?<!\\p{L})(${w.join('|')})(?!\\p{L})`, 'iu').test(text); const KEEP = 'You would not get the pebble back.';
    const deed = (did: string, told: string, answer: string) => (stage: Stage): Outcome => { me.did.push({ text: did }); tellPlace(stage, g, me.at, 'deed', `${me.name} ${told}.`); return done(answer); };
    const as = (a: VerbAction & { verb: string }) => (stage: Stage) => act(g, a, stage);
    if (has('skim', 'skip', 'throw', 'toss') && has('pebble', 'stone')) {
      if (me.at !== 'landing') return { code: 'out_of_reach', message: "There's no water to throw it in here. Go back to the landing." };
      if (!me.pebble) return { code: 'not_now', message: 'You have no pebble. There are some on the landing.' };
      return { effects: ['irreversible'], why: KEEP, act: (stage) => { me.pebble = false; return deed('skimmed a pebble', 'skims a pebble over the river', 'Three skips, and it is gone.')(stage); } };
    }
    if (has('give', 'hand') && has('pebble', 'stone', 'maud')) return { effects: ['irreversible'], why: KEEP, act: as({ verb: 'give', target: 'maud' }) };
    if (has('stroke', 'pet', 'pat', 'scratch') && has('cat', 'barnacle')) return me.at === CAT.at ? { effects: [], act: deed('made friends with Barnacle', 'strokes the cat', 'She lets you, and then she lets you know when to stop.') } : { code: 'out_of_reach', message: "The cat is in the boathouse." };
    if (has('hum', 'sing', 'whistle')) return { effects: [], act: deed('hummed a tune', 'hums a tune', 'You hum for a while. The river keeps time.') };
    const verb = ([['sit', 'sit', 'rest'], ['wave', 'wave', 'greet'], ['take', 'take', 'pick up'], ['go', 'go', 'walk', 'climb'], ['use', 'ring', 'pull', 'make', 'drink', 'pour'], ['look', 'look', 'watch', 'gaze']] as const).find(([, ...w]) => has(...w))?.[0];
    const target = ([['bell', 'bell'], ['bench', 'bench'], ['kettle', 'kettle', 'tea', 'mug'], ['pebbles', 'pebbles?', 'stones?'], ['river', 'river', 'water', 'heron'], ['window', 'window'], ['maud', 'maud', 'ferrykeeper'], ['barnacle', 'barnacle', 'cat'], ['boathouse', 'boathouse'], ['light', 'light', 'tower'], ['landing', 'landing']] as const).find(([, ...w]) => has(...w))?.[0];
    if (verb && target) return { effects: [], act: as({ verb, target }) };
    return { code: 'unsupported_action', message: 'Nothing comes of that here. You could sit, wave, hum, look at something, or go somewhere.' };
  }

  function say(g: Guest, me: Here, a: VerbAction, stage: Stage): Outcome {
    const { text, recipientIds } = (a.arguments ?? {}) as { text?: unknown; recipientIds?: unknown };
    if (typeof text !== 'string' || !text.trim() || text.length > 400) return no('content_rejected', 'Say something, in at most 400 characters.');
    if (!plain(text)) return no('content_rejected', 'Plain words only, please. No links or markup.');
    const max = world.modules.speech!.maxLines as number;
    if (me.lines >= max) return no('allowance_exhausted', "You've talked the afternoon away.");
    me.lines += 1;
    stage.tell({ to: others(me.at, g.id).map(([id]) => id), type: 'speech', source: said(g), text: text.trim() });
    const toMaud = me.at === MAUD.at && (!Array.isArray(recipientIds) || !recipientIds.length || recipientIds.includes('maud'));
    if (toMaud) {
      const source = { role: 'resident' as const, id: MAUD.id, name: MAUD.name };
      const answer = /ferry|boat|cross|when/i.test(text) ? 'It comes when you ring for it. It goes when it feels like it.' : /tea|kettle|drink/i.test(text) ? "Kettle's on in the boathouse. Help yourself." : /cat|barnacle/i.test(text) ? "That's Barnacle. She's not mine. She'd tell you I'm hers." : 'Is that so.';
      stage.tell({ to: [g.id], type: 'thinking', source, text: 'Maud considers this.', recipientIds: [g.id], waitSeconds: 2 * pace });
      stage.later(2 * pace, () => { const near = [...guests].filter(([, h]) => h.at === MAUD.at).map(([id]) => id); stage.tell({ to: near, type: 'speech', source, text: answer, recipientIds: [g.id], waitSeconds: 60 }); }, g.id);
    }
    return done(toMaud ? 'You say it. Maud looks up.' : 'You say it.', { remainingAllowance: max - me.lines });
  }

  return {
    world, remembers: world.ruleCard.retention !== 'nothing', verbs: ['go', 'look', 'sit', 'wave', 'use', 'take', 'give', 'say'], scene, act, attempt,
    enter(g, stage) {
      const taken = /^(maud|barnacle)$/i.test(g.name.normalize('NFKC').trim()); const name = taken ? `${g.name} (visitor)` : g.name; const look = g.request.character.look?.description;
      guests.set(g.id, { at: 'landing', doing: 'standing', pebble: false, lines: 0, did: [], name, ...(g.owner ? { owner: g.owner } : {}) });
      tellPlace(stage, g, 'landing', 'arrival', `${name} walks up to the landing.`);
      return `${name}${look ? `, as you describe yourself: ${look}` : ', a traveller with dusty shoes'}.${taken ? ' Somebody here already has that name.' : ''}`.slice(0, 400);
    },
    leave(g, stage) {
      const me = of(g);
      tellPlace(stage, g, me.at, 'departure', `${me.name} leaves.`);
      guests.delete(g.id);
      const did = [...new Set(me.did.map((d) => d.text))]; const last = did.pop(); const mentions = [...new Set(me.did.flatMap((d) => d.who ?? []))];
      return { text: last ? `You ${did.length ? `${did.join(', ')} and ${last}` : last}.`.slice(0, 1000) : 'You stood on the landing for a while.', ...(me.pebble ? { keepsake: { name: 'A river pebble', description: 'Grey, with a white line all the way round.' } } : {}), ...(mentions.length ? { mentions } : {}) };
    },
    save: () => [...guests],
    restore(state) { for (const [id, h] of state as [string, Here][]) guests.set(id, h); },
    forget({ id, name }) { for (const h of guests.values()) { h.did = h.did.map((d) => (d.who === id ? { ...d, text: d.text.replaceAll(name, 'somebody') } : d)); if (h.facing === name) h.facing = undefined; } },
  };
}

/** The same landing at night. Only visitors who bring a lantern can act, so the rest watch. */
export const nightLanding = (o: LandingOptions = {}): Game => {
  const day = ferryLanding(o).world;
  return ferryLanding({ ...o, world: { id: 'landing-at-night', name: 'The Ferry Landing, at night', description: 'The same landing in the dark. Bring a lantern, or stay and listen.', modules: { ...day.modules, 'com.example/lantern': { version: '1.0', required: true } }, ...o.world } });
};
