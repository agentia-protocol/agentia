/** Tests the Production checks: a host that breaks each rule, and hosts that are unusual and correct. */
import { expect, test } from 'bun:test';
import { decodeJwt } from 'jose';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { examine } from 'visit-conformance/examine';
import { checks } from 'visit-conformance/production';
import { rules } from 'visit-conformance/rules';
import type { Options } from 'visit-conformance/tester';
import { openIssuer } from '../examples/production/issuer.ts';
import { ferryLanding } from '../examples/text-world/game.ts';
import { CallError, Host, problem, type Game, type HostOptions } from 'visit/host';
import { serve, type Hosting, type ServeOptions } from 'visit/http';
import { SCOPES, trust, type Authorizer } from 'visit/oauth';
import { SqliteStore } from 'visit/store';
import type { Call, Reply, Service, World } from 'visit/types';

type Next = (c: Call) => Reply;
interface Setup {
  world?: Partial<World>; options?: Options; host?: HostOptions; game?: (g: Game) => Game; serve?: ServeOptions; oauth?: (real: Authorizer, jwks: string) => Authorizer;
  call?: () => (c: Call, next: Next, id: string) => Reply; /** Stands between the host and everybody. */ front?: (r: Response, req: Request) => Response | Promise<Response>;
  /** What a restart loses. */ loses?: 'data' | 'secrets'; address?: (port: number) => string; patience?: number;
}
interface Break extends Setup { rule: string; how: string; with?: string[] }
const no = (code: string, id: string) => problem(new CallError(code), id);
const edit = (operations: string[], change: (body: any, c: Call) => void) => () => (c: Call, next: Next) => { const r = next(c); if (r.status >= 400 || !operations.includes(c.operation)) return r; const body = structuredClone(r.body); change(body, c); return { ...r, body }; };
const headers = (change: (h: Headers) => void) => (r: Response) => { const h = new Headers(r.headers); change(h); return new Response(r.body, { status: r.status, headers: h }); };
const forgetful = (g: Game): Game => ({ ...g, save: undefined, restore: undefined });
const DAY = 86_400_000; const KEY = 'inv_for_testing_only_0123456789';
const retiring = { deprecatedAt: new Date(Date.now() - DAY), retiresAt: new Date(Date.now() + 200 * DAY), moreUrl: 'https://host.example/retiring' };

