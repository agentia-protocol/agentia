/** What a Production host keeps, what it never keeps, and what is left after a crash. */
import { expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openIssuer } from '../examples/production/issuer.ts';
import { openLocally } from '../examples/production/local.ts';
import { ferryLanding } from '../examples/text-world/game.ts';
import { HttpConnection } from '../src/client.ts';
import { Host, type HostOptions } from '../src/host.ts';
import { SCOPES, trust } from '../src/oauth.ts';
import { SqliteStore, type Store } from '../src/store.ts';
import type { Call, Event, Principal } from '../src/types.ts';

const SECRET = 'a'.repeat(40); const boss: Principal = { issuer: 'i', subject: 'console', clientId: 'console', scopes: SCOPES };
function home(o: HostOptions = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'visit-keep-')); let now = Date.parse('2026-12-22T09:00:00Z'); let store: SqliteStore; let secrets = [SECRET];
  const open = () => { store = new SqliteStore(join(folder, 'x.sqlite')); return new Host([ferryLanding()], { now: () => now, store, secrets, retention: { visitSeconds: 7200, auditSeconds: 10_000 }, ...o }); };
  let host = open(); const call = (operation: string, more: Partial<Call> = {}) => host.call({ operation, world: 'landing', ...more });
  const arrive = (name: string, idempotencyKey?: string) => { const r = call('createVisit', { ...(idempotencyKey ? { idempotencyKey } : {}), body: { agent: { detail: 'full' }, character: { name, persona: `${name} persona` }, modules: { core: { version: '1.0' }, speech: { version: '0.1' }, intents: { version: '0.1' } } } }); return { visit: r.body.visit.id as string, credential: r.body.accessToken as string }; };
  return {
    call, arrive, wait: (s: number) => { now += s * 1000; host.tick(); }, get host() { return host; },
    restart: (next?: string[]) => { store.close(); if (next) secrets = next; host = open(); },
    /** Every byte on the disk, the log included. */
    disk: () => readdirSync(folder).map((f) => readFileSync(join(folder, f), 'latin1')).join('\n'), done: () => { store.close(); rmSync(folder, { recursive: true }); },
  };
}

