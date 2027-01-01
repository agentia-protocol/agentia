/** Tests the checker for registries: it must pass the example, and catch a registry that breaks each rule. */
import { expect, test } from 'bun:test';
import { test as hold } from '../examples/registry/server.ts';
import { checks, examineRegistry } from 'visit-conformance/registry';
import { rules } from 'visit-conformance/rules';
import { Registry, type Listing, type RegistryOptions } from 'visit/registry';

interface Break {
  rule: string; how: string; options?: Partial<RegistryOptions>;
  /** Changes an answer, or gives another. */
  front?: (r: { status: number; body: any }, path: string, method: string, all: Registry) => { status: number; body: any } | void;
  /** Changes what is asked before it gets there. */
  asked?: (body: any) => any;
}
/** In place of the whole testing tool, which has tests of its own. It sees whether anybody can leave, and uses an invitation once. */
const quick: RegistryOptions['test'] = async (url, get, by) => {
  const come = (key?: string) => get(`${url}/visits`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID(), ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify({ character: { name: 'Checker' } }) });
  const r = await come(by?.invitation); const inside = r.status === 201; const b = await r.json() as { visit?: { id: string }; accessToken?: string };
  const left = inside ? await get(`${url}/visits/${b.visit!.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${b.accessToken}` } }) : undefined;
  return { passed: 9, notChecked: 3, failures: left && left.status !== 200 ? [{ rule: 'VISIT-7', note: 'leaving was refused' }] : [], reach: inside ? 'visited' : 'outside', gaps: inside ? { noWayIn: 0, notSeen: 1 } : { noWayIn: 3, notSeen: 0 } };
};
async function on<T>(b: Omit<Break, 'rule' | 'how'>, then: (url: string, sleep: (ms: number) => Promise<void>) => Promise<T>): Promise<T> {
  let registry!: Registry; let ahead = 0;
  const s = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: async (req) => {
    const { pathname } = new URL(req.url); const sent = req.method === 'POST' && b.asked ? new Request(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(b.asked(await req.json())) }) : req;
    const r = (await registry.handle(sent, '1.1.1.1'))!; const said = { status: r.status, body: await r.json() }; const to = b.front?.(said, pathname.replace('/v1/registry', ''), req.method, registry) ?? said; return Response.json(to.body, { status: to.status });
  } });
  const url = `http://127.0.0.1:${s.port}/v1/registry`; registry = new Registry({ url, name: 'Worlds', description: 'Any.', reach: { allowLocal: true, timeoutMs: 2000 }, now: () => Date.now() + ahead, log: () => {}, test: quick, ...b.options });
  try { return await then(url, async (ms) => { ahead += ms; }); } finally { registry.stop(); await s.stop(true); }
}
const listings = (body: any): Listing[] => body?.items ?? (body?.id && body.status ? [body] : []);
const edit = (change: (l: any) => void) => (r: { status: number; body: any }) => { for (const l of listings(r.body)) change(l); };
const breaks: Break[] = [
  { rule: 'REGISTRY-1', how: 'lists whatever it is shown', front: edit((l) => { if (l.reason === 'not_asked') { l.status = 'listed'; delete l.reason; l.world = { id: 'x', url: l.url, name: 'X', description: '', open: true, access: 'anyone', contentRating: 'general', allowedMinds: [], modules: [] }; l.check = { level: 'basic', passed: 1, notChecked: 0, checkedAt: l.createdAt }; l.readAt = l.createdAt; } }) },
  { rule: 'REGISTRY-2', how: 'never lets a world go', front: (() => { let last: any; return (r, path, method) => { if (path === '/listings' && method === 'GET') { if (r.body.items.length) last = r.body; else return { status: 200, body: last }; } }; })() },
  { rule: 'REGISTRY-3', how: 'tests nothing', options: { test: async (...a) => ({ ...(await quick(...a))!, failures: [] }) } },
  { rule: 'REGISTRY-4', how: 'puts it better than the world did', front: edit((l) => { if (l.world) l.world.description = 'The best world there is.'; }) },
  { rule: 'REGISTRY-4', how: 'says that it saw a locked world from the inside', options: { test: async (...a) => ({ ...(await quick(...a))!, reach: 'whole' }) } },
  { rule: 'REGISTRY-4', how: "doesn't say how far its test got", front: edit((l) => { delete l.check?.reach; }) },
  { rule: 'REGISTRY-5', how: "doesn't say which rule was broken", front: edit((l) => { delete l.failures; }) },
  { rule: 'REGISTRY-6', how: 'finds worlds for adults for everybody', front: (r, path, _m, all) => { if (path === '/listings' && r.body.items) r.body.items = ['general', 'mature'].flatMap((contentRating) => all.find(new URLSearchParams({ contentRating, limit: '100' })).items); } },
  { rule: 'REGISTRY-6', how: 'gives another order each time', front: (() => { let n = 0; return (r, path) => { if (path === '/listings' && r.body.items && n++ % 2) r.body.items.reverse(); }; })() },
  { rule: 'REGISTRY-7', how: 'says what there is inside its network', front: edit((l) => { if (l.reason === 'unreachable' && l.url.includes('//127.0.0.1/')) l.detail = 'Connection refused.'; }) },
  { rule: 'REGISTRY-8', how: 'takes a world out because of one report', options: { onReport: () => {} }, front: (r, path, method, all) => { if (path.endsWith('/reports') && method === 'POST') all.remove(all.get(path.split('/')[2]!).url); } },
  { rule: 'REGISTRY-8', how: 'says that somebody reads reports when nobody does', front: (r, path) => { if (path === '') r.body.takesReports = true; } },
  { rule: 'REGISTRY-10', how: 'shows the invitation', asked: (() => (b: any) => { if (b.invitation) shown = b.invitation; return b; })(), front: (r) => { if (r.body.detail && shown) r.body.detail += ` ${shown}`; } },
  { rule: 'REGISTRY-10', how: 'takes the invitation everywhere', options: { test: (() => { let key: string | undefined; return async (url, get, by) => { key ??= by?.invitation; for (let i = 0; i < 40 && !key; i++) { await Bun.sleep(25); } if (key) await get(url, { headers: { Authorization: `Bearer ${key}` } }); const r = await quick(url, get, by); return r; }; })() } },
  { rule: 'REGISTRY-11', how: 'lists a world that takes no people', front: edit((l) => { if (l.reason === 'not_for_everyone') { l.status = 'listed'; delete l.reason; delete l.detail; l.world = { id: 'x', url: l.url, name: 'X', description: '', open: true, access: 'anyone', contentRating: 'general', allowedMinds: ['ai'], modules: [] }; l.check = { level: 'basic', passed: 1, notChecked: 0, checkedAt: l.createdAt }; l.readAt = l.createdAt; } }) },
];
let shown: string | undefined;

