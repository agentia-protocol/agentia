/** The HTTP and WebSocket bindings, over any `Host`. */
import type { ServerWebSocket } from 'bun';
import { createHash } from 'node:crypto';
import { CallError, newRequestId, problem, type Host } from './host.ts';
import { SCOPES, type Authorizer } from './oauth.ts';
import { claims, trustHome, type HomeTrust } from './home.ts';
import { faults, operations } from './schemas.ts';
import { pack, type Channel, type LiveSession, type LiveSessions } from './live.ts';
import { OwnerPages, worldPage } from './owner.ts';
import { Peers, type RtcOptions } from './rtc.ts';
import { SEALED } from './seal.ts';
import type { Call, Reply } from './types.ts';

const routes = operations.filter((o) => !o.path.startsWith('/.well-known')).map((o) => ({ ...o, match: new RegExp(`^${o.path.replace(/\{(\w+)\}/g, '(?<$1>[A-Za-z0-9._~-]{1,128})')}$`) }));
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Location, ETag, Retry-After, WWW-Authenticate, X-Request-Id, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Deprecation, Sunset, Link' };
const PREFLIGHT = { ...CORS, 'Access-Control-Allow-Methods': 'GET, POST, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Idempotency-Key, If-None-Match, Last-Event-ID, traceparent, DPoP', 'Access-Control-Max-Age': '86400' };
/** Files that are being taken in at once, so that nobody fills the memory with them. */
const FILES = 6; /** From one address, so that nobody keeps the others out. */ const FILES_EACH = 2; const FILE_SECONDS = 60;
/** Public descriptions, with an `ETag`. */
const OPEN = new Set(['getHost', 'listWorlds', 'getWorld', 'getDoor']);
/** These may have to ask somebody else first. */
const AT_DOOR = new Set(['getDoor', 'createKnock', 'getKnock', 'createKnockAnswer', 'endKnock']);
const METADATA = '/.well-known/oauth-protected-resource';

/** A socket for calls, or for one live session. */
type Socket = { kind: 'calls'; follows: Map<string, () => void>; from: string; base: string } | { kind: 'live'; from: string; late?: Timer; session?: ReturnType<LiveSessions['connect']> };
type Calls = Extract<Socket, { kind: 'calls' }>;
export interface Served { url: string; port: number; /** With `ownerPage`: a link that signs its reader in as the owner of these worlds, or of all. It works once, within an hour. */ ownerLink(worlds?: string[]): string; stop(): Promise<void> }

/** What the bindings need. `Host` is one. */
export type Hosting = Pick<Host, 'call' | 'follow' | 'tick' | 'service' | 'live' | 'atDoor' | 'seals'> & Partial<Pick<Host, 'takesFile' | 'doorModel' | 'homes' | 'doors' | 'hasDoors' | 'owner' | 'signing' | 'worlds'>>;
export interface ServeOptions {
  port?: number; hostname?: string; tickMs?: number;
  /** To serve HTTPS itself. Otherwise something in front has to (SECURE-1). */
  tls?: { cert: string; key: string };
  /** The address the world is reached at. Set it wherever others can reach this: it is part of each world's `url`, and without it, that follows whatever address the caller used. */
  publicUrl?: string;
  /** Takes live sessions over WebRTC, for people in a browser. Off until you say where: it needs UDP ports that visitors can reach. */
  rtc?: RtcOptions;
  /** Takes access tokens from an issuer. See `trust` in oauth.ts. */
  oauth?: (resource: string) => Authorizer;
  /** This version stops being served at `retiresAt`, at least 180 days after `deprecatedAt` (STABLE-1). */
  retiring?: { deprecatedAt: Date; retiresAt: Date; moreUrl: string };
  /** The header a proxy you run puts the caller's address in. Only set it if every call comes through that proxy. */
  clientAddressHeader?: string;
  /** Serves a page at `/owner`, for whoever runs the worlds here: who may come in, who is waiting, and who came. Nobody gets to see it without a link from `ownerLink`. */
  ownerPage?: boolean;
  /** For the page that a person sees at a world's address: where they can read how to get a visitor. */
  guideUrl?: string;
}
/** Live sockets one address may have open before it says who it is, and a fiftieth of all there may be. */
const STRANGERS = 20;
interface Site { host: Hosting; /** Served from inside another program, which takes no sockets. */ noSockets?: boolean; peers?: Peers; root: (req: Request) => string; oauth?: Authorizer; /** By world. */ homes: Map<string, HomeTrust>; guideUrl?: string; resource: string; maxBytes: number; always: Record<string, string>; registryUrl?: string; retiresAt?: string; silence: number; files?: string[] }