test('SECURE-7: no key or token is on the disk', () => {
  const h = home(); const key = 'retry-key-0123456789-abcdefgh'; const me = h.arrive('Pebble', key); const inv = h.call('createInvitation', { principal: boss, idempotencyKey: 'k1', body: { owner: 'Shore' } }).body; const next = h.call('createInvitationKey', { principal: boss, idempotencyKey: 'k2', invitation: inv.invitation.id, body: { overlapSeconds: 60 } }).body;
  const disk = h.disk(); expect(disk).toContain('Pebble persona'); for (const s of [me.credential, inv.key, next.key, key, SECRET]) expect(disk).not.toContain(s);
  h.done();
});
test('PRIVACY-3: what is erased is off the disk, and out of the story', () => {
  const h = home(); const me = h.arrive('Quillon'); const other = h.arrive('Witness'); const act = (who: object, body: object) => h.call('createAction', { ...who, body, idempotencyKey: crypto.randomUUID() });
  act(me, { verb: 'say', arguments: { text: 'A very particular marmalade.' } }); act(other, { verb: 'wave', target: me.visit }); act(me, { verb: 'wave', target: other.visit }); h.call('getScene', other); h.call('endVisit', me);
  expect(h.disk()).toContain('marmalade'); expect(h.disk()).toContain('Quillon');
  expect(h.call('eraseVisitRecord', me).status).toBe(204);
  expect(h.disk()).not.toContain('marmalade'); expect(h.disk()).not.toContain('Quillon');
  expect(h.call('endVisit', other).body.text).toBe('You waved to somebody.');
  h.restart(); expect(h.call('getVisit', me).status).toBe(404); expect(h.call('eraseVisitRecord', me).status).toBe(204); expect(h.disk()).not.toContain('Quillon');
  h.done();
});
test('PRIVACY-3: nor is it left with somebody who only heard about it', () => {
  const h = home(); const near = h.arrive('Bystander'); const me = h.arrive('Quillon'); const key = 'retry-key-0123456789-abcdefgh'; const late = h.arrive('Witness', key); const act = (who: object, body: object) => h.call('createAction', { ...who, body, idempotencyKey: crypto.randomUUID() });
  act(late, { verb: 'wave', target: me.visit }); act(me, { verb: 'say', arguments: { text: 'A very particular marmalade.' } }); act(near, { verb: 'look', target: 'river' }); act(near, { verb: 'say', arguments: { text: 'Hello.' } });
  h.call('endVisit', me); h.call('eraseVisitRecord', me); for (const word of ['Quillon', 'marmalade']) expect(h.disk()).not.toContain(word);
  expect(h.call('listEvents', near).body.items.map((e: Event) => e.text)).toContain('Witness waves to somebody.'); expect(h.arrive('Witness', key)).toEqual(late); expect(h.call('getScene', late).body.summary).toContain('Bystander is'); h.done();
});
test("erasing a visitor called 'the' doesn't spoil anybody else's story", () => {
  const h = home(); const me = h.arrive('the'); const other = h.arrive('Witness'); h.call('createAction', { ...other, body: { verb: 'take', target: 'pebbles' } }); h.call('createAction', { ...other, body: { verb: 'sit', target: 'bench' } }); h.call('endVisit', me); h.call('eraseVisitRecord', me);
  expect(h.call('endVisit', other).body.text).toBe('You took a pebble and sat on the bench.'); h.done();
});
test('PRIVACY-4: what is past its time is off the disk', () => {
  const h = home(); const me = h.arrive('Quillon'); h.call('endVisit', me); h.wait(7201); expect(h.disk()).not.toContain('Quillon'); expect(h.call('getVisit', me).status).toBe(404);
  expect(h.call('listAuditRecords', { principal: boss, visitId: me.visit }).body.items.length).toBeGreaterThan(0); h.wait(3000); expect(h.disk()).not.toContain(me.visit); h.done();
});
test('SECURE-8: a new host secret ends no visit', () => {
  const h = home(); const key = 'retry-key-0123456789-abcdefgh'; const me = h.arrive('Pebble', key); h.restart(['b'.repeat(40), SECRET]);
  expect(h.call('getScene', me).status).toBe(200); expect(h.arrive('Pebble', key)).toEqual(me); const newer = h.arrive('Newer'); h.restart(['b'.repeat(40)]); expect(h.call('getScene', me).status).toBe(200); expect(h.call('getScene', newer).status).toBe(200); h.done();
});
test('RELY-4: what a restart cut off is unknown, and says so', () => {
  const h = home(); const me = h.arrive('Pebble'); const a = h.call('createAction', { ...me, body: { verb: 'use', target: 'bell' } }).body; h.restart();
  expect(h.call('getAction', { ...me, action: a.id }).body.status).toBe('unknown'); const events: Event[] = h.call('listEvents', me).body.items; expect(events.at(-1)).toMatchObject({ type: 'action_updated', actionId: a.id, actionStatus: 'unknown' }); h.done();
});
test('RELY-5: nobody is told of something that could not be stored', () => {
  let full = false; const store: Store = { load: () => [], commit: () => { if (full) throw new Error('disk full'); }, close: () => {} }; const host = new Host([ferryLanding()], { store, secrets: [SECRET], log: () => {} });
  const arrive = (name: string) => { const { body } = host.call({ operation: 'createVisit', world: 'landing', body: { character: { name } } }); return { world: 'landing', visit: body.visit.id, credential: body.accessToken }; }; const me = arrive('Pebble'); const other = arrive('Witness'); const heard: string[] = [];
  host.follow({ operation: 'listEvents', ...other }, { event: (e) => heard.push(e.text), ended: () => {} }).start(); full = true; const wave = { operation: 'createAction', ...me, idempotencyKey: 'k', body: { verb: 'wave', target: 'maud' } };
  expect(host.call(wave).body.code).toBe('host_failed'); expect(heard).toEqual([]);
  full = false; expect(host.call(wave).status).toBe(201); expect(heard).toEqual(['Pebble waves to Maud.']);
});
test('SECURE-8 and SECURE-3: signing keys can be replaced, and expired tokens are refused', async () => {
  const issuer = await openIssuer([{ id: 'c', secret: 's', scopes: SCOPES }], { tokenSeconds: 1 }); const api = 'https://host.example/v1'; const { verify } = trust({ issuer: issuer.issuer, jwksUrl: issuer.jwksUrl })(api);
  const token = async () => ((await (await fetch(`${issuer.issuer}/token`, { method: 'POST', headers: { Authorization: `Basic ${btoa('c:s')}` }, body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'audit:read', resource: api }) })).json()) as any).access_token as string;
  const first = await token(); expect(await verify(first)).toMatchObject({ clientId: 'c', scopes: ['audit:read'] });
  await Bun.sleep(5100); await issuer.replaceKey(); expect(await verify(await token())).toMatchObject({ clientId: 'c' }); await Bun.sleep(1200); expect(await verify(first)).toBeUndefined();
  await issuer.stop(); const lost = trust({ issuer: issuer.issuer, jwksUrl: issuer.jwksUrl })(api); await expect(lost.verify(first)).rejects.toMatchObject({ code: 'busy' });
}, 20_000);
test('RELY-5: killed in the middle of a burst, it has everything it said it did', async () => {
  const here = await openLocally(); const http = new HttpConnection(`${here.url}/v1`);
  try {
    for (let round = 0; round < 3; round++) {
      const { body } = await http.call({ operation: 'createVisit', world: 'landing', body: { character: { name: 'Burst' }, modules: { speech: { version: '0.1' } } } }); const me = { world: 'landing', visit: body.visit.id, credential: body.accessToken }; const told: string[] = []; let stop = false;
      const senders = Array.from({ length: 8 }, async (_, n) => { for (let i = 0; !stop && i < 12; i++) { const r = await http.call({ operation: 'createAction', ...me, idempotencyKey: `${n}-${i}`, body: { verb: 'wave', target: 'maud' } }).catch(() => undefined); if (r?.status === 201) told.push(r.body.id); } });
      while (told.length < 15 + round * 10) await Bun.sleep(1);
      const back = here.restart(); stop = true; await Promise.all(senders); await back;
      const kept = new Set((await http.call({ operation: 'getVisitRecord', ...me })).body.actions.map((a: any) => a.action.id)); expect(told.length).toBeGreaterThan(14); expect(told.filter((id) => !kept.has(id))).toEqual([]);
    }
  } finally { await here.stop(); }
}, 40_000);
