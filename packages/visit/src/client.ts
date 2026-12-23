/** A visitor's side of a connection: the same calls over HTTP or WebSocket. */
import { operations } from './schemas.ts';
import type { Call, Event, Reply } from './types.ts';

export interface Connection {
  kind: 'http' | 'websocket';
  /** The API's address, if it is known. */
  url?: string;
  call(c: Call): Promise<Reply>;
  /** Events after `cursor`, and then new ones. `done` settles when the host says there will be no more. */
  follow(c: Call, on: (e: Event) => void): Promise<{ reply: Reply; stop: () => void; done: Promise<void> }>;
  close(): void;
}

export type Fetch = (url: string | URL, init?: RequestInit) => Promise<Response>;
export async function discover(root: string, get: Fetch = fetch): Promise<{ url: string; webSocketUrl?: string }> {
  const r = await get(new URL('/.well-known/visit', root), { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`${root} doesn't answer at /.well-known/visit (${r.status})`);
  const v = ((await r.json()) as { versions: { version: string; url: string; webSocketUrl?: string }[] }).versions.find((x) => x.version === '1');
  if (!v) throw new Error(`${root} doesn't speak version 1`);
  return v;
}

/** The same, for a visitor that doesn't trust the world: HTTPS, no redirects, and nowhere but the address it was given. */
export async function discoverWarily(root: string, maxBytes = 1_048_576): Promise<string> {
  const at = new URL('/.well-known/visit', root);
  if (at.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(at.hostname)) throw new Error(`${at.origin} isn't HTTPS, so anyone on the way could read the visit`);
  const r = await fetch(at, { signal: AbortSignal.timeout(10_000), redirect: 'error' });
  if (!r.ok) throw new Error(`${at.origin} doesn't answer at /.well-known/visit (${r.status})`);
  const versions = (JSON.parse(await textOf(r, maxBytes)) as { versions?: unknown } | null)?.versions;
  const url = (Array.isArray(versions) ? versions : []).find((x) => x?.version === '1')?.url;
  if (typeof url !== 'string') throw new Error(`${at.origin} doesn't speak version 1`);
  if (!URL.canParse(url) || new URL(url).origin !== at.origin) throw new Error(`${at.origin} sends its visitors to another address. If you trust that one, give it instead`);
  return url.replace(/\/+$/, '');
}
/** The body as text, and an error instead of more than `max` bytes of it. */
export const textOf = async (r: Response, max = Infinity): Promise<string> => new TextDecoder().decode(await bytesOf(r, max));
async function bytesOf(r: Response, max = Infinity): Promise<Uint8Array> {
  let size = 0; const parts: Uint8Array[] = [];
  if (r.body) for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) { if ((size += chunk.length) > max) throw new Error(`an answer was over ${max} bytes`); parts.push(chunk); }
  const all = new Uint8Array(size); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all;
}

