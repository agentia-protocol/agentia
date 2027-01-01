/** The checks for the `home` module. The tool is the world's home while it looks, so it can sign what no real home would. */
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import type { Reply, World } from 'visit/types';
import type { Check } from './checks.ts';
import { longKey, say, type Tester } from './tester.ts';

/** What is changed about a pass before it is signed. `undefined` leaves a claim out. */
export interface Odd { claims?: Record<string, unknown>; typ?: string; /** Signed by somebody else, under the same key id. */ forged?: boolean }
export interface TestHome { address: string; sign(worldUrl: string, odd?: Odd): Promise<string>; stop(): Promise<void> }

/** A home for the world being looked at. The world has to be started with this for its home's address. */
export async function openTestHome(port = 0): Promise<TestHome> {
  const [mine, other] = await Promise.all([generateKeyPair('ES256'), generateKeyPair('ES256')]); const jwk = { ...(await exportJWK(mine.publicKey)), kid: 'checker', alg: 'ES256', use: 'sig' };
  const s = Bun.serve({ port, hostname: '127.0.0.1', fetch: (r) => (new URL(r.url).pathname === '/h/checker/keys' ? Response.json({ keys: [jwk] }) : new Response(null, { status: 404 })) }); const address = `http://127.0.0.1:${s.port}/h/checker`;
  return {
    address, stop: () => s.stop(true),
    async sign(aud, { claims = {}, typ = 'at+jwt', forged = false } = {}) {
      const iat = Date.now() / 1000; const key: CryptoKey = (forged ? other : mine).privateKey;
      const pass = { iss: address, aud, iat, exp: iat + 240, jti: `pas_${crypto.randomUUID()}`, client_id: address, sub: 'own_checker', scope: 'visits:create', owner: 'Friend of the checker', character: { id: 'char_checker', name: 'Checker' }, ...claims };
      return new SignJWT(Object.fromEntries(Object.entries(pass).filter(([, v]) => v !== undefined))).setProtectedHeader({ alg: 'ES256', typ, kid: 'checker' }).sign(key);
    },
  };
}

const FULL = ['world_full', 'world_closed', 'mind_not_allowed'];
function home(t: Tester) {
  const h = t.options.home; if (!h) t.skip("it isn't this world's home (see --home)", 'no_way_in');
  const url = (t.world as World).url;
  const pass = (odd?: Odd) => h.sign(url, odd);
  const come = (credential: string, key?: string, more: object = {}) => t.tryArriving({ character: { name: 'Somebody else' }, ...more }, key, undefined, credential);
  /** Gets in, or says what is wrong. */
  const enter = async (odd?: Odd, why = 'arriving with a good pass') => { const r = await come(await pass(odd)); if (FULL.includes(r.body?.code)) t.skip(`couldn't get in: ${r.body.code}`, 'no_way_in'); t.expect(r.status === 201, `${why} answered ${say(r)}`); return r; };
  const refuse = async (odd: Odd, what: string, code = 'unauthorized') => { const r = await come(await pass(odd)); t.expect(r.body?.code === code, `a pass ${what} answered ${say(r)}`); };
  const remove = async (body: object, claims: Record<string, unknown> = {}): Promise<Reply> => t.call({ operation: 'createRemoval', credential: await h.sign(url, { claims: { sub: 'home', scope: 'visits:end', owner: undefined, character: undefined, ...claims } }), body });
  const state = async (r: Reply) => { const v = await t.call({ operation: 'getVisit', visit: r.body.visit.id, credential: r.body.accessToken }); return v.body?.endReason ?? v.body?.status ?? say(v); };
  return { h, url, pass, come, enter, refuse, remove, state };
}
/** So that one check's removals are nobody else's. */
const somebody = () => `own_${crypto.randomUUID().slice(0, 13)}`;
const now = () => Date.now() / 1000;

