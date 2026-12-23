/**
 * The doors of a corridor: a list of worlds, and what each says of itself. It looks at every one again now and then, so what is on a door is what the
 * world said when it was last asked. It only ever asks for a world's public description. It never knocks, and it never goes in.
 */
import { HttpConnection } from 'visit/client';
import { plain } from 'visit/host';
import { openFetch, type Where } from 'visit/reach';
import { readLink } from 'visit/runner';
import { faults } from 'visit/schemas';
import type { World } from 'visit/types';

/** A door, as whoever runs the corridor puts it up. */
export interface Hanging {
  /** The world's full address. */
  url: string;
  /** Straight to its own wing, and not to the new one first. */
  settled?: boolean;
  /** In no search: you have to walk past it. For an owner who asks for that. */
  unmarked?: boolean;
}
export interface Door extends Hanging { id: string; name: string; /** When it went up. */ since: number; world: World; /** When the world last answered. */ answeredAt: number; /** It didn't, the last time it was asked. */ dark: boolean }
export interface DoorsOptions {
  /** The corridor's own address, so that no door leads back into the hall it is in. */
  self?: string;
  now?: () => number;
  /** Which addresses may be asked. Left out: only the public internet. */
  reach?: Where;
}
const DAY = 86_400_000; const AT_ONCE = 8;
const idOf = (url: string) => `door_${new Bun.CryptoHasher('sha256').update(url).digest('hex').slice(0, 12)}`;

export function checkHangings(v: unknown): Hanging[] {
  if (!Array.isArray(v)) throw new Error('The doors are a list, each with a url');
  const seen = new Set<string>();
  return v.map((x) => {
    const { url, settled, unmarked, ...more } = (x ?? {}) as Hanging & Record<string, unknown>; const odd = Object.keys(more)[0]; if (odd) throw new Error(`A door has no ${odd}. It has: url, settled, unmarked`);
    if (typeof url !== 'string' || faults('core#WorldUrl', url).length || !readLink(url) || readLink(url)!.invitation) throw new Error(`${JSON.stringify(url)} isn't the full address of a world, with /worlds/ in it and no key`);
    for (const [k, b] of Object.entries({ settled, unmarked })) if (b !== undefined && typeof b !== 'boolean') throw new Error(`${k} is true or false`);
    if (seen.has(url)) throw new Error(`${url} is on the list twice`); seen.add(url);
    return { url, ...(settled ? { settled } : {}), ...(unmarked ? { unmarked } : {}) };
  });
}

export class Doors {
  readonly #all = new Map<string, Hanging & { since: number; world?: World; answeredAt?: number; dark: boolean }>();
  readonly #now: () => number; readonly #get: ReturnType<typeof openFetch>;
  constructor(list: Hanging[], readonly options: DoorsOptions = {}) {
    this.#now = options.now ?? Date.now; this.#get = openFetch({ timeoutMs: 8000, ...options.reach });
    for (const h of checkHangings(list)) this.#all.set(h.url, { ...h, since: this.#now(), dark: false });
  }
  /** The ones that are up: a world that has said it may be listed, and has answered within a day. */
  up(): Door[] {
    return [...this.#all.values()].flatMap(({ world, answeredAt, ...d }) => {
      if (!world || world.listed === false || this.#now() - answeredAt! >= DAY) return [];
      return [{ ...d, world, answeredAt: answeredAt!, id: idOf(d.url), name: plain(world.name) && world.name.trim() ? world.name.trim() : `A door to ${new URL(d.url).host}` }];
    });
  }
  /** Asks every world what it is now. One that doesn't answer goes dark, whatever the reason. */
  async look(): Promise<void> {
    const todo = [...this.#all.values()];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let d = todo.shift(); d; d = todo.shift()) {
        const world = await this.#ask(d.url).catch(() => undefined);
        if (world) Object.assign(d, { world, answeredAt: this.#now(), dark: false }); else d.dark = true;
      }
    }));
  }
  async #ask(url: string): Promise<World | undefined> {
    if (url === this.options.self) return undefined;
    const { address, world: id } = readLink(url)!; const r = await new HttpConnection(address, { maxBytes: 65_536, timeoutMs: 8000, fetch: this.#get }).call({ operation: 'getWorld', world: id });
    // WORLD-8: a world that gives another address as its own isn't the one on the list
    return r.status === 200 && !faults('core#World', r.body).length && (r.body as World).url === url ? r.body : undefined;
  }
  /** Looks again every so often, until it is stopped. */
  keepLooking(minutes = 10): () => void { const t = setInterval(() => void this.look(), minutes * 60_000); return () => clearInterval(t); }
  /** When each went up, for after a restart. */
  save(): [url: string, since: number][] { return [...this.#all].map(([url, d]) => [url, d.since]); }
  restore(since: [string, number][]) { for (const [url, at] of since) { const d = this.#all.get(url); if (d) d.since = at; } }
}
