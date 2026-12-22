/** Milestone 1's test: the same scripted visits give the same results over HTTP and WebSocket. */
import { expect, test } from 'bun:test';
import { ferryLanding, nightLanding } from '../examples/text-world/game.ts';
import { record, visits } from '../examples/visitor/visits.ts';
import { discover, HttpConnection, WebSocketConnection } from '../src/client.ts';
import { Host } from '../src/host.ts';
import { serve } from '../src/http.ts';

async function both(name: string) {
  return Promise.all((['http', 'websocket'] as const).map(async (kind) => {
    // a host each, so that neither visit can see the other
    const errors: string[] = []; const s = serve(new Host([ferryLanding({ pace: 0.05 }), nightLanding({ pace: 0.05 })], { log: (l) => errors.push(l) }), { tickMs: 10 });
    try { const at = await discover(s.url); const lines = await record(name, async () => (kind === 'http' ? new HttpConnection(at.url) : WebSocketConnection.open(at.webSocketUrl!))); expect(errors).toEqual([]); expect(JSON.stringify(lines)).toContain(`${s.url}/v1/worlds/`); return JSON.parse(JSON.stringify(lines).replaceAll(s.url, 'http://host')) as typeof lines; } finally { await s.stop(); }
  }));
}
for (const name of Object.keys(visits)) test.concurrent(`${name}: the same over both`, async () => {
  const [http, ws] = await both(name);
  expect(http!.length).toBeGreaterThan(2);
  expect(JSON.stringify(http)).not.toContain('nothing came in');
  expect(ws).toEqual(http!);
});
