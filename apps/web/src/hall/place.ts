/** What to draw, from what the hall's scene says. Nothing is added to it. */
import type { Look } from './seen.ts';
import type { Avatar, Scene } from './stay.ts';

export interface Bay {
  id: string;
  name: string;
  /** The way into a wing. Otherwise a door. */
  wing: boolean;
  /** Not there until it has come from the site. */
  look?: Look;
  /** Somebody would look at it. */
  reports?: boolean;
}
export interface Figure {
  id: string;
  name: string;
  /** Next to this bay, if the hall says what they are reading. */
  at?: string;
  sitting: boolean;
  /** What they look like, if they came as something. */
  avatar?: Avatar;
  /** Not to be seen or heard by this visitor. */
  hidden: boolean;
  reports: boolean;
}
export interface Place {
  /** The same as long as nobody has moved. */
  key: string;
  kind: 'crossing' | 'stretch' | 'bend' | 'end';
  /** A name of a wing, or of the crossing. */
  where: string;
  bays: Bay[];
  figures: Figure[];
  on: boolean;
  back: boolean;
}
const has = (verbs: Scene['verbs'], verb: string) => verbs.some((v) => v.verb === verb);
export function placeOf(s: Scene): Place {
  const bays = s.things
    .filter((t) => t.leads || t.id.startsWith('wing_'))
    .map((t) => ({ id: t.id, name: t.name, wing: !t.leads, reports: has(t.verbs, 'report') }));
  const kind = s.things.some((t) => t.id === 'blank_frame')
    ? 'end'
    : s.where === 'the crossing'
      ? 'crossing'
      : s.where === 'a bend in the hall'
        ? 'bend'
        : 'stretch';
  return {
    key: `${kind} ${s.where} ${/stretch (\d+)/.exec(s.summary)?.[1] ?? ''} ${kind === 'stretch' ? '' : bays.map((b) => b.id).join(' ')}`,
    kind,
    where: s.where,
    bays,
    on: has(s.verbs, 'walk_on'),
    back: has(s.verbs, 'walk_back'),
    figures: s.beings.map((b) => {
      const reading = bays.find((x) => b.doing === `reading the door to ${x.name}`);
      return {
        id: b.id,
        name: b.name,
        hidden: has(b.verbs, 'unmute'),
        reports: has(b.verbs, 'report'),
        sitting: b.doing.startsWith('sitting'),
        ...(reading ? { at: reading.id } : {}),
        ...(b.avatar ? { avatar: b.avatar } : {}),
      };
    }),
  };
}
