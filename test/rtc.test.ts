/** Live sessions over WebRTC: what is made of an offer, what gets through a real connection, and what ends one. */
import { afterAll, describe, expect, test } from 'bun:test';
import { Socket } from 'node:dgram';
import { RTCPeerConnection, RTCRtpCodecParameters } from 'werift';
import { caller, type Caller } from '../conformance/hostile/caller.ts';
import { forTwoEars, Person } from '../examples/live-room/page/visit.ts';
import { TALK } from '../examples/live-room/room.ts';
import { BLOCK, earsOf, Mixer, RATE } from '../examples/live-room/sound.ts';
import { voice } from '../examples/live-room/voices.ts';
import { servePage } from '../examples/live-room/walk.ts';
import { radioRoom } from '../examples/live-room/world.ts';
import { readingRoom } from '../examples/senses/world.ts';
import { HttpConnection } from '../src/client.ts';
import { Host, type HostOptions } from '../src/host.ts';
import { serve, type ServeOptions } from '../src/http.ts';
import { facing, type FromWorld, type LiveSession } from '../src/live.ts';
import { Opus } from '../src/opus.ts';
import { BITS, Peers, type RtcOptions } from '../src/rtc.ts';
import { readOffer, writeAnswer, writeOffer, type Offer } from '../src/sdp.ts';
import { faults } from '../src/schemas.ts';
import type { Body, Reply } from '../src/types.ts';

const HEAD: Body = { heightMeters: 1.7, anchors: { 'ear.l': { position: [0.09, 1.6, 0] }, 'ear.r': { position: [-0.09, 1.6, 0] } } }; const PERSON = { transport: 'webrtc', listening: { listener: 'person' } };
const until = async (ok: () => unknown, seconds = 10) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await Bun.sleep(10)) if (ok()) return true; return !!ok(); };
const over: (() => unknown)[] = []; afterAll(async () => { for (const f of over) await f(); });

