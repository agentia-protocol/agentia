/** The `seal` module where the testing tool can't see: removing somebody, doors, restarts, and the visitor's software. */
import { afterAll, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeJwt, decodeProtectedHeader } from 'jose';
import { lampRoom } from '../examples/smallest/world.ts';
import { HttpConnection, WebSocketConnection } from 'visit/client';
import { approval, code } from 'visit/door';
import { Host, type HostOptions } from 'visit/host';
import { serve } from 'visit/http';
import { Runner, type Entry } from 'visit/runner';
import { newSeal, Seal, Seals } from 'visit/seal';
import type { Item, Store } from 'visit/store';

const stops: (() => unknown)[] = []; afterAll(async () => { for (const s of stops.reverse()) await s(); });
const memory = (): Store => { const all = new Map<string, Item>(); const k = (i: Pick<Item, 'kind' | 'id'>) => `${i.kind} ${i.id}`; return { load: () => [...all.values()].map((i) => structuredClone(i)), commit(put, remove) { for (const i of remove) all.delete(k(i)); for (const i of put) all.set(k(i), structuredClone(i)); }, close() {} }; };
const open = (more: { access?: 'anyone' | 'invitation'; door?: boolean; plain?: boolean; keeps?: string } = {}, o: HostOptions = {}, port = 0) => {
  const { access = 'invitation', door, plain, keeps = 'record' } = more; const game = { ...lampRoom, remembers: keeps !== 'nothing', save: () => ({}), restore: () => {}, world: { ...lampRoom.world, access, ruleCard: { ...lampRoom.world.ruleCard, retention: keeps }, modules: { ...lampRoom.world.modules, ...(plain ? {} : { seal: { version: '0.1' } }), ...(door ? { door: { version: '0.1' } } : {}) } } };
  const host = new Host([game], { log: () => {}, ...o }); const s = serve(host, { tickMs: 20, port }); stops.push(() => s.stop()); const at = `${s.url}/v1/worlds/lamp-room`; const http = new HttpConnection(`${s.url}/v1`); const owner = host.owner('lamp-room');
  const call = async (operation: string, seal?: Seal, c: object = {}) => http.call({ operation, world: 'lamp-room', ...(seal ? { dpop: await seal.proof(at, operation) } : {}), ...c });
  const come = (seal?: Seal, c: object = {}, name = 'Pebble') => call('createVisit', seal, { body: { character: { name } }, ...c }); const knock = (seal?: Seal, c: object = {}) => call('createKnock', seal, { body: { character: { name: 'Pebble' } }, ...c });
  const state = async (r: { body?: any }) => (await call('getVisit', undefined, { visit: r.body.visit.id, credential: r.body.accessToken })).body;
  return { ...s, port: Number(new URL(s.url).port), at, host, owner, call, come, knock, state };
};
const me = () => new Seal(newSeal());

test('the story: invited once, back with no key, removed, and out for good', async () => {
  const p = Bun.spawn(['bun', join(import.meta.dir, '../examples/seal/story.ts')], { stdout: 'pipe', stderr: 'pipe' }); const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]); expect(await p.exited).toBe(0); expect(err).toBe('');
  expect(out.match(/(Pebble|Grit)\s+(stays outside|is in)/g)!.map((l) => l.replace(/\s+/g, ' '))).toEqual(['Pebble stays outside', 'Pebble is in', 'Grit stays outside', 'Pebble is in', 'Pebble stays outside']); expect(out).not.toMatch(/eyJ|[A-Za-z0-9_-]{30,}/);
}, 20_000);

