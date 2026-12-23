/**
 * The doors of a corridor: a list of worlds, and what each says of itself. It looks at every one again now and then, so what is on a door is what the
 * world said when it was last asked. It only ever asks for a world's public description. It never knocks, and it never goes in.
 */
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { HttpConnection } from 'visit/client';
import { plain } from 'visit/host';
import { openFetch, type Where } from 'visit/reach';
import { readLink } from 'visit/runner';
import { faults } from 'visit/schemas';
import type { DoorLook, DoorModel, World } from 'visit/types';
import { shapeOf, type Shape } from './shape.ts';

/** A door, as whoever runs the corridor puts it up. */
export interface Hanging {
  /** The world's full address. */
  url: string;
  /** Straight to its own wing, and not to the new one first. */
  settled?: boolean;
  /** In no search: you have to walk past it. For an owner who asks for that. */
  unmarked?: boolean;
  /** Up only while the world says that it is for everybody, and not for adults. */
  general?: boolean;
}
export interface Door extends Hanging { id: string; name: string; /** When it went up. */ since: number; world: World; /** When the world last answered. */ answeredAt: number; /** It didn't, the last time it was asked. */ dark: boolean; /** What the world says its door looks like. */ look?: DoorLook; /** Of the door's file, if it has a good one: the corridor's own copy, and nothing but its shape. */ shape?: Shape & { sha256: string } }
export interface DoorsOptions {
  /** The corridor's own address, so that no door leads back into the hall it is in. */
  self?: string;
  now?: () => number;
  /** Which addresses may be asked. Left out: only the public internet. */
  reach?: Where;
  log?: (line: string) => void;
}
const DAY = 86_400_000; const AT_ONCE = 8;
const idOf = (url: string) => `door_${new Bun.CryptoHasher('sha256').update(url).digest('hex').slice(0, 12)}`;

export function checkHangings(v: unknown): Hanging[] {
  if (!Array.isArray(v)) throw new Error('The doors are a list, each with a url');
  const seen = new Set<string>();
  return v.map((x) => {
    const { url, settled, unmarked, general, ...more } = (x ?? {}) as Hanging & Record<string, unknown>; const odd = Object.keys(more)[0]; if (odd) throw new Error(`A door has no ${odd}. It has: url, settled, unmarked, general`);
    if (typeof url !== 'string' || faults('core#WorldUrl', url).length || !readLink(url) || readLink(url)!.invitation) throw new Error(`${JSON.stringify(url)} isn't the full address of a world, with /worlds/ in it and no key`);
    for (const [k, b] of Object.entries({ settled, unmarked, general })) if (b !== undefined && typeof b !== 'boolean') throw new Error(`${k} is true or false`);
    if (seen.has(url)) throw new Error(`${url} is on the list twice`); seen.add(url);
    return { url, ...(settled ? { settled } : {}), ...(unmarked ? { unmarked } : {}), ...(general ? { general } : {}) };
  });
}

export const readDoors = (file: string): Hanging[] => checkHangings(parse(readFileSync(file, 'utf8')));

