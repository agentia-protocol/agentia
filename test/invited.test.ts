/** Who is let in, who is shown out, and who is known again: what the testing tool can't see from outside. */
import { expect, test } from 'bun:test';
import { openIssuer } from '../examples/production/issuer.ts';
import { radioRoom } from '../examples/live-room/world.ts';
import { ferryLanding } from '../examples/text-world/game.ts';
import { HttpConnection, WebSocketConnection } from '../src/client.ts';
import { Host, type Game, type Guest, type HostOptions } from '../src/host.ts';
import { serve } from '../src/http.ts';
import { SCOPES, trust } from '../src/oauth.ts';
import type { Item, Store } from '../src/store.ts';
import type { Event, Principal, Scene, World } from '../src/types.ts';

const kept = { ruleCard: { ...ferryLanding().world.ruleCard, retention: 'record' } };
const boss: Principal = { issuer: 'i', subject: 'boss', clientId: 'console', scopes: SCOPES };
/** Everything in memory, so that a test can read what would be on disk. */
function memory() { const all = new Map<string, Item>(); const k = (i: Pick<Item, 'kind' | 'id'>) => `${i.kind} ${i.id}`; const store: Store = { load: () => [...all.values()].map((i) => structuredClone(i)), commit(put, remove) { for (const i of remove) all.delete(k(i)); for (const i of put) all.set(k(i), structuredClone(i)); }, close() {} }; return { store, text: () => JSON.stringify([...all.values()]) }; }
function open(o: HostOptions = {}, world: Partial<World> = kept, change: (g: Game) => Game = (g) => g) {
  const met: Guest[] = []; const g = ferryLanding({ world }); const host = new Host([change({ ...g, enter: (guest, stage) => { met.push(guest); return g.enter(guest, stage); } })], o); const id = g.world.id;
  const come = (credential?: string, more: object = {}, idempotencyKey?: string) => host.call({ operation: 'createVisit', world: id, ...(credential ? { credential } : {}), ...(idempotencyKey ? { idempotencyKey } : {}), body: { agent: { detail: 'full' }, character: { name: 'Pebble' }, modules: { core: { version: '1.0' }, speech: { version: '0.1' } }, ...more } });
  const me = (r: { body?: any }) => ({ world: id, visit: r.body.visit.id as string, credential: r.body.accessToken as string }); const status = (r: { body?: any }) => { const v = host.call({ operation: 'getVisit', ...me(r) }).body; return v.endReason ?? v.status; };
  const invite = (owner: string): { id: string; key: string } => { const { body } = host.call({ operation: 'createInvitation', world: id, principal: boss, body: { owner } }); return { id: body.invitation.id, key: body.key }; };
  const revoke = (invitation: string) => host.call({ operation: 'revokeInvitation', world: id, principal: boss, invitation });
  return { host, met, come, me, status, invite, revoke };
}