// --- the list
test('SEAL-5: whoever is removed is shown out, and is refused until they are invited again', async () => {
  const w = open(); const shork = me(); const { invitation, key } = w.owner.invite('Shork'); const first = await w.come(shork, { credential: key }); expect(first.status).toBe(201); expect(w.owner.list()[0]).toMatchObject({ owner: 'Shork', once: true, status: 'active' }); expect(w.owner.list()[0]!.sealedAt).toBeString();
  expect(JSON.stringify(w.owner.list())).not.toContain('seal"'); const again = await w.come(shork); expect((await w.state(again)).status).toBe('active');
  w.owner.remove(invitation.id); for (const v of [first, again]) expect(await w.state(v)).toMatchObject({ status: 'ended', endReason: 'removed' });
  for (const c of [{}, { credential: key }]) { const r = await w.come(shork, c); expect([r.status, r.body.code]).toEqual([403, 'not_welcome']); } expect((await w.knock(shork)).body.knock).toMatchObject({ status: 'refused', reason: 'not_welcome' });
  // a new seal is a stranger, and the old key is no use to it
  expect((await w.come(me())).body.code).toBe('invitation_required'); expect((await w.come(me(), { credential: key })).status).toBe(401);
  const second = w.owner.invite('Shork'); expect((await w.come(shork, { credential: second.key })).status).toBe(201); expect((await w.come(shork)).status).toBe(201);
});
test('SEAL-5: in an open world too, though a new seal is a new stranger there', async () => {
  const w = open({ access: 'anyone' }); const shork = me(); const { invitation, key } = w.owner.invite('Shork'); expect((await w.come(shork, { credential: key })).status).toBe(201); w.owner.remove(invitation.id); expect((await w.come(shork)).body.code).toBe('not_welcome'); expect((await w.come(me())).status).toBe(201); expect((await w.come()).status).toBe(201);
});
test('the owner is who the invitation says, and only then verified', async () => {
  const w = open({ access: 'anyone' }); const shork = me(); const body = { body: { owner: 'Josh', character: { name: 'Pebble' } } }; const self = (r: any) => JSON.stringify(r.body); expect(self(await w.come(shork, body))).not.toContain('"ownerVerified":true');
  expect((await w.come(shork, { ...body, credential: w.owner.invite('Shork').key })).status).toBe(201); expect(w.owner.list()[0]!.owner).toBe('Shork');
});
test('SEAL-2: a returnToken still works with a seal, and a seal without one', async () => {
  const w = open({ access: 'anyone' }); const shork = me(); const id = (r: any) => r.body.visit.characterId; const before = await w.come(); const both = await w.come(shork, { body: { character: { name: 'Pebble' }, returnToken: before.body.returnToken } }); expect(id(both)).toBe(id(before)); const alone = await w.come(shork); expect(id(await w.come(shork, {}, ' pebble '))).toBe(id(alone));
});
test('a lost secret: a new key makes the invitation good for one new seal', async () => {
  const w = open(); const [old, now] = [me(), me()]; const { invitation, key } = w.owner.invite('Shork'); await w.come(old, { credential: key });
  const r = w.host.call({ operation: 'createInvitationKey', world: 'lamp-room', invitation: invitation.id, body: {}, principal: { issuer: 'x', subject: 'x', clientId: 'x', scopes: ['invitations:write'] } }); expect(r.status).toBe(201);
  expect((await w.come(now, { credential: r.body.key })).status).toBe(201); expect((await w.come(now)).status).toBe(201); expect((await w.come(old)).body.code).toBe('invitation_required');
});
test('a retry with a new proof is the same visit, and a lost answer loses nobody their invitation', async () => {
  const w = open(); const shork = me(); const c = { credential: w.owner.invite('Shork').key, idempotencyKey: 'k'.repeat(30) }; const [a, b] = [await w.come(shork, c), await w.come(shork, c)]; expect(b.body.visit.id).toBe(a.body.visit.id); expect(b.body.accessToken).toBe(a.body.accessToken);
});
test('once takes a world with the module, and a world without it takes no notice of a seal', async () => {
  const w = open({ plain: true, access: 'anyone' }); expect(() => w.owner.invite('Shork')).toThrow('takes a world with the seal module'); expect((await w.come(undefined, { dpop: 'nonsense' })).status).toBe(201);
});
test('the list outlives a restart, and so does being removed', async () => {
  const o = { store: memory(), secrets: ['s'.repeat(32)] }; const a = open({}, o); const [shork, moss] = [me(), me()]; await a.come(shork, { credential: a.owner.invite('Shork').key }); const m = a.owner.invite('Moss'); await a.come(moss, { credential: m.key }); a.owner.remove(m.invitation.id); await a.stop();
  const b = open({}, o, a.port); expect((await b.come(shork)).status).toBe(201); expect((await b.come(moss)).body.code).toBe('not_welcome');
});

