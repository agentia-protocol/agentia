/** The checks for the `seal` module. The tool makes its own proofs, good and bad, from keys it makes up each time. */
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from 'jose';
import type { Reply } from 'visit/types';
import type { Check } from './checks.ts';
import { longKey, say, type Tester } from './tester.ts';

interface Mine { key: CryptoKey; jwk: JWK; alg: string }
interface Odd { claims?: Record<string, unknown>; /** Signed by this one, under the other's key. */ signedBy?: Mine; typ?: string }
const make = async (alg = 'EdDSA'): Promise<Mine> => { const k = await generateKeyPair(alg, { extractable: true }); return { key: k.privateKey, jwk: await exportJWK(k.publicKey), alg }; };
const FULL = ['world_full', 'world_closed', 'mind_not_allowed'];
const seconds = () => Math.floor(Date.now() / 1000);

function seals(t: Tester) {
  const url = t.world.url;
  const proof = (k: Mine, { claims = {}, signedBy = k, typ = 'dpop+jwt' }: Odd = {}, to = '/visits') => new SignJWT(Object.fromEntries(Object.entries({ jti: crypto.randomUUID(), htm: 'POST', htu: `${url}${to}`, iat: seconds(), ...claims }).filter(([, v]) => v !== undefined))).setProtectedHeader({ alg: k.alg, typ, jwk: k.jwk }).sign(signedBy.key);
  /** Arrives with a proof, and nothing else unless it is said. */
  const show = async (dpop: string, { credential, name = 'Checker' }: { credential?: string; name?: string } = {}): Promise<Reply> => {
    const r = await t.call({ operation: 'createVisit', dpop, idempotencyKey: longKey(), ...(credential ? { credential } : {}), body: { owner: 'Somebody', agent: { mind: 'script' }, character: { name }, modules: t.allModules() } }); t.remember(r);
    if (FULL.includes(r.body?.code)) t.skip(`couldn't get in: ${r.body.code}`, 'no_way_in'); return r;
  };
  const leave = (r: Reply) => t.call({ operation: 'endVisit', visit: r.body.visit.id, credential: r.body.accessToken });
  /** With what gets it into a world by invitation, if it has that. */
  const come = async (k: Mine, name?: string) => { const credential = await t.wayIn(name); const r = await show(await proof(k), { ...(credential ? { credential } : {}), ...(name ? { name } : {}) }); t.expect(r.status === 201, `arriving with a good proof answered ${say(r)}`); return r; };
  return { proof, show, leave, come };
}

export const checks: Record<string, Check> = {
  async 'SEAL-1'(t: Tester) {
    const s = seals(t); const [me, other, p256] = await Promise.all([make(), make(), make('ES256')]); const spent = await s.proof(me);
    const free = t.world.access === 'anyone'; const way = async () => { const c = await t.wayIn(); return c ? { credential: c } : {}; };
    for (const good of [spent, await s.proof(p256)]) { const r = await s.show(good, await way()); t.expect(r.status === 201, `arriving with a good proof answered ${say(r)}`); await s.leave(r); }
    const [head, , sign] = (await s.proof(me)).split('.'); const altered = [head, Buffer.from(JSON.stringify({ jti: crypto.randomUUID(), htm: 'POST', htu: `${t.world.url}/visits`, iat: seconds() })).toString('base64url'), sign].join('.');
    const bad: [string, string][] = [
      ['that was used before', spent], ['that was altered', altered], ["with somebody else's key, and not their signature", await s.proof(other, { signedBy: me })],
      ['for another world', await s.proof(me, { claims: { htu: 'https://elsewhere.example/v1/worlds/other/visits' } })], ['for knocking', await s.proof(me, {}, '/knocks')], ['for another method', await s.proof(me, { claims: { htm: 'GET' } })],
      ['an hour old', await s.proof(me, { claims: { iat: seconds() - 3600 } })], ['from an hour ahead', await s.proof(me, { claims: { iat: seconds() + 3600 } })], ['with no time', await s.proof(me, { claims: { iat: undefined } })], ['with no id', await s.proof(me, { claims: { jti: undefined } })],
      ['that says it is something else', await s.proof(me, { typ: 'jwt' })], ['that is no proof at all', 'x.y.z'],
    ];
    for (const [what, dpop] of bad) { const r = await s.show(dpop, await way()); if (r.status === 201) await s.leave(r); t.expect(r.status === 401 && r.body?.code === 'seal_invalid', `a proof ${what} answered ${say(r)}`); }
    if (free) { const r = await t.call({ operation: 'createKnock', dpop: spent, body: { character: { name: 'Checker' } } }); t.expect(r.status === 401 && r.body?.code === 'seal_invalid', `knocking with a proof that was used for arriving answered ${say(r)}`); }
  },
  async 'SEAL-2'(t: Tester) {
    const s = seals(t); const [me, other] = await Promise.all([make(), make()]); const id = async (k: Mine, name?: string) => { const r = await s.come(k, name); await s.leave(r); return r.body.visit.characterId as string | undefined; };
    const first = await id(me); if (!first) t.skip("this world doesn't remember its visitors", 'not_there');
    t.expect((await id(me)) === first, 'the same seal and name came back as somebody new'); t.expect((await id(other)) !== first, 'another seal is the same character'); t.expect((await id(me, 'Somebody else')) !== first, 'another name with the same seal is the same character');
    const bare = await t.arrive(); t.expect(bare.visit.characterId !== first, 'somebody with no seal is the same character');
  },
  async 'SEAL-3'(t: Tester) {
    const s = seals(t); const open = t.world.access === 'anyone'; const witness = open ? await t.arrive({ character: { name: 'Witness' } }) : undefined; const name = `Stranger ${longKey().slice(6, 12)}`; const r = await s.show(await s.proof(await make()), { name });
    if (!witness) { if (r.status === 201) await s.leave(r); return t.expect(['invitation_required', 'unauthorized'].includes(r.body?.code), `a seal that nobody invited answered ${say(r)}`); }
    t.expect(r.status === 201, `arriving with a good proof answered ${say(r)}`); const shown = ((await t.scene(witness.me)).beings ?? []).filter((b) => b.name === name); t.expect(!shown.some((b) => b.ownerVerified), 'a stranger with a seal has an owner that is verified'); await s.leave(r);
    if (!shown.length) return 'it was never shown whose the visitor was';
  },
  async 'SEAL-4'(t: Tester) {
    const key = t.options.once; if (!key) t.skip('it was given no one-time invitation (see VISIT_ONE_TIME_INVITATION)', 'no_way_in');
    const s = seals(t); const [me, other] = await Promise.all([make(), make()]); const bare = await t.call({ operation: 'createVisit', credential: key, idempotencyKey: longKey(), body: { character: { name: 'Checker' } } }); t.remember(bare); t.expect(bare.status === 401, `a one-time invitation with no seal answered ${say(bare)}`);
    const first = await s.show(await s.proof(me), { credential: key }); t.expect(first.status === 201, `a one-time invitation with its first seal answered ${say(first)}`); await s.leave(first);
    const second = await s.show(await s.proof(other), { credential: key }); t.expect(second.status === 401, `a one-time invitation with a second seal answered ${say(second)}`);
    const back = await s.show(await s.proof(me)); t.expect(back.status === 201, `coming back with the seal alone answered ${say(back)}`); await s.leave(back);
    const k = await t.call({ operation: 'createKnock', dpop: await s.proof(me, {}, '/knocks'), body: { character: { name: 'Checker' } } }); t.expect(k.body?.knock?.status === 'open', `knocking with a seal that is on the list answered ${say(k)}`);
  },
};
