/**
 * A tiny OAuth issuer, so that the examples and tests have one. **Only for this machine.** A real world uses the
 * one its company already has.
 */
import { calculateJwkThumbprint, exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from 'jose';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';

export interface Client { id: string; secret: string; scopes: string[] }
const digest = (s: string) => createHash('sha256').update(s).digest();

export async function openIssuer(clients: Client[], o: { port?: number; tokenSeconds?: number } = {}) {
  let keys: { kid: string; jwk: JWK; privateKey: CryptoKey }[] = [];
  /** Signs with a new key from now on. The old one can still be checked, unless it is dropped. */
  const replaceKey = async (drop = false) => { const { publicKey, privateKey } = await generateKeyPair('ES256'); const jwk = await exportJWK(publicKey); const kid = await calculateJwkThumbprint(jwk); keys = [{ kid, privateKey, jwk: { ...jwk, kid, alg: 'ES256', use: 'sig' } }, ...(drop ? [] : keys)]; };
  await replaceKey();
  const no = (error: string, status = 400) => Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
  const server: Bun.Server<undefined> = Bun.serve({
    port: o.port ?? 0, hostname: '127.0.0.1',
    async fetch(req): Promise<Response> {
      const { pathname } = new URL(req.url);
      if (pathname === '/.well-known/oauth-authorization-server') return Response.json({ issuer, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`, grant_types_supported: ['client_credentials'], token_endpoint_auth_methods_supported: ['client_secret_basic'], response_types_supported: [] });
      if (pathname === '/jwks') return Response.json({ keys: keys.map((k) => k.jwk) });
      if (pathname !== '/token' || req.method !== 'POST') return no('not_found', 404);
      const [id, secret] = Buffer.from(req.headers.get('authorization')?.replace(/^Basic /i, '') ?? '', 'base64').toString().split(':').map(decodeURIComponent); const client = clients.find((c) => c.id === id);
      if (!client || !timingSafeEqual(digest(client.secret), digest(secret ?? ''))) return no('invalid_client', 401);
      const f = new URLSearchParams(await req.text()); const scopes = (f.get('scope') ?? '').split(' ').filter(Boolean); const resource = f.get('resource');
      if (f.get('grant_type') !== 'client_credentials') return no('unsupported_grant_type');
      if (!resource) return no('invalid_target');
      if (!scopes.every((s) => client.scopes.includes(s))) return no('invalid_scope');
      const tokenSeconds = o.tokenSeconds ?? 600; const { kid, privateKey } = keys[0]!;
      const access_token = await new SignJWT({ client_id: client.id, scope: scopes.join(' ') }).setProtectedHeader({ alg: 'ES256', typ: 'at+jwt', kid }).setIssuer(issuer).setSubject(client.id).setAudience(resource).setIssuedAt().setExpirationTime(`${tokenSeconds}s`).setJti(randomUUID()).sign(privateKey);
      return Response.json({ access_token, token_type: 'Bearer', expires_in: tokenSeconds, scope: scopes.join(' ') }, { headers: { 'Cache-Control': 'no-store' } });
    },
  });
  const issuer: string = `http://127.0.0.1:${server.port}`;
  return { issuer, jwksUrl: `${issuer}/jwks`, replaceKey, stop: () => server.stop(true) };
}
