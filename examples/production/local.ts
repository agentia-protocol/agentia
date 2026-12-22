/** The Production landing and an issuer for it, on this machine, as separate programs that can be killed. */
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SCOPES } from '../../src/oauth.ts';
import { openIssuer } from './issuer.ts';

const secret = () => randomBytes(32).toString('base64url');
const freePort = async () => { const s = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() }); const { port } = s; await s.stop(true); return port!; };

export async function openLocally(o: { port?: number; env?: Record<string, string> } = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'visit-landing-')); const client = { id: 'harbour-console', secret: secret(), scopes: SCOPES }; const issuer = await openIssuer([client]); const port = o.port ?? (await freePort()); const url = `${o.env?.TLS_CERT_FILE ? 'https' : 'http'}://127.0.0.1:${port}`;
  const env = { ...process.env, PORT: String(port), DATA_FILE: join(folder, 'landing.sqlite'), HOST_SECRETS: secret(), ISSUER: issuer.issuer, JWKS_URL: issuer.jwksUrl, ...o.env };
  let child: Bun.Subprocess | undefined;
  const start = async () => {
    child = Bun.spawn([process.execPath, join(import.meta.dir, 'server.ts')], { env, stdout: 'ignore', stderr: 'inherit' });
    for (let n = 0; n < 100; n++) { if (child!.exitCode !== null) throw new Error('the landing did not start'); if (await fetch(`${url}/.well-known/visit`).then((r) => r.ok, () => false)) return; await Bun.sleep(100); }
    throw new Error('the landing did not answer');
  };
  const stop = async () => { child?.kill(); await child?.exited; await issuer.stop(); await rm(folder, { recursive: true }); };
  try { await start(); } catch (e) { await stop(); throw e; }
  return {
    url, issuer, client: { issuer: issuer.issuer, id: client.id, secret: client.secret }, dataFile: env.DATA_FILE, env,
    /** Killed outright, with no chance to save anything. */
    async restart() { child!.kill('SIGKILL'); await child!.exited; await start(); },
    stop,
  };
}