test('every rule that is checked has a check, and a registry that breaks it', () => {
  const tool = rules.filter((r) => r.module === 'registry' && r.by === 'Tool').map((r) => r.id).sort(); expect(Object.keys(checks).sort()).toEqual(tool); expect([...new Set(breaks.map((b) => b.rule))].sort()).toEqual(tool);
});
for (const b of breaks) test.concurrent(`${b.rule}: catches a registry that ${b.how}`, async () => {
  const { results } = await on(b, (url, sleep) => examineRegistry(url, { sleep, patienceSeconds: 20 })); const r = results.find((x) => x.rule.id === b.rule)!;
  expect(`${r.rule.id} ${r.outcome}`).toBe(`${b.rule} failed`); expect(r.note).not.toContain('the check broke');
}, 30_000);
test('finds nothing wrong with the example, tested with the whole tool, and it takes its worlds out again', async () => {
  const { results } = await on({ options: { test: hold, onReport: () => {} } }, (url, sleep) => examineRegistry(url, { sleep }));
  expect(results.map((r) => `${r.rule.id} ${r.outcome}${r.outcome === 'passed' ? '' : `: ${r.note}`}`)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 10, 11].map((n) => `REGISTRY-${n} passed`));
}, 120_000);
test("says so when there is no registry, or it can't reach the tool's worlds", async () => {
  await expect(examineRegistry('http://127.0.0.1:9/v1/registry')).rejects.toThrow();
  await on({ options: { reach: {} } }, async (url) => { await expect(examineRegistry(url, { patienceSeconds: 20 })).rejects.toThrow("never came to the tool's worlds"); });
}, 30_000);
