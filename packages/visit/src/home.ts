/** The `home` module, at a world: whose word it takes for who may come in. See modules/home.md. */
import { createLocalJWKSet, decodeJwt, errors, jwtVerify, type JSONWebKeySet, type JWTVerifyGetKey } from 'jose';
import { textOf } from './client.ts';
import { CallError, plain } from './host.ts';
import { faults } from './schemas.ts';
import type { PassClaims, Principal } from './types.ts';

/** A pass lasts five minutes at most, and two clocks may differ by half a minute. */
export const PASS_SECONDS = 300;
export const CLOCK_SECONDS = 30;
const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
const MINUTE = 60_000;

/** The address of a home, if it is one that can be trusted with a door: HTTPS, or this machine. */
export function homeAddress(address: string): string {
  if (faults('home#HomeUrl', address).length || !URL.canParse(address)) throw new Error(`${address} isn't the address of a home`);
  const { protocol, hostname, username, password } = new URL(address);
  if (username || password) throw new Error("A home's address has no name or password in it");
  if (protocol !== 'https:' && !LOCAL.includes(hostname)) throw new Error(`${address} isn't HTTPS, so anyone on the way could let themselves in`);
  return address;
}

/** What a token turned out to be: somebody, or why not. */
export type Checked = { principal: Principal } | { why: string };
export interface HomeTrust { address: string; verify(token: string, worldUrl: string): Promise<Checked> }

/**
 * Trusts one home (HOME-10). Its keys are fetched from its own address, again every ten minutes, and again for a key it hasn't
 * seen, though not more than twice a minute for that. If the home is down, what it had is good for a day.
 */
export function trustHome(address: string, { now = Date.now, get = fetch }: { now?: () => number; get?: (url: string, init: RequestInit) => Promise<Response> } = {}): HomeTrust {
  homeAddress(address); let had: { keys: JWTVerifyGetKey; at: number } | undefined; let tried = -Infinity; let going: Promise<void> | undefined;
  const look = () => (going ??= (async () => {
    tried = now();
    try {
      const r = await get(`${address}/keys`, { redirect: 'error', signal: AbortSignal.timeout(3000) }); if (!r.ok) return;
      had = { keys: createLocalJWKSet(JSON.parse(await textOf(r, 65_536)) as JSONWebKeySet), at: now() };
    } catch { /* what it had will have to do */ } finally { going = undefined; }
  })());
  const key: JWTVerifyGetKey = async (header, token) => {
    if ((!had || now() - had.at >= 10 * MINUTE) && now() - tried >= 5000) await look(); else if (going) await going;
    if (!had || now() - had.at >= 24 * 60 * MINUTE) throw new CallError('busy', "The home that says who may come in can't be reached.", {}, 5);
    try { return await had.keys(header, token); } catch (e) {
      if (!(e instanceof errors.JWKSNoMatchingKey) || now() - tried < MINUTE / 2) throw e;
      await look(); return had.keys(header, token);
    }
  };
  return {
    address,
    async verify(token, worldUrl) {
      try {
        const { payload } = await jwtVerify(token, key, { issuer: address, audience: worldUrl, typ: 'at+jwt', algorithms: ['ES256', 'EdDSA'], clockTolerance: CLOCK_SECONDS, maxTokenAge: PASS_SECONDS, currentDate: new Date(now()) });
        // one world, and no list of them
        if (faults('home#HomeClaims', payload).length || payload.client_id !== address) return { why: "That isn't a pass this world can read." };
        const c = payload as unknown as PassClaims; if (c.exp - c.iat > PASS_SECONDS) return { why: 'A pass lasts five minutes at most.' };
        const scopes = c.scope.split(' '); const arrives = scopes.includes('visits:create');
        // a limit nobody here knows is one nobody here would keep (HOME-8)
        if (arrives && (faults('home#Pass', payload).length || !plain(c.owner!) || !['boolean', 'undefined'].includes(typeof c.ownerVerified) || !plain(c.character!.name) || !c.character!.name.trim())) return { why: 'That pass says something this world does not know.' };
        return { principal: { issuer: address, subject: c.sub, clientId: address, scopes, invited: true, oneWorld: true, pass: { id: c.jti, givenAt: Math.round(c.iat * 1000), ...(arrives ? { owner: c.owner!, ...(c.ownerVerified === false ? { ownerVerified: false } : {}), character: c.character!, limits: c.limits ?? {} } : {}) } } };
      } catch (e) {
        if (e instanceof CallError) throw e;
        if (e instanceof errors.JWTExpired || (e instanceof errors.JWTClaimValidationFailed && e.claim === 'iat')) return { why: "That pass has run out, or this world's clock and the home's don't agree." };
        return { why: "That pass isn't one of ours, or isn't for this world." };
      }
    },
  };
}
/** Whether a credential says it is from this home. Nothing is checked yet. */
export function claims(token: string, home: string): boolean { try { return decodeJwt(token).iss === home; } catch { return false; } }

/** Asks an owner's own home for something, with the key to it. Nowhere else ever gets that key: no redirects. */
export async function askHome({ address, key }: { address: string; key: string }, path: 'shares' | 'passes', body?: object): Promise<{ status: number; body: any }> {
  const r = await fetch(`${homeAddress(address)}/${path}`, { method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await textOf(r, 1_048_576); return { status: r.status, body: text ? JSON.parse(text) : undefined };
}