export function serve(host: Hosting, o: ServeOptions = {}): Served {
  const maxBytes = host.service?.limits.bodyBytes ?? 65_536; const callSeconds = Math.ceil(host.service?.timeouts.callSeconds ?? 30);
  if (o.retiring && o.retiring.retiresAt.getTime() - o.retiring.deprecatedAt.getTime() < 180 * 86_400_000) throw new Error('A version needs at least 180 days of notice');
  if (o.rtc && !host.live) throw new Error('No world here is live, so there is nothing to have over WebRTC');
  const peers = o.rtc && new Peers(host.live!, o.rtc, (line) => console.error(line)); if (peers) host.live!.webrtc = true;
  let site: Site; let pages: OwnerPages | undefined;
  /** Live sockets that haven't said who they are, by address. */
  const strangers = new Map<string, number>(); let all = 0; const known = (d: Extract<Socket, { kind: 'live' }>) => { if (!d.late) return; clearTimeout(d.late); delete d.late; all--; const n = strangers.get(d.from)! - 1; if (n) strangers.set(d.from, n); else strangers.delete(d.from); };
  const address = (req: Request, ip?: string) => (o.clientAddressHeader ? req.headers.get(o.clientAddressHeader)?.split(',').at(-1)?.trim() : undefined) ?? ip ?? '';
  const server = Bun.serve<Socket>({
    port: o.port ?? 0, hostname: o.hostname ?? '127.0.0.1', idleTimeout: 60, maxRequestBodySize: Math.max(16 * maxBytes, 2 * maxBytes + Math.max(0, ...(host.worlds ?? []).map((w) => host.takesFile?.(w) ?? 0))), ...(o.tls ? { tls: o.tls } : {}),
    fetch: (req, srv) => {
      const url = new URL(req.url); const from = address(req, srv.requestIP(req)?.address);
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: PREFLIGHT });
      if (url.pathname === '/v1/connect') {
        const offered = (req.headers.get('sec-websocket-protocol') ?? '').split(',').map((s) => s.trim());
        if (offered.includes('visit.1') && srv.upgrade(req, { data: { kind: 'calls', follows: new Map(), from, base: `${site.root(req)}/v1` }, headers: { 'Sec-WebSocket-Protocol': 'visit.1' } })) return undefined;
        return respond(site, problem(new CallError('invalid_request', 'This is a WebSocket address, for the subprotocol visit.1.'), newRequestId()), req);
      }
      if (url.pathname === '/v1/live' && host.live) {
        if ((strangers.get(from) ?? 0) >= STRANGERS || all >= 50 * STRANGERS) return respond(site, problem(new CallError('rate_limited', 'Too many connections are open that have not said who they are.', {}, 10), newRequestId()), req);
        if ((req.headers.get('sec-websocket-protocol') ?? '').split(',').some((s) => s.trim() === 'visit.live.1') && srv.upgrade(req, { data: { kind: 'live', from }, headers: { 'Sec-WebSocket-Protocol': 'visit.live.1' } })) return undefined;
        return respond(site, problem(new CallError('invalid_request', 'This is a WebSocket address, for the subprotocol visit.live.1.'), newRequestId()), req);
      }
      if (pages && (url.pathname === '/owner' || url.pathname.startsWith('/owner/'))) return pages.page(req, from);
      if (url.pathname.startsWith('/door/') && host.doors) return host.doors.page(req, from);
      // somebody who sends half a call and waits doesn't get to hold the line
      const stream = req.headers.get('accept')?.includes('text/event-stream');
      srv.timeout(req, stream ? 0 : Math.min(255, callSeconds));
      return answer(site, req, url, from);
    },
    websocket: {
      maxPayloadLength: maxBytes, backpressureLimit: 1_048_576, closeOnBackpressureLimit: true, idleTimeout: 120, sendPings: true,
      // nothing is known about a live socket until it says who it is, and it has 10 seconds for that
      open: (ws) => { const d = ws.data; if (d.kind !== 'live') return; d.late = setTimeout(() => ws.close(1008, 'no connect message'), 10_000); all++; strangers.set(d.from, (strangers.get(d.from) ?? 0) + 1); },
      message: (ws, data) => { if (ws.data.kind === 'calls') void hear(site, ws as ServerWebSocket<Calls>, data); else { known(ws.data); live(site, ws, ws.data, data); } },
      close: (ws) => { const d = ws.data; if (d.kind === 'calls') for (const stop of d.follows.values()) stop(); else { known(d); d.session?.lost(); } },
    },
  });
  const url = o.publicUrl ?? `${o.tls ? 'https' : 'http'}://${server.hostname}:${server.port}`; const oauth = o.oauth?.(`${url}/v1`);
  if (o.ownerPage && !(host.owner && host.signing && host.worlds)) throw new Error('This host has nothing to show an owner');
  if (o.ownerPage) pages = new OwnerPages(host as Host, url);
  const homes = new Map([...(host.homes ?? [])].map(([world, home]) => [world, trustHome(home)] as const));
  site = {
    host, homes, ...(o.guideUrl ? { guideUrl: o.guideUrl } : {}), ...(peers ? { peers } : {}), resource: `${url}/v1`, maxBytes, silence: host.service?.timeouts.streamSilenceSeconds ?? 25, ...(oauth ? { oauth } : {}),
    // a token or a pass is good for one address, so with either the address is never taken from the call
    root: (req) => (o.publicUrl || oauth || homes.size || host.hasDoors || pages ? url : new URL(req.url).origin), ...(o.retiring ? { retiresAt: o.retiring.retiresAt.toISOString() } : {}),
    always: { ...CORS, ...(o.retiring ? { Deprecation: `@${Math.floor(o.retiring.deprecatedAt.getTime() / 1000)}`, Sunset: o.retiring.retiresAt.toUTCString(), Link: `<${o.retiring.moreUrl}>; rel="deprecation"; type="text/html"` } : {}) },
  };
  const timer = setInterval(() => host.tick(), o.tickMs ?? 250); const quick = host.live && setInterval(() => { host.live!.tick(); peers?.tick(); }, 20);
  return { url, port: server.port!, ownerLink: (worlds) => { if (!pages) throw new Error('Serve with ownerPage: true to have one'); return pages.link(worlds); }, stop: async () => { clearInterval(timer); clearInterval(quick); await peers?.stop(); await server.stop(true); } };
}