// --- offers, as text
/** As a browser writes it, with more in it than anybody needs. */
const CHROME = ['v=0', 'o=- 4611731400430051336 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0 1', 'a=extmap-allow-mixed', 'a=msid-semantic: WMS',
  'm=audio 53211 UDP/TLS/RTP/SAVPF 111 63 9 0', 'c=IN IP4 192.168.1.20', 'a=rtcp:9 IN IP4 0.0.0.0', 'a=candidate:1 1 udp 2113937151 6f1c2d1e.local 53211 typ host', 'a=candidate:2 1 udp 1677729535 203.0.113.9 53211 typ srflx raddr 192.168.1.20 rport 53211', 'a=ice-ufrag:Yp0r', 'a=ice-pwd:kq3tT5d2hZxW1vYb8uLmN0aE', 'a=ice-options:trickle', `a=fingerprint:sha-256 ${Array(32).fill('AB').join(':')}`, 'a=setup:actpass', 'a=mid:0', 'a=extmap:1 urn:ietf:params:rtp-hdrext:ssrc-audio-level', 'a=recvonly', 'a=rtcp-mux', 'a=rtpmap:111 opus/48000/2', 'a=fmtp:111 minptime=10;useinbandfec=1', 'a=rtpmap:63 red/48000/2',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0', 'a=ice-ufrag:Yp0r', 'a=ice-pwd:kq3tT5d2hZxW1vYb8uLmN0aE', `a=fingerprint:sha-256 ${Array(32).fill('AB').join(':')}`, 'a=setup:actpass', 'a=mid:1', 'a=sctp-port:5000', 'a=max-message-size:262144', ''].join('\r\n');
const ok = (sdp: string): Offer => { const o = readOffer(sdp); if (typeof o === 'string') throw new Error(o); return o; };

describe('an offer', () => {
  test('is read for what a session needs, and nothing else', () => { expect(ok(CHROME)).toEqual({ lines: [{ kind: 'audio', mid: '0', protocol: 'UDP/TLS/RTP/SAVPF', format: '111' }, { kind: 'application', mid: '1', protocol: 'UDP/DTLS/SCTP', format: 'webrtc-datachannel' }], messages: 1, sound: { line: 0, format: 111 }, ufrag: 'Yp0r', pwd: 'kq3tT5d2hZxW1vYb8uLmN0aE', fingerprints: [`sha-256 ${Array(32).fill('AB').join(':')}`], sctpPort: 5000, longest: 262_144 }); });
  test('gives up no address, and none of its own words', () => { const written = writeOffer(ok(CHROME), true); for (const w of ['192.168', '203.0.113', '.local', 'candidate', '4611731400430051336', 'extmap', 'useinbandfec', 'actpass', '53211', 'red/']) expect(written).not.toContain(w); expect(ok(written).ufrag).toBe('Yp0r'); });
  test('is refused in words, one thing at a time', () => {
    const but = (a: string | RegExp, b: string) => { const s = CHROME.replace(a, b); expect(s).not.toBe(CHROME); return readOffer(s); };
    expect(readOffer('')).toBe('is not an offer'); expect(readOffer('v=0\r\ns=-')).toBe('is not an offer'); expect(but('webrtc-datachannel', 'x')).toBe('has no data channel'); expect(but('a=group:BUNDLE 0 1', 'a=group:BUNDLE 0')).toBe('does not BUNDLE'); expect(but(/a=ice-pwd:.*/g, 'a=ice-pwd:short')).toMatch(/ice-pwd/); expect(but(/sha-256/g, 'sha-1')).toMatch(/fingerprint/); expect(but(/actpass/g, 'passive')).toMatch(/active/);
    expect(but('a=mid:1', 'a=mid:0')).toMatch(/name of its own/); expect(but('a=mid:1', 'a=mid:<b>')).toMatch(/name of its own/); expect(but('sctp-port:5000', 'sctp-port:0')).toMatch(/sctp-port/); for (const n of ['65535', '-1', 'NaN']) expect(but('max-message-size:262144', `max-message-size:${n}`)).toMatch(/65536/);
    expect(readOffer(CHROME + Array.from({ length: 15 }, (_, i) => `m=video 9 UDP/TLS/RTP/SAVPF 96\r\na=mid:v${i}\r\n`).join(''))).toMatch(/16 lines/);
  });
  test('that takes no sound can still be talked over', () => { for (const [a, b] of [['a=recvonly', 'a=inactive'], ['a=recvonly', 'a=sendonly'], ['opus/48000/2', 'G722/8000'], ['BUNDLE 0 1', 'BUNDLE 1']] as const) expect(ok(CHROME.replace(a, b)).sound).toBeUndefined(); });
  test('gets every line answered, in order, and only what was agreed taken', () => {
    const o = ok(`${CHROME}m=video 9 UDP/TLS/RTP/SAVPF 96\r\na=mid:2\r\na=sendrecv\r\n`); const made = ['a=candidate:x 1 udp 1 10.0.0.5 40000 typ host', 'a=ice-ufrag:host', 'a=ice-pwd:hosthosthosthosthosthost', 'a=fingerprint:sha-256 CD', 'a=sctp-port:5000', 'a=ssrc:42 cname:x', ''].join('\r\n');
    const lines = (s: string) => s.split('\r\n').filter((l) => l.startsWith('m=')); const a = writeAnswer(o, true, made, '198.51.100.7'); expect(lines(a)).toEqual(['m=audio 40000 UDP/TLS/RTP/SAVPF 111', 'm=application 40000 UDP/DTLS/SCTP webrtc-datachannel', 'm=video 0 UDP/TLS/RTP/SAVPF 96']);
    expect(a).toContain('a=candidate:1 1 udp 2130706431 198.51.100.7 40000 typ host'); expect(a).not.toContain('10.0.0.5'); expect(a).toContain('a=setup:passive'); expect(a).toContain('a=ice-lite'); expect(lines(writeAnswer(o, false, made))[0]).toBe('m=audio 0 UDP/TLS/RTP/SAVPF 111'); expect(writeAnswer(o, true, made, '2001:db8::1')).toContain('c=IN IP6 2001:db8::1');
  });
  test('a browser is made to ask for both ears', () => { const two = forTwoEars(CHROME); expect(two).toContain('a=fmtp:111 minptime=10;useinbandfec=1;stereo=1\r\n'); expect(two.split('\r\n').length).toBe(CHROME.split('\r\n').length); expect(forTwoEars(two)).toBe(two); expect(forTwoEars(CHROME.replace(/a=fmtp.*\r\n/, ''))).toContain('a=rtpmap:111 opus/48000/2\r\na=fmtp:111 stereo=1\r\n'); });
});

describe('sound', () => {
  test('where a voice comes from survives the codec', () => {
    const line = TALK.lines[1]!; const clip = voice(line.who, line.text); const n = Math.min(100, Math.floor(clip.length / 960));
    const between = (L: Float32Array, R: Float32Array) => { let [best, at] = [-1, 0]; for (let d = -48; d <= 48; d++) { let s = 0; for (let i = 2000; i < L.length - 2000; i++) s += L[i]! * R[i + d]!; if (s > best) [best, at] = [s, d]; } const loud = (x: Float32Array) => x.reduce((a, b) => a + b * b, 0); return { ms: at / 48, db: 10 * Math.log10(loud(L) / loud(R)) }; };
    for (const degrees of [-90, -30, 30, 90]) {
      const a = degrees * Math.PI / 180; const m = new Mixer(earsOf(HEAD, 1.7), 'binaural'); const [there, here] = [new Opus(2, BITS[2]), new Opus(2, BITS[2])]; const [sent, got] = [0, 1].map(() => [new Float32Array(n * 960), new Float32Array(n * 960)] as const) as [readonly [Float32Array, Float32Array], readonly [Float32Array, Float32Array]];
      for (let f = 0; f < n; f++) {
        const pcm = new Int16Array(1920); for (let b = 0; b < 2; b++) { const out = m.next((f * 2 + b) * BLOCK / RATE, { listener: { at: [0, 0, 0], heading: 0 }, sources: [{ id: 'x', at: [-Math.sin(a) * 2, 1.6, Math.cos(a) * 2], clip, began: 0 }] }); for (let i = 0; i < BLOCK; i++) for (const c of [0, 1] as const) { sent[c][f * 960 + b * BLOCK + i] = out[c]![i]!; pcm[(b * BLOCK + i) * 2 + c] = Math.max(-1, Math.min(1, out[c]![i]!)) * 32_767; } }
        const s = here.decode(there.encode(new Uint8Array(pcm.buffer))); for (let i = 0; i < 960; i++) for (const c of [0, 1] as const) got[c][f * 960 + i] = s[i * 2 + c]! / 32_768;
      }
      const [before, after] = [between(...sent), between(...got)]; expect(Math.sign(before.db)).toBe(-Math.sign(degrees)); expect(Math.abs(before.ms - after.ms)).toBeLessThan(0.05); expect(Math.abs(before.db - after.db)).toBeLessThan(0.7);
    }
  }, 60_000);
  test('many encoders at once each make exactly what one alone would', () => {
    const tone = (k: number, f: number, channels: number) => { const x = new Int16Array(960 * channels); for (let i = 0; i < x.length; i++) x[i] = 9000 * Math.sin((f * 960 + Math.floor(i / channels)) * (0.01 + k * 0.004)); return new Uint8Array(x.buffer); }; const ears = (k: number) => (k % 3 ? 2 : 1); const make = (k: number) => new Opus(ears(k), BITS[ears(k)]);
    const alone = Array.from({ length: 24 }, (_, k) => { const o = make(k); return Array.from({ length: 12 }, (_, f) => Buffer.from(o.encode(tone(k, f, ears(k)))).toString('base64')); }); const all = Array.from({ length: 24 }, (_, k) => make(k)); for (let f = 0; f < 12; f++) for (const [k, o] of all.entries()) expect(Buffer.from(o.encode(tone(k, f, ears(k)))).toString('base64')).toBe(alone[k]![f]!); expect(() => all[1]!.encode(new Uint8Array(100))).toThrow(/3840/);
  }, 60_000);
  test('a head turns as its rotation says', () => {
    const turned = (heading: number, pitch: number) => { const [y, x] = [-heading * Math.PI / 360, -pitch * Math.PI / 360]; return facing([Math.cos(y) * Math.sin(x), Math.sin(y) * Math.cos(x), -Math.sin(y) * Math.sin(x), Math.cos(y) * Math.cos(x)])!; };
    for (const h of [-170, -90, -20, 0, 45, 90, 179]) for (const p of [-60, 0, 30]) { const f = turned(h, p); expect(f.heading).toBeCloseTo(h, 5); expect(f.pitch).toBeCloseTo(p, 5); }
    expect(facing([0, 0, 0, 1])).toEqual({ heading: 0, pitch: 0 }); expect(facing([0, 0, 0, 0])).toBeUndefined(); expect(facing([])).toBeUndefined(); expect(facing([3, 0, 0, 1])).toBeUndefined();
  });
});

// --- real connections, on this computer
function open({ rtc = {}, host: options = {}, places, ...more }: { rtc?: Partial<RtcOptions> | null; host?: HostOptions; places?: number } & Omit<ServeOptions, 'rtc'> = {}) {
  const room = radioRoom(); if (places) room.world.maxVisitors = places; const host = new Host([room], options); const s = serve(host, { ...more, ...(rtc ? { rtc: { address: '127.0.0.1', ...rtc } } : {}) }); const api = new HttpConnection(`${s.url}/v1`); over.push(async () => { api.close(); await s.stop(); });
  const come = async (name = 'Ann') => {
    const r = await api.call({ operation: 'createVisit', world: 'radio-room', body: { agent: { mind: 'script', detail: 'full' }, character: { name }, body: HEAD, modules: Object.fromEntries(Object.entries(room.world.modules).map(([id, m]) => [id, { version: m.version }])) } }); if (r.status !== 201) throw new Error(JSON.stringify(r.body));
    const me = { world: 'radio-room', visit: r.body.visit.id as string, credential: r.body.accessToken as string }; const start = async (body: object): Promise<Reply> => api.call({ operation: 'createLiveSession', ...me, credential: (await api.call({ operation: 'createLiveTicket', ...me, body: {} })).body.ticket, body });
    const live = async (request: object = {}, how: Parameters<typeof caller>[0] = {}) => {
      const c = await caller(how); over.push(() => c.close()); const r = await start({ ...PERSON, sdpOffer: c.offer, audioLayouts: ['binaural'], controls: ['target', 'pose'], placements: { perSecond: 10 }, ...request }); if (r.status !== 201) throw new Error(JSON.stringify(r.body)); expect(faults('live#LiveSession', r.body)).toEqual([]);
      await c.answer(r.body.sdpAnswer); if (!(await until(() => c.said.length))) throw new Error('it never opened'); return { c, s: r.body as LiveSession };
    };
    return { me, start, live, act: (body: object) => api.call({ operation: 'createAction', ...me, body }), scene: async () => (await api.call({ operation: 'getScene', ...me })).body, leave: () => api.call({ operation: 'endVisit', ...me }) };
  };
  return { room, host, s, api, come };
}
const of = <T extends FromWorld['type']>(c: Caller, type: T) => c.said.filter((m) => m.type === type) as Extract<FromWorld, { type: T }>[];

describe('over WebRTC', () => {
  test('it is off until a host turns it on', async () => { const w = open({ rtc: null }); const r = await (await w.come()).start({ ...PERSON, sdpOffer: CHROME }); expect([r.status, r.body.errors[0].pointer]).toEqual([400, '/transport']); expect(() => serve(new Host([readingRoom()]), { rtc: { address: '127.0.0.1' } })).toThrow(/live/); expect(() => open({ rtc: { address: 'localhost' } })).toThrow(/IP address/); });
  test('the same messages come, with sound on its own track and no secrets', async () => {
    const w = open(); const v = await w.come(); const { c, s } = await v.live(); expect(s).toMatchObject({ transport: 'webrtc', audioTracks: [{ trackId: 'ears', layout: 'binaural' }], controls: ['target', 'pose'], placements: { perSecond: 10 } }); expect(s).not.toHaveProperty('connectToken'); expect(s).not.toHaveProperty('webSocketUrl'); expect(c.said[0]!.type).toBe('connected');
    c.send(JSON.stringify({ type: 'action', idempotencyKey: 'a', action: { verb: 'say', arguments: { text: 'Hello.' } } })); expect(await until(() => of(c, 'action').length && of(c, 'event').length)).toBe(true); expect(await until(() => c.sound.length > 60)).toBe(true); for (const m of c.said) expect(faults('live#FromWorld', m)).toEqual([]);
    const gaps = c.sound.slice(1).map((p, i) => p.at - c.sound[i]!.at); expect(new Set(gaps)).toEqual(new Set([20])); expect(Math.max(...c.sound.map((p) => p.bytes.length))).toBeLessThan(1200);
  }, 60_000);
  test('turning the head turns the sound', async () => {
    const w = open(); const v = await w.come(); const { c } = await v.live(); let sequence = 0; const at = (await v.scene()).self.placement.position as number[]; const radio = (await v.scene()).things.find((t: { id: string }) => t.id === 'radio').placement.position as number[]; const to = Math.atan2(-(radio[0]! - at[0]!), radio[2]! - at[2]!) * 180 / Math.PI;
    const hear = async (heading: number) => {
      const y = -heading * Math.PI / 360; c.send(JSON.stringify({ type: 'pose', sequence: sequence++, head: { position: [0, 1.6, 0], rotation: [0, Math.sin(y), 0, Math.cos(y)] } })); await Bun.sleep(400); c.sound.length = 0; await until(() => c.sound.length >= 75); const d = new Opus(2, BITS[2]); const loud = [0, 0];
      for (const p of c.sound) { const x = d.decode(p.bytes); for (let i = 0; i < x.length; i++) loud[i % 2]! += x[i]! ** 2; } return 10 * Math.log10(loud[0]! / loud[1]!);
    };
    // facing with the radio on the right, and then on the left
    const [right, left] = [await hear(to - 90), await hear(to + 90)]; expect(left - right).toBeGreaterThan(2); expect((await v.scene()).self.placement.headingDegrees).toBeCloseTo(((to + 90 + 540) % 360) - 180, 0); expect((await v.scene()).self.placement.position).toEqual(at);
  }, 60_000);
  test('a session is picked up after a break, with what happened meanwhile', async () => {
    const w = open(); const v = await w.come(); const bo = await w.come('Bo'); const { c, s } = await v.live(); await bo.act({ verb: 'say', arguments: { text: 'One.' } }); await until(() => of(c, 'event').some((m) => m.event.text?.includes('One.'))); const last = of(c, 'event').at(-1)!.event.id; await c.close(); await bo.act({ verb: 'say', arguments: { text: 'Two.' } });
    const again = await v.live({ resumeToken: s.resumeToken, lastEventId: last }); expect(again.s.id).toBe(s.id); expect(await until(() => of(again.c, 'event').some((m) => m.event.text?.includes('Two.')))).toBe(true); expect(of(again.c, 'event').some((m) => m.event.id === last)).toBe(false);
  }, 60_000);
  test('a phone is told why it is over', async () => { const w = open(); const v = await w.come(); const { c } = await v.live(); await v.leave(); expect(await until(() => of(c, 'ended').length)).toBe(true); expect(of(c, 'ended')[0]!.reason).toBe('visit_ended'); expect(await until(() => c.closed)).toBe(true); }, 60_000);
  test('and is told again, if that is lost on the way', async () => {
    const w = open(); const v = await w.come(); const { c, s } = await v.live(); const port = Number(/udp \d+ \S+ (\d+) typ/.exec(s.sdpAnswer!)![1]); let lost = 0;
    // nothing from the host gets here for half a second
    const has = Object.hasOwn(Socket.prototype, 'emit'); const { emit } = Socket.prototype; Socket.prototype.emit = function (this: Socket, e: string, ...a: any[]) { if (e === 'message' && a[1]?.port === port) { lost++; return true; } return (emit as any).call(this, e, ...a); } as typeof emit;
    try { await v.leave(); await Bun.sleep(500); expect(of(c, 'ended')).toEqual([]); } finally { if (has) Socket.prototype.emit = emit; else delete (Socket.prototype as any).emit; }
    expect(lost).toBeGreaterThan(0); expect(await until(() => of(c, 'ended').length)).toBe(true); expect(of(c, 'ended')[0]!.reason).toBe('visit_ended');
  }, 60_000);
  test('whoever never connects, or falls silent, is not kept', async () => {
    const w = open({ rtc: { connectSeconds: 1, silentSeconds: 1 }, host: { live: { resumeSeconds: 1 } } }); const v = await w.come(); const free = () => w.host.live!.listening(v.me.visit); const late = await caller(); over.push(() => late.close()); const r = await v.start({ ...PERSON, sdpOffer: late.offer }); await Bun.sleep(1400); await late.answer(r.body.sdpAnswer).catch(() => {}); await Bun.sleep(500); expect(late.said).toEqual([]);
    const { c } = await v.live(); expect(free()).toBeDefined(); (c.pc.iceTransports[0]!.connection as unknown as { close(): Promise<void> }).close().catch(() => {}); expect(await until(() => !free())).toBe(true);
  }, 60_000);
  test('an offer nobody uses holds nothing: a newer one replaces it, and time runs out', async () => {
    const host = new Host([radioRoom()]); host.live!.webrtc = true; const peers = new Peers(host.live!, { address: '127.0.0.1', connectSeconds: 0.3 }); over.push(() => peers.stop()); const v = host.call({ operation: 'createVisit', world: 'radio-room', body: { character: { name: 'Ann' }, modules: { body: { version: '0.1' }, live: { version: '0.2' } } } }).body; const me = { world: 'radio-room', visit: v.visit.id as string }; const { offer } = await caller();
    const ask = async () => { const { ticket } = host.call({ operation: 'createLiveTicket', ...me, credential: v.accessToken, body: {} }).body; const body = { ...PERSON, sdpOffer: offer }; const r = host.call({ operation: 'createLiveSession', ...me, credential: ticket, body }); expect(r.status).toBe(201); await peers.answer(me.visit, body, r.body); };
    await ask(); expect(peers.size).toBe(1); await ask(); expect(peers.size).toBe(1); await Bun.sleep(350); peers.tick(); expect(peers.size).toBe(0);
  }, 60_000);
  test('one ear gets one channel, no ears none, and a picture can still be asked for', async () => {
    const w = open(); const v = await w.come(); const mono = await v.live({ audioLayouts: ['mono'] }); expect(mono.s.audioTracks).toEqual([{ trackId: 'ears', layout: 'mono' }]); expect(await until(() => mono.c.sound.length > 5)).toBe(true); const none = await v.live({ audioLayouts: undefined, video: { framesPerSecond: 1, size: { width: 160, height: 90 } } }, { sound: false }); expect(none.s).not.toHaveProperty('audioTracks'); expect(none.s).not.toHaveProperty('video'); none.c.send(JSON.stringify({ type: 'still', size: { width: 160, height: 90 } })); expect(await until(() => of(none.c, 'still').length)).toBe(true);
  }, 60_000);
  test('a full room is all heard in time, and nothing is left behind', async () => {
    const w = open({ places: 8 }); const all: Awaited<ReturnType<Awaited<ReturnType<typeof w.come>>['live']>>[] = []; const visits: Awaited<ReturnType<typeof w.come>>[] = [];
    for (let i = 0; i < 8; i++) visits.push(await w.come(`P${i}`)); all.push(...await Promise.all(visits.map((v) => v.live())));  for (const { c } of all) c.sound.length = 0; await Bun.sleep(2000); for (const { c } of all) expect(c.sound.length).toBeGreaterThan(50); for (const v of visits) await v.leave(); expect(await until(() => all.every(({ c }) => c.closed))).toBe(true);
  }, 120_000);
});

describe('the page', () => {
  const Peer = class extends RTCPeerConnection { constructor() { super({ iceServers: [], iceUseDefaultStunServer: false, iceInterfaceAddresses: { udp4: '127.0.0.1' }, codecs: { audio: [new RTCRtpCodecParameters({ mimeType: 'audio/opus', clockRate: 48_000, channels: 2, parameters: 'minptime=10' })], video: [] } }); } } as unknown as typeof globalThis.RTCPeerConnection;
  test('comes in, walks, gets back after a break without doing anything twice, and leaves', async () => {
    const w = open(); const said: FromWorld[] = []; const states: string[] = []; let tracks = 0; const p = await Person.come(w.s.url, 'radio-room', 'Bea', { message: (m) => said.push(m), sound: () => { tracks++; }, state: (s) => states.push(s) }, Peer); await p.listen(); expect(states).toEqual(['live']); const id = p.session!.id;
    const walk = p.act({ verb: 'go', target: 'radio' }); p.cut(); const a = await walk; expect(['pending', 'running']).toContain(a.status); expect(states).toEqual(['live', 'away', 'live']); expect(p.session!.id).toBe(id); expect(tracks).toBe(2); expect(await until(() => said.some((m) => m.type === 'placements'))).toBe(true);
    expect(await p.act({ verb: 'fly' }).then(() => 'did', (e: Error) => e.message)).toBeString(); expect((await p.look()).beings!.some((b) => b.name === 'Marta')).toBe(true); expect(await p.leave()).toContain('radio');
  }, 60_000);
  test('is served with a policy that lets nothing else in, and says what the world says only as text', async () => {
    const page = await servePage('http://127.0.0.1:4200'); over.push(page.stop); const r = await fetch(page.url); const policy = r.headers.get('content-security-policy')!; expect(policy).toContain("default-src 'none'"); expect(policy).toContain('connect-src http://127.0.0.1:4200;'); expect(policy).not.toMatch(/script-src[^;]*unsafe/); expect(await r.text()).toContain('data-world="http://127.0.0.1:4200"');
    expect((await fetch(`${page.url}/page.js`)).headers.get('content-type')).toContain('javascript'); expect((await fetch(`${page.url}/../package.json`)).status).toBe(404); const source = await Bun.file(new URL('../examples/live-room/page/page.ts', import.meta.url)).text(); expect(source).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
  }, 60_000);
});
