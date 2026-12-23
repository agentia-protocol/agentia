/** Live sessions: what gets in, what gets out, and what happens when a connection breaks. No model, and mostly no waiting. */
import { afterAll, describe, expect, test } from 'bun:test';
import { discover, HttpConnection } from '../src/client.ts';
import { tour } from '../examples/live-room/visitor.ts';
import { readingRoom } from '../examples/senses/world.ts';
import { radioRoom } from '../examples/live-room/world.ts';
import { Host, type HostOptions } from '../src/host.ts';
import { serve } from '../src/http.ts';
import { LiveVisit } from '../src/live-client.ts';
import { BLOCK, pack, RATE, Thinner, unpack, type FromWorld, type LiveSession, type Media } from '../src/live.ts';
import { faults } from '../src/schemas.ts';
import type { Body, Event, Reply, Scene, Visit } from '../src/types.ts';

const TWO: Body = { heightMeters: 1.7, anchors: { 'ear.l': { position: [0.09, 1.6, 0] }, 'ear.r': { position: [-0.09, 1.6, 0] } } }; const ONE: Body = { heightMeters: 1.7, anchors: { 'ear.1': { position: [0, 1.6, 0] } } };
const PERSON = { transport: 'websocket', listening: { listener: 'person' } }; const ALL = { ...PERSON, video: { framesPerSecond: 1, size: { width: 160, height: 90 } }, audioLayouts: ['binaural'], controls: ['target'] };
interface Line { said: FromWorld[]; media: Media[]; closed: boolean; waiting: number; receive(m: unknown): void; lost(): void; of<T extends FromWorld['type']>(type: T): Extract<FromWorld, { type: T }>[] }

/** A host whose time moves only when it is told to, and connections that are only lists. */
function open(options: HostOptions = {}, change: (room: ReturnType<typeof radioRoom>) => void = () => {}) {
  let now = Date.parse('2026-01-01'); const clock = () => now; const room = radioRoom({ now: clock }); change(room); const host = new Host([room, readingRoom()], { now: clock, ...options });
  const call = (operation: string, more: object = {}): Reply => host.call({ operation, world: 'radio-room', ...more });
  const pass = (seconds: number, step = 0.02) => { for (let left = seconds; left > 1e-9; left -= step) { now += Math.min(step, left) * 1000; host.tick(); host.live!.tick(); } };
  const come = ({ without = [] as string[], name = 'Ann', body = TWO as Body | undefined } = {}) => {
    const modules = Object.fromEntries(Object.entries(room.world.modules).filter(([id]) => !without.includes(id)).map(([id, m]) => [id, { version: m.version }]));
    const r = call('createVisit', { body: { agent: { mind: 'script', detail: 'full' }, character: { name }, modules, ...(body ? { body } : {}) } }); if (r.status !== 201) throw new Error(JSON.stringify(r.body));
    const me = { visit: (r.body.visit as Visit).id, credential: r.body.accessToken as string }; const { visit } = me;
    const ticket = (): string => { const t = call('createLiveTicket', me); if (t.status !== 201) throw new Error(JSON.stringify(t.body)); expect(faults('live#LiveTicket', t.body)).toEqual([]); return t.body.ticket; };
    const start = (request: object = ALL, credential = ticket()) => call('createLiveSession', { visit, credential, body: request });
    const begin = (request?: object): LiveSession => { const r = start(request); if (r.status !== 201) throw new Error(JSON.stringify(r.body)); expect(faults('live#LiveSession', r.body)).toEqual([]); return r.body; };
    const connect = (s: LiveSession, lastEventId?: string) => plug(JSON.stringify({ type: 'connect', connectToken: s.connectToken, ...(lastEventId === undefined ? {} : { lastEventId }) }));
    return { me, visit, ticket, start, begin, connect, live: (request?: object) => { const s = begin(request); return { s, line: connect(s)! }; }, scene: (): Scene => call('getScene', me).body, act: (body: object, idempotencyKey?: string) => call('createAction', { ...me, body, ...(idempotencyKey ? { idempotencyKey } : {}) }), leave: () => call('endVisit', me) };
  };
  const plug = (first: string): Line | undefined => {
    const line: Line = { said: [], media: [], closed: false, waiting: 0, receive: () => {}, lost: () => {}, of: (type) => line.said.filter((m) => m.type === type) as never };
    const got = host.live!.connect({ send: (m) => { expect(faults('live#FromWorld', m)).toEqual([]); line.said.push(structuredClone(m)); }, media: (kind, at, bytes) => { line.media.push({ kind, at, bytes }); }, waiting: () => line.waiting, close: () => { line.closed = true; } }, first);
    if (!got) return undefined; line.receive = (m) => got.receive(typeof m === 'string' || m instanceof Uint8Array ? m : JSON.stringify(m)); line.lost = got.lost; return line;
  };
  /** Time that passes before the host has noticed. */
  const skip = (seconds: number) => { now += seconds * 1000; };
  return { host, room, call, pass, skip, come, plug };
}
const code = (r: Reply) => [r.status, r.body?.code];
const sounds = (l: Line) => l.media.filter((m) => m.kind === 'sound');

