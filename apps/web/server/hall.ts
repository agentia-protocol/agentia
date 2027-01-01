/** The Corridor, as the site has it: an ordinary world at `/v1/worlds/corridor`, for people in a browser and for anybody's AI. */
import { createHmac } from 'node:crypto';
import { wardrobe } from 'visit-examples/avatars/wardrobe';
import { corridor, stateOf, WINGS, type CorridorOptions } from 'visit-examples/corridor/corridor';
import { Doors, type Door, type Hanging } from 'visit-examples/corridor/doors';
import { AVATARS, fromWardrobe } from 'visit/avatar';
import { Host, type Guest, type HostOptions } from 'visit/host';
import { within } from 'visit/http';
import type { Hall, Look } from '../src/hall/seen.ts';

export interface HallOptions {
  origin: string;
  secret: string;
  doors: Hanging[];
  /** Somebody looks at these. Without it nothing can be reported. */
  report?: CorridorOptions['report'];
  store?: HostOptions['store'];
  allowLocal: boolean;
  /** The site's registry, for whoever asks this host what it has. */
  registryUrl?: string;
  now: () => number;
  log: (line: string) => void;
}
/** Somebody who only looks in from outside. */
const NOBODY = { id: 'nobody', name: '' } as Guest;

export function openHall(o: HallOptions) {
  const doors = new Doors(o.doors, {
    self: `${o.origin}/v1/worlds/corridor`,
    now: o.now,
    log: o.log,
    reach: { allowLocal: o.allowLocal },
  });
  const game = corridor(doors, {
    now: o.now,
    salt: createHmac('sha256', o.secret).update('corridor').digest('hex'),
    ...(o.report ? { report: o.report } : {}),
    // it is in the site's own registry, so that whoever looks there finds somewhere to begin
    ...(o.registryUrl ? { world: { registries: [o.registryUrl] } } : {}),
  });
  const host = new Host([game], {
    now: o.now,
    log: o.log,
    // few enough that nobody can fill the hall from one address by only arriving
    limits: { arrivalsPerMinute: 12 },
    secrets: [createHmac('sha256', o.secret).update('corridor visits').digest('base64url')],
    ...(o.store ? { store: o.store } : {}),
  });
  const answer = within(host, o.origin, o.registryUrl ? { registryUrl: o.registryUrl } : {});
  const lookOf = (d: Door | undefined): Look | undefined => {
    if (!d) return undefined;
    const { colors, shape, description } = d.look ?? {};
    return {
      id: d.id,
      name: d.name,
      host: new URL(d.url).host,
      url: d.url,
      state: stateOf(d),
      shape: [shape ?? []].flat(),
      colors: colors ?? {},
      ...(description ? { description } : {}),
      ...(d.shape ? { model: { parts: d.shape.parts, ...(d.shape.sign ? { sign: d.shape.sign } : {}) } } : {}),
    };
  };
  return {
    fetch: answer,
    doors,
    isHere: (visit: string) =>
      host
        .owner('corridor')
        .visits()
        .some((v) => v.id === visit && v.status !== 'ended'),
    /** Ends somebody's visit. They have no account, so they can come in again. */
    showOut(visit: string): void {
      try {
        host.owner('corridor').showOut(visit);
      } catch {
        // they have gone already
      }
    },
    /** What can be seen from the front step. Doors aren't listed here: some of them are only for those who walk past. */
    front: (): Hall => ({
      wings: game.scene(NOBODY).things.flatMap((t) => {
        const wing = WINGS.find((w) => `wing_${w.id}` === t.id);
        return wing ? [{ id: t.id, name: t.name }] : [];
      }),
      wardrobe: {
        ...AVATARS,
        figures: Object.entries(wardrobe).map(([name, { description, heightMeters, parts }]) => ({
          name,
          description,
          heightMeters,
          parts: parts.map((p) => ({ name: p.name, color: p.color })),
        })),
      },
    }),
    /** Something from the wardrobe, to try on before walking in. */
    figure: (name: string): Uint8Array | undefined =>
      Object.hasOwn(wardrobe, name) ? fromWardrobe(name, wardrobe[name]!, {}).file : undefined,
    /** One door, for whoever has seen its id in the hall. */
    look: (id: string): Look | undefined => lookOf(doors.up().find((d) => d.id === id)),
    /** One that was reported, as its world would have it. */
    lookAsItSays: (url: string): Look | undefined => lookOf(doors.up({ asTheySay: true }).find((d) => d.url === url)),
    lookAgain: () => doors.look(),
    start(): () => void {
      void doors.look().catch((e: unknown) => o.log(`the doors: ${String(e)}`));
      const stop = doors.keepLooking();
      const tick = setInterval(() => host.tick(), 250);
      return () => {
        stop();
        clearInterval(tick);
      };
    },
  };
}
