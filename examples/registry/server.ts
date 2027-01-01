/**
 * Serves a registry (modules/registry.md): bun examples/registry/server.ts. PORT, HOST and PUBLIC_URL say where it is, and REGISTRY_KEEP=<file> keeps
 * the list through a restart. CLIENT_ADDRESS_HEADER is the header a proxy in front puts the caller's address in. Without a PUBLIC_URL it takes worlds on this machine, to try things out. Reports are off, because nobody would look at them.
 */
import { examine, gapsIn, letsIn } from 'visit-conformance/examine';
import { Registry, type Found, type RegistryOptions } from 'visit/registry';
import type { Fetch } from 'visit/reach';
import { SqliteStore } from 'visit/store';

const LONGEST = 3 * 60_000;
/** The testing tool, at Basic. It says nothing to anybody, and all of it ends in three minutes. */
export async function test(worldUrl: string, get: Fetch, by?: { invitation: string; only: boolean }): Promise<Found | undefined> {
  const [, root, id] = worldUrl.match(/^(.+)\/v1\/worlds\/([^/]+)$/) ?? [];
  if (!root || !id) throw new Error('its address isn’t one the testing tool knows how to read');
  const until = AbortSignal.timeout(LONGEST);
  const fetch: Fetch = (url, init = {}) => get(url, { ...init, signal: init.signal ? AbortSignal.any([init.signal, until]) : until });
  const good = by && await letsIn(root, id, by.invitation, fetch); if (by?.only && !good) return undefined;
  const { results, reach } = await examine(root, id, { level: 'basic', speak: false, httpOnly: true, ...(good ? { invitation: by.invitation } : {}), fetch });
  if (until.aborted) throw new Error('it took too long');
  const gaps = gapsIn(results);
  const of = (outcome: string) => results.filter((r) => r.outcome === outcome);
  return { passed: of('passed').length, notChecked: of('not_checked').length, reach, gaps: { noWayIn: gaps.no_way_in, notSeen: gaps.not_seen }, failures: of('failed').map(({ rule, note }) => ({ rule: rule.id, ...(note ? { note } : {}) })) };
}

export function open({ port = 0, hostname = '127.0.0.1', publicUrl, keep, addressHeader, ...more }: { port?: number; hostname?: string; publicUrl?: string; keep?: string; addressHeader?: string } & Partial<RegistryOptions> = {}) {
  let registry: Registry | undefined;
  let root = '';
  const server = Bun.serve({ port, hostname, maxRequestBodySize: 65_536, fetch: async (req, s): Promise<Response> => {
    const { pathname } = new URL(req.url);
    // it has no worlds of its own, and says where the registry is
    if (req.method === 'GET' && pathname === '/.well-known/visit') return Response.json({ versions: [{ version: '1', url: `${root}/v1`, registryUrl: `${root}/v1/registry` }] }, { headers: { 'Access-Control-Allow-Origin': '*' } });
    if (req.method === 'GET' && pathname === '/v1/worlds') return Response.json({ items: [] }, { headers: { 'Access-Control-Allow-Origin': '*' } });
    const from = (addressHeader && req.headers.get(addressHeader)?.split(',').at(-1)?.trim()) || (s.requestIP(req)?.address ?? '');
    return (await registry!.handle(req, from)) ?? new Response('Nothing here', { status: 404 });
  } });
  root = (publicUrl ?? `http://${hostname}:${server.port}`).replace(/\/+$/, '');
  const store = keep ? new SqliteStore(keep) : undefined;
  registry = new Registry({
    url: `${root}/v1/registry`, name: 'An example registry', description: 'Any world that names it and keeps the rules at Basic. The order changes by chance each day.',
    test, log: console.error, ...(publicUrl ? {} : { reach: { allowLocal: true } }), ...(store ? { store } : {}), ...more,
  });
  const timer = setInterval(() => registry.tick(), 60_000);
  return { url: registry.o.url, registry, stop: async () => { clearInterval(timer); registry.stop(); await server.stop(true); await registry.idle(); store?.close(); } };
}
if (import.meta.main) {
  const { PORT, HOST: hostname, PUBLIC_URL: publicUrl, REGISTRY_KEEP: keep, CLIENT_ADDRESS_HEADER: addressHeader } = process.env;
  const s = open({ port: Number(PORT ?? 4300), ...(hostname ? { hostname } : {}), ...(publicUrl ? { publicUrl } : {}), ...(keep ? { keep } : {}), ...(addressHeader ? { addressHeader } : {}) });
  console.log(`The registry is at ${s.url}\nA world is listed if it has that address in its \`registries\`, and somebody asks for a look at it.`);
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, async () => { await s.stop(); process.exit(0); });
}