// --- the door
test('whoever gets past the locks with a seal is on the list, gets no key, and can be removed', async () => {
  const w = open({ door: true }, { doors: { 'lamp-room': [{ id: 'ask', locks: [approval()], limits: { atOnce: 1 } }] } }); const shork = me(); const { knock, knockToken } = (await w.knock(shork)).body; expect(knock.status).toBe('waiting'); await w.host.doors.decide('lamp-room', knock.id, true);
  const k = (await w.call('getKnock', undefined, { knock: knock.id, credential: knockToken })).body; expect(k.entry).toBeString(); expect(k).not.toHaveProperty('key'); const first = await w.come(shork, { credential: k.entry }); expect(first.status).toBe(201);
  // the limits of that way hold for the seal too, and it is the same character
  expect((await w.come(shork)).body.code).toBe('too_many_visits'); await w.call('endVisit', undefined, { visit: first.body.visit.id, credential: first.body.accessToken }); expect((await w.knock(shork)).body.knock.status).toBe('open'); const next = await w.come(shork); expect(next.status).toBe(201); expect(next.body.visit.characterId).toBe(first.body.visit.characterId);
  const [guest] = w.owner.list(); expect(guest).toMatchObject({ owner: 'Pebble', status: 'active' }); w.owner.remove(guest!.id); expect((await w.state(next)).endReason).toBe('removed'); expect((await w.knock(shork)).body.knock.reason).toBe('not_welcome');
});
test('a world that keeps nothing gives a key instead, and erasing a visit takes the name off the list', async () => {
  const doors = { 'lamp-room': [{ id: 'w', locks: [code({ code: 'open-sesame' })] }] }; const enter = async (w: ReturnType<typeof open>) => { const { knock, knockToken } = (await w.knock(me())).body; return (await w.call('createKnockAnswer', undefined, { knock: knock.id, credential: knockToken, body: { askId: knock.ask.id, fields: { code: 'open-sesame' } } })).body; };
  const none = open({ door: true, keeps: 'nothing' }, { doors }); expect((await enter(none)).key).toBeString(); expect(none.owner.list()).toEqual([]);
  const w = open({ door: true }, { doors }); const v = await w.come(undefined, { credential: (await enter(w)).entry }); expect(w.owner.list()[0]!.owner).toBe('Pebble'); const mine = { visit: v.body.visit.id, credential: v.body.accessToken }; await w.call('endVisit', undefined, mine); expect((await w.call('eraseVisitRecord', undefined, mine)).status).toBe(204); expect(JSON.stringify(w.owner.list())).not.toContain('Pebble');
});
test('a changed lock ends what it let in, and leaves them strangers', async () => {
  const o = (c: string) => ({ store, secrets: ['s'.repeat(32)], doors: { 'lamp-room': [{ id: 'w', locks: [code({ code: c })] }] } }); const store = memory(); const a = open({ door: true }, o('open-sesame')); const shork = me(); const { knock, knockToken } = (await a.knock(shork)).body;
  const k = (await a.call('createKnockAnswer', undefined, { knock: knock.id, credential: knockToken, body: { askId: knock.ask.id, fields: { code: 'open-sesame' } } })).body; expect((await a.come(shork, { credential: k.entry })).status).toBe(201); expect((await a.come(shork)).status).toBe(201); await a.stop();
  const b = open({ door: true }, o('another-one'), a.port); expect(b.owner.list()).toEqual([]); expect((await b.come(shork)).body.code).toBe('invitation_required'); expect((await b.knock(shork)).body.knock.status).toBe('waiting');
});

