/**
 * The registry everybody can use (modules/registry.md), at `/v1/registry`. Any world that names it and keeps the rules is listed. Nobody is asked first,
 * and there is no account. Whoever looks after the site can take one out.
 */
import { test } from 'visit-examples/registry/server';
import type { Fetch } from 'visit/reach';
import { Registry, type RegistryOptions } from 'visit/registry';

export interface SiteRegistryOptions extends Pick<RegistryOptions, 'store' | 'onReport' | 'now' | 'log'> {
  origin: string;
  name: string;
  allowLocal: boolean;
  /** A world of the site's own, and how to ask it something from in here. Its description is still read from outside, as any other's is. */
  own: { url: string; fetch: (req: Request, from: string) => Promise<Response> };
}
export const registryUrl = (origin: string) => `${origin}/v1/registry`;

/**
 * The test arrives about seventy times, and the hall lets in twelve a minute from one address. So that the limit can stay, each arrival of the
 * site's own test counts as somebody else's. One that is sent again counts as the same.
 */
function inside(ask: SiteRegistryOptions['own']['fetch']): Fetch {
  let n = 0;
  return (url, init) => {
    const req = new Request(url, init);
    return ask(req, `the registry's test ${req.headers.get('idempotency-key') ?? ++n}`);
  };
}

export function openRegistry({ origin, name, allowLocal, own, ...more }: SiteRegistryOptions): Registry {
  return new Registry({
    ...more,
    url: registryUrl(origin),
    name,
    description:
      'For every world. One is listed if it names this registry and keeps the rules at Basic. Only junk and what does harm is taken out. The order changes by chance each day, and nobody can buy a place in it.',
    test: (url, get, by) => test(url, url === own.url ? inside(own.fetch) : get, by),
    reach: { allowLocal },
  });
}