/** A session over WebRTC needs its offer answered before anybody can use it. Its token stays here. */
async function answered(site: Site, c: Call, r: Reply): Promise<Reply> {
  const { connectToken: _, ...body } = (r.body ?? {}) as LiveSession; if (c.operation !== 'createLiveSession' || r.status !== 201 || body.transport !== 'webrtc') return r;
  try { return { ...r, body: { ...body, sdpAnswer: await site.peers!.answer(c.visit!, c.body as object, r.body as LiveSession) } }; } catch (e) {
    console.error(`an offer wasn't answered: ${(e as Error).stack ?? e}`); site.host.live!.stop(c.visit!, body.id); return problem(new CallError('host_failed', 'The offer could not be answered.'), r.requestId);
  }
}
/** Who a call is from: whose seal it brings, and who its access token speaks for. A token that is no good stays an unknown credential. */
async function identify(site: Site, { dpop, ...c }: Call): Promise<Call> {
  // (a world without the module takes no notice)
  const seal = dpop !== undefined && SEALED[c.operation] && site.host.seals.worlds.has(c.world ?? '') ? await site.host.seals.read(dpop, 'POST', `${c.base}/worlds/${c.world}${SEALED[c.operation]}`) : undefined;
  return bearer(site, seal === undefined ? c : { ...c, seal });
}
async function bearer(site: Site, c: Call): Promise<Call> {
  if (!c.credential || c.credential.split('.').length !== 3) return c;
  const home = site.homes.get(c.world ?? ''); const world = c.world === undefined ? undefined : `${site.resource}/worlds/${c.world}`;
  if (home && claims(c.credential, home.address)) return { ...c, ...(await home.verify(c.credential, world!)) };
  if (!site.oauth) return c;
  const principal = await site.oauth.verify(c.credential, world);
  return principal ? { ...c, principal } : c;
}