const breaks: Break[] = [
  { rule: 'RELY-1', how: 'says it is Basic', call: edit(['getHost'], (b) => { b.level = 'basic'; }) },
  { rule: 'RELY-1', how: 'takes bigger bodies than it says', call: edit(['getHost'], (b) => { b.limits.bodyBytes = 1024; }) },
  { rule: 'RELY-2', how: 'is slower than it says', call: edit(['getHost'], (b) => { b.timeouts.callSeconds = 0.00001; }) },
  { rule: 'RELY-2', how: 'lets a stream go quiet', call: edit(['getHost'], (b) => { b.timeouts.streamSilenceSeconds = 1; }) },
  { rule: 'RELY-3', how: 'loses everything in a restart', loses: 'data' },
  { rule: 'RELY-3', how: 'says visits carry on, and ends them', game: forgetful, call: edit(['getHost'], (b) => { b.restart = 'visits_carry_on'; }) },
  { rule: 'RELY-3', how: "can't give the same token after a restart", loses: 'secrets' },
  { rule: 'RELY-4', how: 'leaves what was cut off pending', call: edit(['getAction'], (b) => { b.status = 'pending'; }), options: { patienceSeconds: 1 } },
  { rule: 'SECURE-1', how: "doesn't use HTTPS", address: (port) => `http://[::ffff:127.0.0.1]:${port}` },
  { rule: 'SECURE-2', how: "doesn't say where to sign in", front: headers((h) => h.delete('www-authenticate')) },
  { rule: 'SECURE-2', how: "gives the metadata of another API", front: async (r, req) => (req.url.includes('oauth-protected-resource') ? Response.json({ ...(await r.json() as object), resource: 'https://somewhere-else.example/v1' }) : r) },
  { rule: 'SECURE-3', how: 'reads a token and checks nothing', oauth: (real) => ({ ...real, verify: async (t) => { const c = decodeJwt(t); return { issuer: real.issuer, subject: c.sub!, clientId: String(c.client_id), scopes: String(c.scope).split(' ') }; } }) },
  { rule: 'SECURE-3', how: 'takes a token meant for another API', oauth: (real, jwksUrl) => ({ ...real, verify: async (t) => (await real.verify(t)) ?? trust({ issuer: real.issuer, jwksUrl })('https://somewhere-else.example/v1').verify(t) }) },
  { rule: 'SECURE-4', how: 'lets any token do anything', oauth: (real) => ({ ...real, verify: async (t) => { const p = await real.verify(t); return p && { ...p, scopes: SCOPES }; } }) },
  { rule: 'SECURE-4', how: 'names the wrong scope', call: () => (c, next) => { const r = next(c); return r.body?.requiredScope ? { ...r, body: { ...r.body, requiredScope: 'everything' } } : r; } },
  { rule: 'SECURE-5', how: 'locks people out while the key is changed', call: () => (c, next) => { if (c.operation !== 'createInvitationKey') return next(c); const r = next({ ...c, body: {} }); return { ...r, body: { ...r.body, previousKeyExpiresAt: new Date(Date.now() + 3000).toISOString() } }; } },
  { rule: 'SECURE-5', how: 'never stops the old key', call: () => (c, next) => { const s = (c.body as any)?.overlapSeconds; if (c.operation !== 'createInvitationKey' || !s) return next(c); const r = next({ ...c, body: { overlapSeconds: 600 } }); return { ...r, body: { ...r.body, previousKeyExpiresAt: new Date(Date.now() + s * 1000).toISOString() } }; } },
  { rule: 'SECURE-6', how: 'says revoked, and lets them in', call: () => (c, next) => { if (c.operation !== 'revokeInvitation') return next(c); const r = next({ ...c, operation: 'getInvitation' }); return { ...r, body: { ...r.body, status: 'revoked' } }; } },
  { rule: 'SECURE-6', how: 'lets whoever is inside stay', call: edit(['getVisit'], (b) => { if (b.endReason !== 'removed') return; b.status = 'active'; b.expiresAt = b.endedAt; delete b.endReason; delete b.endedAt; }) },
  { rule: 'SECURE-6', how: 'says they left by themselves', call: edit(['getVisit'], (b) => { if (b.endReason === 'removed') b.endReason = 'left'; }) },
  { rule: 'SECURE-10', how: 'lets in anybody who can sign in', world: { access: 'invitation' }, call: () => (c, next) => next(c.principal ? { ...c, principal: { ...c.principal, invited: true } } : c) },
  { rule: 'SECURE-10', how: 'takes a token for another world', oauth: (real, jwksUrl) => ({ ...real, verify: (t, w) => trust({ issuer: real.issuer, jwksUrl })(String(decodeJwt(t).aud)).verify(t, w) }) },
  { rule: 'SECURE-10', how: "doesn't take a token for one world", oauth: (real) => ({ ...real, verify: (t) => real.verify(t) }) },
  { rule: 'ERROR-1', how: 'answers with a status nobody was told about', with: ['WORLD-1'], call: () => (c, next) => { const r = next(c); return c.operation === 'listWorlds' ? { ...r, status: 206 } : r; } },
  { rule: 'ERROR-2', how: 'sends its stack trace', call: () => (c, next) => { const r = next(c); return r.status === 400 ? { ...r, body: { ...r.body, detail: `TypeError: x is undefined\n    at read (/srv/host/visits.ts:12:7)` } } : r; } },
  { rule: 'ERROR-2', how: 'shows its query', call: () => (c, next) => { const r = next(c); return r.status >= 400 ? { ...r, body: { ...r.body, detail: 'no rows: SELECT * FROM visits WHERE id = ?' } } : r; } },
  { rule: 'SCALE-1', how: "doesn't say how much is left", call: () => (c, next) => { const { rate: _, ...r } = next(c); return r; } },
  { rule: 'SCALE-1', how: 'says two different limits', call: edit(['getHost'], (b) => { b.limits.visitCallsPerMinute += 1; }) },
  { rule: 'SCALE-2', how: 'never says stop', host: { limits: { visitCallsPerMinute: 100_000 } }, call: edit(['getHost'], (b) => { b.limits.visitCallsPerMinute = 40; }) },
  { rule: 'SCALE-2', how: "won't let anyone leave over the limit", call: () => { let over = false; return (c, next, id) => { if (c.operation === 'endVisit' && over) return no('rate_limited', id); const r = next(c); over ||= r.status === 429; return r; }; } },
  { rule: 'SCALE-3', how: 'has no ETag', front: headers((h) => h.delete('etag')) },
  { rule: 'SCALE-4', how: 'loses one between pages', call: edit(['listActions'], (b, c) => { if (c.cursor) b.items.shift(); }) },
  { rule: 'SCALE-4', how: 'gives one twice', call: () => { let last: unknown; return (c, next) => { const r = next(c); if (c.operation !== 'listInvitations' || r.status !== 200) return r; const items = c.cursor && last ? [last, ...r.body.items.slice(0, 1)] : r.body.items; last = r.body.items.at(-1); return { ...r, body: { ...r.body, items } }; }; } },
  { rule: 'SCALE-4', how: 'takes any cursor', call: () => (c, next) => { const { cursor, ...rest } = c; return next(cursor === 'made-up' ? rest : c); } },
  { rule: 'AUDIT-1', how: 'leaves out what failed', call: edit(['listAuditRecords'], (b) => { b.items = b.items.filter((i: any) => i.outcome !== 'failed'); }) },
  { rule: 'AUDIT-1', how: "doesn't say who", call: edit(['listAuditRecords'], (b) => { for (const i of b.items) i.actor = { role: 'unknown' }; }) },
  { rule: 'AUDIT-2', how: 'writes down what was said', call: () => { let said: unknown; return (c, next) => { if (c.operation === 'createAction') said = c.body; const r = next(c); return c.operation === 'listAuditRecords' && r.status === 200 ? { ...r, body: { ...r.body, items: r.body.items.map((i: object) => ({ ...i, request: said })) } } : r; }; } },
  { rule: 'AUDIT-2', how: 'writes down tokens', call: () => { let used: unknown; return (c, next) => { if (c.operation === 'createAction') used = c.credential; const r = next(c); return c.operation === 'listAuditRecords' && r.status === 200 ? { ...r, body: { ...r.body, items: r.body.items.map((i: object) => ({ ...i, credential: used })) } } : r; }; } },
  { rule: 'AUDIT-3', how: 'lets records be deleted', front: (r, req) => (req.method === 'DELETE' && req.url.includes('/audit-records') ? new Response(null, { status: 204 }) : r) },
  { rule: 'TRACE-1', how: 'drops the trace', call: () => (c, next) => { const { traceparent: _, ...rest } = c; return next(rest); } },
  { rule: 'PRIVACY-1', how: 'says it keeps nothing', world: { ruleCard: ferryLanding().world.ruleCard } },
  { rule: 'PRIVACY-2', how: 'leaves out what was asked for', call: edit(['getVisitRecord'], (b) => { b.actions = []; }) },
  { rule: 'PRIVACY-2', how: "doesn't offer it", call: () => (c, next, id) => (c.operation === 'getVisitRecord' ? no('not_found', id) : next(c)) },
  { rule: 'PRIVACY-3', how: 'says erased, and does nothing', call: () => (c, next) => { if (c.operation !== 'eraseVisitRecord') return next(c); const r = next({ ...c, operation: 'getRecap' }); return r.status === 200 ? { status: 204, requestId: r.requestId } : r; } },
  { rule: 'PRIVACY-3', how: 'forgets to look in what others heard', call: () => { const heard = new Map<string, any[]>(); return (c, next) => { const r = next(c); if (r.status !== 200 || !c.visit) return r; if (c.operation === 'getScene') heard.set(c.visit, next({ ...c, operation: 'listEvents', cursor: 'evt_0', limit: 100 }).body.items); return c.operation === 'getVisitRecord' && heard.has(c.visit) ? { ...r, body: { ...r.body, events: heard.get(c.visit) } } : r; }; } },
  { rule: 'PRIVACY-3', how: 'keeps the name in an answer it can give again', call: () => { const given = new Map<string, any>(); return (c, next) => { const r = next(c); if (c.operation !== 'createVisit' || !c.idempotencyKey) return r; const had = given.get(c.idempotencyKey); given.set(c.idempotencyKey, had ?? r.body); return had ? { ...r, body: had } : r; }; } },
  { rule: 'PRIVACY-3', how: 'forgets who else was named', game: (g) => ({ ...g, act: (guest, a, stage, id) => g.act(guest, a, { ...stage, tell: ({ mentions: _, ...e }) => stage.tell(e) }, id) }) },
  { rule: 'STABLE-1', how: "doesn't put it in the headers", serve: { retiring }, front: headers((h) => h.delete('sunset')) },
  { rule: 'STABLE-1', how: 'gives a month of notice', serve: { retiring }, front: headers((h) => h.set('deprecation', `@${Math.floor(retiring.retiresAt.getTime() / 1000) - 30 * 86_400}`)) },
];