// --- reading one
test('SEAL-1: over a WebSocket too, and nothing from before the world started', async () => {
  const w = open({ access: 'anyone' }); const ws = await WebSocketConnection.open(`${w.url.replace('http', 'ws')}/v1/connect`); stops.push(() => ws.close()); const dpop = await me().proof(w.at, 'createVisit'); const come = () => ws.call({ operation: 'createVisit', world: 'lamp-room', dpop, idempotencyKey: crypto.randomUUID(), body: { character: { name: 'Pebble' } } });
  expect((await come()).status).toBe(201); expect((await come()).body.code).toBe('seal_invalid'); let now = Date.now(); const seals = new Seals(new Set(['a']), () => now, 2); const url = 'https://a.example/v1/worlds/a'; const read = async (at = now) => seals.read(await me().proof(url, 'createVisit', at), 'POST', `${url}/visits`);
  await expect(read(now - 5000)).rejects.toMatchObject({ detail: expect.stringContaining('before this world started') }); await read(); await read(); await expect(read()).rejects.toMatchObject({ code: 'busy' }); now += 400_000; await read();
  const r = await fetch(`${w.at}/visits`, { method: 'POST', headers: { DPoP: 'x', 'Content-Type': 'application/json' }, body: '{}' }); expect(r.headers.get('www-authenticate')).toContain('error="invalid_dpop_proof"');
});

// --- the visitor's software
test('SEAL-7: another key for each world, sent only where it is taken, and never seen by the mind', async () => {
  const secret = newSeal(); const s = new Seal(secret); const jwk = async (u: string) => decodeProtectedHeader(await s.proof(u, 'createVisit')).jwk; const [a, b] = [await jwk('https://a.example/v1/worlds/a'), await jwk('https://b.example/v1/worlds/b')]; expect(a!.x).not.toBe(b!.x); expect(await jwk('https://a.example/v1/worlds/a')).toEqual(a!); expect(() => new Seal('short')).toThrow('32 random bytes');
  const sent: (string | null)[] = []; const spy = (w: ReturnType<typeof open>) => { const front = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: async (r) => { const h = new Headers(r.headers); h.delete('host'); h.delete('accept-encoding'); sent.push(`${r.method} ${new URL(r.url).pathname} ${r.headers.get('dpop') ? 'sealed' : 'bare'}`); return fetch(w.url + new URL(r.url).pathname, { method: r.method, headers: h, body: r.method === 'GET' ? undefined : await r.text() }); } }); stops.push(() => front.stop(true)); return front; };
  const record: Entry[] = []; const said: string[] = []; const go = async (w: ReturnType<typeof open>) => { const r = new Runner({ address: w.url }, { seal: secret, record: (e) => record.push(e) }); stops.push(() => r.close()); const { text } = await r.use('arrive', { name: 'Pebble' }); said.push(text); return text; };
  const w = open({ access: 'anyone' }); expect(await go(w)).toContain('You are in.'); expect(await go(open({ access: 'anyone', plain: true }))).toContain('You are in.'); expect(JSON.stringify([record, said])).not.toMatch(/eyJ/); expect(JSON.stringify([record, said])).not.toContain(secret);
  // it leaves nothing at a world that gives another address as its own
  const plain = spy(w); expect((await new Runner({ address: `http://127.0.0.1:${plain.port}` }, { seal: secret }).use('arrive', { name: 'Pebble' })).text).not.toContain('You are in.'); expect(sent.length).toBeGreaterThan(0); expect(sent.filter((x) => x!.endsWith('sealed'))).toEqual([]);
  expect(decodeJwt(await s.proof('https://a.example/v1/worlds/a', 'createKnock')).htu).toBe('https://a.example/v1/worlds/a/knocks');
});
test('the program for apps makes the file once, for its owner alone, and never writes over it', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'visit-seal-')), 'seal'); const w = open({ access: 'anyone' }); const run = async () => { const p = Bun.spawn(['bun', join(import.meta.dir, '../examples/ai-visitor/mcp.ts'), w.url, '--seal', file], { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' }); await p.stdin.end(); expect(await p.exited).toBe(0); return readFileSync(file, 'utf8'); };
  expect(existsSync(file)).toBe(false); const first = await run(); new Seal(first); expect(statSync(file).mode & 0o777).toBe(0o600); expect(await run()).toBe(first);
}, 20_000);