/** The HTTP binding alone, for a program that has a server of its own. `publicUrl` is where people reach it, and `registryUrl` is its registry, if it has one. The caller has to call `host.tick()` now and then. */
export function within(host: Host, publicUrl: string, { registryUrl }: { registryUrl?: string } = {}): (req: Request, from: string) => Promise<Response> {
  const site: Site = { host, homes: new Map(), noSockets: true, resource: `${publicUrl}/v1`, maxBytes: host.service?.limits.bodyBytes ?? 65_536, silence: 25, root: () => publicUrl, always: { ...CORS }, ...(registryUrl ? { registryUrl } : {}) };
  return async (req, from) => (req.method === 'OPTIONS' ? new Response(null, { status: 204, headers: PREFLIGHT }) : answer(site, req, new URL(req.url), from));
}

// --- HTTP
async function answer(site: Site, req: Request, url: URL, from: string): Promise<Response> {
  const requestId = newRequestId(); const no = (code: string, detail?: string) => respond(site, problem(new CallError(code, detail), requestId), req);
  if (url.pathname === '/.well-known/visit') {
    if (req.method !== 'GET') return no('method_not_allowed');
    const root = site.root(req);
    return respond(site, { status: 200, requestId, body: { versions: [{ version: '1', url: `${root}/v1`, ...(site.noSockets ? {} : { webSocketUrl: `${root.replace(/^http/, 'ws')}/v1/connect` }), ...(site.retiresAt ? { retiresAt: site.retiresAt } : {}), ...(site.registryUrl ? { registryUrl: site.registryUrl } : {}) }] } }, req, true);
  }
  if (url.pathname === `${METADATA}/v1` && site.oauth) {
    if (req.method !== 'GET') return no('method_not_allowed');
    return respond(site, { status: 200, requestId, body: { resource: site.resource, authorization_servers: [site.oauth.issuer], scopes_supported: SCOPES, bearer_methods_supported: ['header'] } }, req, true);
  }
  const drawn = req.method === 'GET' ? url.pathname.match(/^\/v1\/worlds\/([A-Za-z0-9._~-]{1,128})\/door\/model\.glb$/)?.[1] : undefined; const model = drawn && site.host.doorModel?.(drawn);
  if (model) return new Response(model as Uint8Array<ArrayBuffer>, { headers: { ...site.always, 'Content-Type': 'model/gltf-binary', 'X-Content-Type-Options': 'nosniff', 'X-Request-Id': requestId, 'Cache-Control': 'public, max-age=60' } });
  const path = url.pathname.startsWith('/v1/') ? url.pathname.slice(3) : ''; const here = routes.filter((r) => r.match.test(path)); const route = here.find((r) => r.method === req.method);
  if (!route) return no(here.length ? 'method_not_allowed' : 'not_found');
  const h = req.headers; const q = url.searchParams; const auth = h.get('authorization'); const credential = auth?.match(/^Bearer +(\S+)$/i)?.[1];
  if (auth !== null && credential === undefined) return no('unauthorized', 'Authorization takes a Bearer credential.');
  const limit = q.get('limit'); const some = (o: Record<string, string | null | undefined>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null));
  let call: Call = {
    operation: route.id, from, base: `${site.root(req)}/v1`, ...path.match(route.match)!.groups, ...(limit === null ? {} : { limit: Number(limit || NaN) }),
    ...some({ credential, idempotencyKey: h.get('idempotency-key'), dpop: h.get('dpop'), traceparent: h.get('traceparent'), cursor: q.get('cursor'), status: q.get('status'), visitId: q.get('visitId'), invitationId: q.get('invitationId') }),
  };
  if (req.method === 'POST') {
    const most = route.id === 'createVisit' && /^multipart\/form-data\b/i.test(h.get('content-type') ?? '') ? site.host.takesFile?.(call.world ?? '') ?? 0 : undefined;
    if (most !== undefined) {
      if (!most) return no('invalid_request', 'This world takes no files. The body must be application/json.');
      const going = (site.files ??= []); const from = call.from ?? ''; if (going.length >= FILES || going.filter((x) => x === from).length >= FILES_EACH) return respond(site, problem(new CallError('busy', 'Too many files are coming in now.', {}, 5), requestId), req);
      going.push(from);
      try { const sent = await form(req, most, site.maxBytes); if (typeof sent === 'string') return no(sent === TOO_BIG ? 'avatar_refused' : 'invalid_request', sent === TOO_BIG ? `A file here is at most ${most} bytes.` : sent); call = { ...call, ...sent }; } finally { going.splice(going.indexOf(from), 1); }
    } else if (!h.get('content-type')?.startsWith('application/json')) { if (route.body) return no('invalid_request', 'The body must be application/json.'); }
    else {
      const raw = await upTo(req, site.maxBytes); if (!raw) return no('invalid_request', `The body is over ${site.maxBytes} bytes.`); const text = raw.toString('utf8');
      try { call.body = JSON.parse(text); } catch { return no('invalid_request', 'The body is not JSON.'); }
    }
  }
  // a person opened a world's address in a browser, as when a friend sent it to them
  if (route.id === 'getWorld' && /\btext\/html\b/.test(h.get('accept') ?? '')) { const { credential: _, ...anyone } = call; const r = site.host.call(anyone, requestId); return worldPage(r, site.guideUrl); }
  try { call = await identify(site, call); } catch (e) { return respond(site, problem(e instanceof CallError ? e : new CallError('host_failed'), requestId), req); }
  if (route.id === 'listEvents' && h.get('accept')?.includes('text/event-stream')) return stream(site, { ...call, ...(h.has('last-event-id') ? { cursor: h.get('last-event-id')! } : {}) }, req, requestId);
  const reply = await answered(site, call, AT_DOOR.has(route.id) ? await site.host.atDoor(call, requestId) : site.host.call(call, requestId));
  return respond(site, reply.location ? { ...reply, location: `/v1${reply.location}` } : reply, req, OPEN.has(route.id) && credential === undefined);
}