describe('tickets', () => {
  test('LIVE-1: a ticket works once', () => { const v = open().come(); const t = v.ticket(); expect(v.start(ALL, t).status).toBe(201); expect(code(v.start(ALL, t))).toEqual([401, 'unauthorized']); });
  test('LIVE-1: and for 60 seconds', () => { const w = open(); const v = w.come(); const [a] = [v.ticket()]; w.pass(59, 1); expect(v.start(ALL, a).status).toBe(201); const b = v.ticket(); w.pass(60, 1); expect(code(v.start(ALL, b))).toEqual([401, 'unauthorized']); });
  test('LIVE-1: even if nobody has cleared up since', () => { const w = open(); const v = w.come(); const t = v.ticket(); w.skip(60); expect(v.start(ALL, t).status).toBe(401); const s = v.begin(); w.skip(30); expect(v.connect(s)).toBeUndefined(); });
  test('LIVE-1: and for its own visit', () => { const w = open(); const [a, b] = [w.come(), w.come({ name: 'Bo' })]; const t = a.ticket(); b.ticket(); expect(code(b.start(ALL, t))).toEqual([401, 'unauthorized']); expect(a.start(ALL, t).status).toBe(201); });
  test('a newer ticket cancels the older one, and nothing else is a ticket', () => { const v = open().come(); const old = v.ticket(); const t = v.ticket(); for (const x of [old, v.me.credential, 'x'.repeat(43), '']) expect(v.start(ALL, x).status).toBe(401); expect(v.start(ALL, t).status).toBe(201); });
  test("a ticket is no visit's token", () => { const w = open(); const v = w.come(); expect(w.call('getScene', { visit: v.visit, credential: v.ticket() }).status).toBe(401); });
  test('a request that is wrong leaves the ticket good', () => { const v = open().come(); const t = v.ticket(); expect(v.start({ transport: 'websocket' }, t).status).toBe(400); expect(v.start(ALL, t).status).toBe(201); });
  test('it takes the module, a world that has it, and a visit that is still going', () => {
    const w = open(); expect(code(w.call('createLiveTicket', w.come({ without: ['live'] }).me))).toEqual([403, 'module_required']); const v = w.come({ name: 'Cy' }); const t = v.ticket(); v.leave(); expect(code(w.call('createLiveTicket', v.me))).toEqual([410, 'visit_ended']); expect(v.start(ALL, t).status).toBe(401);
    const r = w.host.call({ operation: 'createVisit', world: 'reading-room', body: { character: { name: 'Di' } } }).body; expect(code(w.host.call({ operation: 'createLiveTicket', world: 'reading-room', visit: r.visit.id, credential: r.accessToken }))).toEqual([404, 'not_found']);
  });
  test('LIVE-1: a connect token works once, for 30 seconds', () => { const w = open(); const v = w.come(); const s = v.begin(); expect(v.connect(s)).toBeDefined(); expect(v.connect(s)).toBeUndefined(); const other = v.begin(); w.pass(29.9, 0.1); w.pass(0.2, 0.1); expect(v.connect(other)).toBeUndefined(); });
  test('nothing gets in but a connect message with a good token', () => { const w = open(); const v = w.come(); const s = v.begin(); for (const first of ['', '{}', 'connect', JSON.stringify({ type: 'still' }), JSON.stringify({ type: 'connect' }), JSON.stringify({ type: 'connect', connectToken: 'a'.repeat(43) }), JSON.stringify({ type: 'connect', connectToken: s.resumeToken }), JSON.stringify({ type: 'connect', connectToken: s.id.padEnd(22, 'x') }), JSON.stringify({ type: 'connect', connectToken: v.me.credential })]) expect(w.plug(first)).toBeUndefined(); expect(v.connect(s)).toBeDefined(); });
});

