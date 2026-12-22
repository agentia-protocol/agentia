/** Visits the first world at an address, does the first harmless thing on the menu, and leaves. */
export async function visit(root: string): Promise<string[]> {
  const { versions } = await (await fetch(`${root}/.well-known/visit`)).json() as any;
  const api = versions.find((v: any) => v.version === '1').url;
  const call = async (method: string, path: string, token?: string, body?: object) => {
    // Every POST gets a long random key, so that it is safe to send again.
    const r = await fetch(api + path, {
      method, body: body && JSON.stringify(body),
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() }) },
    });
    const answer = await r.json() as any;
    if (!r.ok) throw new Error(`${answer.code}: ${answer.title} (${answer.requestId})`);
    return answer;
  };

  const { items: [world] } = await call('GET', '/worlds');
  const { visit: me, accessToken, scene } = await call('POST', `/worlds/${world.id}/visits`, undefined, { agent: { mind: 'script' }, character: { name: 'Pebble' } });
  const here = `/worlds/${world.id}/visits/${me.id}`; const said = [scene.summary];
  try {
    const item = scene.menu.items.find((i: any) => i.hints?.destructiveHint === false && i.hints.openWorldHint === false);
    if (item) {
      const did = await call('POST', `${here}/actions`, accessToken, { menuId: scene.menu.id, item: item.number });
      said.push(`${item.text}: ${did.status === 'refused' ? `no, ${did.message}` : did.message}`);
    }
  } finally {
    said.push((await call('DELETE', here, accessToken)).text);
  }
  return said;
}

if (import.meta.main) console.log((await visit(process.argv[2] ?? 'http://127.0.0.1:4100')).join('\n'));
