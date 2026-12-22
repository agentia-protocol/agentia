/** Holds one world against the rules. */
import { discover, HttpConnection } from '../src/client.ts';
import type { World } from '../src/types.ts';
import { checks } from './checks.ts';
import { rules, type Rule } from './rules.ts';
import { Broken, Skip, Tester, type Options } from './tester.ts';

export interface Result { rule: Rule; outcome: 'passed' | 'failed' | 'not_checked'; note?: string }
export interface Report { world: World; results: Result[]; review: Rule[]; unknownModules: string[] }

/** Nothing else can be checked without this one. */
const find = (root: string) => discover(root).catch((e: Error) => { throw new Error(`CONNECT-1: ${e.message}`); });

export async function worldsAt(root: string): Promise<string[]> {
  const r = await new HttpConnection((await find(root)).url).call({ operation: 'listWorlds', limit: 100 });
  if (r.status !== 200) throw new Error(`${root} doesn't list its worlds (${r.status})`);
  return r.body.items.map((w: { id: string }) => w.id);
}

export async function examine(root: string, id: string, options: Options & { only?: string[] } = {}): Promise<Report> {
  const at = await find(root); const http = new HttpConnection(at.url); const got = await http.call({ operation: 'getWorld', world: id });
  if (got.status !== 200) throw new Error(`${root} doesn't describe ${id} (${got.status})`);
  const world = got.body as World; const t = new Tester(http, at.webSocketUrl, world, options); const has = (r: Rule) => !r.module || r.module in (world.modules ?? {});
  const results: Result[] = []; const locked = world.access === 'invitation' && !options.invitation;
  // CONNECT-5 is about everything the others were told, so it goes last
  const mine = rules.filter((r) => r.by === 'Tool' && has(r)).sort((a, b) => Number(a.id === 'CONNECT-5') - Number(b.id === 'CONNECT-5'));
  for (const rule of mine) {
    if (options.only && !options.only.includes(rule.id)) continue;
    if (locked && !['WORLD-1', 'WORLD-2', 'CONNECT-1', 'CONNECT-5'].includes(rule.id)) { results.push({ rule, outcome: 'not_checked', note: 'it takes an invitation to get in' }); continue; }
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
  return { world, results, review: rules.filter((r) => r.by === 'Review' && has(r)), unknownModules: Object.keys(world.modules ?? {}).filter((m) => !covered.has(m)) };
}