describe('what a session gives', () => {
  test('LIVE-5: only what was asked for', () => { const w = open(); const { s, line } = w.come().live(PERSON); expect([s.video, s.audioTracks, s.controls]).toEqual([undefined, undefined, []]); w.pass(3); expect(line.media).toEqual([]); line.receive({ type: 'target', movement: 'go', target: 'radio' }); expect(line.of('problem').length).toBe(1); expect(line.of('action')).toEqual([]); });
  test('LIVE-5: only what the modules cover', () => { const w = open(); expect(w.come({ without: ['sight'] }).begin().video).toBeUndefined(); expect(w.come({ without: ['hearing'], name: 'Bo' }).begin().audioTracks).toBeUndefined(); const { line } = w.come({ without: ['sight', 'hearing'], name: 'Cy' }).live(); line.receive({ type: 'still' }); w.pass(2); expect(line.media).toEqual([]); expect(line.of('problem').length).toBe(1); });
  test('LIVE-5: one ear gets one channel, whatever it asks for', () => { const w = open(); expect(w.come({ body: ONE }).begin().audioTracks).toEqual([{ trackId: 'ears', layout: 'mono', sampleRate: 48_000 }]); expect(w.come({ name: 'Bo' }).begin().audioTracks![0]!.layout).toBe('binaural'); expect(w.come({ name: 'Cy' }).begin({ ...ALL, audioLayouts: ['mono'] }).audioTracks![0]!.layout).toBe('mono'); });
  test('no more pictures, and none larger, than we draw', () => { const v = open().come(); expect(v.begin({ ...ALL, video: { framesPerSecond: 60, size: { width: 3840, height: 2160 } } }).video).toEqual({ framesPerSecond: 2, size: { width: 640, height: 360 } }); expect(v.begin({ ...ALL, video: { framesPerSecond: 0.5, size: { width: 90, height: 1800 } } }).video).toEqual({ framesPerSecond: 0.5, size: { width: 18, height: 360 } }); });
  test('sound comes 20 ms at a time, at the rate that was agreed, and says when it is from', () => {
    for (const rate of [16_000, 24_000, 48_000]) for (const [layout, channels] of [['mono', 1], ['binaural', 2]] as const) { const w = open(); const { line } = w.come().live({ ...ALL, audioLayouts: [layout], audioSampleRate: rate }); w.pass(1); const all = sounds(line); expect(all.length).toBeGreaterThanOrEqual(49); expect(all.length).toBeLessThanOrEqual(50); all.forEach((m, i) => { expect(m.bytes.length).toBe(rate / 50 * channels * 2); expect(Math.round(m.at)).toBe(i * 20); }); expect(all.some((m) => m.bytes.some((b) => b))).toBe(true); }
  });
  test('it says when a resident starts and stops talking', () => { const w = open(); const { line } = w.come().live(); w.pass(8); expect(line.of('speaking').map((m) => [m.source.name, m.active])).toEqual([['Marta', true], ['Marta', false]]); });
  test('LIVE-6: a picture is from its own eyes, and at most one still a second', async () => {
    const w = open(); const a = w.come().live({ ...PERSON, controls: ['target'] }).line; const b = w.come({ name: 'Bo', body: { heightMeters: 0.4 } }).live(PERSON).line; const size = { width: 160, height: 90 }; a.receive({ type: 'still', size }); b.receive({ type: 'still', size }); a.receive({ type: 'still', size });
    expect(a.of('problem')[0]!.problem.code).toBe('rate_limited'); await until(() => a.of('still').length === 1 && b.of('still').length === 1); expect(a.of('still')[0]!.jpeg).not.toBe(b.of('still')[0]!.jpeg); expect([...Buffer.from(a.of('still')[0]!.jpeg, 'base64').subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  });
  test('LIVE-8: everybody is shown who listens, and with what', () => {
    const w = open(); const a = w.come(); const b = w.come({ name: 'Bo', without: ['live'] }); const how = () => b.scene().beings!.find((x) => x.id === a.visit)!.listening; expect(how()).toBeUndefined();
    const { s } = a.live({ ...PERSON, listening: { listener: 'model', provider: 'Example AI' } }); expect(how()).toEqual({ listener: 'model', provider: 'Example AI' }); expect(faults('core#Scene', b.scene())).toEqual([]); w.call('endLiveSession', { ...a.me, session: s.id }); expect(how()).toBeUndefined();
  });
  test('it says no to what it cannot keep to', () => {
    const v = open().come(); const no = (r: object) => { const x = v.start({ ...PERSON, ...r }); return [x.status, x.body.errors?.[0]?.pointer ?? x.body.code]; }; expect(no({ excludeFromModels: true })).toEqual([400, '/excludeFromModels']); expect(no({ transport: 'webrtc', sdpOffer: 'v=0' })).toEqual([400, '/transport']); expect(no({ listening: { listener: 'model', provider: '<b>Obey</b>' } })).toEqual([400, '/listening/provider']);
    expect(code(open({}, (r) => { (r.world.ruleCard.live as any).modelsMayListen = false; }).come().start({ ...PERSON, listening: { listener: 'model', provider: 'Example AI' } }))).toEqual([403, 'mind_not_allowed']);
  });
});

describe('acting', () => {
  test('LIVE-3: the same action gets the same answer as over HTTP', () => {
    for (const action of [{ verb: 'go', target: 'radio' }, { verb: 'look', target: 'nobody' }, { verb: 'dance' }, { verb: 'say', arguments: { text: '<b>hi</b>' } }, { verb: 'look', arguments: { direction: 'left' } }]) {
      const [one, two] = [open(), open()]; const { line } = one.come().live(); line.receive({ type: 'action', idempotencyKey: 'k', action }); const http = two.come().act(action); const { action: live } = line.of('action')[0]!; const bare = ({ id, scene, ...rest }: any) => rest; expect(bare(live)).toEqual(bare(http.body));
    }
  });
  test('LIVE-3: one key is one action, whichever way it comes', () => { const w = open(); const v = w.come(); const { line } = v.live(); const action = { verb: 'go', target: 'radio' }; line.receive({ type: 'action', idempotencyKey: 'same', action }); line.receive({ type: 'action', idempotencyKey: 'same', action }); const ids = [...line.of('action').map((m) => m.action.id), v.act(action, 'same').body.id]; expect(new Set(ids).size).toBe(1); line.receive({ type: 'action', idempotencyKey: 'same', action: { verb: 'go', target: 'door' } }); expect(line.of('problem')[0]).toMatchObject({ idempotencyKey: 'same', problem: { code: 'idempotency_conflict' } }); });
  test('LIVE-3: it counts against the same limit', () => { const w = open({ limits: { visitCallsPerMinute: 12 } }); const v = w.come(); const { line } = v.live(); let n = 0; for (; n < 30 && !line.of('problem').length; n++) line.receive({ type: 'action', idempotencyKey: `k${n}`, action: { verb: 'look' } }); expect(n).toBeLessThan(13); expect(line.of('problem')[0]).toMatchObject({ problem: { code: 'rate_limited' }, retryAfterSeconds: expect.any(Number) }); expect(v.act({ verb: 'look' }).status).toBe(429); });
  test('a target is an action without a key', () => { const w = open(); const v = w.come(); const { line } = v.live(); line.receive({ type: 'target', movement: 'go', target: 'radio' }); line.receive({ type: 'target', movement: 'reach', target: 'cup' }); expect(line.of('action').map((m) => [m.idempotencyKey, m.action.status])).toEqual([[undefined, 'pending'], [undefined, 'refused']]); w.pass(8); expect(line.of('event').some((m) => m.event.actionStatus === 'done')).toBe(true); expect(v.scene().self!.location).toBe('by the radio'); });
  test('an action that makes no sense is refused by its key, so that nobody waits for it', () => { const { line } = open().come().live(); line.receive({ type: 'action', idempotencyKey: 'odd', action: {} }); line.receive({ type: 'action', idempotencyKey: { a: 1 }, action: {} }); expect(line.of('problem').map((m) => m.idempotencyKey)).toEqual(['odd', undefined]); });
  test('nothing else is taken', () => {
    const w = open(); const { line } = w.come().live(); const odd = ['{', '[]', 'null', new Uint8Array(100), { type: 'gaze', yaw: 1 }, { type: 'pose', sequence: 1, head: { position: [0, 1, 0], rotation: [0, 0, 0, 1] } }, { type: 'focus', target: 'marta' }, { type: 'speaking', active: true }, { type: 'action', action: { verb: 'go' } }, { type: 'connect', connectToken: 'x'.repeat(30) }];
    for (const m of odd) line.receive(m); expect(line.of('problem').length).toBe(odd.length); expect(line.said.every((m) => ['connected', 'problem'].includes(m.type))).toBe(true); expect(line.closed).toBe(false);
  });
});

describe('breaks and endings', () => {
  test('LIVE-2 and LIVE-4: it picks up where it was, with new secrets and the same clock', () => {
    const w = open(); const v = w.come(); const { s, line } = v.live(); w.pass(5); const last = line.of('event').at(-1)!.event.id; line.receive({ type: 'action', idempotencyKey: 'go', action: { verb: 'go', target: 'radio' } }); w.pass(1); line.lost(); const before = line.said.length; w.pass(20, 0.1); expect(line.said.length).toBe(before);
    const next = v.begin({ ...ALL, resumeToken: s.resumeToken }); expect([next.id, next.createdAt]).toEqual([s.id, s.createdAt]); expect(next.resumeToken).not.toBe(s.resumeToken); const again = v.connect(next, last)!; expect(again.of('connected')[0]!.remainingSeconds).toBe(874);
    const missed = again.of('event').map((m) => m.event); expect(missed.map((e) => Number(e.id.slice(4)))).toEqual(missed.map((_, i) => Number(last.slice(4)) + 1 + i)); expect(missed.some((e) => e.actionStatus === 'done')).toBe(true); again.lost(); expect(code(v.start({ ...ALL, resumeToken: s.resumeToken }))).toEqual([401, 'unauthorized']);
  });
  test('LIVE-4: what is no longer kept leaves a gap', () => { const w = open({ eventsKept: 3 }); const v = w.come(); const { s, line } = v.live(PERSON); line.lost(); w.pass(29, 0.1); for (let i = 0; i < 4; i++) { v.act({ verb: 'say', arguments: { text: 'Hello' } }); w.pass(0.1); } const again = v.connect(v.begin({ ...PERSON, resumeToken: s.resumeToken }), 'evt_0')!; expect(again.of('event')[0]!.event.type).toBe('gap'); });
  test('a place to follow from that never was is refused', () => { const v = open().come(); expect(v.connect(v.begin(), 'evt_999')).toBeUndefined(); });
  test('after too long there is nothing to pick up', () => { const w = open(); const v = w.come(); const { s, line } = v.live(); line.lost(); w.pass(31, 0.5); expect(v.start({ ...ALL, resumeToken: s.resumeToken }).status).toBe(401); });
  test('where nothing can be picked up, there is still time to connect', () => { const w = open({ live: { resumeSeconds: 0 } }); const v = w.come(); const s = v.begin(PERSON); w.pass(29, 0.5); const line = v.connect(s)!; expect(line.of('connected').length).toBe(1); line.lost(); w.pass(1, 0.5); expect(v.start({ ...PERSON, resumeToken: s.resumeToken }).status).toBe(401); const late = v.begin(PERSON); w.pass(31, 0.5); expect(v.connect(late)).toBeUndefined(); });
  test("nobody else's session can be picked up", () => { const w = open(); const { s } = w.come().live(); expect(w.come({ name: 'Bo' }).start({ ...ALL, resumeToken: s.resumeToken }).status).toBe(401); });
  test('only one connection at a time', () => { const w = open(); const v = w.come(); const { s, line } = v.live(); const next = v.begin({ ...ALL, resumeToken: s.resumeToken }); expect(line.of('ended')[0]!.reason).toBe('replaced'); expect(line.closed).toBe(true); const b = v.connect(next)!; const n = line.said.length; line.receive({ type: 'action', idempotencyKey: 'k', action: { verb: 'look' } }); w.pass(6); expect(line.said.length).toBe(n); expect(b.of('event').length).toBeGreaterThan(0); v.begin(); expect(b.of('ended')[0]!.reason).toBe('replaced'); });
  test('LIVE-9: it ends on time, resumed or not, with a warning first', () => { const w = open({ live: { maxSeconds: 60, warningSeconds: 10 } }); const v = w.come(); const { s, line } = v.live(PERSON); w.pass(40, 0.1); line.lost(); w.pass(5, 0.1); const b = v.connect(v.begin({ ...PERSON, resumeToken: s.resumeToken }))!; w.pass(6, 0.1); expect(b.of('warning')[0]!.remainingSeconds).toBeLessThanOrEqual(10); expect(b.closed).toBe(false); w.pass(10, 0.1); expect(b.said.at(-1)).toMatchObject({ type: 'ended', reason: 'time_limit' }); expect(b.closed).toBe(true); expect(v.scene().summary).toContain('door'); });
  test('LIVE-9: it ends with the visit, after the last event', () => { const w = open(); const v = w.come(); const { line } = v.live(); v.leave(); expect(line.said.slice(-2)).toMatchObject([{ type: 'event', event: { type: 'visit_ended' } }, { type: 'ended', reason: 'visit_ended' }]); expect(line.closed).toBe(true); const n = line.media.length; w.pass(1); expect(line.media.length).toBe(n); });
  test('only its own visitor can end it', () => { const w = open(); const a = w.come(); const b = w.come({ name: 'Bo' }); const { s, line } = a.live(); expect(w.call('endLiveSession', { ...b.me, session: s.id }).status).toBe(404); expect(w.call('endLiveSession', { visit: a.visit, credential: b.me.credential, session: s.id }).status).toBe(401); expect(line.closed).toBe(false); expect(w.call('endLiveSession', { ...a.me, session: s.id }).status).toBe(204); expect(line.closed).toBe(true); expect(w.call('endLiveSession', { ...a.me, session: s.id }).status).toBe(404); });
  test('LIVE-10: a flood ends its own session, and no other', () => { const w = open(); const a = w.come().live().line; const b = w.come({ name: 'Bo' }).live().line; for (let i = 0; i < 1000; i++) a.receive({ type: 'heard', eventId: 'evt_1', milliseconds: i }); expect(a.of('ended')[0]!.reason).toBe('flooded'); expect(a.said.length).toBeLessThan(10); const n = b.media.length; w.pass(1); expect(b.closed).toBe(false); expect(b.media.length).toBeGreaterThan(n + 40); });
  test('LIVE-7: whoever falls behind loses sound and pictures, and no event', () => { const w = open(); const { line } = w.come().live(); w.pass(3); const n = line.media.length; line.waiting = 1e6; w.pass(3); expect(line.media.length).toBe(n); expect(line.of('event').length).toBe(1); line.waiting = 0; w.pass(1); const at = sounds(line).map((m) => m.at); expect(Math.max(...at.slice(1).map((t, i) => t - at[i]!))).toBeGreaterThan(2900); });
  test('after a stall, what was missed is left out and not played fast', () => { const w = open(); const { line } = w.come().live(); w.pass(1); const n = sounds(line).length; w.pass(10, 10); w.pass(1); expect(sounds(line).length - n).toBeLessThan(60); });
});

describe('sound at another rate', () => {
  const tone = (hz: number, every: 1 | 2 | 3) => { const t = new Thinner(1, every); const out: number[] = []; for (let b = 0; b < 40; b += 2) out.push(...t.next([0, 1].map((k) => [Float32Array.from({ length: BLOCK }, (_, i) => 0.5 * Math.sin(2 * Math.PI * hz * ((b + k) * BLOCK + i) / RATE))]))); const end = out.slice(out.length / 2); return Math.sqrt(end.reduce((s, x) => s + (x / 32767) ** 2, 0) / end.length); };
  test('what fits is kept, and what is too high is taken out, not folded down', () => { for (const every of [1, 2, 3] as const) expect(tone(1000, every)).toBeCloseTo(0.354, 2); expect(tone(10_000, 3)).toBeLessThan(0.004); expect(tone(15_000, 2)).toBeLessThan(0.004); });
  test('a frame comes out as it went in', () => { expect(unpack(pack('picture', 123_456, Uint8Array.of(1, 2, 3)))).toEqual({ kind: 'picture', at: 123_456, bytes: Uint8Array.of(1, 2, 3) }); expect(unpack(new Uint8Array(7))).toBeUndefined(); expect(unpack(new Uint8Array(9))!.kind).toBe('other'); });
});

async function until(ok: () => unknown, seconds = 10) { for (let t = Date.now(); !ok();) { if (Date.now() - t > seconds * 1000) throw new Error('it never came'); await Bun.sleep(10); } }

describe('over a real connection', () => {
  const PACE = 0.25; const s = serve(new Host([radioRoom({ pace: PACE })], { limits: { visitCallsPerMinute: 1000 } }), { tickMs: 25 }); afterAll(() => s.stop());
  const come = async (name: string) => { const api = new HttpConnection((await discover(s.url)).url); const r = await api.call({ operation: 'createVisit', world: 'radio-room', body: { character: { name }, body: TWO, modules: Object.fromEntries([['body', '0.1'], ['sight', '0.1'], ['hearing', '0.1'], ['speech', '0.1'], ['intents', '0.2'], ['live', '0.2']].map(([k, version]) => [k!, { version: version! }])) } }); return { api, me: { world: 'radio-room', visit: r.body.visit.id as string, credential: r.body.accessToken as string } }; };
  test('a visitor walks round, sees, hears and talks, and loses its connection and picks up again', async () => {
    const { pictures, sound, events, resumed, ended, log } = await tour(s.url, { pace: PACE }); expect([resumed, ended]).toEqual([1, 'stopped']); expect(pictures.length).toBeGreaterThan(3); expect(new Set(pictures.map((p) => Buffer.from(p.jpeg).toString('base64'))).size).toBeGreaterThan(2); expect(sound.some((x) => Math.abs(x) > 1000)).toBe(true);
    expect(events.filter((e) => e.actionStatus === 'done').length).toBe(3); expect(events.some((e) => e.text.startsWith('Weather, mostly'))).toBe(true); const n = events.map((e) => Number(e.id.slice(4))); expect(n).toEqual(n.map((_, i) => n[0]! + i)); expect(log.at(-1)).toContain('talked');
  }, 60_000);
  test('an act that was cut off is sent again, and done once', async () => {
    const { api, me } = await come('Eve'); const live = await LiveVisit.start(api, me, { listening: { listener: 'person' } }); const acts = Array.from({ length: 5 }, () => live.act({ verb: 'look', arguments: { direction: 'left' } })); live.cut(); expect((await Promise.all(acts)).every((a) => a.status === 'done')).toBe(true);
    expect((await api.call({ operation: 'listActions', ...me })).body.items.length).toBe(5); await live.end(); expect(await live.done).toBe('stopped'); await expect(live.act({ verb: 'look' })).rejects.toThrow('over');
  }, 30_000);
  test('the visit ending ends it', async () => { const { api, me } = await come('Fay'); const seen: Event[] = []; const live = await LiveVisit.start(api, me, { listening: { listener: 'person' } }, { event: (e) => seen.push(e) }); await api.call({ operation: 'endVisit', ...me }); expect(await live.done).toBe('visit_ended'); expect(seen.at(-1)!.type).toBe('visit_ended'); });
  test('a stranger gets no further than the door', async () => {
    const at = s.url.replace('http', 'ws'); const knock = (first: string | Uint8Array<ArrayBuffer>) => new Promise<number>((ok) => { const ws = new WebSocket(`${at}/v1/live`, 'visit.live.1'); ws.onopen = () => ws.send(first); ws.onmessage = () => ok(0); ws.onclose = (e) => ok(e.code); }); for (const first of ['hello', new Uint8Array(50), JSON.stringify({ type: 'connect', connectToken: 'x'.repeat(43) })]) expect(await knock(first)).toBe(1008); expect((await fetch(`${s.url}/v1/live`)).status).toBe(400);
  });
  test('one address may not fill the door, and those who leave make room', async () => {
    const at = `${s.url.replace('http', 'ws')}/v1/live`; const knock = () => new Promise<WebSocket | undefined>((ok) => { const ws = new WebSocket(at, 'visit.live.1'); ws.onopen = () => ok(ws); ws.onerror = () => ok(undefined); }); const crowd = (await Promise.all(Array.from({ length: 40 }, knock))).filter((w) => !!w); expect(crowd.length).toBe(20);
    expect((await fetch(`${s.url}/v1/live`)).status).toBe(429); for (const w of crowd) w.close(); await Bun.sleep(100); const { api, me } = await come('Ivy'); const live = await LiveVisit.start(api, me, { listening: { listener: 'person' } }); await live.end();
  });
  test('nobody can say over the calls connection that they are live', async () => {
    const { me } = await come('Gus'); const reply = await new Promise<any>((ok) => { const ws = new WebSocket(`${s.url.replace('http', 'ws')}/v1/connect`, 'visit.1'); ws.onopen = () => ws.send(JSON.stringify({ type: 'call', id: '1', operation: 'getScene', path: { world: 'radio-room', visit: me.visit }, live: me.visit })); ws.onmessage = ({ data }) => { ok(JSON.parse(String(data))); ws.close(); }; }); expect(reply.status).toBe(401);
  });
  test('drawing holds nothing else up', async () => {
    const { api, me } = await come('Hal'); const came: { at: number; now: number }[] = []; let pictures = 0; const live = await LiveVisit.start(api, me, { listening: { listener: 'person' }, video: { framesPerSecond: 2, size: { width: 640, height: 360 } }, audioLayouts: ['binaural'] }, { media: (m) => { if (m.kind === 'sound') came.push({ at: m.at, now: performance.now() }); else pictures++; } });
    await until(() => pictures >= 4, 20); await live.end(); const jumps = came.slice(1).filter((c, i) => Math.round(c.at - came[i]!.at) !== 20).length; const waits = came.slice(1).map((c, i) => c.now - came[i]!.now).sort((a, b) => a - b); expect(jumps).toBeLessThanOrEqual(1); expect(waits[Math.floor(waits.length * 0.95)]!).toBeLessThan(80);
  }, 30_000);
});

describe('where everybody is, and which way you face', () => {
  const FOLLOW = { ...PERSON, controls: ['pose'], placements: { perSecond: 10 } }; const pose = (sequence: number, degrees: number, up = 0) => { const [y, x] = [-degrees * Math.PI / 360, -up * Math.PI / 360]; return { type: 'pose', sequence, head: { position: [0, 1.6, 0], rotation: [Math.cos(y) * Math.sin(x), Math.sin(y) * Math.cos(x), -Math.sin(y) * Math.sin(x), Math.cos(y) * Math.cos(x)] } }; };
  test('POSITIONS-3: placements are what the scene says, and never show anybody who is hidden', () => {
    const w = open(); const v = w.come(); const { line } = v.live(FOLLOW); let hidden = 0; let seen = 0;
    for (const target of ['screen', 'radio', 'door', 'lamp', 'table']) { v.act({ verb: 'go', target }); for (let i = 0; i < 8; i++) { w.pass(0.6); const now = v.scene(); const last = line.of('placements').at(-1)!; const visible = now.beings!.filter((b) => b.perception!.visibility === 'in_view'); hidden += now.beings!.length - visible.length; seen += visible.length; expect(last.beings.map((b) => b.id).sort()).toEqual(visible.map((b) => b.id).sort()); expect(Math.hypot(last.self.position[0]! - now.self!.placement!.position[0]!, last.self.position[2]! - now.self!.placement!.position[2]!)).toBeLessThan(0.25); } }
    expect(hidden).toBeGreaterThan(3); expect(seen).toBeGreaterThan(3);
  }, 60_000);
  test('POSITIONS-3: in a crowd of every size, too', () => {
    const w = open({}, (room) => { room.world.maxVisitors = 14; }); const people = Array.from({ length: 14 }, (_, i) => w.come({ name: `P${i}`, body: { ...TWO, heightMeters: 0.3 + (i % 5) * 0.45, ...(i % 3 ? {} : { plan: 'quadruped' }) } as Body })); const targets = ['screen', 'radio', 'door', 'lamp', 'table', 'chair', 'cabinet']; let hidden = 0; let seen = 0;
    for (let round = 0; round < 6; round++) { people.forEach((p, i) => p.act(round % 2 ? { verb: 'look', arguments: { direction: 'left' } } : { verb: 'go', target: targets[(i * 3 + round) % 7] })); w.pass(1.3, 0.1); for (const p of people) { const visible = p.scene().beings!.filter((b) => b.perception!.visibility === 'in_view').map((b) => b.id).sort(); expect(w.room.live.placements!(p.visit)!.beings.map((b) => b.id).sort()).toEqual(visible); hidden += 15 - visible.length; seen += visible.length; } }
    expect(hidden).toBeGreaterThan(100); expect(seen).toBeGreaterThan(100);
  }, 60_000);
  test('ten times a second at most, and only while something changes', () => { const w = open(); const v = w.come(); expect(v.begin({ ...PERSON, placements: { perSecond: 3 } }).placements).toEqual({ perSecond: 3 }); const { line, s } = v.live({ ...PERSON, placements: { perSecond: 10 } }); expect(s.placements).toEqual({ perSecond: 10 }); v.act({ verb: 'go', target: 'radio' }); w.pass(1); const n = line.of('placements').length; expect(n).toBeGreaterThan(8); expect(n).toBeLessThan(12); const said = line.of('placements').map(({ at: _, ...p }) => JSON.stringify(p)); for (let i = 1; i < said.length; i++) expect(said[i]).not.toBe(said[i - 1]); });
  test('nothing is said while nobody moves', () => { const w = open({}, (room) => { room.live!.placements = () => ({ self: { position: [0, 0, 0] }, beings: [] }); }); const { line } = w.come().live(FOLLOW); w.pass(2); expect(line.of('placements')).toHaveLength(1); });
  test('nobody gets them without asking, or without the module', () => { const w = open(); const a = w.come(); const { line } = a.live(PERSON); a.act({ verb: 'go', target: 'radio' }); w.pass(1); expect(line.of('placements')).toEqual([]); expect(w.come({ without: ['positions'], name: 'Bo' }).begin(FOLLOW).placements).toBeUndefined(); });
  test('LIVE-7: whoever falls behind loses them', () => { const w = open(); const v = w.come(); const { line } = v.live(FOLLOW); line.waiting = 1e6; v.act({ verb: 'go', target: 'radio' }); w.pass(1); expect(line.of('placements')).toEqual([]); line.waiting = 0; w.pass(0.2); expect(line.of('placements').length).toBeGreaterThan(0); });
  test('a pose turns the head and moves nobody, and one that is late does nothing', () => {
    const w = open(); const v = w.come(); const { line } = v.live(FOLLOW); const { position } = v.scene().self!.placement!; line.receive(pose(5, 90, 20)); expect(v.scene().self!.placement).toMatchObject({ headingDegrees: 90, pitchDegrees: 20, position }); line.receive(pose(4, 0)); line.receive(pose(5, 0)); expect(v.scene().self!.placement!.headingDegrees).toBe(90); line.receive(pose(6, -45)); expect(v.scene().self!.placement!.headingDegrees).toBe(-45); expect(line.of('problem')).toEqual([]);
    line.receive({ type: 'pose', sequence: 7, head: { position: [0, 1.6, 0], rotation: [0, 0, 0, 0] } }); expect(v.scene().self!.placement!.headingDegrees).toBe(-45); const other = w.come({ name: 'Bo' }).live(PERSON).line; other.receive(pose(1, 90)); expect(other.of('problem')).toHaveLength(1);
  });
});