/** The body, or nothing if there is more of it than that. No more than that is ever held. */
async function upTo(req: Request, most: number, seconds?: number): Promise<Buffer | undefined> {
  if (Number(req.headers.get('content-length') ?? 0) > most) return undefined; const parts: Uint8Array[] = []; let size = 0; const reader = req.body?.getReader(); if (!reader) return Buffer.alloc(0);
  const late = seconds && setTimeout(() => void reader.cancel().catch(() => {}), seconds * 1000);
  try { for (let p = await reader.read(); !p.done; p = await reader.read()) { if ((size += p.value.length) > most) { void reader.cancel().catch(() => {}); return undefined; } parts.push(p.value); } } finally { if (late) clearTimeout(late); } return Buffer.concat(parts);
}
const TOO_BIG = 'too big';
/** Arriving with a file: `visit` is what the JSON would have been, and `avatar` is the file. A string: what is wrong with it. */
async function form(req: Request, most: number, maxBytes: number): Promise<{ body: unknown; file?: Uint8Array } | string> {
  const raw = await upTo(req, most + 2 * maxBytes, FILE_SECONDS); if (!raw) return TOO_BIG; let sent: FormData; try { sent = await new Response(raw as Uint8Array<ArrayBuffer>, { headers: { 'Content-Type': req.headers.get('content-type')! } }).formData(); } catch { return 'The form can not be read.'; }
  const odd = [...sent.keys()].find((k) => k !== 'visit' && k !== 'avatar'); if (odd !== undefined || sent.getAll('visit').length !== 1 || sent.getAll('avatar').length > 1) return 'The form has a part called `visit`, one called `avatar`, and no more.';
  const [visit, avatar] = [sent.get('visit')!, sent.get('avatar')] as (string | Blob | null)[]; const text = typeof visit === 'string' ? visit : await visit!.text(); if (Buffer.byteLength(text) > maxBytes) return `\`visit\` is over ${maxBytes} bytes.`; let body: unknown; try { body = JSON.parse(text); } catch { return '`visit` is not JSON.'; }
  // (a form in a browser sends an empty file when nobody picked one)
  const file = avatar === null ? undefined : typeof avatar === 'string' ? new TextEncoder().encode(avatar) : new Uint8Array(await avatar.arrayBuffer()); if (file && file.length > most) return TOO_BIG; return { body, ...(file?.length ? { file } : {}) };
}

