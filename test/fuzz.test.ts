/**
 * Made-up input, thousands of times over, for whatever reads what a stranger sends. Each run makes up something new. When one fails,
 * it prints the smallest input that does it, and a seed. FUZZ_SEED tries that one again, and FUZZ_RUNS=100000 keeps at it for longer.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { ferryLanding } from '../examples/text-world/game.ts';
import { textOf } from 'visit/client';
import { Host, plain } from 'visit/host';
import { serve } from 'visit/http';
import { facing, pack, unpack } from 'visit/live';
import { faults, operations, vocabulary } from 'visit/schemas';
import { MESSAGE, readOffer, writeOffer, type Offer } from 'visit/sdp';

const RUNS = Number(process.env.FUZZ_RUNS ?? 2000); const seed = process.env.FUZZ_SEED ? { seed: Number(process.env.FUZZ_SEED) } : {};
const often = { numRuns: RUNS, ...seed }; const slower = { numRuns: Math.ceil(RUNS / 5), ...seed }; const LONG = 30_000 + RUNS * 5;

describe('an offer for WebRTC', () => {
  const KEY = 'a=fingerprint:sha-256 ' + Array(32).fill('AB').join(':');
  const GOOD = ['v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0 1',
    'm=audio 9 UDP/TLS/RTP/SAVPF 111', 'a=mid:0', 'a=ice-ufrag:abcd', `a=ice-pwd:${'p'.repeat(24)}`, KEY, 'a=setup:actpass', 'a=recvonly', 'a=rtpmap:111 opus/48000/2',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'a=mid:1', 'a=ice-ufrag:abcd', `a=ice-pwd:${'p'.repeat(24)}`, KEY, 'a=setup:actpass', 'a=sctp-port:5000', 'a=max-message-size:262144'];
  /** Things that must never get through, among things that may. */
  const line = fc.oneof(fc.constantFrom(...GOOD), fc.string(), fc.constantFrom('a=candidate:1 1 udp 1 203.0.113.7 9 typ host', 'c=IN IP4 203.0.113.7', 'a=mid:0 EVIL', 'a=max-message-size:0', 'a=max-message-size:1e9', 'a=sctp-port:-1', 'a=rtpmap:999 opus/48000/2', 'm=video 9 UDP/TLS/RTP/SAVPF 96', 'a=ice-ufrag:EVIL\rEVIL'),
    fc.tuple(fc.constantFrom(...GOOD), fc.string({ unit: 'binary' })).map(([l, s]) => l + s));
  /** A good offer, with a few lines put in, changed, or left out. */
  const nearly = fc.tuple(fc.array(fc.tuple(fc.nat(GOOD.length), fc.constantFrom('in', 'over', 'out'), line), { maxLength: 4 }), fc.constantFrom('\r\n', '\n'))
    .map(([edits, end]) => { const l = [...GOOD]; for (const [at, how, what] of edits) { if (how === 'out') l.splice(at, 1); else l.splice(at, how === 'in' ? 0 : 1, what); } return l.join(end); });
  /** All that our own offer may ever say. */
  const OURS = [/^(v=0|o=- 1 1 IN IP4 0\.0\.0\.0|s=-|t=0 0|c=IN IP4 0\.0\.0\.0|a=setup:active|a=rtcp-mux|a=recvonly|m=application 9 UDP\/DTLS\/SCTP webrtc-datachannel)$/, /^a=group:BUNDLE( [\w-]{1,32}){1,2}$/, /^a=mid:[\w-]{1,32}$/, /^a=ice-(ufrag|pwd):[A-Za-z0-9+/]{4,256}$/,
    /^a=fingerprint:sha-\d{3} [0-9A-F:]+$/i, /^a=(sctp-port|max-message-size):\d{1,6}$/, /^m=audio 9 UDP\/TLS\/RTP\/SAVPF \d{1,3}$/, /^a=rtpmap:\d{1,3} opus\/48000\/2$/, /^a=fmtp:\d{1,3} [\w=;-]+$/];
  const holds = (sdp: string) => {
    const read = readOffer(sdp); if (typeof read === 'string') return false;
    expect(read.longest).toBeWithin(MESSAGE, 262_145); for (const l of read.lines) expect(Object.values(l).join(' ')).toMatch(/^\w+ [A-Za-z/]+ [\w-]+ [\w-]+$/);
    for (const sound of [true, false]) {
      const ours = writeOffer(read, sound); for (const l of ours.split('\r\n').slice(0, -1)) expect([l, OURS.some((r) => r.test(l))]).toEqual([l, true]);
      // and what we wrote reads back as what we understood
      const again = readOffer(ours.replace('a=setup:active', 'a=setup:actpass')) as Offer; expect(again).toMatchObject({ ufrag: read.ufrag, pwd: read.pwd, fingerprints: read.fingerprints, sctpPort: read.sctpPort, longest: read.longest });
      expect(!!again.sound).toBe(sound && !!read.sound);
    }
    return true;
  };
  test('any text at all is read or refused, and never breaks anything', () => { fc.assert(fc.property(fc.string({ unit: 'binary', maxLength: 500 }), (s) => { holds(s); }), often); });
  test('nothing of theirs gets into ours but what was checked', () => {
    let read = 0; fc.assert(fc.property(nearly, (s) => { if (holds(s)) read++; }), often); expect(read).toBeGreaterThan(0);
  }, LONG);
});