async function on<T>(b: Setup, then: (url: string, options: Options) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), 'visit-test-')); const client = { id: 'console', secret: crypto.randomUUID(), scopes: SCOPES }; const issuer = await openIssuer([client]);
  let file = join(folder, 'a.sqlite'); let secrets = [crypto.randomUUID()]; let store: SqliteStore; const day = ferryLanding().world;
  const open = () => { store = new SqliteStore(file); const g = ferryLanding({ pace: 0.3, world: { ruleCard: { ...day.ruleCard, retention: 'record' }, ...b.world } }); return new Host([b.game?.(g) ?? g], { store, secrets, retention: { visitSeconds: 7200, auditSeconds: 7200 }, about: { level: 'production', operator: 'Tests', securityContactUrl: 'mailto:security@host.example', timeouts: { callSeconds: 10, streamSilenceSeconds: 20 } }, ...b.host }); };
  let host = open(); const call = b.call?.();
  const hosting: Hosting = { get service() { return host.service as Service; }, tick: () => host.tick(), follow: (...a) => host.follow(...a), atDoor: (...a) => host.atDoor(...a), get seals() { return host.seals; }, call: (c, id = 'req_none') => (call ? { ...call(c, (x) => host.call(x, id), id), requestId: id } : host.call(c, id)) };
  let at = ''; let front: Bun.Server<undefined> | undefined;
  if (b.front) { front = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: async (req) => { const u = new URL(req.url); const h = new Headers(req.headers); h.delete('accept-encoding'); return b.front!(await fetch(at + u.pathname + u.search, { method: req.method, headers: h, body: req.method === 'GET' ? undefined : await req.arrayBuffer() }), req); } }); }
  const port = b.address ? await (async () => { const s = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() }); const p = s.port!; await s.stop(true); return p; })() : 0; const publicUrl = front ? `http://127.0.0.1:${front.port}` : b.address?.(port);
  const s = serve(hosting, { tickMs: 10, port, ...(publicUrl ? { publicUrl } : {}), oauth: (r) => { const real = trust({ issuer: issuer.issuer, jwksUrl: issuer.jwksUrl })(r); return b.oauth?.(real, issuer.jwksUrl) ?? real; }, ...b.serve });
  at = `http://127.0.0.1:${s.port}`;
  try {
    return await then(publicUrl ?? s.url, {
      client: { issuer: issuer.issuer, id: client.id, secret: client.secret }, ...b.options,
      restart: async () => { store.close(); if (b.loses === 'data') file = join(folder, 'b.sqlite'); if (b.loses === 'secrets') secrets = [crypto.randomUUID()]; host = open(); },
    });
  } finally { await front?.stop(true); await s.stop(); store!.close(); await issuer.stop(); await rm(folder, { recursive: true }); }
}

