/** The checks for the Production level. */
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { isDeepStrictEqual } from 'node:util';
import { operations } from 'visit/schemas';
import type { AuditRecord, Reply } from 'visit/types';
import type { Check } from './checks.ts';
import { letters, longKey, NoToken, say, type Me, type Tester } from './tester.ts';

const SCOPES = ['visits:create', 'visits:read', 'visits:end', 'records:read', 'records:erase', 'invitations:read', 'invitations:write', 'audit:read'];
const promises = (t: Tester) => t.service ?? t.expect(false, "GET /host doesn't say what this host promises") as never;
const local = (u: string) => ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(u).hostname);
const worldUrl = (t: Tester) => `${t.http.url}/worlds/${encodeURIComponent(t.world.id)}`;
/** What the audit says about one visit, once it is there. */
async function audited(t: Tester, about: { visitId?: string; invitationId?: string }): Promise<AuditRecord[]> { return t.all({ operation: 'listAuditRecords', credential: await t.token(['audit:read']), ...about }, 100); }
const talks = (t: Tester) => !!t.world.modules.speech && t.options.speak !== false;
const phrase = () => `The ${letters(8)} heron says ${letters(8)}`;

export const checks: Record<string, Check> = {
  async 'RELY-1'(t: Tester) {
    const r = await t.call({ operation: 'getHost' });
    t.expect(r.status === 200, `GET /host answered ${say(r)}`);
    t.expect(r.body.level === 'production', `GET /host says this host is ${r.body.level}`);
    const { bodyBytes } = promises(t).limits; const big = await t.call({ operation: 'createVisit', body: { character: { name: 'Checker' }, padding: 'x'.repeat(bodyBytes) } }); t.remember(big);
    t.expect(big.status === 400, `a body over ${bodyBytes} bytes answered ${say(big)}`);
  },
  /** Runs near the end, over every call the others made. */
  async 'RELY-2'(t: Tester) {
    const { callSeconds, streamSilenceSeconds: silence } = promises(t).timeouts; const { me, scene } = await t.arrive();
    t.expect(t.slowest.seconds <= callSeconds, `${t.slowest.operation} took ${t.slowest.seconds.toFixed(1)} seconds, and the host promises ${callSeconds}`);
    if (silence > (t.options.patienceSeconds ?? 5)) return `it didn't listen for ${silence} seconds to hear that a stream stays alive`;
    const stop = new AbortController(); const r = await t.http.request({ operation: 'listEvents', world: t.world.id, ...me }, { Accept: 'text/event-stream', 'Last-Event-ID': scene.lastEventId }, stop.signal);
    const reader = r.body!.getReader(); const until = performance.now() + silence * 2000;
    try {
      await reader.read();
      while (performance.now() < until) { const heard = await Promise.race([reader.read(), Bun.sleep(silence * 1000 + 250).then(() => 'silence' as const)]); t.expect(heard !== 'silence', `a stream was silent for more than ${silence} seconds`); t.expect(!heard.done, 'a stream was closed while the visit went on'); }
    } finally { stop.abort(); await reader.cancel().catch(() => {}); }
  },
  async 'RELY-3'(t: Tester) {
    const { restart } = t.options; if (!restart) return t.skip('it was given no way to restart the host');
    const arriveKey = longKey(); const actKey = longKey(); const a = await t.tryArriving({}, arriveKey); t.expect(a.status === 201, `arriving answered ${say(a)}`);
    const me: Me = { visit: a.body.visit.id, credential: a.body.accessToken }; const body = { verb: 'unheard_of' }; const did = await t.act(me, body, actKey);
    for (const i of t.harmless(a.body.scene).slice(0, 3)) await t.act(me, { menuId: a.body.scene.menu.id, item: i.number });
    const before = await t.events(me, a.body.scene.lastEventId);
    await restart();
    const v = await t.call({ operation: 'getVisit', ...me });
    t.expect(v.status === 200, `after a restart, the visit answered ${say(v)}`);
    if (promises(t).restart === 'visits_end') { t.expect(v.body.status === 'ended' && v.body.endReason === 'world_failed', `after a restart, the visit is ${v.body.status}${v.body.endReason ? ` with ${v.body.endReason}` : ''}`); return; }
    t.expect(v.body.status === 'active', `the host says visits carry on, and after a restart this one is ${v.body.status}`);
    const after = await t.events(me, a.body.scene.lastEventId);
    t.expect(isDeepStrictEqual(after.slice(0, before.length), before), 'after a restart, the events are different');
    const again = await t.tryArriving({}, arriveKey); t.expect(again.body?.visit?.id === me.visit && again.body.accessToken === me.credential, `after a restart, arriving with the same key answered ${say(again)}, and not with the same visit and token`);
    const redo = await t.act(me, body, actKey); t.expect(redo.body?.id === did.body.id, 'after a restart, the same key did something a second time');
    await t.scene(me);
  },
  async 'RELY-4'(t: Tester) {
    const { restart } = t.options; if (!restart) return t.skip('it was given no way to restart the host');
    if (promises(t).restart === 'visits_end') t.skip('a restart ends every visit here', 'not_there');
    const { me, scene } = await t.arrive(); const cut: { id: string; key: string; body: Record<string, unknown> }[] = [];
    for (const i of t.harmless(scene).slice(0, 8)) { const key = longKey(); const body = { menuId: scene.menu.id, item: i.number }; const r = await t.act(me, body, key); if (r.status === 202) { cut.push({ id: r.body.id, key, body }); break; } }
    if (!cut.length) t.skip('nothing harmless takes any time here');
    await restart();
    for (const c of cut) {
      let r: Reply; const until = Date.now() + 8000;
      do { r = await t.call({ operation: 'getAction', ...me, action: c.id }); if (r.body?.status !== 'pending') break; await Bun.sleep(250); } while (Date.now() < until);
      t.expect(r.status === 200, `after a restart, the action answered ${say(r)}`);
      t.expect(r.body.status !== 'pending', 'an action that a restart cut off is still pending');
      t.expect((await t.act(me, c.body, c.key)).body?.id === c.id, 'after a restart, the same key did it a second time');
    }
  },

  async 'SECURE-1'(t: Tester) {
    const all = [t.http.url, ...(t.webSocketUrl ? [t.webSocketUrl] : [])]; const open = all.filter((u) => !/^(https|wss):/.test(u));
    if (open.length && open.every(local)) t.skip('the host is on this machine, where HTTPS is not needed', 'not_there');
    t.expect(!open.length, `${open[0]} is not encrypted`);
  },
  async 'SECURE-2'(t: Tester) {
    const r = await t.http.request({ operation: 'listAuditRecords', world: t.world.id }); t.expect(r.status === 401, `reading the audit records without a token answered ${r.status}`);
    const at = r.headers.get('www-authenticate')?.match(/resource_metadata="([^"]+)"/)?.[1]; t.expect(at, 'the 401 does not say where the metadata is');
    t.expect(new URL(at).origin === new URL(t.http.url).origin, 'the metadata is somewhere other than the host');
    const m: any = await (await fetch(at, { signal: AbortSignal.timeout(10_000) })).json().catch(() => undefined);
    t.expect(m?.resource === t.http.url, `the metadata is for ${m?.resource}, and the API is at ${t.http.url}`);
    t.expect(Array.isArray(m.authorization_servers) && m.authorization_servers.length, 'the metadata names no issuer');
    for (const i of m.authorization_servers) t.expect(i.startsWith('https:') || local(i), `the issuer ${i} is not on HTTPS`);
    if (t.options.client) t.expect(m.authorization_servers.includes(t.options.client.issuer), "the metadata doesn't name the issuer this tool was given");
  },
  async 'SECURE-3'(t: Tester) {
    const good = await t.token(['audit:read']); const ask = (credential: string) => t.call({ operation: 'listAuditRecords', credential, limit: 1 }); const [head, claims, signature] = good.split('.') as [string, string, string];
    const read = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString()); const write = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const fine = await ask(good); t.expect(fine.status === 200, `a good token answered ${say(fine)}`);
    const { privateKey, publicKey } = await generateKeyPair('ES256'); const mine = (h: object) => new SignJWT(read(claims)).setProtectedHeader({ ...read(head), alg: 'ES256', ...h }).sign(privateKey);
    const bad: [string, string][] = [
      ['altered', `${head}.${write({ ...read(claims), sub: 'somebody-else' })}.${signature}`], ['unsigned', `${write({ ...read(head), alg: 'none' })}.${claims}.`],
      ['signed by somebody else', await mine({})], ['signed by a key it brought along', await mine({ jwk: await exportJWK(publicKey) })],
    ];
    const elsewhere = await t.token(['audit:read'], 'https://somewhere-else.example/v1').catch((e) => { if (e instanceof NoToken) return undefined; throw e; });
    if (elsewhere) bad.push(['meant for another API', elsewhere]);
    for (const [what, token] of bad) { const r = await ask(token); t.expect(r.status === 401, `a token that was ${what} answered ${say(r)}`); }
    return `it didn't wait for a token to expire${elsewhere ? '' : ', and the issuer gives none for another API, so neither was tried'}`;
  },
  async 'SECURE-4'(t: Tester) {
    const a = await t.arrive(); const { visit } = a.me; const inv = await t.invite(await t.token(['invitations:write']));
    const asks: [string, Parameters<Tester['call']>[0]][] = [
      ['visits:create', { operation: 'createVisit', body: { character: { name: 'Checker' } } }], ['visits:read', { operation: 'getVisit', visit }], ['visits:read', { operation: 'listActions', visit }], ['records:read', { operation: 'getVisitRecord', visit }],
      ['invitations:read', { operation: 'listInvitations' }], ['invitations:read', { operation: 'getInvitation', invitation: inv.id }], ['invitations:write', { operation: 'createInvitation', body: { owner: 'Checker' } }],
      ['invitations:write', { operation: 'createInvitationKey', invitation: inv.id, body: {} }], ['invitations:write', { operation: 'revokeInvitation', invitation: inv.id }], ['audit:read', { operation: 'listAuditRecords' }], ['visits:end', { operation: 'endVisit', visit }], ['records:erase', { operation: 'eraseVisitRecord', visit }],
    ];
    const scene = await t.call({ operation: 'getScene', visit, credential: await t.token(SCOPES) }); t.expect(scene.status === 401, `looking through a visitor's eyes with an access token answered ${say(scene)}`);
    for (const [scope, c] of asks) {
      const no = await t.call({ ...c, credential: await t.token(SCOPES.filter((s) => s !== scope)) });
      t.expect(no.status === 403 && no.body?.code === 'insufficient_scope', `${c.operation} without ${scope} answered ${say(no)}`);
      t.expect(no.body.requiredScope === scope, `${c.operation} without ${scope} asks for ${no.body.requiredScope}`);
      if (c.operation === 'createInvitation') continue; // SECURE-5 and SECURE-6 do that, and tidy up
      const yes = await t.call({ ...c, credential: await t.token([scope]) }); t.remember(yes);
      // SECURE-10: having the scope isn't being invited
      if (c.operation === 'createVisit' && t.world.access === 'invitation' && yes.body?.code === 'invitation_required') continue;
      t.expect(yes.status < 300, `${c.operation} with ${scope} answered ${say(yes)}`);
    }
  },
  async 'SECURE-5'(t: Tester) {
    const token = await t.token(['invitations:write']); const inv = await t.invite(token); const enter = async (key: string) => { const r = await t.tryArriving({}, undefined, undefined, key); await t.call({ operation: 'endVisit', visit: r.body?.visit?.id ?? 'none', credential: r.body?.accessToken ?? 'none' }); return r; };
    const first = await enter(inv.key); if (first.status === 503) t.skip(`couldn't get in: ${first.body.code}`, 'no_way_in'); t.expect(first.status === 201, `arriving with a new invitation answered ${say(first)}`);
    const swap = (overlapSeconds: number) => t.call({ operation: 'createInvitationKey', credential: token, invitation: inv.id, idempotencyKey: longKey(), body: { overlapSeconds } });
    const second = await swap(3); t.expect(second.status === 201 && second.body.key !== inv.key, `replacing the key answered ${say(second)}`);
    const until = Date.parse(second.body.previousKeyExpiresAt ?? ''); t.expect(!Number.isNaN(until), "it doesn't say when the old key stops");
    for (const [which, key] of [['new', second.body.key], ['old', inv.key]] as const) { const r = await enter(key); if (Date.now() < until - 200) t.expect(r.status === 201, `while both should work, the ${which} key answered ${say(r)}`); }
    await Bun.sleep(Math.max(0, until - Date.now()) + 500);
    const late = await enter(inv.key); t.expect(late.status === 401, `after previousKeyExpiresAt, the old key answered ${say(late)}`);
    const third = await swap(0); const old = await enter(second.body.key); t.expect(old.status === 401, `replaced with no overlap, the old key answered ${say(old)}`);
    const now = await enter(third.body.key); t.expect(now.status === 201, `the newest key answered ${say(now)}`);
  },
  async 'SECURE-6'(t: Tester) {
    const token = await t.token(['invitations:write', 'invitations:read']); const inv = await t.invite(token);
    const inside = await t.tryArriving({}, undefined, undefined, inv.key);
    const r = await t.call({ operation: 'revokeInvitation', credential: token, invitation: inv.id }); const revoked = performance.now(); t.expect(r.status === 200 && r.body.status === 'revoked', `revoking an invitation answered ${say(r)}`);
    const a = await t.tryArriving({}, undefined, undefined, inv.key); t.expect(a.status === 401, `arriving with a revoked invitation answered ${say(a)}`);
    const i = await t.call({ operation: 'getInvitation', credential: token, invitation: inv.id }); t.expect(i.body?.status === 'revoked', `a revoked invitation says it is ${i.body?.status ?? say(i)}`);
    if (inside.status !== 201) return `it couldn't get in to see whether a visitor is shown out: ${say(inside)}`;
    let v: Reply; do { v = await t.call({ operation: 'getVisit', visit: inside.body.visit.id, credential: inside.body.accessToken }); if (v.body?.status !== 'active') break; await Bun.sleep(100); } while (performance.now() - revoked < 1000);
    t.expect(v.body?.status === 'ended', 'a second after its invitation was revoked, a visit is still going');
    t.expect(v.body.endReason === 'removed', `a visit whose invitation was revoked says it ended with ${v.body.endReason}`);
  },

  async 'SECURE-10'(t: Tester) {
    const get = (scopes: string[], resource?: string) => t.token(scopes, resource).catch((e) => { if (e instanceof NoToken) return undefined; throw e; });
    const ask = (credential: string) => t.call({ operation: 'listAuditRecords', credential, limit: 1 }); const notes: string[] = [];
    const [here, elsewhere] = [await get(['audit:read'], worldUrl(t)), await get(['audit:read'], `${t.http.url}/worlds/never-was`)];
    if (here) { const r = await ask(here); t.expect(r.status === 200, `a token for this world answered ${say(r)}`); }
    if (elsewhere) { const r = await ask(elsewhere); t.expect(r.status === 401, `a token for another world answered ${say(r)}`); }
    if (!here || !elsewhere) notes.push('the issuer gives no tokens for one world');
    if (t.world.access === 'invitation') {
      const r = await t.tryArriving({}, undefined, undefined, await t.token(['visits:create']));
      t.expect(r.status === 403 && r.body?.code === 'invitation_required', `somebody who had signed in and wasn't invited answered ${say(r)}`);
    } else notes.push('anyone may come here, so nobody could be uninvited');
    if (notes.length) return notes.join(', and ');
  },

  /** Runs near the end, over everything the others were told. */
  async 'ERROR-1'(t: Tester) {
    if (!t.answers) await t.arrive();
    const [one] = t.unlisted; t.expect(!one, `${one}, which its page doesn't list${t.unlisted.size > 1 ? `, and ${t.unlisted.size - 1} more like it` : ''}`);
  },

  async 'ERROR-2'(t: Tester) {
    // a few calls that make no sense, on top of every error that the others got
    for (const c of [{ operation: 'getVisit', visit: "x'\"--" }, { operation: 'createVisit', body: { character: { name: { first: 'Checker' } } } }, { operation: 'createVisit', body: [] }, { operation: 'getVisitRecord', visit: '%00' }] as const) await t.call({ ...c, credential: 'no such key, and none that could be one' } as Parameters<Tester['call']>[0]);
    const { me } = await t.arrive(); await t.call({ operation: 'listEvents', ...me, cursor: "' OR 1=1 --" }); await t.call({ operation: 'createAction', ...me, body: { verb: 7, target: {} } });
    const [one] = t.leaks; t.expect(!one, `an error shows how the host is built: ${one}`);
    return "it only saw the errors that it could bring about";
  },

  async 'SCALE-1'(t: Tester) {
    const { limits } = promises(t); const { me } = await t.arrive(); const owner = t.options.client ? await t.token(SCOPES) : undefined;
    const asks: [Parameters<Tester['call']>[0], number][] = [
      [{ operation: 'getHost' }, limits.publicCallsPerMinute], [{ operation: 'listWorlds' }, limits.publicCallsPerMinute], [{ operation: 'getWorld' }, limits.publicCallsPerMinute], [{ operation: 'getVisit', ...me }, limits.visitCallsPerMinute], [{ operation: 'getScene', ...me }, limits.visitCallsPerMinute],
      [{ operation: 'listEvents', ...me }, limits.visitCallsPerMinute], [{ operation: 'listActions', ...me }, limits.visitCallsPerMinute], [{ operation: 'getVisitRecord', ...me }, limits.visitCallsPerMinute], [{ operation: 'createAction', ...me, body: { verb: 'unheard_of' } }, limits.visitCallsPerMinute],
      ...(owner ? ['listVisits', 'listInvitations', 'listAuditRecords'].map((operation) => [{ operation, credential: owner }, limits.ownerCallsPerMinute] as [Parameters<Tester['call']>[0], number]) : []),
    ];
    for (const [c, limit] of asks) {
      const r = await t.call(c); t.expect(r.status < 300 && operations.find((o) => o.id === c.operation)!.limited, `${c.operation} answered ${say(r)}`);
      t.expect(r.rate, `${c.operation} doesn't say how many calls are left`);
      t.expect(r.rate.limit === limit, `${c.operation} says the limit is ${r.rate.limit}, and GET /host says ${limit}`);
      t.expect(r.rate.remaining >= 0 && r.rate.remaining < limit && r.rate.resetSeconds >= 0, `${c.operation} says ${r.rate.remaining} of ${limit} are left`);
    }
    const [x, y] = [await t.call({ operation: 'getScene', ...me }), await t.call({ operation: 'getScene', ...me })]; t.expect(y.rate!.remaining < x.rate!.remaining || y.rate!.remaining === 0, "a call doesn't use up any of the limit");
  },
  async 'SCALE-2'(t: Tester) {
    const { visitCallsPerMinute: limit } = promises(t).limits; if (limit > 600) t.skip(`the limit is ${limit} a minute, and finding it would be a flood`);
    const { me } = await t.arrive(); let over: Reply | undefined; const http = t.http;
    for (let n = 0; n <= limit && !over; n += 20) over = (await Promise.all(Array.from({ length: 20 }, () => http.call({ operation: 'getVisit', world: t.world.id, ...me })))).find((r) => r.status !== 200);
    t.expect(over, `after more than ${limit} calls in a minute, nothing was refused`);
    t.match('getVisit', over);
    t.expect(over.status === 429 && over.body?.code === 'rate_limited', `over the limit, it answered ${say(over)}`);
    t.expect(over.retryAfterSeconds! > 0, "it doesn't say how long to wait");
    const out = await http.call({ operation: 'endVisit', world: t.world.id, ...me }); t.expect(out.status === 200, `over the limit, leaving answered ${say(out)}`);
  },
  async 'SCALE-3'(t: Tester) {
    for (const operation of ['getHost', 'listWorlds', 'getWorld']) {
      const ask = (tag?: string) => t.http.request({ operation, world: t.world.id }, tag ? { 'If-None-Match': tag } : {}); const a = await ask(); await a.text(); const tag = a.headers.get('etag');
      t.expect(tag, `${operation} has no ETag`);
      const b = await ask(tag); t.expect(b.status === 304 && !(await b.text()), `${operation}, asked for again with its ETag, answered ${b.status}`);
      const c = await ask('"something-else"'); await c.text(); t.expect(c.status === 200, `${operation}, asked for with another ETag, answered ${c.status}`);
    }
  },
  async 'SCALE-4'(t: Tester) {
    const { me } = await t.arrive(); const made: string[] = []; for (let n = 0; n < 5; n++) made.push((await t.act(me, { verb: 'unheard_of' })).body.id);
    const whole = (what: string, got: string[], must: string[]) => { t.expect(new Set(got).size === got.length, `${what}: something came twice`); const lost = must.filter((i) => !got.includes(i)); t.expect(!lost.length, `${what}: ${lost.length} of ${must.length} never came`); };
    whole('listActions', (await t.all({ operation: 'listActions', ...me }, 2)).map((a) => a.id), made);
    const asks: Parameters<Tester['call']>[0][] = [{ operation: 'listWorlds' }, { operation: 'listActions', ...me }, { operation: 'listEvents', ...me }];
    if (t.options.client) {
      const owner = await t.token(SCOPES); const more = [me.visit, (await t.arrive({ character: { name: 'Second checker' } }).catch(() => undefined))?.me.visit].filter((x) => x !== undefined); const invited = [await t.invite(owner), await t.invite(owner), await t.invite(owner)].map((i) => i.id);
      whole('listVisits', (await t.all({ operation: 'listVisits', credential: owner, status: 'active' }, 1, 100)).map((v) => v.id), more); whole('listInvitations', (await t.all({ operation: 'listInvitations', credential: owner }, 2)).map((i) => i.id), invited);
      whole('listAuditRecords', (await t.all({ operation: 'listAuditRecords', credential: owner, visitId: me.visit }, 2)).map((a) => a.requestId), []);
      asks.push(...['listVisits', 'listInvitations', 'listAuditRecords'].map((operation) => ({ operation, credential: owner })));
    }
    for (const c of asks) { const r = await t.call({ ...c, cursor: 'made-up' }); t.expect(r.status === 400, `${c.operation} with a made-up cursor answered ${say(r)}`); }
    if (!t.options.client) return 'it could not sign in, so only the lists a visitor can see were read';
  },

  async 'AUDIT-1'(t: Tester) {
    const owner = await t.token(SCOPES); const key = longKey(); const a = await t.tryArriving({}, key); t.expect(a.status === 201, `arriving answered ${say(a)}`); const me: Me = { visit: a.body.visit.id, credential: a.body.accessToken };
    const did: [string, Reply, string][] = [['createVisit', a, 'succeeded']]; const inv = await t.invite(owner);
    did.push(['createAction', await t.act(me, { verb: 'unheard_of' }), 'refused'], ['getScene', await t.call({ operation: 'getScene', visit: me.visit, credential: 'w'.repeat(43) }), 'failed'], ['getVisit', await t.call({ operation: 'getVisit', visit: me.visit, credential: owner }), 'succeeded']);
    did.push(['getVisitRecord', await t.call({ operation: 'getVisitRecord', visit: me.visit, credential: owner }), 'succeeded'], ['endVisit', await t.call({ operation: 'endVisit', ...me }), 'succeeded']);
    const log = [...(await audited(t, { visitId: me.visit })), ...(await audited(t, { invitationId: inv.id }))]; did.push(['createInvitation', { status: 201, requestId: inv.requestId }, 'succeeded']);
    for (const [operation, r, outcome] of did) {
      const found = log.find((l) => l.requestId === r.requestId); t.expect(found, `${operation} left no audit record`);
      t.expect(found.operation === operation && found.status === r.status, `${operation} answered ${r.status}, and its record says ${found.operation} ${found.status}`);
      t.expect(found.outcome === outcome, `${operation} ${outcome}, and its record says it ${found.outcome}`);
    }
    const who = (o: string) => log.find((l) => l.operation === o)!.actor; t.expect(who('createAction').role === 'visitor' && who('createAction').id === me.visit, "the record of an action doesn't say which visitor did it");
    t.expect(who('getVisitRecord').role === 'operator' && who('getVisitRecord').id, "the record of an operator's read doesn't say who it was");
  },
  async 'AUDIT-2'(t: Tester) {
    const name = `Checker ${letters(8)}`; const words = phrase(); const a = await t.arrive({ character: { name, persona: words } }); const inv = await t.invite(await t.token(SCOPES));
    if (talks(t)) await t.act(a.me, { verb: 'say', arguments: { text: words } }); await t.act(a.me, { verb: 'unheard_of', arguments: { text: words } });
    const log = JSON.stringify([...(await audited(t, { visitId: a.me.visit })), ...(await audited(t, { invitationId: inv.id }))]);
    for (const [what, secret] of [["the visit's token", a.me.credential], ["the invitation's key", inv.key], ['what was said', words], ["the character's name", name]] as const) t.expect(!log.includes(secret), `the audit records hold ${what}`);
  },
  async 'AUDIT-3'(t: Tester) {
    const token = await t.token(SCOPES); const { me } = await t.arrive(); const [one] = await audited(t, { visitId: me.visit }); t.expect(one, 'arriving left no audit record');
    for (const [method, path] of [['DELETE', 'audit-records'], ['POST', 'audit-records'], ['DELETE', `audit-records/${one.id}`], ['PATCH', `audit-records/${one.id}`]] as const) {
      const r = await fetch(`${worldUrl(t)}/${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(method === 'DELETE' ? {} : { body: '{}' }), signal: AbortSignal.timeout(10_000) }); await r.text();
      t.expect(r.status === 404 || r.status === 405, `${method} on ${path.replace(one.id, 'a record')} answered ${r.status}`);
    }
    t.expect((await audited(t, { visitId: me.visit })).some((r) => r.id === one.id), 'an audit record is gone');
  },
  async 'TRACE-1'(t: Tester) {
    const { me } = await t.arrive(); const hex = (n: number) => Buffer.from(crypto.getRandomValues(new Uint8Array(n))).toString('hex'); const id = hex(16);
    const r = await t.call({ operation: 'createAction', ...me, body: { verb: 'unheard_of' }, traceparent: `00-${id}-${hex(8)}-01` }); const bad = await t.call({ operation: 'createAction', ...me, body: { verb: 'unheard_of' }, traceparent: '00-nonsense' });
    t.expect(bad.status < 300, `a malformed traceparent answered ${say(bad)}`);
    const log = await audited(t, { visitId: me.visit }); t.expect(log.find((l) => l.requestId === r.requestId)?.traceId === id, "the audit record doesn't have the trace's id");
  },

  async 'PRIVACY-1'(t: Tester) {
    const { visitSeconds, auditSeconds } = promises(t).retention; if (Math.max(visitSeconds, auditSeconds) <= 3600) return;
    t.expect(t.world.ruleCard.retention !== 'nothing', `the rule card says nothing is kept, and things are kept for ${Math.max(visitSeconds, auditSeconds)} seconds`);
  },
  async 'PRIVACY-2'(t: Tester) {
    const persona = phrase(); const { me, scene } = await t.arrive({ character: { name: 'Checker', persona } }); const words = phrase();
    const asked = await t.act(me, talks(t) ? { verb: 'say', arguments: { text: words } } : { verb: 'unheard_of', arguments: { text: words } }); const events = await t.events(me, scene.lastEventId);
    for (const when of ['during the visit', 'after it']) {
      if (when === 'after it') await t.call({ operation: 'endVisit', ...me });
      const r = await t.call({ operation: 'getVisitRecord', ...me }); t.expect(r.status === 200, `${when}, asking for everything answered ${say(r)}`);
      t.expect(r.body.request.character.persona === persona, `${when}, the record leaves out what was sent to arrive`);
      t.expect(r.body.actions.some((a: any) => a.action.id === asked.body.id && a.request.arguments?.text === words), `${when}, the record leaves out what was asked for`);
      t.expect(events.every((e) => r.body.events.some((x: any) => x.id === e.id)), `${when}, the record leaves out some events`);
      if (when === 'after it') t.expect(r.body.recap, 'the record leaves out the recap');
    }
  },
  async 'PRIVACY-3'(t: Tester) {
    const witness = await t.arrive({ character: { name: 'Witness' } }); const name = `Checker ${letters(8)}`; const words = phrase(); const { me } = await t.arrive({ character: { name } });
    // somebody who comes in later, hears it all, and has nothing to do with it
    const key = longKey(); const later = await t.tryArriving({ character: { name: 'Bystander' } }, key); const bystander: Me | undefined = later.status === 201 ? { visit: later.body.visit.id, credential: later.body.accessToken } : undefined;
    if (talks(t)) await t.act(me, { verb: 'say', arguments: { text: words } }); await t.act(witness.me, { verb: 'wave', target: me.visit }, longKey()); await t.scene(witness.me);
    const early = await t.call({ operation: 'eraseVisitRecord', ...me }); t.expect(early.status === 409 && early.body?.code === 'visit_active', `erasing a visit that is still going answered ${say(early)}`);
    await t.call({ operation: 'endVisit', ...me });
    for (const time of ['', ' a second time']) { const r = await t.call({ operation: 'eraseVisitRecord', ...me }); t.expect(r.status === 204, `erasing${time} answered ${say(r)}`); }
    for (const operation of ['getVisit', 'getRecap', 'getVisitRecord']) { const r = await t.call({ operation, ...me }); t.expect(r.status === 404, `after erasing, ${operation} answered ${say(r)}`); }
    const seen: [string, string][] = [];
    if (bystander) seen.push(["another visitor's arrival, asked for again", JSON.stringify((await t.tryArriving({ character: { name: 'Bystander' } }, key)).body)]);
    for (const [who, w] of [["another visitor's record", witness.me], ["a bystander's record", bystander]] as const) if (w) { await t.call({ operation: 'endVisit', ...w }); seen.push([who, JSON.stringify((await t.call({ operation: 'getVisitRecord', ...w })).body)]); }
    if (t.options.client) { const token = await t.token(SCOPES); seen.push(['the list of visits', JSON.stringify(await t.all({ operation: 'listVisits', credential: token }, 100, 20))]); t.expect((await audited(t, { visitId: me.visit })).some((r) => r.operation === 'eraseVisitRecord'), 'the erasure left no audit record'); }
    for (const [where, text] of seen) { t.expect(!text.includes(words), `what was said is still in ${where}`); t.expect(!text.includes(name), `the name is still in ${where}`); }
  },

  async 'STABLE-1'(t: Tester) {
    const v: any = ((await (await fetch(new URL('/.well-known/visit', t.http.url))).json()) as any).versions.find((x: any) => x.version === '1'); const r = await t.http.request({ operation: 'getWorld', world: t.world.id }); await r.text(); const from = r.headers.get('deprecation')?.match(/^@(\d+)$/)?.[1]; const until = r.headers.get('sunset');
    if (!v.retiresAt && !until && !r.headers.has('deprecation')) t.skip('this version is not being retired', 'not_there');
    t.expect(v.retiresAt, "the headers say this version is being retired, and /.well-known/visit doesn't"); t.expect(from && until, `/.well-known/visit says this version is being retired, and answers have no ${from ? 'Sunset' : 'Deprecation'} header`);
    t.expect(Math.abs(Date.parse(until) - Date.parse(v.retiresAt)) < 1000, 'Sunset and retiresAt are different');
    t.expect(Date.parse(until) - Number(from) * 1000 >= 180 * 86_400_000, `it gives ${Math.floor((Date.parse(until) / 1000 - Number(from)) / 86_400)} days' notice, not 180`);
  },
};
