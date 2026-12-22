/** Tests the testing tool: it must catch a host that breaks each rule, and pass worlds that are odd and correct. */
import { expect, test } from 'bun:test';
import { examine } from '../conformance/examine.ts';
import { checks } from '../conformance/checks.ts';
import { rules } from '../conformance/rules.ts';
import type { Options } from '../conformance/tester.ts';
import { visit } from '../examples/smallest/visitor.ts';
import { lampRoom } from '../examples/smallest/world.ts';
import { ferryLanding, nightLanding } from '../examples/text-world/game.ts';
import { CallError, Host, problem } from '../src/host.ts';
import { serve, type Hosting } from '../src/http.ts';
import type { Call, Reply, World } from '../src/types.ts';

const INVITATION = 'inv_for_testing_only_0123456789';
type Next = (c: Call) => Reply;
interface Break { rule: string; how: string; night?: boolean; world?: Partial<World>; options?: Options; call?: () => (c: Call, next: Next, id: string) => Reply; follow?: (real: Host) => Hosting['follow'] }
const no = (code: string, id: string) => problem(new CallError(code), id);
/** Changes the body of a good answer. */
const edit = (operations: string[], change: (body: any, c: Call) => void) => () => (c: Call, next: Next) => {
  const r = next(c); if (r.status >= 400 || !operations.includes(c.operation)) return r;
  const body = structuredClone(r.body); change(body, c); return { ...r, body };
};
const without = (...keys: (keyof Call)[]) => (c: Call) => Object.fromEntries(Object.entries(c).filter(([k]) => !keys.includes(k as keyof Call))) as unknown as Call;

