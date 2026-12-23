/** Checks OAuth 2 access tokens (RFC 9068) from one issuer this host was set up to trust. */
import { createRemoteJWKSet, errors, jwtVerify } from 'jose';
import { CallError } from './host.ts';
import type { Principal } from './types.ts';

export const SCOPES = ['visits:create', 'visits:read', 'visits:end', 'records:read', 'records:erase', 'invitations:read', 'invitations:write', 'audit:read'];
export interface Authorizer {
  issuer: string;
  /** Who a token speaks for, or nothing if it is no good. `world` is the address of the world it came to, if any. Throws `busy` if the issuer can't be reached. */
  verify(token: string, world?: string): Promise<Principal | undefined>;
}
/**
 * `resource` is the address of the API. A token must have that for its audience, or the address of the world it is sent to.
 *
 * `invites`: this issuer gives out a token for a world only to somebody who is invited there. Many issuers give one for any
 * address to anyone who can sign in, so leave it out unless you know (SECURE-10).
 */
export function trust({ issuer, jwksUrl, invites = false }: { issuer: string; jwksUrl: string; invites?: boolean }): (resource: string) => Authorizer {
  // the keys are fetched again when a token names one it hasn't seen, so the issuer can replace them
  const keys = createRemoteJWKSet(new URL(jwksUrl), { timeoutDuration: 3000, cooldownDuration: 5000 });
  return (resource) => ({
    issuer,
    async verify(token, world) {
      try {
        const { payload } = await jwtVerify(token, keys, { issuer, audience: world ? [resource, world] : resource, typ: 'at+jwt', algorithms: ['ES256', 'EdDSA', 'RS256', 'PS256'], requiredClaims: ['exp', 'iat', 'sub', 'client_id'], clockTolerance: 5 });
        if (typeof payload.client_id !== 'string') return undefined; const aud = [payload.aud].flat();
        return { issuer, subject: payload.sub!, clientId: payload.client_id, scopes: typeof payload.scope === 'string' ? payload.scope.split(' ') : [], ...(invites && world && aud.includes(world) ? { invited: true } : {}), ...(aud.includes(resource) ? {} : { oneWorld: true }) };
      } catch (e) {
        if (e instanceof errors.JWKSTimeout || !(e instanceof errors.JOSEError) || e.code === 'ERR_JOSE_GENERIC') throw new CallError('busy', "Tokens can't be checked just now.", {}, 5);
        return undefined;
      }
    },
  });
}
