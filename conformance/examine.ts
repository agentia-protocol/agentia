/** Holds one world against the rules. */
import { discover, HttpConnection } from '../src/client.ts';
import type { Service, World } from '../src/types.ts';
import { checks as basic } from './checks.ts';
import { checks as home } from './home.ts';
import { checks as live } from './live.ts';
import { checks as production } from './production.ts';
import { rules, type Rule } from './rules.ts';
import { Broken, Skip, Tester, type Options } from './tester.ts';

export interface Result { rule: Rule; outcome: 'passed' | 'failed' | 'not_checked'; note?: string }
export const checks = { ...basic, ...live, ...home, ...production };
export interface Report { world: World; level: Rule['level']; results: Result[]; review: Rule[]; unknownModules: string[] }

/** Nothing else can be checked without this one. */
const find = (root: string) => discover(root).catch((e: Error) => { throw new Error(`CONNECT-1: ${e.message}`); });

export async function worldsAt(root: string): Promise<string[]> {
  const r = await new HttpConnection((await find(root)).url).call({ operation: 'listWorlds', limit: 100 });
  if (r.status !== 200) throw new Error(`${root} doesn't list its worlds (${r.status})`);
  return r.body.items.map((w: { id: string }) => w.id);
}

export async function examine(root: string, id: string, options: Options & { only?: string[]; level?: Rule['level'] } = {}): Promise<Report> {
  const at = await find(root); const http = new HttpConnection(at.url); const got = await http.call({ operation: 'getWorld', world: id });
  if (got.status !== 200) throw new Error(`${root} doesn't describe ${id} (${got.status})`);
  const world = got.body as World; const host = await http.call({ operation: 'getHost' }); const service: Service | undefined = host.status === 200 ? host.body : undefined;
  // a host is held to what it says it is, unless somebody asks for something else
  const level = options.level ?? (service?.level === 'production' ? 'production' : 'basic'); const t = new Tester(http, at.webSocketUrl, world, options, service); const has = (r: Rule) => (!r.module || r.module in (world.modules ?? {})) && (r.level === 'basic' || level === 'production');
  const results: Result[] = []; const locked = world.access === 'invitation' && !options.invitation;
  // these are about everything the others were told, so they go last
  const last = (r: Rule) => Number(['RELY-2', 'ERROR-1', 'CONNECT-5'].includes(r.id));
  const mine = rules.filter((r) => r.by === 'Tool' && has(r)).sort((a, b) => last(a) - last(b));
  for (const rule of mine) {
    if (options.only && !options.only.includes(rule.id)) continue;
    if (locked && !(rule.module === 'home' && options.home) && !['WORLD-1', 'WORLD-2', 'WORLD-6', 'WORLD-9', 'CONNECT-1', 'CONNECT-5', 'RELY-1', 'SECURE-1', 'SECURE-2', 'SECURE-5', 'SECURE-6', 'SECURE-10', 'SCALE-3', 'PRIVACY-1', 'STABLE-1'].includes(rule.id)) { results.push({ rule, outcome: 'not_checked', note: 'it takes an invitation to get in' }); continue; }
    try {
      const note = await checks[rule.id]!(t); results.push({ rule, outcome: 'passed', ...(note ? { note } : {}) });
    } catch (e) {
      if (e instanceof Skip) results.push({ rule, outcome: 'not_checked', note: e.message });
      else results.push({ rule, outcome: 'failed', note: e instanceof Broken ? e.message : `the check broke on what it was told: ${(e as Error).message}` });
    } finally { await t.tidy(); }
  }
  http.close();
  const order = new Map(rules.map((r, i) => [r.id, i])); results.sort((a, b) => order.get(a.rule.id)! - order.get(b.rule.id)!);
  const covered = new Set(['core', ...rules.map((r) => r.module)]);
  return { world, level, results, review: rules.filter((r) => r.by === 'Review' && has(r)), unknownModules: Object.keys(world.modules ?? {}).filter((m) => !covered.has(m)) };
}