const breaks: Break[] = [
  { rule: 'WORLD-1', how: 'leaves the world out of its list', call: edit(['listWorlds'], (b) => { b.items = []; }) },
  { rule: 'WORLD-2', how: "doesn't say who may arrive", call: edit(['getWorld'], (b) => { delete b.access; }) },
  { rule: 'WORLD-5', how: "doesn't say it needs a lantern", night: true, call: edit(['getWorld'], (b) => { delete b.modules['com.example/lantern'].required; }) },
  { rule: 'VISIT-1', how: 'demands to know the agent', call: () => (c, next, id) => (c.operation === 'createVisit' && !(c.body as any).agent ? no('invalid_request', id) : next(c)) },
  { rule: 'VISIT-2', how: 'agrees to anything', call: edit(['createVisit'], (b, c) => { Object.assign(b.visit.modules, (c.body as any).modules); }) },
  { rule: 'VISIT-3', how: 'forgets core', call: edit(['createVisit'], (b, c) => { if (!(c.body as any).modules?.core) delete b.visit.modules.core; }) },
  { rule: 'VISIT-4', how: 'lets everyone act', night: true, call: edit(['createVisit'], (b) => { b.visit.role = 'visitor'; }) },
  { rule: 'VISIT-5', how: 'ignores the key', call: () => (c, next) => next(c.operation === 'createVisit' ? without('idempotencyKey')(c) : c) },
  { rule: 'VISIT-6', how: 'takes a short key', call: () => (c, next) => next(c.operation === 'createVisit' && c.idempotencyKey ? { ...c, idempotencyKey: c.idempotencyKey.padEnd(30, 'x') } : c) },
  { rule: 'VISIT-6', how: 'gives the visit to whoever has the key', world: { access: 'invitation' }, options: { invitation: INVITATION }, call: () => { const seen = new Map<string, Reply>(); return (c, next) => { const k = c.operation === 'createVisit' ? c.idempotencyKey : undefined; if (!k) return next(c); if (!seen.has(k)) seen.set(k, next(c)); return seen.get(k)!; }; } },
  { rule: 'VISIT-7', how: "won't let anyone leave", call: () => (c, next, id) => (c.operation === 'endVisit' ? no('busy', id) : next(c)) },
  { rule: 'VISIT-8', how: 'calls leaving again an error', call: () => { const gone = new Set<string>(); return (c, next, id) => { if (c.operation !== 'endVisit') return next(c); if (gone.has(c.visit!)) return no('visit_ended', id); gone.add(c.visit!); return next(c); }; } },
  { rule: 'VISIT-9', how: "doesn't say why it ended", call: edit(['getVisit'], (b) => { delete b.endReason; }) },
  { rule: 'VISIT-10', how: 'shows the scene to somebody who left', call: () => { const last = new Map<string, Reply>(); return (c, next) => { const r = next(c); if (c.operation === 'createVisit' && r.status === 201) last.set(r.body.visit.id, { ...r, status: 200, body: r.body.scene }); return c.operation === 'getScene' && r.status === 410 ? last.get(c.visit!)! : r; }; } },
  { rule: 'VISIT-12', how: 'gives the wrong end', call: edit(['createVisit', 'getVisit'], (b) => { const v = b.visit ?? b; if (v.expiresAt) v.expiresAt = new Date(Date.parse(v.expiresAt) + 3_600_000).toISOString(); }) },
  { rule: 'VISIT-12', how: 'never puts the end off', call: () => { const at = new Map<string, string>(); return (c, next) => { const r = structuredClone(next(c)); if (c.operation === 'createVisit' && r.status === 201) at.set(r.body.visit.id, r.body.visit.expiresAt); if (c.operation === 'getVisit' && r.body.expiresAt) r.body.expiresAt = at.get(c.visit!); return r; }; } },
  { rule: 'VISIT-12', how: 'says 2 seconds and waits 600', call: edit(['getWorld', 'createVisit', 'getVisit'], (b) => { const v = b.visit ?? b; if (v.idleTimeoutSeconds) v.idleTimeoutSeconds = 2; if (v.expiresAt) v.expiresAt = new Date(Date.parse(v.expiresAt) - 598_000).toISOString(); }) },
  { rule: 'SCENE-1', how: 'says nothing about the place', call: edit(['getScene'], (b) => { b.summary = ' '; }) },
  { rule: 'SCENE-2', how: 'offers a visitor nothing', call: edit(['createVisit'], (b) => { b.scene.menu.items = []; }) },
  { rule: 'SCENE-2', how: "doesn't tell audience why", night: true, call: edit(['createVisit'], (b) => { delete b.scene.menu.emptyReason; }) },
  { rule: 'SCENE-3', how: 'offers talking to somebody without speech', call: edit(['createVisit'], (b) => { b.scene.menu.items.push({ number: 99, text: 'Say hello', action: { verb: 'say', arguments: { text: 'Hello' } } }); }) },
  { rule: 'SCENE-3', how: 'offers it on a being', call: edit(['getScene'], (b) => { b.beings?.[0]?.verbs?.push({ verb: 'say' }); }) },
  { rule: 'SCENE-5', how: 'gives a place to follow from that is too late', call: edit(['getScene'], (b) => { b.lastEventId = `evt_${Number(b.lastEventId.slice(4)) + 1}`; }) },
  { rule: 'ACTION-1', how: 'takes the number and ignores the menu', call: () => { const now = new Map<string, any>(); return (c, next) => { const b = c.body as any; const m = now.get(c.visit!); const r = next(c.operation === 'createAction' && b?.menuId && m ? { ...c, body: { menuId: m.id, item: Math.min(b.item, m.items.length) } } : c); const menu = r.body?.scene?.menu ?? r.body?.menu; if (menu) now.set(c.visit ?? r.body.visit.id, menu); return r; }; } },
  { rule: 'ACTION-2', how: 'says it did something it never heard of', call: edit(['createAction'], (b) => { if (b.code === 'unsupported_action') { b.status = 'done'; delete b.code; } }) },
  { rule: 'ACTION-3', how: 'counts a repeat again', call: () => { const seen = new Set<string>(); return (c, next) => { if (c.operation === 'createAction' && c.idempotencyKey) { if (seen.has(c.idempotencyKey)) next({ ...c, idempotencyKey: crypto.randomUUID() }); seen.add(c.idempotencyKey); } return next(c); }; } },
  { rule: 'ACTION-3', how: 'ignores the key', call: () => (c, next) => next(c.operation === 'createAction' ? without('idempotencyKey')(c) : c) },
  { rule: 'ACTION-4', how: 'gives the first answer to a different question', call: () => { const seen = new Map<string, Reply>(); return (c, next) => { const r = next(c); if (c.operation !== 'createAction' || !c.idempotencyKey) return r; if (r.status === 409) return seen.get(c.idempotencyKey)!; seen.set(c.idempotencyKey, r); return r; }; } },
  { rule: 'ACTION-7', how: 'gives audience some other reason', night: true, call: edit(['createAction'], (b) => { if (b.code === 'audience_only') b.code = 'not_permitted'; }) },
  { rule: 'ACTION-8', how: 'forgets what was done', call: () => (c, next, id) => (c.operation === 'getAction' ? no('not_found', id) : next(c)) },
  { rule: 'EVENT-1', how: "doesn't say who spoke", call: edit(['listEvents'], (b) => { for (const e of b.items) delete e.source; }) },
  { rule: 'EVENT-2', how: 'gives the newest first', call: edit(['listEvents'], (b) => { b.items.reverse(); }) },
  { rule: 'EVENT-2', how: 'starts again whatever the visitor asks for', call: () => (c, next) => next(c.operation === 'listEvents' && c.limit === 100 ? { ...c, cursor: 'evt_0' } : c) },
  { rule: 'CONNECT-2', how: 'answers differently the second time', call: () => { let n = 0; return (c, next, id) => (c.world === 'never-was' && n++ % 2 ? no('unauthorized', id) : next(c)); } },
  { rule: 'CONNECT-3', how: 'ends the visit with the connection', follow: (real) => (c, to, id) => { const f = real.follow(c, to, id); return { ...f, stop: () => { f.stop(); real.remove(c.visit!); } }; } },
  { rule: 'CONNECT-4', how: 'makes up a code', call: () => (c, next) => { const r = next(c); return r.body?.code === 'not_found' ? { ...r, body: { ...r.body, code: 'nope' } } : r; } },
  { rule: 'CONNECT-4', how: 'gives another request id', call: () => (c, next) => { const r = next(c); return r.status >= 400 ? { ...r, body: { ...r.body, requestId: 'req_other' } } : r; } },
  { rule: 'CONNECT-5', how: 'writes the time in words', call: edit(['createVisit'], (b) => { b.scene.createdAt = 'yesterday'; }) },
  { rule: 'SAFE-4', how: 'takes any token', call: () => { const of = new Map<string, string>(); return (c, next) => { const r = next(c.visit && of.has(c.visit) ? { ...c, credential: of.get(c.visit) } : c); if (c.operation === 'createVisit' && r.status === 201) of.set(r.body.visit.id, r.body.accessToken); return r; }; } },
  { rule: 'SAFE-8', how: "turns away what it doesn't know", call: () => (c, next, id) => (c.operation === 'createVisit' && 'comingLater' in (c.body as object) ? no('invalid_request', id) : next(c)) },
  { rule: 'SPEECH-1', how: "doesn't say how much is left", call: edit(['createAction'], (b) => { delete b.remainingAllowance; }) },
  { rule: 'SPEECH-2', how: 'cuts it short', call: () => (c, next) => { const b = structuredClone(c.body) as any; if (typeof b?.arguments?.text === 'string') b.arguments.text = b.arguments.text.slice(0, 400).trim(); return next({ ...c, body: b }); } },
  { rule: 'INTENTS-1', how: "takes a kind it doesn't list", world: { modules: { core: { version: '1.0' }, intents: { version: '0.2', kinds: ['look', 'keep'] } } }, call: edit(['createAction'], (b, c) => { if ((c.body as any).verb === 'try') { b.status = 'done'; delete b.code; } }) },
  { rule: 'INTENTS-6', how: 'cuts it short', call: () => (c, next) => { const b = structuredClone(c.body) as any; if (b?.verb === 'try') b.arguments.text = b.arguments.text.slice(0, 400); return next({ ...c, body: b }); } },
  { rule: 'INTENTS-2', how: "doesn't stop", call: () => (c, next) => next(c.operation === 'stopAction' ? { ...c, operation: 'getAction' } : c) },
];

