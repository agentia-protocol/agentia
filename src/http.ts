/** The HTTP and WebSocket bindings, over any `Host`. */
import type { ServerWebSocket } from 'bun';
import { createHash } from 'node:crypto';
import { CallError, newRequestId, problem, type Host } from './host.ts';
import { faults, operations } from './schemas.ts';
import type { Call, Reply } from './types.ts';

const MAX_BYTES = 65_536;
const routes = operations.filter((o) => !o.path.startsWith('/.well-known')).map((o) => ({ ...o, match: new RegExp(`^${o.path.replace(/\{(\w+)\}/g, '(?<$1>[A-Za-z0-9._~-]{1,128})')}$`) }));
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Location, ETag, Retry-After, X-Request-Id, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset' };

interface Socket { follows: Map<string, () => void> }
export interface Served { url: string; stop(): Promise<void> }

/** What the bindings need. `Host` is one. */
export type Hosting = Pick<Host, 'call' | 'follow' | 'tick'>;

export function serve(host: Hosting, o: { port?: number; hostname?: string; publicUrl?: string; tickMs?: number } = {}): Served {
  const server = Bun.serve<Socket>({
    port: o.port ?? 0, hostname: o.hostname ?? '127.0.0.1', idleTimeout: 60, maxRequestBodySize: 16 * MAX_BYTES,
    fetch: (req, srv) => {
      const url = new URL(req.url); const root = o.publicUrl ?? url.origin;
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...CORS, 'Access-Control-Allow-Methods': 'GET, POST, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Idempotency-Key, If-None-Match, Last-Event-ID', 'Access-Control-Max-Age': '86400' } });
      if (url.pathname === '/v1/connect') {
        const offered = (req.headers.get('sec-websocket-protocol') ?? '').split(',').map((s) => s.trim());
        if (offered.includes('visit.1') && srv.upgrade(req, { data: { follows: new Map() }, headers: { 'Sec-WebSocket-Protocol': 'visit.1' } })) return undefined;
        return respond(problem(new CallError('invalid_request', 'This is a WebSocket address, for the subprotocol visit.1.'), newRequestId()), req);
      }
      return answer(host, req, url, root);
    },
    websocket: {
      maxPayloadLength: MAX_BYTES, backpressureLimit: 1_048_576, closeOnBackpressureLimit: true, idleTimeout: 120, sendPings: true,
      message: (ws, data) => hear(host, ws, data),
      close: (ws) => { for (const stop of ws.data.follows.values()) stop(); },
    },
  });
  const timer = setInterval(() => host.tick(), o.tickMs ?? 250);
  return { url: o.publicUrl ?? `http://${server.hostname}:${server.port}`, stop: async () => { clearInterval(timer); await server.stop(true); } };
}

// --- HTTP
async function answer(host: Hosting, req: Request, url: URL, root: string): Promise<Response> {
  const requestId = newRequestId();
  if (url.pathname === '/.well-known/visit') {
    if (req.method !== 'GET') return respond(problem(new CallError('method_not_allowed'), requestId), req);
    return respond({ status: 200, requestId, body: { versions: [{ version: '1', url: `${root}/v1`, webSocketUrl: `${root.replace(/^http/, 'ws')}/v1/connect` }] } }, req, true);
  }
  const path = url.pathname.startsWith('/v1/') ? url.pathname.slice(3) : ''; const here = routes.filter((r) => r.match.test(path)); const route = here.find((r) => r.method === req.method);
  if (!route) return respond(problem(new CallError(here.length ? 'method_not_allowed' : 'not_found'), requestId), req);
  const h = req.headers; const auth = h.get('authorization'); const credential = auth?.match(/^Bearer +(\S+)$/i)?.[1];
  if (auth !== null && credential === undefined) return respond(problem(new CallError('unauthorized', 'Authorization takes a Bearer credential.'), requestId), req);
  const limit = url.searchParams.get('limit');
  const call: Call = {
    operation: route.id, ...path.match(route.match)!.groups, ...(credential === undefined ? {} : { credential }), ...(h.has('idempotency-key') ? { idempotencyKey: h.get('idempotency-key')! } : {}),
    ...(url.searchParams.has('cursor') ? { cursor: url.searchParams.get('cursor')! } : {}), ...(limit === null ? {} : { limit: Number(limit || NaN) }),
  };
  if (route.id === 'listEvents' && h.get('accept')?.includes('text/event-stream')) return stream(host, { ...call, ...(h.has('last-event-id') ? { cursor: h.get('last-event-id')! } : {}) }, req, requestId);
  if (req.method === 'POST') {
    if (!h.get('content-type')?.startsWith('application/json')) return respond(problem(new CallError('invalid_request', 'The body must be application/json.'), requestId), req);
    const text = await req.text();
    if (Buffer.byteLength(text) > MAX_BYTES) return respond(problem(new CallError('invalid_request', `The body is over ${MAX_BYTES} bytes.`), requestId), req);
    try { call.body = JSON.parse(text); } catch { return respond(problem(new CallError('invalid_request', 'The body is not JSON.'), requestId), req); }
  }
  const reply = host.call(call, requestId);
  return respond(reply.location ? { ...reply, location: `/v1${reply.location}` } : reply, req, route.path === '/worlds' || route.path === '/worlds/{world}');
}

