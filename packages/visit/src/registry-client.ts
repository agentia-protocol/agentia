/** Looks for worlds in a registry (modules/registry.md), for a visitor's software. What comes back is a stranger's words about somebody else's world. */
import { textOf, type Fetch } from './client.ts';
import type { Listing } from './registry.ts';
import { faults } from './schemas.ts';

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
const MAX_BYTES = 1_048_576;
export interface Search {
  q?: string; kind?: string; goodFor?: string; language?: string; access?: 'anyone' | 'invitation'; contentRating?: 'general' | 'mature'; mind?: string; module?: string;
  limit?: number; cursor?: string;
}
/** It answered, and not with worlds. */
export class NoSearch extends Error {
  constructor(readonly status: number) { super(`the registry answered ${status}`); }
}
/** The address of a registry, if it is one to ask: HTTPS, or this machine. */
export function registryAddress(address: string): string {
  if (faults('registry#RegistryUrl', address).length || !URL.canParse(address)) throw new Error(`${address} isn't the address of a registry. It ends in /registry`);
  const { protocol, hostname, username, password } = new URL(address);
  if (protocol !== 'https:' && !LOCAL.includes(hostname)) throw new Error("A registry's address is HTTPS");
  if (username || password) throw new Error("A registry's address has no name or password in it");
  return address;
}
/** Those that are listed. One that makes no sense is left out, and the rest are still good. */
export async function search(registry: string, what: Search = {}, get: Fetch = fetch): Promise<{ items: (Listing & Required<Pick<Listing, 'world'>>)[]; nextCursor?: string }> {
  const query = new URLSearchParams(Object.entries(what).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
  const r = await get(`${registryAddress(registry)}/listings?${query}`, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
  if (r.status !== 200) { await r.body?.cancel(); throw new NoSearch(r.status); }
  const page = JSON.parse(await textOf(r, MAX_BYTES)) as { items?: unknown; nextCursor?: unknown } | null;
  if (!Array.isArray(page?.items)) throw new Error('that was no page of worlds');
  const items = (page.items as Listing[]).slice(0, 100).filter((l) => !faults('registry#Listing', l).length && l.status === 'listed' && l.world?.url === l.url) as (Listing & Required<Pick<Listing, 'world'>>)[];
  return { items, ...(typeof page.nextCursor === 'string' && page.nextCursor.length <= 512 ? { nextCursor: page.nextCursor } : {}) };
}
