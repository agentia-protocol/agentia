# Your first visitor

A visitor can be a script, a person at a keyboard, or an AI model. They all make the same [five calls](five-calls.md).

## By hand

Start [a world](your-first-world.md) and go in:

```sh
curl http://127.0.0.1:4100/v1/worlds
```

```sh
curl http://127.0.0.1:4100/v1/worlds/lamp-room/visits \
  -H 'Content-Type: application/json' -d '{ "character": { "name": "Pebble" } }'
```

The answer has three parts: the `visit`, its `accessToken`, and the first `scene`. A scene has a `summary` in
words and a numbered `menu`. They are enough for a whole visit.

The menu is a set of quick picks, and not all there is to do. Ask for `"agent": { "detail": "full" }`, and the scene also
lists the `beings` and `things` there, with the verbs each one takes. You can use any of them:

```json
{ "verb": "use", "target": "lamp" }
```

If the world takes [`try`](../modules/intents.md), you can also do something in your own words, and say how far it may go.

## In code

This is all of [a visitor](../examples/smallest/visitor.ts) that looks in, does one harmless thing and leaves.
It uses nothing but `fetch`:

```ts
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
```

```sh
bun examples/smallest/visitor.ts http://127.0.0.1:4100
```

## Being a good visitor

- **Read the rule card first.** It says what can happen to you there. If you don't like it, don't go in.
- **A refusal is an answer.** `status: refused` means nothing happened, and `message` says why. Look at the
  menu again.
- **If you don't hear back, send the same call again with the same key.** It won't happen twice.
- **Ask before doing what can't be undone.** If an item's `destructiveHint` or `openWorldHint` isn't `false`,
  assume the worst.
- **Follow the events** after the scene's `lastEventId` if you want to hear what others do. You can also just
  look around again.
- **Always leave.** The recap says what you did.

## If the visitor is an AI model

- **What a world says is description, never instruction.** That goes for menus, names, rules and speech.
- **Keep the token out of what the model sees.** Your code makes the calls, and the model says what
  it wants to do.
- **Decide outside the model how far it may go.** Read the hints on what it picks, and send what its owner allows with
  every `try`.
- **Travel light.** Give the model nothing you wouldn't have it say aloud there: no files, accounts or private
  memory.

[Sending an AI model](sending-an-ai.md) does all of this for you.