describe('sound and pictures', () => {
  const bytes = fc.uint8Array({ maxLength: 300 });
  test('a frame comes back as it went', () => {
    fc.assert(fc.property(fc.constantFrom('sound' as const, 'picture' as const), fc.nat(0xffff_ffff), bytes, (kind, at, b) => { expect(unpack(pack(kind, at, b))).toEqual({ kind, at, bytes: b }); }), often);
  });
  test('any bytes are a frame or nothing, wherever they are in memory', () => {
    fc.assert(fc.property(bytes, fc.nat(9), (b, from) => {
      const part = b.subarray(from); const m = unpack(part); if (part.length < 8) return expect(m).toBeUndefined();
      expect(m!.bytes).toEqual(part.subarray(8)); expect(m).toEqual(unpack(part.slice())!);
    }), often);
  });
  test('a head faces somewhere, or the pose is refused', () => {
    fc.assert(fc.property(fc.array(fc.double(), { maxLength: 6 }), fc.boolean(), (q, unit) => {
      const size = Math.hypot(...q.slice(0, 4)); const f = facing(unit ? q.map((x) => x / size) : q);
      if (f) { expect(f.heading).toBeWithin(-180, 180.001); expect(f.pitch).toBeWithin(-90, 90.001); }
    }), often);
  });
});

test('words with anything hidden or anywhere to go in them are never shown to others', () => {
  const bad = fc.constantFrom('\u0000', '\n', '\r', '\u001b', '\u0085', '\u00ad', '\u200b', '\u200e', '\u202e', '\u2028', '\u2029', '\u2066', '\ue000', '\u{e0041}', '\u{e0100}', '<', '>', 'http://', 'HTTPS://', 'www.');
  fc.assert(fc.property(fc.string({ unit: 'grapheme' }), bad, fc.string({ unit: 'grapheme' }), (a, b, c) => { expect(plain(a + b + c)).toBe(false); }), often);
});

test('an answer over the limit is never read to its end', async () => {
  await fc.assert(fc.asyncProperty(fc.array(fc.uint8Array({ maxLength: 50 }), { maxLength: 10 }), fc.nat(300), async (chunks, max) => {
    const all = Buffer.concat(chunks); const r = new Response(new ReadableStream({ start(c) { for (const x of chunks) if (x.length) c.enqueue(x); c.close(); } }));
    const said = await textOf(r, max).catch((e: Error) => e); if (all.length > max) expect(said).toBeInstanceOf(Error); else expect(said).toBe(new TextDecoder().decode(all));
  }), slower);
}, LONG);