function respond(r: Reply, req: Request, open = false): Response {
  const headers = new Headers({ ...CORS, 'X-Request-Id': r.requestId, 'Cache-Control': open && r.status === 200 ? 'public, max-age=60' : 'no-store' });
  if (r.location) headers.set('Location', r.location);
  if (r.retryAfterSeconds !== undefined) headers.set('Retry-After', String(r.retryAfterSeconds));
  if (r.status === 401) headers.set('WWW-Authenticate', 'Bearer');
  if (r.rate) { headers.set('RateLimit-Limit', String(r.rate.limit)); headers.set('RateLimit-Remaining', String(r.rate.remaining)); headers.set('RateLimit-Reset', String(r.rate.resetSeconds)); }
  const text = JSON.stringify(r.body);
  if (open && r.status === 200) {
    const etag = `"${createHash('sha256').update(text).digest('base64url').slice(0, 22)}"`; headers.set('ETag', etag);
    if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
  }
  headers.set('Content-Type', r.status >= 400 ? 'application/problem+json' : 'application/json');
  return new Response(text, { status: r.status, headers });
}

function stream(host: Hosting, call: Call, req: Request, requestId: string): Response {
  let push: (s: string) => void = () => {}; let close = () => {};
  const f = host.follow(call, { event: (e) => push(`id: ${e.id}\ndata: ${JSON.stringify(e)}\n\n`), ended: () => close() }, requestId);
  if (f.reply.status !== 200) return respond(f.reply, req);
  const text = new TextEncoder(); let beat: Timer | undefined; const stop = () => { clearInterval(beat); f.stop(); };
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      push = (s) => { try { c.enqueue(text.encode(s)); if ((c.desiredSize ?? 0) < -1000) { stop(); c.close(); } } catch { stop(); } };
      close = () => { stop(); try { c.close(); } catch { /* already gone */ } };
      push(': hello\n\n');
      beat = setInterval(() => push(': still here\n\n'), 15_000);
      f.start();
    },
    cancel: stop,
  });
  return new Response(body, { headers: { ...CORS, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Request-Id': requestId } });
}

// --- WebSocket
function hear(host: Hosting, ws: ServerWebSocket<Socket>, data: string | Buffer) {
  const requestId = newRequestId(); let m: any;
  const reply = (id: string, { body, status, location, retryAfterSeconds, requestId: r }: Reply) => ws.send(JSON.stringify({ type: 'reply', id, status, requestId: r, ...(location ? { location } : {}), ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }), ...(body === undefined ? {} : { body }) }));
  try { m = JSON.parse(String(data)); } catch { m = undefined; }
  const wrong = typeof data === 'string' ? faults('websocket#FromVisitor', m) : [{ pointer: '/', detail: 'must be a text frame' }];
  if (wrong.length) return void reply(typeof m?.id === 'string' && m.id ? m.id.slice(0, 64) : 'unknown', problem(new CallError('invalid_request', undefined, { errors: wrong }), requestId));
  if (m.type === 'unfollow') { ws.data.follows.get(m.callId)?.(); ws.data.follows.delete(m.callId); return; }
  const call: Call = { operation: m.operation, ...m.path, ...m.query, ...(m.credential === undefined ? {} : { credential: m.credential }), ...(m.idempotencyKey === undefined ? {} : { idempotencyKey: m.idempotencyKey }), body: m.body };
  if (m.follow && m.operation === 'listEvents') {
    if (ws.data.follows.has(m.id)) return void reply(m.id, problem(new CallError('invalid_request', 'That call is already following.'), requestId));
    const f = host.follow(call, {
      event: (event) => ws.send(JSON.stringify({ type: 'event', callId: m.id, event })),
      ended: () => { ws.data.follows.delete(m.id); ws.send(JSON.stringify({ type: 'follow_ended', callId: m.id })); },
    }, requestId);
    reply(m.id, f.reply);
    if (f.reply.status === 200) { ws.data.follows.set(m.id, f.stop); f.start(); }
    return;
  }
  const r = host.call(call, requestId);
  reply(m.id, r.location ? { ...r, location: `/v1${r.location}` } : r);
}