test('SECURE-6: revoking an invitation shows out everybody who came with it, and nobody else', () => {
  const { host, come, me, status, invite, revoke } = open({}, { ...kept, access: 'invitation' }); const [shork, moss] = [invite('Shork'), invite('Moss')];
  const [a, b, other] = [come(shork.key, {}, 'k1'), come(shork.key), come(moss.key)]; const heard: Event[] = []; let over = false;
  host.follow({ operation: 'listEvents', ...me(a) }, { event: (e) => heard.push(e), ended: () => { over = true; } }).start();
  expect(revoke(shork.id).status).toBe(200);
  expect([status(a), status(b), status(other)]).toEqual(['removed', 'removed', 'active']);
  expect([heard.at(-1)!.type, over]).toEqual(['visit_ended', true]); expect(host.call({ operation: 'getRecap', ...me(a) }).status).toBe(200);
  // nor does the key work again, even for the arrival it was used for
  expect([come(shork.key, {}, 'k1').status, come(shork.key).status]).toEqual([401, 401]);
  const log = host.call({ operation: 'listAuditRecords', world: 'landing', principal: boss, invitationId: shork.id }).body.items;
  expect(log.filter((l: any) => l.operation === 'visitEnded').map((l: any) => l.visitId).sort()).toEqual([a.body.visit.id, b.body.visit.id].sort());
  expect(revoke(shork.id).status).toBe(200);
});
test('SECURE-6: a world that breaks while saying goodbye still lets nobody stay', () => {
  const { come, status, invite, revoke } = open({ log: () => {} }, { ...kept, access: 'invitation' }, (g) => ({ ...g, leave: () => { throw new Error('stuck'); } })); const i = invite('Shork'); const [a, b] = [come(i.key), come(i.key)];
  expect(revoke(i.id).body.status).toBe('revoked'); expect([status(a), status(b)]).toEqual(['removed', 'removed']);
});
test('replacing a key shows nobody out', () => {
  const { host, come, status, invite } = open({}, { ...kept, access: 'invitation' }); const i = invite('Shork'); const a = come(i.key);
  expect(host.call({ operation: 'createInvitationKey', world: 'landing', principal: boss, invitation: i.id, body: {} }).status).toBe(201); expect(status(a)).toBe('active');
});
test('an invitation taken out of the settings is gone after a restart, and so is whoever used it', () => {
  const { store } = memory(); const secrets = ['s'.repeat(32)]; const world = { ...kept, access: 'invitation' as const }; const key = (n: string) => `inv_for_testing_${n}_0123456789`; const both = { [key('shork')]: 'Shork', [key('moss')]: 'Moss' };
  const before = open({ store, secrets, invitations: both }, world); const [a, b] = [before.come(key('shork')), before.come(key('moss'))]; const made = before.invite('Fern');
  const after = open({ store, secrets, invitations: { [key('moss')]: 'Moss' } }, world);
  expect([after.status(a), after.status(b)]).toEqual(['removed', 'active']); expect([key('shork'), key('moss'), made.key].map((k) => after.come(k).status)).toEqual([401, 201, 201]);
  expect(open({ store, secrets, invitations: both }, world).come(key('shork')).status).toBe(201);
});

test('and so is one whose key was replaced since', () => {
  const { store } = memory(); const secrets = ['s'.repeat(32)]; const world = { ...kept, access: 'invitation' as const }; const old = 'inv_for_testing_only_0123456789';
  const before = open({ store, secrets, invitations: { [old]: 'Shork' } }, world); const invitation = before.host.call({ operation: 'listInvitations', world: 'landing', principal: boss }).body.items[0].id;
  const { key } = before.host.call({ operation: 'createInvitationKey', world: 'landing', principal: boss, invitation, body: {} }).body; const a = before.come(key); expect(a.status).toBe(201);
  const after = open({ store, secrets }, world); expect([after.status(a), after.come(key).status, after.come(old).status]).toEqual(['removed', 401, 401]);
});
test('SECURE-6: a live session ends with it', () => {
  const key = 'inv_for_testing_only_0123456789'; const host = new Host([radioRoom()], { invitations: { [key]: 'Shork' } }); const world = 'radio-room'; const { body } = host.call({ operation: 'createVisit', world, credential: key, body: { character: { name: 'Pebble' }, modules: { core: { version: '1.0' }, live: { version: radioRoom().world.modules.live!.version } } } });
  const me = { world, visit: body.visit.id, credential: body.accessToken }; const { ticket } = host.call({ operation: 'createLiveTicket', ...me }).body; const session = host.call({ operation: 'createLiveSession', ...me, credential: ticket, body: { transport: 'websocket', listening: { listener: 'person' } } }).body;
  const said: any[] = []; let closed = false; host.live!.connect({ send: (m) => { said.push(m); }, media: () => {}, waiting: () => 0, close: () => { closed = true; } }, JSON.stringify({ type: 'connect', connectToken: session.connectToken })); expect(said[0].type).toBe('connected');
  host.call({ operation: 'revokeInvitation', world, principal: boss, invitation: host.call({ operation: 'listInvitations', world, principal: boss }).body.items[0].id }); expect([said.at(-1).type, said.at(-1).reason, closed]).toEqual(['ended', 'visit_ended', true]);
});