export const checks: Record<string, Check> = {
  async 'HOME-1'(t: Tester) {
    const { enter } = home(t); const owner = `Friend ${longKey().slice(6, 14)}`; const r = await enter({ claims: { sub: somebody(), owner, character: { id: 'char_checker', name: 'Pebble' } } });
    t.expect(r.body.visit.characterName === 'Pebble', `the pass says the character is Pebble, and the visit says ${r.body.visit.characterName}`);
    const w = await enter({ claims: { sub: somebody() } }); const me = { visit: w.body.visit.id, credential: w.body.accessToken };
    if (r.body.visit.role === 'visitor' && r.body.visit.modules.speech && t.options.speak !== false) await t.act({ visit: r.body.visit.id, credential: r.body.accessToken }, { verb: 'say', arguments: { text: 'Hello.' } });
    const shown = [...((await t.scene(me)).beings ?? []), ...(await t.events(me, w.body.scene.lastEventId)).map((e) => e.source)].filter((x) => x.id === r.body.visit.id && x.owner !== undefined);
    if (!shown.length) return 'it was never shown whose the visitor was';
    t.expect(shown.every((x) => x.owner === owner && x.ownerVerified), `the pass says the owner is ${owner}, and it isn't shown so, as verified`);
  },
  async 'HOME-2'(t: Tester) {
    const { pass, come, enter, refuse } = home(t); await enter();
    await refuse({ forged: true }, 'signed by somebody else'); await refuse({ typ: 'JWT' }, 'of another type');
    const [head, , mark] = (await pass()).split('.') as [string, string, string]; const [, mine] = (await pass({ claims: { owner: 'Somebody important' } })).split('.');
    const bent = await come([head, mine, mark].join('.')); t.expect(bent.body?.code === 'unauthorized', `an altered pass answered ${say(bent)}`);
    const none = `${btoa(JSON.stringify({ alg: 'none', typ: 'at+jwt' })).replace(/=+$/, '')}.${mine}.x`; const bare = await come(none); t.expect(bare.body?.code === 'unauthorized', `an unsigned pass answered ${say(bare)}`);
    await refuse({ claims: { iss: 'https://home.example/h/other' } }, 'from another home');
  },
  async 'HOME-3'(t: Tester) {
    const { url, enter, refuse } = home(t); await enter();
    for (const aud of [`${url}-2`, t.http.url, 'https://host.example/v1/worlds/other']) await refuse({ claims: { aud } }, `for ${aud}`);
  },
  async 'HOME-4'(t: Tester) {
    const { enter, refuse } = home(t); await enter(); const n = now();
    await refuse({ claims: { iat: n - 290, exp: n - 60 } }, 'that ran out a minute ago'); await refuse({ claims: { iat: n + 120, exp: n + 300 } }, 'dated two minutes from now'); await refuse({ claims: { iat: n, exp: n + 3600 } }, 'that lasts an hour');
    await refuse({ claims: { iat: undefined } }, "that doesn't say when it was given");
  },
  async 'HOME-5'(t: Tester) {
    const { pass, enter, refuse, remove, state } = home(t); const sub = somebody(); const inside = await enter({ claims: { sub } });
    await refuse({ claims: { scope: 'visits:end' } }, "for something else than arriving", 'insufficient_scope');
    const r = await remove({ subject: sub, removedAt: new Date().toISOString() }, { scope: 'visits:create', owner: 'Somebody', character: { id: 'char_checker', name: 'Checker' } }); t.expect(r.body?.code === 'insufficient_scope', `a removal with a pass for arriving answered ${say(r)}`);
    t.expect((await state(inside)) === 'active', 'a pass for arriving showed somebody out');
    // nor is it good for reading what others did
    const list = await t.call({ operation: 'getVisit', visit: inside.body.visit.id, credential: await pass({ claims: { scope: 'visits:create visits:read' } }) }); t.expect(list.status >= 400, "a pass was enough to read somebody's visit");
  },
  async 'HOME-6'(t: Tester) {
    const { pass, come, enter, remove, state } = home(t); const [sub, other] = [somebody(), somebody()]; const inside = [await enter({ claims: { sub } }), await enter({ claims: { sub } })]; const bystander = await enter({ claims: { sub: other } });
    const n = now(); const early = await pass({ claims: { sub, iat: n - 5, exp: n + 200 } }); const removedAt = new Date().toISOString(); const r = await remove({ subject: sub, removedAt }); const done = performance.now();
    t.expect(r.status === 200, `a removal answered ${say(r)}`); t.expect(r.body.endedVisits === inside.length, `it had ${inside.length} visits going, and the removal says it ended ${r.body.endedVisits}`);
    for (const v of inside) { let s = await state(v); while (s === 'active' && performance.now() - done < 1000) { await Bun.sleep(100); s = await state(v); } t.expect(s === 'removed', `a second after its owner was removed, a visit is ${s}`); }
    t.expect((await state(bystander)) === 'active', "somebody else's visit ended as well");
    const a = await come(early); t.expect(a.body?.code === 'unauthorized', `a pass from before the removal answered ${say(a)}`);
    const again = await remove({ subject: sub, removedAt }); t.expect(again.status === 200 && again.body.endedVisits === 0, `the same removal again answered ${say(again)}`);
    // shared again since: whole seconds, so that a clock that counts them isn't taken to be wrong
    await Bun.sleep(1100); await enter({ claims: { sub } }, 'a pass given after the removal');
  },
  async 'HOME-7'(t: Tester) {
    const { pass, come } = home(t); const sub = somebody(); const [one, key] = [await pass({ claims: { sub } }), longKey()]; const first = await come(one, key); if (FULL.includes(first.body?.code)) t.skip(`couldn't get in: ${first.body.code}`, 'no_way_in'); t.expect(first.status === 201, `arriving with a good pass answered ${say(first)}`);
    const same = async (p: string, what: string) => { const r = await come(p, key); t.expect(r.status === 201 && r.body.visit?.id === first.body.visit.id, `the same arrival, sent again with ${what}, answered ${say(r)}${r.status === 201 ? ' with another visit' : ''}`); };
    await same(one, 'the same pass'); const fresh = await pass({ claims: { sub } }); await same(fresh, 'a new pass');
    for (const [p, k, what] of [[one, longKey(), 'another key'], [one, undefined, 'no key'], [fresh, longKey(), 'another key, after it was good for a repeat']] as const) { const r = await come(p, k); t.expect(r.body?.code === 'unauthorized', `a used pass with ${what} answered ${say(r)}`); }
  },
  async 'HOME-8'(t: Tester) {
    const { pass, come, enter, refuse } = home(t); const sub = somebody(); const limits = { atOnce: 1, visitMinutes: 1 }; const r = await enter({ claims: { sub, limits } });
    const lasts = (Date.parse(r.body.visit.expiresAt) - Date.parse(r.body.visit.createdAt)) / 1000; t.expect(lasts <= 61, `a visit with a pass for one minute says it may go on for ${Math.round(lasts)} seconds`);
    await refuse({ claims: { sub, limits } }, 'for one visit at once, with one going on,', 'too_many_visits');
    await refuse({ claims: { sub: somebody(), limits: { atOnce: 1, 'com.example/onlyOnTuesdays': true } } }, 'with a limit nobody knows');
    await t.call({ operation: 'endVisit', visit: r.body.visit.id, credential: r.body.accessToken }); const next = await come(await pass({ claims: { sub, limits } })); t.expect(next.status === 201 || FULL.includes(next.body?.code), `one visit was over, and the next answered ${say(next)}`);
  },
};
