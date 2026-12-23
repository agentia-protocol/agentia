/** The page's side of `/api`. */
import type { Site } from './snapshot.ts';

export interface Choice {
  url: string;
  name: string;
}
export class Problem extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly choices?: Choice[],
  ) {
    super(message);
  }
}

export async function ask<T = Site>(path: string, body?: object): Promise<T> {
  const r = await fetch(
    `/api/${path}`,
    body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
  ).catch(() => {
    throw new Problem('The site doesn’t answer. Are you online?', 0);
  });
  const said = (await r.json().catch(() => ({}))) as { error?: string; choices?: Choice[] };
  if (!r.ok) throw new Problem(said.error ?? 'Something broke. Try again in a moment.', r.status, said.choices);
  return said as T;
}