test('SECURE-10: a token for one world cannot change an invitation for them all', () => {
  const key = 'inv_for_testing_only_0123456789'; const world = (id: string) => ferryLanding({ world: { ...kept, id, access: 'invitation' } }); const host = new Host([world('a'), world('b')], { invitations: { [key]: 'Shork' } }); const one = { ...boss, oneWorld: true };
  const there = host.call({ operation: 'createVisit', world: 'b', credential: key, body: { character: { name: 'Pebble' } } }).body; const { id } = host.call({ operation: 'listInvitations', world: 'a', principal: one }).body.items[0];
  for (const operation of ['revokeInvitation', 'createInvitationKey']) expect(host.call({ operation, world: 'a', principal: one, invitation: id, body: {} }).status).toBe(404);
  expect(host.call({ operation: 'getVisit', world: 'b', visit: there.visit.id, credential: there.accessToken }).body.status).toBe('active');
  // its own it can, and somebody with a token for the whole API can do both
  const own = host.call({ operation: 'createInvitation', world: 'a', principal: one, body: { owner: 'Moss' } }).body.invitation.id; expect(host.call({ operation: 'revokeInvitation', world: 'a', principal: one, invitation: own }).status).toBe(200); expect(host.call({ operation: 'revokeInvitation', world: 'a', principal: boss, invitation: id }).status).toBe(200);
});
test('SECURE-10: signing in is not being invited, on either connection', async () => {
  const issuer = await openIssuer([{ id: 'shork', secret: 's', scopes: SCOPES }]); const world = { ...kept, access: 'invitation' as const };
  const token = async (resource: string, scope = 'visits:create') => ((await (await fetch(`${issuer.issuer}/token`, { method: 'POST', headers: { Authorization: `Basic ${btoa('shork:s')}` }, body: new URLSearchParams({ grant_type: 'client_credentials', scope, resource }) })).json()) as any).access_token as string;
  try {
    for (const invites of [undefined, true]) {
      const s = serve(new Host([ferryLanding({ world })]), { oauth: trust({ issuer: issuer.issuer, jwksUrl: issuer.jwksUrl, ...(invites ? { invites } : {}) }) }); const api = `${s.url}/v1`;
      try {
        for (const over of [new HttpConnection(api), await WebSocketConnection.open(`${api.replace('http', 'ws')}/connect`)]) {
          const come = async (credential: string) => { const r = await over.call({ operation: 'createVisit', world: 'landing', credential, idempotencyKey: crypto.randomUUID(), body: { character: { name: 'Pebble' } } }); return r.body.code ?? r.status; };
          expect(await come(await token(api))).toBe('invitation_required');
          expect(await come(await token(`${api}/worlds/landing`))).toBe(invites ? 201 : 'invitation_required');
          expect(await come(await token(`${api}/worlds/landing`, 'visits:read'))).toBe('insufficient_scope');
          const verify = trust({ issuer: issuer.issuer, jwksUrl: issuer.jwksUrl })(api).verify; expect([(await verify(await token(api), `${api}/worlds/landing`))!.oneWorld, (await verify(await token(`${api}/worlds/landing`), `${api}/worlds/landing`))!.oneWorld]).toEqual([undefined, true]);
          expect(await come(await token(`${api}/worlds/landing-2`))).toBe('unauthorized');
          expect(await come(await token(`${s.url}/worlds/landing`))).toBe('unauthorized');
          over.close();
        }
      } finally { await s.stop(); }
    }
  } finally { await issuer.stop(); }
});
test('whoever signs in may still visit a world that is open to anyone', () => {
  const { host, met } = open(); const r = host.call({ operation: 'createVisit', world: 'landing', principal: { ...boss, subject: 'shork' }, body: { owner: 'Josh', character: { name: 'Pebble' } } });
  expect(r.status).toBe(201); expect(met[0]).toMatchObject({ owner: 'shork', ownerVerified: true });
});

test('WORLD-9: a world that is not listed leaves no gap, and needs an id nobody can guess', () => {
  const id = 'w_8Jt2mQvX4bNc7RzKpL0dYs'; const world = (more: Partial<World>) => ferryLanding({ world: more }); const host = new Host([world({ id: 'a' }), world({ id, listed: false }), world({ id: 'b' })]); const list = (cursor?: string) => host.call({ operation: 'listWorlds', limit: 1, ...(cursor ? { cursor } : {}) }).body;
  const one = list(); const two = list(one.nextCursor); expect([one.items[0].id, two.items[0].id, two.nextCursor]).toEqual(['a', 'b', undefined]);
  // the cursor counts what was shown, and not what was left out
  const three = new Host([world({ id: 'a' }), world({ id: 'b' }), world({ id: 'c' })]).call({ operation: 'listWorlds', limit: 2 }).body.nextCursor; const hidden = new Host([world({ id: 'a' }), world({ id, listed: false }), world({ id: 'b' }), world({ id: 'c' })]).call({ operation: 'listWorlds', limit: 2 }).body.nextCursor;
  expect(hidden.split('.')[0]).toBe(three.split('.')[0]);
  expect(host.call({ operation: 'getWorld', world: id }).body).toMatchObject({ id, listed: false });
  expect(() => new Host([world({ listed: false })])).toThrow('WORLD-9');
});