type Kept = Hanging & Partial<Pick<Door, 'world' | 'answeredAt' | 'look' | 'shape'>> & { since: number; dark: boolean; /** The file that was no good, so that it isn't read again each time. */ bad?: string };
export class Doors {
  readonly #all = new Map<string, Kept>(); readonly #plain = new Set<string>();
  readonly #now: () => number; readonly #get: ReturnType<typeof openFetch>;
  constructor(list: Hanging[], readonly options: DoorsOptions = {}) {
    this.#now = options.now ?? Date.now; this.#get = openFetch({ timeoutMs: 8000, ...options.reach });
    for (const h of checkHangings(list)) this.#all.set(h.url, { ...h, since: this.#now(), dark: false });
  }
  /** The ones that are up: a world that has said it may be listed, and has answered within a day. */
  up({ asTheySay = false }: { /** The plain ones too, as their worlds would have them. For whoever looks at reports. */ asTheySay?: boolean } = {}): Door[] {
    return [...this.#all.values()].flatMap(({ world, answeredAt, look, shape, ...d }) => {
      if (!world || world.listed === false || (d.general && world.ruleCard.contentRating !== 'general') || this.#now() - answeredAt! >= DAY) return [];
      return [{ ...d, ...(this.#plain.has(d.url) && !asTheySay ? {} : { ...(look ? { look } : {}), ...(shape ? { shape } : {}) }), world, answeredAt: answeredAt!, id: idOf(d.url), name: plain(world.name) && world.name.trim() ? world.name.trim() : `A door to ${new URL(d.url).host}` }];
    });
  }
  /** Asks one that isn't up yet. Says why it can't be, or nothing. */
  async wrongWith(h: Hanging): Promise<string | undefined> { return this.#why(await this.#fresh(h)); }
  async #fresh(h: Hanging): Promise<Kept> { const [one] = checkHangings([h]); const d: Kept = { ...one!, since: this.#now(), dark: false }; await this.#look(d); return d; }
  #why({ world, general }: Kept) {
    return !world ? 'It didn’t answer properly at that address.' : world.listed === false ? 'It says that it isn’t to be listed (`listed: false`).' : general && world.ruleCard.contentRating !== 'general' ? 'It says that it is for adults, and there are no doors for those yet.' : undefined;
  }
  /** Puts one more up, once its world has been asked. Says why not, or nothing if it is up. */
  async put(h: Hanging): Promise<string | undefined> {
    const d = await this.#fresh(h); const why = this.#why(d); if (!why && !this.#all.has(h.url)) this.#all.set(h.url, d); return why;
  }
  /** Puts one up that is asked with the others, the next time they are. */
  add(h: Hanging) { const [one] = checkHangings([h]); if (!this.#all.has(h.url)) this.#all.set(h.url, { ...one!, since: this.#now(), dark: false }); }
  /** A plain door, whatever its world says it looks like. */
  plainly(url: string, yes: boolean) { if (yes) this.#plain.add(url); else this.#plain.delete(url); }
  /** Changes when the world says that its door looks otherwise. */
  markOf(url: string): string { const d = this.#all.get(url); return new Bun.CryptoHasher('sha256').update(JSON.stringify([d?.look ?? null, d?.shape?.sha256 ?? null])).digest('hex'); }
  drop(url: string) { this.#all.delete(url); }
  /** Asks every world what it is now. One that doesn't answer goes dark, whatever the reason. */
  async look(): Promise<void> {
    const todo = [...this.#all.values()];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let d = todo.shift(); d; d = todo.shift()) await this.#look(d);
    }));
  }
  async #look(d: Kept): Promise<void> {
    const world = await this.#ask(d.url).catch(() => undefined);
    if (!world) { d.dark = true; return; }
    const { look, model } = await this.#outside(d.url).catch(() => ({}) as { look?: DoorLook; model?: DoorModel }); let shape = model && d.shape?.sha256 === model.sha256 ? d.shape : undefined;
    if (model && !shape && d.bad !== model.sha256) try { shape = await this.#copy(d.url, model); } catch (e) { d.bad = model.sha256; this.options.log?.(`${d.url}: ${(e as Error).message}`); }
    Object.assign(d, { world, look, shape, answeredAt: this.#now(), dark: false });
  }
  async #ask(url: string): Promise<World | undefined> {
    if (url === this.options.self) return undefined;
    const { address, world: id } = readLink(url)!; const r = await new HttpConnection(address, { maxBytes: 65_536, timeoutMs: 8000, fetch: this.#get }).call({ operation: 'getWorld', world: id });
    // WORLD-8: a world that gives another address as its own isn't the one on the list
    return r.status === 200 && !faults('core#World', r.body).length && (r.body as World).url === url ? r.body : undefined;
  }
  /** What it looks like. A door that says it wrong has a plain one. */
  async #outside(url: string): Promise<{ look?: DoorLook; model?: DoorModel }> {
    const { address, world: id } = readLink(url)!; const r = await new HttpConnection(address, { maxBytes: 65_536, timeoutMs: 8000, fetch: this.#get }).call({ operation: 'getDoor', world: id }); if (r.status !== 200 || faults('door#Door', r.body).length) return {};
    const { look, model } = r.body as { look?: DoorLook; model?: DoorModel }; if (!look || (look.description !== undefined && !plain(look.description))) return {}; return { look, ...(model ? { model } : {}) };
  }
  /** Fetched once, from the world's own address, and held to what the world said of it (PLACES-6). */
  async #copy(url: string, { url: from, bytes, sha256 }: DoorModel): Promise<Door['shape']> {
    if (new URL(from).origin !== new URL(url).origin) throw new Error("the door's file isn't at the world's own address"); const r = await this.#get(from, { signal: AbortSignal.timeout(15_000) }); if (r.status !== 200) throw new Error(`the door's file can't be read (${r.status})`);
    const parts: Uint8Array[] = []; let size = 0; for await (const p of r.body as unknown as AsyncIterable<Uint8Array>) { size += p.length; if (size > bytes) break; parts.push(p); }
    const file = Buffer.concat(parts); if (size !== bytes || new Bun.CryptoHasher('sha256').update(file).digest('hex') !== sha256) throw new Error("the door's file isn't the one that the world describes"); return { ...shapeOf(file), sha256 };
  }
  /** Looks again every so often, until it is stopped. */
  keepLooking(minutes = 10): () => void { const t = setInterval(() => void this.look(), minutes * 60_000); return () => clearInterval(t); }
  /** When each went up, for after a restart. */
  save(): [url: string, since: number][] { return [...this.#all].map(([url, d]) => [url, d.since]); }
  restore(since: [string, number][]) { for (const [url, at] of since) { const d = this.#all.get(url); if (d) d.since = at; } }
}