async function on<T>(b: Omit<Break, 'rule' | 'how'>, then: (url: string, world: string) => Promise<T>): Promise<T> {
  const game = (b.night ? nightLanding : ferryLanding)({ pace: 0.05, ...(b.world ? { world: b.world } : {}) }); const real = new Host([game], { invitations: { [INVITATION]: 'Somebody' }, log: () => {} }); const call = b.call?.();
  const s = serve({ service: real.service, tick: () => real.tick(), follow: b.follow?.(real) ?? real.follow.bind(real), call: (c, id = 'req_none') => (call ? { ...call(c, (x) => real.call(x, id), id), requestId: id } : real.call(c, id)) }, { tickMs: 10 });
  try { return await then(s.url, game.world.id); } finally { await s.stop(); }
}

test('every rule the tool checks has a check, and a host that breaks it', () => {
  const tool = rules.filter((r) => r.by === 'Tool' && r.level === 'basic').map((r) => r.id).sort();
  expect(Object.keys(checks).sort()).toEqual(tool);
  expect([...new Set([...breaks.map((b) => b.rule), 'CONNECT-1'])].sort()).toEqual(tool);
});
for (const b of breaks) test.concurrent(`${b.rule}: catches a host that ${b.how}`, async () => {
  const { results } = await on(b, (url, w) => examine(url, w, { ...b.options, only: [b.rule] }));
  if (process.env.SHOW) console.log(`${b.rule} | ${b.how} | ${results[0]!.note}`);
  expect(results.map((r) => `${r.rule.id} ${r.outcome}`)).toEqual([`${b.rule} failed`]);
  // it has to be the check that says so, and not something falling over
  expect(results[0]!.note).not.toContain('the check broke');
}, 30_000);
test('CONNECT-1: catches a host with no way in', async () => {
  const s = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('hello') });
  try { await expect(examine(`http://127.0.0.1:${s.port}`, 'landing')).rejects.toThrow('CONNECT-1'); } finally { await s.stop(true); }
});

