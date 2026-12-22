/** Checks OAuth 2 access tokens (RFC 9068) from one issuer this host was set up to trust. */
import { createRemoteJWKSet, errors, jwtVerify } from 'jose';
import { CallError } from './host.ts';
import type { Principal } from './types.ts';

export const SCOPES = ['visits:create', 'visits:read', 'visits:end', 'records:read', 'records:erase', 'invitations:read', 'invitations:write', 'audit:read'];
export interface Authorizer {
  issuer: string;
  /** Who a token speaks for, or nothing if it is no good. Throws `busy` if the issuer can't be reached. */
  verify(token: string): Promise<Principal | undefined>;
}
/** `resource` is the address of the API, and the audience a token must have. */
export function trust({ issuer, jwksUrl }: { issuer: string; jwksUrl: string }): (resource: string) => Authorizer {
  // the keys are fetched again when a token names one it hasn't seen, so the issuer can replace them
  const keys = createRemoteJWKSet(new URL(jwksUrl), { timeoutDuration: 3000, cooldownDuration: 5000 });
  return (resource) => ({
    issuer,
    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, keys, { issuer, audience: resource, typ: 'at+jwt', algorithms: ['ES256', 'EdDSA', 'RS256', 'PS256'], requiredClaims: ['exp', 'iat', 'sub', 'client_id'], clockTolerance: 5 });
        if (typeof payload.client_id !== 'string') return undefined;
        return { issuer, subject: payload.sub!, clientId: payload.client_id, scopes: typeof payload.scope === 'string' ? payload.scope.split(' ') : [] };
      } catch (e) {
        if (e instanceof errors.JWKSTimeout || !(e instanceof errors.JOSEError) || e.code === 'ERR_JOSE_GENERIC') throw new CallError('busy', "Tokens can't be checked just now.", {}, 5);
        return undefined;
      }
    },
  });
}