function respond(site: Site, r: Reply, req: Request, open = false): Response {
  const headers = new Headers({ ...site.always, 'X-Request-Id': r.requestId, 'Cache-Control': open && r.status === 200 ? 'public, max-age=60' : 'no-store' });
  if (r.location) headers.set('Location', r.location);
  if (r.retryAfterSeconds !== undefined) headers.set('Retry-After', String(r.retryAfterSeconds));
  const where = site.oauth ? ` resource_metadata="${site.root(req)}${METADATA}/v1"` : '';
  if (r.status === 401) headers.set('WWW-Authenticate', r.body?.code === 'seal_invalid' ? 'DPoP algs="EdDSA ES256", error="invalid_dpop_proof"' : `Bearer${where}`);
  if (r.body?.code === 'insufficient_scope') headers.set('WWW-Authenticate', `Bearer error="insufficient_scope", scope="${r.body.requiredScope}"${where && `,${where}`}`);
  if (r.rate) { headers.set('RateLimit-Limit', String(r.rate.limit)); headers.set('RateLimit-Remaining', String(r.rate.remaining)); headers.set('RateLimit-Reset', String(r.rate.resetSeconds)); }
  if (r.status === 204) return new Response(null, { status: 204, headers });
  if (open) headers.set('Vary', 'Accept');
  if (r.file) { headers.set('Content-Type', 'model/gltf-binary'); headers.set('X-Content-Type-Options', 'nosniff'); return new Response(r.file as Uint8Array<ArrayBuffer>, { status: r.status, headers }); }
  const text = JSON.stringify(r.body);
  if (open && r.status === 200) {
    const etag = `"${createHash('sha256').update(text).digest('base64url').slice(0, 22)}"`; headers.set('ETag', etag);
    if (req.headers.get('if-none-match')?.split(',').some((t) => t.trim().replace(/^W\//, '') === etag)) return new Response(null, { status: 304, headers });
  }
  headers.set('Content-Type', r.status >= 400 ? 'application/problem+json' : 'application/json');
  return new Response(text, { status: r.status, headers });
}

function stream(site: Site, call: Call, req: Request, requestId: string): Response {
  let push: (s: string) => void = () => {}; let close = () => {};
  const f = site.host.follow(call, { event: (e) => push(`id: ${e.id}\ndata: ${JSON.stringify(e)}\n\n`), ended: () => close() }, requestId);
  if (f.reply.status !== 200) return respond(site, f.reply, req);
  const text = new TextEncoder(); let beat: Timer | undefined; const stop = () => { clearInterval(beat); f.stop(); };
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      push = (s) => { try { c.enqueue(text.encode(s)); if ((c.desiredSize ?? 0) < -1000) { stop(); c.close(); } } catch { stop(); } };
      close = () => { stop(); try { c.close(); } catch { /* already gone */ } };
      push(': hello\n\n');
      beat = setInterval(() => push(': still here\n\n'), site.silence * 600);
      f.start();
    },
    cancel: stop,
  });
  const headers = new Headers(respond(site, { ...f.reply, body: null }, req).headers); headers.set('Content-Type', 'text/event-stream');
  return new Response(body, { headers });
}

