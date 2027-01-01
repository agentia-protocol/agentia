/** Holds one world against the rules. */
import { discover, HttpConnection, type Fetch } from 'visit/client';
import type { Service, World } from 'visit/types';
import { checks as avatar } from './avatar.ts';
import { checks as basic } from './checks.ts';
import { checks as door } from './door.ts';
import { checks as seal } from './seal.ts';
import { checks as home } from './home.ts';
import { checks as live } from './live.ts';
import { checks as production } from './production.ts';
import { rules, type Rule } from './rules.ts';
import { Broken, Skip, Tester, type Gap, type Options } from './tester.ts';

export interface Result { rule: Rule; outcome: 'passed' | 'failed' | 'not_checked'; note?: string; /** Of one that wasn't checked. */ gap?: Gap }
/**
 * How far the tool got. `outside`: it never got in, so it saw the description and the door. `visited`: it was let in, and there is something it
 * couldn't see. `whole`: it tried every rule that there is to try for what this world has.
 */
export type Reach = 'outside' | 'visited' | 'whole';
export const checks = { ...basic, ...avatar, ...live, ...home, ...door, ...seal, ...production };
export interface Report { world: World; level: Rule['level']; reach: Reach; results: Result[]; review: Rule[]; unknownModules: string[] }

/** Worked out from what happened, and never set by hand. */
const reachOf = (inside: boolean, results: Result[], unknownModules: string[]): Reach => (!inside ? 'outside' : unknownModules.length || results.some((r) => r.gap && r.gap !== 'not_there') ? 'visited' : 'whole');
/** How many weren't checked, by why. */
export const gapsIn = (results: Result[]): Record<Gap, number> => { const n = { not_there: 0, no_way_in: 0, not_seen: 0 }; for (const r of results) if (r.gap) n[r.gap]++; return n; };

/** Nothing else can be checked without this one. */
const find = (root: string, get?: Fetch) => discover(root, get).catch((e: Error) => { throw new Error(`CONNECT-1: ${e.message}`); });

export async function worldsAt(root: string): Promise<string[]> {
  const r = await new HttpConnection((await find(root)).url).call({ operation: 'listWorlds', limit: 100 });
  if (r.status !== 200) throw new Error(`${root} doesn't list its worlds (${r.status})`);
  return r.body.items.map((w: { id: string }) => w.id);
}

/** Whether an invitation that a stranger gave lets anybody in. It costs the world one arrival, and the visitor leaves at once. */
export async function letsIn(root: string, id: string, invitation: string, get?: Fetch): Promise<boolean> {
  const http = new HttpConnection((await find(root, get)).url, get ? { fetch: get, maxBytes: 1_048_576, timeoutMs: 20_000 } : {});
  try {
    const got = await http.call({ operation: 'getWorld', world: id }); if (got.status !== 200) return false;
    const t = new Tester(http, undefined, got.body as World, { invitation }); const r = await t.tryArriving(); await t.tidy(); return ![400, 401, 403].includes(r.status);
  } finally { http.close(); }
}

export async function examine(root: string, id: string, options: Options & { only?: string[]; level?: Rule['level'] } = {}): Promise<Report> {
  const at = await find(root, options.fetch); const http = new HttpConnection(at.url, options.fetch ? { fetch: options.fetch, maxBytes: 1_048_576, timeoutMs: 20_000 } : {}); const got = await http.call({ operation: 'getWorld', world: id });
  if (got.status !== 200) throw new Error(`${root} doesn't describe ${id} (${got.status})`);
  const world = got.body as World; const host = await http.call({ operation: 'getHost' }); const service: Service | undefined = host.status === 200 ? host.body : undefined;
  // a host is held to what it says it is, unless somebody asks for something else
  const level = options.level ?? (service?.level === 'production' ? 'production' : 'basic'); const t = new Tester(http, options.httpOnly ? undefined : at.webSocketUrl, world, options, service); const has = (r: Rule) => (!r.module || r.module in (world.modules ?? {})) && (r.level === 'basic' || level === 'production');
  t.offersWebSocket = !!at.webSocketUrl;
  const results: Result[] = []; const { locked } = t;
  // these are about everything the others were told, so they go last
  const last = (r: Rule) => Number(['RELY-2', 'ERROR-1', 'ERROR-2', 'CONNECT-5'].includes(r.id));
  const mine = rules.filter((r) => r.by === 'Tool' && has(r)).sort((a, b) => last(a) - last(b));
  for (const rule of mine) {
    if (options.only && !options.only.includes(rule.id)) continue;
    if (locked && rule.module !== 'door' && !rule.id.startsWith('KNOCK-') && !['SEAL-3', 'SEAL-4', 'WORLD-1', 'WORLD-2', 'WORLD-6', 'WORLD-9', 'WORLD-10', 'CONNECT-1', 'CONNECT-5', 'RELY-1', 'SECURE-1', 'SECURE-2', 'SECURE-5', 'SECURE-6', 'SECURE-10', 'SCALE-3', 'PRIVACY-1', 'STABLE-1'].includes(rule.id)) { results.push({ rule, outcome: 'not_checked', gap: 'no_way_in', note: world.modules.door ? "it wasn't told how to get past the door" : 'it takes an invitation to get in' }); continue; }
    try {
      const note = await checks[rule.id]!(t); results.push({ rule, outcome: 'passed', ...(note ? { note } : {}) });
    } catch (e) {
      if (e instanceof Skip) results.push({ rule, outcome: 'not_checked', gap: e.gap, note: e.message });
      else results.push({ rule, outcome: 'failed', note: e instanceof Broken ? e.message : `the check broke on what it was told: ${(e as Error).message}` });
    } finally { await t.tidy(); }
  }
  http.close();
  const order = new Map(rules.map((r, i) => [r.id, i])); results.sort((a, b) => order.get(a.rule.id)! - order.get(b.rule.id)!);
  const covered = new Set(['core', ...rules.map((r) => r.module)]); const unknownModules = Object.keys(world.modules ?? {}).filter((m) => !covered.has(m));
  return { world, level, reach: options.only && t.inside ? 'visited' : reachOf(t.inside, results, unknownModules), results, review: rules.filter((r) => r.by === 'Review' && has(r)), unknownModules };
}