const core = ferryLanding().world.modules.core!;
const odd: [string, Omit<Break, 'rule' | 'how'>][] = [
  ['the landing', {}], ['the landing at night', { night: true }], ['a world by invitation', { world: { access: 'invitation' }, options: { invitation: INVITATION } }], ['a world with only core', { world: { modules: { core } } }],
  ['a world that takes no try', { world: { modules: { core, intents: { version: '0.2', kinds: ['look', 'keep'] } } } }], ['a world with room for one', { world: { maxVisitors: 1 } }], ['a world that ends idle visits in 2 seconds', { world: { idleTimeoutSeconds: 2 } }], ['a world with short visits', { world: { maxVisitSeconds: 30 } }],
  ['a world by invitation, from outside', { world: { access: 'invitation' } }], ['a world that is closed', { world: { open: false } }],
];
for (const [name, b] of odd) test.concurrent(`finds nothing wrong with ${name}`, async () => {
  const { results } = await on(b, (url, w) => examine(url, w, b.options));
  expect(results.filter((r) => r.outcome === 'failed').map((r) => `${r.rule.id}: ${r.note}`)).toEqual([]);
}, 60_000);

test('the smallest world and the smallest visitor, from the guides', async () => {
  const s = serve(new Host([lampRoom]), { tickMs: 10 });
  try {
    expect(await visit(s.url)).toEqual(["You're in a small room. The lamp is off.", 'Turn the lamp on: Click. The lamp is on.', 'You left the lamp on.']);
    expect((await examine(s.url, 'lamp-room')).results.filter((r) => r.outcome === 'failed')).toEqual([]);
  } finally { await s.stop(); }
}, 30_000);