export class HttpConnection implements Connection {
  readonly kind = 'http';
  readonly #open = new Set<AbortController>();
  constructor(readonly url: string, readonly limits: { maxBytes?: number; timeoutMs?: number; /** Instead of `fetch`, for an address that a stranger gave. */ fetch?: Fetch } = {}) {}
  request(c: Call, more: Record<string, string> = {}, signal?: AbortSignal): Promise<Response> {
    const o = operations.find((x) => x.id === c.operation);
    if (!o) throw new Error(`no such operation: ${c.operation}`);
    const path = o.path.replace(/\{(\w+)\}/g, (_, k: 'world' | 'visit' | 'action' | 'invitation' | 'session' | 'knock' | 'being') => encodeURIComponent(c[k] ?? '')); const q = new URLSearchParams();
    for (const k of ['cursor', 'status', 'visitId', 'invitationId'] as const) if (c[k] !== undefined) q.set(k, c[k]);
    if (c.limit !== undefined) q.set('limit', String(c.limit));
    // what goes with a file is a form, and `fetch` writes its own header for that
    const form = c.file && new FormData(); if (form) { form.set('visit', JSON.stringify(c.body ?? null)); form.set('avatar', new Blob([c.file as Uint8Array<ArrayBuffer>]), 'avatar'); }
    return (this.limits.fetch ?? fetch)(`${this.url}${path}${q.size ? `?${q}` : ''}`, {
      method: o.method, signal: signal ?? AbortSignal.timeout(this.limits.timeoutMs ?? 30_000), redirect: 'error',
      headers: { ...(c.credential === undefined ? {} : { Authorization: `Bearer ${c.credential}` }), ...(c.idempotencyKey === undefined ? {} : { 'Idempotency-Key': c.idempotencyKey }), ...(c.traceparent === undefined ? {} : { traceparent: c.traceparent }), ...(c.dpop === undefined ? {} : { DPoP: c.dpop }), ...(o.method === 'POST' && !form ? { 'Content-Type': 'application/json' } : {}), ...more },
      ...(o.method === 'POST' ? { body: form ?? JSON.stringify(c.body ?? null) } : {}),
    });
  }
  async call(c: Call): Promise<Reply> { return toReply(await this.request(c), this.limits.maxBytes); }
  async follow(c: Call, on: (e: Event) => void) {
    const stop = new AbortController(); this.#open.add(stop); const { cursor, ...rest } = c;
    const r = await this.request(rest, { Accept: 'text/event-stream', ...(cursor === undefined ? {} : { 'Last-Event-ID': cursor }) }, stop.signal);
    if (!r.ok) return { reply: await toReply(r), stop: () => {}, done: Promise.resolve() };
    const done = (async () => {
      let rest = ''; const text = new TextDecoder();
      try {
        for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
          rest += text.decode(chunk, { stream: true }); const parts = rest.split('\n\n'); rest = parts.pop()!;
          for (const p of parts) { const data = p.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n'); if (data) on(JSON.parse(data)); }
        }
      } catch (e) { if (!stop.signal.aborted) throw e; }
    })();
    return { reply: { status: 200, requestId: r.headers.get('x-request-id') ?? '' }, stop: () => stop.abort(), done };
  }
  close() { for (const o of this.#open) o.abort(); }
}
async function toReply(r: Response, maxBytes?: number): Promise<Reply> {
  const file = r.ok && r.headers.get('content-type') === 'model/gltf-binary' ? await bytesOf(r, maxBytes) : undefined;
  const text = file ? '' : await textOf(r, maxBytes); let body: unknown; try { body = text ? JSON.parse(text) : undefined; } catch { body = text; }
  const wait = r.headers.get('retry-after'); const location = r.headers.get('location');
  return { status: r.status, requestId: r.headers.get('x-request-id') ?? '', body, ...(file ? { file } : {}), ...(location ? { location } : {}), ...(wait === null ? {} : { retryAfterSeconds: Number(wait) }), ...(r.headers.has('ratelimit-limit') ? { rate: { limit: Number(r.headers.get('ratelimit-limit')), remaining: Number(r.headers.get('ratelimit-remaining') ?? NaN), resetSeconds: Number(r.headers.get('ratelimit-reset') ?? NaN) } } : {}) };
}

export class WebSocketConnection implements Connection {
  readonly kind = 'websocket';
  #n = 0;
  readonly #waiting = new Map<string, { ok: (r: Reply) => void; no: (e: Error) => void }>();
  readonly #following = new Map<string, { on: (e: Event) => void; done: () => void }>();
  private constructor(readonly ws: WebSocket) {
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(String(data));
      if (m.type === 'reply') { const { type: _, id, ...r } = m; this.#waiting.get(id)?.ok(r); this.#waiting.delete(id); }
      if (m.type === 'event') this.#following.get(m.callId)?.on(m.event);
      if (m.type === 'follow_ended') { this.#following.get(m.callId)?.done(); this.#following.delete(m.callId); }
    };
    ws.onclose = () => { for (const w of this.#waiting.values()) w.no(new Error('the connection closed')); for (const f of this.#following.values()) f.done(); this.#waiting.clear(); this.#following.clear(); };
  }
  static open(url: string): Promise<WebSocketConnection> {
    return new Promise((ok, no) => {
      const ws = new WebSocket(url, 'visit.1'); const late = setTimeout(() => { ws.close(); no(new Error(`${url} didn't open`)); }, 10_000);
      ws.onopen = () => { clearTimeout(late); ok(new WebSocketConnection(ws)); };
      ws.onerror = () => { clearTimeout(late); no(new Error(`${url} didn't open`)); };
    });
  }
  #send(id: string, c: Call, follow = false): Promise<Reply> {
    if (c.file) return Promise.reject(new Error('A file only goes over HTTP'));
    const { operation, world, visit, action, invitation, session, knock, being, cursor, limit, status, visitId, invitationId, ...rest } = c;
    return new Promise((ok, no) => {
      const late = setTimeout(() => { this.#waiting.delete(id); no(new Error(`${operation} got no reply`)); }, 30_000);
      this.#waiting.set(id, { ok: (r) => { clearTimeout(late); ok(r); }, no: (e) => { clearTimeout(late); no(e); } });
      this.ws.send(JSON.stringify({ type: 'call', id, operation, path: { world, visit, action, invitation, session, knock, being }, query: { cursor, limit, status, visitId, invitationId }, ...(follow ? { follow } : {}), ...rest }));
    });
  }
  call(c: Call) { return this.#send(String(++this.#n), c); }
  async follow(c: Call, on: (e: Event) => void) {
    const id = String(++this.#n); let end = () => {}; const done = new Promise<void>((ok) => { end = ok; });
    this.#following.set(id, { on, done: end });
    const reply = await this.#send(id, c, true);
    if (reply.status !== 200) { this.#following.delete(id); end(); }
    return { reply, stop: () => { this.#following.delete(id); if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'unfollow', callId: id })); end(); }, done };
  }
  close() { this.ws.close(); }
}