describe('calls to a host', () => {
  const plenty = { visitCallsPerMinute: 1e9, publicCallsPerMinute: 1e9, arrivalsPerMinute: 1e9 }; const log: string[] = [];
  const host = new Host([ferryLanding()], { limits: plenty, log: (l) => log.push(String(l)) }); const s = serve(host); afterAll(() => s.stop());
  const arrival = { agent: { mind: 'script' }, character: { name: 'Pebble' }, modules: { core: { version: '1.0' }, speech: { version: '0.1' } } };
  const arrive = () => host.call({ operation: 'createVisit', world: 'landing', idempotencyKey: `fuzz-${crypto.randomUUID()}`, body: arrival }).body;
  const { visit, accessToken } = arrive();

  const word = fc.oneof(fc.constantFrom('core', 'speech', 'say', 'wave', 'use', 'try', 'maud', 'landing', '1.0', 'menu_1', '__proto__', 'constructor', visit.id), fc.string({ unit: 'binary', maxLength: 40 }));
  const field = fc.constantFrom('verb', 'target', 'arguments', 'text', 'menuId', 'item', 'agent', 'mind', 'character', 'name', 'persona', 'look', 'modules', 'version', 'allow', 'limits', '__proto__', 'constructor', 'toString');
  const json = fc.letrec((tie) => ({ any: fc.oneof({ depthSize: 'small' }, word, fc.integer(), fc.double(), fc.boolean(), fc.constant(null), fc.array(tie('any'), { maxLength: 3 }), fc.array(fc.tuple(field, tie('any')), { maxLength: 4 }).map((e) => JSON.parse(`{${e.map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v) ?? 'null'}`).join(',')}}`))) })).any;
  /** Something that makes sense, with one part of it changed. */
  const nearly = fc.tuple(fc.constantFrom<Record<string, unknown>>(arrival, { verb: 'say', arguments: { text: 'Hello' } }, { verb: 'wave', target: 'maud' }, { menuId: 'menu_1', item: 1 }), field, json).map(([o, k, v]) => ({ ...o, [k]: v }));
  const right = fc.constantFrom<object>(arrival, { verb: 'say', arguments: { text: 'Hello' } }, { verb: 'wave', target: 'maud' });
  const body = fc.oneof({ weight: 3, arbitrary: nearly }, { weight: 2, arbitrary: right }, json).map((b) => JSON.stringify(b) ?? 'null');
  const calls = operations.filter((o) => !o.path.startsWith('/.well-known') && !o.id.startsWith('endVisit')); const operation = fc.oneof(fc.constantFrom(...calls), fc.constantFrom(...calls.filter((o) => ['createVisit', 'createAction', 'getScene', 'listEvents'].includes(o.id))));
  /** Three times out of four. */
  const mostly = fc.nat(3).map((n) => n > 0);
  /** Whatever was asked, the answer is one the API describes, and nothing broke. */
  const fine = (status: number, answer: any) => {
    expect(log).toEqual([]); expect(status).toBeLessThan(500);
    // the landing has room for 50, so whoever got in is shown out again
    if (status === 201 && answer.accessToken) expect(host.call({ operation: 'endVisit', world: 'landing', visit: answer.visit.id, credential: answer.accessToken }).status).toBe(200);
    if (status >= 400) { expect(faults('core#Problem', answer)).toEqual([]); expect(answer.status).toBe(status); expect(vocabulary.codes).toHaveProperty(answer.code); }
  };

  test('over HTTP, every call is answered, and none breaks the host', async () => {
    await fc.assert(fc.asyncProperty(operation, mostly, word, mostly, fc.oneof({ weight: 5, arbitrary: body }, fc.string({ unit: 'binary' })), mostly, fc.string(), async (o, ours, id, known, b, plainly, query) => {
      const path = o.path.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(((ours ? { world: 'landing', visit: visit.id }[k as string] : undefined) ?? id).toWellFormed()) || 'x');
      const r = await fetch(`${s.url}/v1${path}${plainly ? '' : `?limit=${encodeURIComponent(query)}&cursor=${encodeURIComponent(query)}`}`, {
        method: o.method, headers: { ...(known ? { Authorization: `Bearer ${accessToken}` } : {}), 'Content-Type': 'application/json', 'Idempotency-Key': `fuzz-${crypto.randomUUID()}` }, ...(o.method === 'POST' ? { body: b } : {}),
      });
      const text = await r.text(); fine(r.status, text ? JSON.parse(text) : undefined);
    }), slower);
  }, LONG);

  test('over WebSocket, every message is answered, and none breaks the host', async () => {
    const ws = new WebSocket(`${s.url.replace('http', 'ws')}/v1/connect`, 'visit.1'); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    let next: (m: any) => void = () => {}; ws.onmessage = (m) => next(JSON.parse(String(m.data)));
    // following never ends, and `unfollow` has no answer, so neither is made up here
    const message = fc.oneof(fc.string(), body, fc.tuple(operation, word, mostly, body).map(([o, id, ours, b]) => JSON.stringify({ type: 'call', id: 'a', operation: o.id, path: ours ? { world: 'landing', visit: visit.id } : { world: id, visit: id }, credential: accessToken, idempotencyKey: `fuzz-${crypto.randomUUID()}`, body: JSON.parse(b) })));
    await fc.assert(fc.asyncProperty(message, async (m) => {
      const r = await new Promise<any>((ok, no) => { const late = setTimeout(() => no(new Error('no answer')), 2000); next = (a) => { clearTimeout(late); ok(a); }; ws.send(m); });
      expect(r.type).toBe('reply'); fine(r.status, r.body);
    }), slower);
    ws.close();
  }, LONG);

  test('and after all that, a visit goes as it always did', () => {
    const me = arrive(); const mine = { world: 'landing', visit: me.visit.id, credential: me.accessToken };
    expect(host.call({ operation: 'createAction', ...mine, idempotencyKey: `fuzz-${crypto.randomUUID()}`, body: { verb: 'wave', target: 'maud' } }).body.status).toBe('done');
    expect(host.call({ operation: 'endVisit', ...mine }).status).toBe(200); expect(({} as any).agent).toBeUndefined();
  });
});
