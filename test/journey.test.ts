/** The way the guide sends people (scripts/journey.ts), at worlds on this machine: that it notices when it leads nowhere. */
import { afterAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { lampRoom } from '../examples/smallest/world.ts';
import { fromGuide, GUIDE, journey } from '../scripts/journey.ts';
import { Host } from 'visit/host';
import { serve } from 'visit/http';
import { Registry } from 'visit/registry';
import { Runner } from 'visit/runner';
import type { World } from 'visit/types';

const stops: (() => unknown)[] = []; afterAll(async () => { for (const s of stops.reverse()) await s(); });
const local = { reach: { allowLocal: true }, sleep: async () => {} };
/** A registry with these worlds in it. */
async function listed(...worlds: Partial<World>[]) {
  let registry!: Registry; const asked: URLSearchParams[] = [];
  const s = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: async (r) => { asked.push(new URL(r.url).searchParams); return (await registry.handle(r, 'x'))!; } }); stops.push(() => s.stop(true)); const url = `http://127.0.0.1:${s.port}/v1/registry`;
  registry = new Registry({ url, name: 'Worlds', description: 'Any.', reach: { allowLocal: true }, test: async () => ({ passed: 30, notChecked: 4, failures: [], reach: 'visited', gaps: { noWayIn: 0, notSeen: 3 } }) }); stops.push(() => registry.stop());
  const host = serve(new Host(worlds.map((w, i) => ({ ...lampRoom, world: { ...lampRoom.world, id: `room-${i}`, name: `Room ${i}`, registries: [url], ...w } })), { log: () => {} })); stops.push(() => host.stop());
  worlds.forEach((_, i) => registry.look(`${host.url}/v1/worlds/room-${i}`)); await registry.idle(); asked.length = 0;
  return { url, asked };
}
const card = lampRoom.world.ruleCard; const watched = { ...card, audience: { access: 'public', recorded: true } } as World['ruleCard'];
const guide = fromGuide(readFileSync(GUIDE, 'utf8'));

test('the guide says what to write and what to ask, and this is it', () => {
  expect(guide.question.split(' ').length).toBeGreaterThan(1); expect(guide.visitor).toMatchObject({ registry: 'https://doorhop.dev/v1/registry', limits: { wander: 'open' } });
  expect(() => fromGuide('Something else.')).toThrow('no longer says');
});
test('words that no world says of itself still lead somewhere, and into it', async () => {
  const { url, asked } = await listed({}, { ruleCard: watched }); const j = await journey({ ...guide.visitor, registry: url }, guide.question, { ...local, enter: true });
  expect(j).toMatchObject({ found: 2, problems: [] }); expect(j.open).toContain('Room 0'); expect(j.visited).toBeDefined(); expect(asked.map((q) => q.get('q'))).toEqual([guide.question, null]);
});
test('it notices a registry with nothing in it, and one with nowhere to go', async () => {
  const none = await listed(); expect((await journey({ ...guide.visitor, registry: none.url }, guide.question, local)).problems[0]).toContain('shown no world');
  const shut = await listed({ access: 'invitation' }, { ruleCard: { ...card, contentRating: 'general', conflict: 'open' } }); const j = await journey({ ...guide.visitor, registry: shut.url }, guide.question, { ...local, enter: true });
  expect(j.open).toEqual([]); expect(j.visited).toBeUndefined(); expect(j.problems).toEqual(['found worlds, and may go into none of them']); expect(j.closed.find((c) => c.name === 'Room 1')!.why).toContain('with `conflict` under `allow`');
});
test('looking wider: only when nothing fits, once, never past the allowance, and it says so', async () => {
  const { url, asked } = await listed({ goodFor: ['talking'] }, {}); const at = (limits: object) => { const r = new Runner({ registry: url, limits: { wander: 'look', ...limits } }, local); stops.push(() => r.close()); return r; };
  const fits = await at({}).use('find', { goodFor: 'talking' }); expect(fits.text).toContain('"Room 0"'); expect(fits.text).not.toContain('"Room 1"'); expect(fits.text).not.toContain('instead'); expect(asked.length).toBe(1);
  const wider = await at({}).use('find', { kind: 'tavern' }); expect(wider.text).toContain('No world there says all of that of itself.'); expect(wider.text).toContain('"Room 1"'); expect(asked.length).toBe(3); expect(asked[2]!.has('kind')).toBe(false);
  expect((await at({ actions: 1 }).use('find', { kind: 'tavern' })).text).toContain('no such world'); expect(asked.length).toBe(4);
});
