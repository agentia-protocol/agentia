/**
 * Asks something of an address that a stranger typed in. It only ever connects to the public internet: the name is looked up
 * once, every address behind it is checked, and the connection goes to exactly those. Otherwise a name could point into the
 * network this runs in, or change between the check and the call.
 */
import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, isIPv6 } from 'node:net';
import { Readable } from 'node:stream';

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
const closed = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  closed.addSubnet(net, bits, 'ipv4');
// parts of the public range that lead somewhere else: Teredo, documentation and 6to4
for (const [net, bits] of [
  ['2001::', 32],
  ['2001:db8::', 32],
  ['2002::', 16],
] as const)
  closed.addSubnet(net, bits, 'ipv6');
const open = new BlockList();
open.addSubnet('2000::', 3, 'ipv6');

/** Whether an address is on the public internet. */
export function isPublic(address: string): boolean {
  if (isIPv6(address)) return open.check(address, 'ipv6') && !closed.check(address, 'ipv6');
  return isIP(address) === 4 && !closed.check(address, 'ipv4');
}

/** Why an address can't be asked, in words for whoever typed it. */
export class Unreachable extends Error {
  constructor(
    readonly why: 'private' | 'insecure' | 'silent',
    message: string,
  ) {
    super(message);
  }
}

export interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: unknown;
}
export interface Ask {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: object;
}
export type Reach = (url: string, ask?: Ask) => Promise<Answer>;
type Lookup = (host: string) => Promise<{ address: string; family: number }[]>;

const MAX_BYTES = 262_144;

interface Where {
  /** Also this machine, for trying things out. Never on a server that others can use. */
  allowLocal?: boolean;
  timeoutMs?: number;
  find?: Lookup;
}
interface Sent {
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
  signal: AbortSignal;
}
const silent = () => new Unreachable('silent', 'It doesn’t answer.');

/** Connects, if the address may be connected to. What comes back has only just begun. */
async function connect(address: string, sent: Sent, allowLocal: boolean, find: Lookup): Promise<http.IncomingMessage> {
  const url = new URL(address);
  const local = LOCAL.includes(url.hostname);
  if (url.username || url.password) throw new Unreachable('insecure', 'An address can’t have a password in it.');
  if (local && !allowLocal) throw new Unreachable('private', 'That address only works on your own computer.');
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
    throw new Unreachable('insecure', 'The address has to start with https://.');

  const host = url.hostname.replace(/^\[|\]$/g, '');
  const family = isIP(host);
  const found = family
    ? [{ address: host, family }]
    : await find(host).catch(() => {
        throw new Unreachable('silent', 'There is nothing at that address.');
      });
  if (!local && (!found.length || !found.every((a) => isPublic(a.address))))
    throw new Unreachable('private', 'That address only works in your own network.');
  return new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? https : http).request(
      url,
      {
        method: sent.method,
        agent: false,
        signal: sent.signal,
        headers: {
          'User-Agent': 'visit-home',
          ...(sent.body === undefined ? {} : { 'Content-Length': String(Buffer.byteLength(sent.body)) }),
          ...sent.headers,
        },
        // the addresses that were checked, and no second look
        lookup: (_, options, done) =>
          options.all
            ? (done as unknown as (e: null, all: typeof found) => void)(null, found)
            : done(null, found[0]!.address, found[0]!.family),
      },
      resolve,
    );
    request.on('error', () => reject(silent()));
    request.end(sent.body);
  });
}
const byName: Lookup = (host) => lookup(host, { all: true });

/** One question and its whole answer, in JSON. */
export function openReach({ allowLocal = false, timeoutMs = 8000, find = byName }: Where = {}): Reach {
  return async (address, { method = 'GET', headers = {}, body } = {}) => {
    const answer = await connect(
      address,
      {
        method,
        headers: {
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      },
      allowLocal,
      find,
    );
    const parts: Buffer[] = [];
    let size = 0;
    try {
      for await (const part of answer as AsyncIterable<Buffer>) {
        size += part.length;
        if (size > MAX_BYTES) throw silent();
        parts.push(part);
      }
    } catch {
      answer.destroy();
      throw silent();
    }
    let read: unknown;
    try {
      read = JSON.parse(Buffer.concat(parts).toString('utf8'));
    } catch {
      // not JSON, so there is nothing in it for us
    }
    // redirects aren't followed: the status says it was one
    return { status: answer.statusCode ?? 0, headers: answer.headers, body: read };
  };
}

export type Fetch = (url: string | URL, init?: RequestInit) => Promise<Response>;
/** `fetch`, held to the same addresses. A redirect is never followed. Whoever asks says how much they will read, and for how long. */
export function openFetch({ allowLocal = false, timeoutMs = 20_000, find = byName }: Where = {}): Fetch {
  return async (address, init = {}) => {
    const { body } = init;
    if (body != null && typeof body !== 'string' && !(body instanceof URLSearchParams))
      throw new Error('only text is sent');
    const headers = new Headers(init.headers);
    if (body instanceof URLSearchParams && !headers.has('content-type'))
      headers.set('Content-Type', 'application/x-www-form-urlencoded');
    const answer = await connect(
      String(address),
      {
        method: init.method ?? 'GET',
        headers: Object.fromEntries(headers),
        body: body == null ? undefined : String(body),
        signal: init.signal ?? AbortSignal.timeout(timeoutMs),
      },
      allowLocal,
      find,
    );
    const status = answer.statusCode ?? 0;
    if (status < 200 || status > 599 || (status >= 300 && status < 400)) {
      answer.destroy();
      throw silent();
    }
    const said = new Headers();
    for (const [k, v] of Object.entries(answer.headers)) if (v !== undefined) said.set(k, String(v));
    const empty = [204, 205].includes(status);
    if (empty) answer.resume();
    // something that stops halfway is an error for whoever reads it, and for nobody else
    answer.on('error', () => {});
    return new Response(empty ? null : (Readable.toWeb(answer) as unknown as ReadableStream), {
      status,
      headers: said,
    });
  };
}