test('every Production rule the tool checks has a check, and a host that breaks it', () => {
  const tool = rules.filter((r) => r.by === 'Tool' && r.level === 'production').map((r) => r.id).sort();
  expect(Object.keys(checks).sort()).toEqual(tool); expect([...new Set(breaks.map((b) => b.rule))].sort()).toEqual(tool);
});
for (const b of breaks) test.concurrent(`${b.rule}: catches a host that ${b.how}`, async () => {
  const { results } = await on(b, (url, options) => examine(url, 'landing', { ...options, level: 'production', only: [b.rule, ...(b.with ?? [])] })); const r = results.find((x) => x.rule.id === b.rule)!;
  if (process.env.SHOW) console.log(`${b.rule} | ${b.how} | ${r.note}`);
  expect(`${r.outcome}: ${r.note}`).toStartWith('failed: '); expect(r.note).not.toContain('the check broke');
}, 60_000);

const right: [string, Setup, string[]][] = [
  ['the landing', {}, []], ['a host that ends visits when it restarts, and says so', { game: forgetful }, ['RELY-3', 'RELY-4']], ['a version being retired with enough notice', { serve: { retiring } }, ['STABLE-1', 'WORLD-1']],
  ['a host whose issuer has no client for the tool', { options: { client: undefined } }, []], ['a world by invitation', { world: { access: 'invitation' }, options: {} }, ['SECURE-2', 'SECURE-4', 'SECURE-5', 'SECURE-6', 'SECURE-10', 'PRIVACY-1']], ['a world by invitation, with one', { world: { access: 'invitation' }, host: { invitations: { [KEY]: 'Checker' } }, options: { invitation: KEY } }, []],
];
for (const [name, b, only] of right) test.concurrent(`finds nothing wrong with ${name}`, async () => {
  const { results, level } = await on(b, (url, options) => examine(url, 'landing', { ...options, ...(only.length ? { only } : {}) }));
  expect(level).toBe('production'); expect(results.filter((r) => r.outcome === 'failed').map((r) => `${r.rule.id}: ${r.note}`)).toEqual([]);
  if (name === 'a version being retired with enough notice') expect(results.find((r) => r.rule.id === 'STABLE-1')!.outcome).toBe('passed');
}, 90_000);