// --- WebSocket
async function hear(site: Site, ws: ServerWebSocket<Calls>, data: string | Buffer) {
  const requestId = newRequestId(); let m: any;
  const reply = (id: string, { body, status, location, retryAfterSeconds, requestId: r }: Reply) => ws.send(JSON.stringify({ type: 'reply', id, status, requestId: r, ...(location ? { location } : {}), ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }), ...(body === undefined ? {} : { body }) }));
  try { m = JSON.parse(String(data)); } catch { m = undefined; }
  const wrong = typeof data === 'string' ? faults('websocket#FromVisitor', m) : [{ pointer: '/', detail: 'must be a text frame' }];
  if (wrong.length) return void reply(typeof m?.id === 'string' && m.id ? m.id.slice(0, 64) : 'unknown', problem(new CallError('invalid_request', undefined, { errors: wrong }), requestId));
  if (m.type === 'unfollow') { ws.data.follows.get(m.callId)?.(); ws.data.follows.delete(m.callId); return; }
  // only what the schema names, so that nobody can say who they are
  const { world, visit, action, invitation, session, knock, being } = m.path ?? {}; const { cursor, limit, status, visitId, invitationId } = m.query ?? {}; const { operation, credential, idempotencyKey, dpop, traceparent, body } = m;
  let call = Object.fromEntries(Object.entries({ operation, world, visit, action, invitation, session, knock, being, cursor, limit, status, visitId, invitationId, credential, idempotencyKey, dpop, traceparent, body, from: ws.data.from, base: ws.data.base }).filter(([, v]) => v !== undefined)) as unknown as Call;
  // an ordinary call is answered at once, so that calls sent together are done in order
  if (dpop !== undefined || ((site.oauth || site.homes.size) && credential?.split('.').length === 3)) try { call = await identify(site, call); } catch (e) { return void reply(m.id, problem(e instanceof CallError ? e : new CallError('host_failed'), requestId)); }
  if (m.follow && operation === 'listEvents') {
    if (ws.data.follows.has(m.id)) return void reply(m.id, problem(new CallError('invalid_request', 'That call is already following.'), requestId));
    const f = site.host.follow(call, {
      event: (event) => ws.send(JSON.stringify({ type: 'event', callId: m.id, event })),
      ended: () => { ws.data.follows.delete(m.id); ws.send(JSON.stringify({ type: 'follow_ended', callId: m.id })); },
    }, requestId);
    reply(m.id, f.reply);
    if (f.reply.status === 200) { ws.data.follows.set(m.id, f.stop); f.start(); }
    return;
  }
  let r = AT_DOOR.has(operation) ? await site.host.atDoor(call, requestId) : site.host.call(call, requestId); if (operation === 'createLiveSession') r = await answered(site, call, r); if (r.file) r = problem(new CallError('invalid_request', 'A file only comes over HTTP.'), requestId);
  reply(m.id, r.location ? { ...r, location: `/v1${r.location}` } : r);
}
function live(site: Site, ws: ServerWebSocket<Socket>, d: Extract<Socket, { kind: 'live' }>, data: string | Buffer) {
  if (d.session) return d.session.receive(data);
  if (ws.readyState !== WebSocket.OPEN) return;
  const channel: Channel = { send: (m) => { ws.sendText(JSON.stringify(m)); }, media: (kind, at, bytes) => { ws.sendBinary(pack(kind, at, bytes)); }, waiting: () => ws.getBufferedAmount(), close: () => ws.close(1000) };
  d.session = site.host.live!.connect(channel, data);
  if (!d.session) ws.close(1008, 'that token is not one of ours, or was used');
}