test('VISIT-13: an owner is verified by how they came, from the first event on, whatever a game says', () => {
  const key = 'inv_for_testing_only_0123456789'; const { host, met, come, me } = open({ invitations: { [key]: 'Shork' } }, kept, (g) => ({ ...g, scene: (x) => { const s = g.scene(x); return { ...s, beings: s.beings.map((b) => ({ ...b, ownerVerified: true })) }; } }));
  const witness = come(); come(key); come(undefined, { owner: 'Shork', character: { name: 'Faker' } }); come(undefined, { character: { name: 'Nobody' } });
  const events: Event[] = host.call({ operation: 'listEvents', ...me(witness), cursor: 'evt_0', limit: 100 }).body.items; const scene: Scene = host.call({ operation: 'getScene', ...me(witness) }).body;
  expect(events.filter((e) => e.type === 'arrival').map((e) => [e.source.owner, e.source.ownerVerified])).toEqual([['Shork', true], ['Shork', false], [undefined, undefined]]);
  expect(scene.beings!.filter((b) => b.role === 'visitor').map((b) => [b.name, b.ownerVerified])).toEqual([['Pebble', true], ['Faker', false], ['Nobody', undefined]]);
  expect(scene.beings!.find((b) => b.id === 'maud')).not.toHaveProperty('ownerVerified');
  expect(met.map((g) => g.ownerVerified)).toEqual([false, true, false, false]);
});

test('VISIT-13: only the owner the host knows is verified, and not another name a game puts there', () => {
  const key = 'inv_for_testing_only_0123456789'; const { host, come, me } = open({ invitations: { [key]: 'Shork' } }, kept, (g) => ({ ...g, scene: (x) => { const s = g.scene(x); return { ...s, beings: s.beings.map((b) => (b.role === 'visitor' ? { ...b, owner: 'Josh' } : b)) }; } }));
  const witness = come(); come(key); const scene: Scene = host.call({ operation: 'getScene', ...me(witness) }).body; expect(scene.beings!.find((b) => b.role === 'visitor')).toMatchObject({ owner: 'Josh', ownerVerified: false });
});

