/**
 * The registry everybody can use (modules/registry.md), at `/v1/registry`. Any world that names it and keeps the rules is listed. Nobody is asked first,
 * and there is no account. Whoever looks after the site can take one out.
 */
import { test } from 'visit-examples/registry/server';
import { Registry, type RegistryOptions } from 'visit/registry';

export interface SiteRegistryOptions extends Pick<RegistryOptions, 'store' | 'onReport' | 'now' | 'log'> {
  origin: string;
  name: string;
  allowLocal: boolean;
}
export const registryUrl = (origin: string) => `${origin}/v1/registry`;

export function openRegistry({ origin, name, allowLocal, ...more }: SiteRegistryOptions): Registry {
  return new Registry({
    ...more,
    url: registryUrl(origin),
    name,
    description:
      'For every world. One is listed if it names this registry and keeps the rules at Basic. Only junk and what does harm is taken out. The order changes by chance each day, and nobody can buy a place in it.',
    test,
    reach: { allowLocal },
  });
}
