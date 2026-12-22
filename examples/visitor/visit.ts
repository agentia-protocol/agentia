/** Makes the scripted visits and prints them: bun run visit [address] [http|websocket] */
import { discover, HttpConnection, WebSocketConnection } from '../../src/client.ts';
import { record, visits } from './visits.ts';

const [root = 'http://127.0.0.1:4100', kind = 'http'] = process.argv.slice(2);
const at = await discover(root);
if (kind === 'websocket' && !at.webSocketUrl) throw new Error(`${root} doesn't offer WebSocket`);
for (const name of Object.keys(visits)) {
  console.log(`\n# ${name}`);
  for (const l of await record(name, async () => (kind === 'websocket' ? WebSocketConnection.open(at.webSocketUrl!) : new HttpConnection(at.url)))) {
    const h = l.heard as { status?: number; body?: { message?: string; text?: string; code?: string; endReason?: string; scene?: { summary: string }; summary?: string } }; const b = h?.body;
    console.log(`- ${l.said}: ${Array.isArray(l.heard) ? l.heard.map((e: any) => `[${e.type}] ${e.text}`).join(' ') : `${h.status} ${[b?.code, b?.endReason, b?.message ?? b?.text ?? b?.summary ?? b?.scene?.summary].filter(Boolean).join(': ')}`}`);
  }
}