test('VISIT-13: somebody who came by invitation before the host said so is still verified', () => {
  const { store } = memory(); const key = 'inv_for_testing_only_0123456789'; const o = { secrets: ['s'.repeat(32)], invitations: { [key]: 'Shork' } }; const one = open({ store, ...o }); one.come(key); one.come(undefined, { owner: 'Shork', character: { name: 'Faker' } }); const witness = one.come();
  const old: Store = { ...store, load: () => store.load().map((i) => { const c = structuredClone(i) as any; if (c.kind === 'visit') delete c.value.guest.ownerVerified; return c; }) };
  const two = open({ store: old, ...o }); expect((two.host.call({ operation: 'getScene', ...two.me(witness) }).body as Scene).beings!.filter((b) => b.role === 'visitor').map((b) => [b.name, b.ownerVerified])).toEqual([['Pebble', true], ['Faker', false]]);
});
test('VISIT-14: a returnToken is good for its owner and its world, through restarts and new secrets, and is kept nowhere', () => {
  const { store, text } = memory(); const [old, fresh] = ['o'.repeat(32), 'n'.repeat(32)]; const key = 'inv_for_testing_only_0123456789'; const invitations = { [key]: 'Shork' };
  const one = open({ store, secrets: [old], invitations }); const first = one.come(key, {}, 'k1'); const { returnToken } = first.body; const id = first.body.visit.characterId;
  expect(one.met[0]!.characterId).toBe(id); expect(one.come(key, {}, 'k1').body).toEqual(first.body);
  const again = one.come(key, { returnToken }); expect(again.body.visit.characterId).toBe(id); expect(one.met.at(-1)!.characterId).toBe(id);
  // the same token from somebody else, or changed, is somebody new
  for (const r of [one.come(undefined, { returnToken }), one.come(key, { returnToken: returnToken.replace('chr_', 'chr_x') }), one.come(key, { returnToken: `${id}.${'x'.repeat(43)}` }), one.come(key)]) { expect(r.status).toBe(201); expect(r.body.visit.characterId).not.toBe(id); }
  const mark = returnToken.split('.')[1]; expect(text()).toContain(id); expect(text()).not.toContain(mark);
  expect(JSON.stringify(one.host.call({ operation: 'getVisitRecord', ...one.me(again) }).body)).not.toContain(mark);
  const two = open({ store, secrets: [fresh, old], invitations }); const later = two.come(key, { returnToken }); expect(later.body.visit.characterId).toBe(id); expect(later.body.returnToken).not.toBe(returnToken);
  expect(open({ store, secrets: [fresh], invitations }).come(key, { returnToken: later.body.returnToken }).body.visit.characterId).toBe(id);
  // two worlds on one host don't tell each other
  const pair = new Host([ferryLanding({ world: kept }), ferryLanding({ world: { ...kept, id: 'other' } })]); const at = (world: string, more: object = {}) => pair.call({ operation: 'createVisit', world, body: { character: { name: 'Pebble' }, ...more } }).body; const here = at('landing');
  expect(at('other', { returnToken: here.returnToken }).visit.characterId).not.toBe(here.visit.characterId);
});
test('VISIT-14: a world that keeps nothing gives no returnToken, and takes no notice of one', () => {
  const { come, met } = open({}, {}); const r = come(undefined, { returnToken: 'x'.repeat(43) }); expect(r.status).toBe(201); expect(r.body.returnToken).toBeUndefined(); expect(r.body.visit.characterId).toBeUndefined(); expect(met[0]!.characterId).toBeUndefined();
  expect(() => new Host([{ ...ferryLanding(), remembers: true }])).toThrow('VISIT-14');
});
test('erasing a visit tells the world whose it was', () => {
  const gone: unknown[] = []; const { host, come, me } = open({}, kept, (g) => ({ ...g, forget: (x) => { gone.push(x.characterId); } })); const a = come(); host.call({ operation: 'endVisit', ...me(a) }); expect(host.call({ operation: 'eraseVisitRecord', ...me(a) }).status).toBe(204);
  expect(gone).toEqual([a.body.visit.characterId]);
});

test('an owner renamed in the settings is shown by the new name, with the same key', () => {
  const { store } = memory(); const key = 'inv_for_testing_only_0123456789'; const o = { store, secrets: ['s'.repeat(32)] }; open({ ...o, invitations: { [key]: 'Shork' } });
  const after = open({ ...o, invitations: { [key]: 'Moss' } }); after.come(key); expect(after.met[0]).toMatchObject({ owner: 'Moss', ownerVerified: true });
  expect(after.host.call({ operation: 'listInvitations', world: 'landing', principal: boss }).body.items.map((i: any) => i.owner)).toEqual(['Moss']);
});
test('VISIT-14: a returnToken with anything added is not that token', () => {
  const { come } = open(); const { returnToken, visit } = come().body; expect(come(undefined, { returnToken }).body.visit.characterId).toBe(visit.characterId);
  expect(come(undefined, { returnToken: `${returnToken}.more` }).body.visit.characterId).not.toBe(visit.characterId);
});
test('PRIVACY-4: a visit to a world that is not served any more is deleted in time too', () => {
  const { store, text } = memory(); let now = Date.now(); const o = { store, secrets: ['s'.repeat(32)], now: () => now }; const one = open(o); const left = one.come(undefined, { character: { name: 'Quillfeather' } }); one.host.call({ operation: 'endVisit', ...one.me(left) }); expect(text()).toContain('Quillfeather');
  const other = new Host([ferryLanding({ world: { ...kept, id: 'other' } })], o); other.tick(); expect(text()).toContain('Quillfeather');
  now += 2 * 3_600_000; other.tick(); expect(text()).not.toContain('Quillfeather');
});
