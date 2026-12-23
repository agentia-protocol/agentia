/** The checks for live sessions, over WebSocket. LIVE-6 is for a person: nobody can tell from outside whose eyes a picture is from. */
import { connect as plain, type Socket } from 'node:net';
import { connect as secure } from 'node:tls';
import { faults } from '../src/schemas.ts';
import { unpack, type FromWorld, type LiveSession, type LiveSessionRequest, type Media } from '../src/live.ts';
import type { Event, Reply } from '../src/types.ts';
import type { Check } from './checks.ts';
import { longKey, say, Skip, type Arrival, type Me, type Tester } from './tester.ts';

type Request = Partial<LiveSessionRequest>;
type Of<T extends FromWorld['type']> = Extract<FromWorld, { type: T }>;
/** One live connection, and everything that came over it. */
interface Line { said: FromWorld[]; media: Media[]; closed: boolean; send(m: unknown): void; end(): void; of<T extends FromWorld['type']>(type: T): Of<T>[] }
interface Open { s: LiveSession; l: Line }

const EVERYTHING: Request = { audioLayouts: ['binaural'], video: { framesPerSecond: 2, size: { width: 640, height: 360 } } };
const ONE_EAR = { heightMeters: 1.2, anchors: { 'eye.c': { position: [0, 1.1, 0.1] }, 'ear.1': { position: [0, 1.1, 0] } } };
const LOOK = { verb: 'look' };
/** How long it stops reading for, to be somebody who can't keep up. A host has to be sending more than the connection holds. */
const STALL_SECONDS = 10;
/** Sessions shorter than this end before a check that takes its time is done. */
const LONG_ENOUGH = STALL_SECONDS + 5;
const until = async (ok: () => unknown, seconds = 4) => { for (const t = performance.now(); !ok() && performance.now() - t < seconds * 1000;) await Bun.sleep(10); return !!ok(); };
const words = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => 'abcdefghijklmnopqrstuvwxyz'[b % 26]).join('');

// --- connections
function line(t: Tester, send: (m: string) => void, end: () => void): Line & { take(data: string | Uint8Array): void } {
  const l: ReturnType<typeof line> = {
    said: [], media: [], closed: false, send: (m) => { if (!l.closed) send(JSON.stringify(m)); }, end, of: (type) => l.said.filter((m) => m.type === type) as never,
    take(data) {
      if (typeof data !== 'string') { const m = unpack(data); if (m && m.kind !== 'other') l.media.push(m); return; }
      let m: unknown; try { m = JSON.parse(data); } catch { t.mismatches.add('a live message is not JSON'); return; }
      for (const f of faults('live#FromWorld', m)) t.mismatches.add(`live message ${(m as FromWorld)?.type}: ${f.pointer} ${f.detail} (live#FromWorld)`);
      if (typeof (m as FromWorld)?.type === 'string') l.said.push(m as FromWorld);
    },
  };
  t.lines.add(end); return l;
}
const hello = (s: LiveSession, lastEventId?: string) => ({ type: 'connect', connectToken: s.connectToken, ...(lastEventId === undefined ? {} : { lastEventId }) });
/** The token goes to the host that made it, and nowhere else. */
function where(t: Tester, s: LiveSession): URL {
  const [at, api] = [new URL(s.webSocketUrl!), new URL(t.http.url)];
  t.expect(at.host === api.host && at.protocol === (api.protocol === 'http:' ? 'ws:' : 'wss:'), `it says to connect at ${at.protocol}//${at.host}, which is not this host`); return at;
}
function dial(t: Tester, s: LiveSession, lastEventId?: string): Line {
  const ws = new WebSocket(where(t, s), 'visit.live.1'); ws.binaryType = 'arraybuffer'; const l = line(t, (m) => ws.send(m), () => ws.close());
  ws.onopen = () => l.send(hello(s, lastEventId)); ws.onmessage = ({ data }) => l.take(typeof data === 'string' ? data : new Uint8Array(data as ArrayBuffer)); ws.onerror = () => {}; ws.onclose = () => { l.closed = true; };
  return l;
}
/** The same by hand, as a `WebSocket` can't stop reading. */
function slow(t: Tester, s: LiveSession, lastEventId?: string): Line & { hold(): void; go(): void } {
  const at = where(t, s); const tls = at.protocol === 'wss:'; const host = at.hostname.replace(/^\[|\]$/g, ''); const port = Number(at.port || (tls ? 443 : 80)); let up = false; let rest = Buffer.alloc(0); let whole: { text: boolean; parts: Buffer[] } | undefined;
  const socket: Socket = tls ? secure({ host, port, ...(/^[\d.]+$|:/.test(host) ? {} : { servername: host }) }) : plain({ host, port });
  const frame = (kind: number, b: Buffer) => { const mask = Buffer.from(crypto.getRandomValues(new Uint8Array(4))); const head = b.length < 126 ? Buffer.from([0x80 | kind, 0x80 | b.length]) : Buffer.from([0x80 | kind, 0xfe, b.length >> 8, b.length & 255]); socket.write(Buffer.concat([head, mask, b.map((x, i) => x ^ mask[i % 4]!)])); };
  const l = line(t, (m) => frame(1, Buffer.from(m)), () => socket.destroy());
  socket.on(tls ? 'secureConnect' : 'connect', () => socket.write(`GET ${at.pathname}${at.search} HTTP/1.1\r\nHost: ${at.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64')}\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: visit.live.1\r\n\r\n`));
  socket.on('error', () => {}); socket.on('close', () => { l.closed = true; });
  socket.on('data', (d: Buffer) => {
    rest = Buffer.concat([rest, d]);
    if (!up) { const end = rest.indexOf('\r\n\r\n'); if (end < 0) return; if (!/^HTTP\/1\.1 101 /.test(rest.toString('latin1', 0, end))) return void socket.destroy(); up = true; rest = rest.subarray(end + 4); l.send(hello(s, lastEventId)); }
    for (;;) {
      if (rest.length < 2) return; const kind = rest[0]! & 15; let size = rest[1]! & 127; let from = 2;
      if (size === 126) { if (rest.length < 4) return; size = rest.readUInt16BE(2); from = 4; } else if (size === 127) { if (rest.length < 10) return; size = Number(rest.readBigUInt64BE(2)); from = 10; }
      if (rest.length < from + size) return; const body = Buffer.from(rest.subarray(from, from + size)); const last = rest[0]! & 128; rest = rest.subarray(from + size);
      if (kind === 8) return void socket.destroy(); if (kind === 9) frame(10, body); if (kind > 2) continue;
      if (kind) whole = { text: kind === 1, parts: [] }; whole?.parts.push(body); if (!last || !whole) continue;
      const all = Buffer.concat(whole.parts); l.take(whole.text ? all.toString() : new Uint8Array(all)); whole = undefined;
    }
  });
  return Object.assign(l, { hold: () => { socket.pause(); }, go: () => { socket.resume(); } });
}

// --- sessions
/** Somebody who may go live. */
async function comes(t: Tester, more: object = {}): Promise<Arrival> {
  const a = await t.arrive(more as never); if (a.visit.role === 'audience') t.skip('only watching is possible');
  if (!a.visit.modules.live) t.skip("the host didn't agree to live for this visit"); return a;
}
/** Somebody else, unless there's no room. */
const another = (t: Tester, more: object = {}) => comes(t, { character: { name: 'Second checker' }, ...more }).catch((e) => { if (e instanceof Skip) return undefined; throw e; });
async function ticket(t: Tester, me: Me): Promise<{ ticket: string; expiresAt: string }> { const r = await t.call({ operation: 'createLiveTicket', ...me }); t.expect(r.status === 201 && r.body?.ticket, `asking for a ticket answered ${say(r)}`); return r.body; }
const starts = (t: Tester, me: Me, credential: string, more: Request = {}): Promise<Reply> => t.call({ operation: 'createLiveSession', visit: me.visit, credential, body: { transport: 'websocket', listening: { listener: 'person' }, ...more } });
async function begin(t: Tester, me: Me, more: Request = {}): Promise<LiveSession> {
  const r = await starts(t, me, (await ticket(t, me)).ticket, more);
  if (r.status === 400 && r.body?.errors?.some((e: { pointer: string }) => e.pointer === '/transport')) t.skip('this host has no live sessions over WebSocket, and the tool has no other way in');
  if (r.body?.code === 'mind_not_allowed') t.skip('nobody like this tool may listen live here');
  t.expect(r.status === 201, `${more.resumeToken ? 'resuming a session' : 'starting a session'} answered ${say(r)}`); t.expect(r.body.connectToken && r.body.webSocketUrl && r.body.resumeToken, "a live session doesn't say where to connect, and with what"); return r.body;
}
const inside = async (t: Tester, l: Line) => { await until(() => l.said.length || l.closed, 10); t.expect(l.said[0]?.type === 'connected', `a new connection was ${l.said[0] ? `told ${l.said[0].type} first` : l.closed ? 'closed' : 'told nothing'}, and not that it is connected`); };
async function open(t: Tester, me: Me, more: Request = {}, lastEventId?: string): Promise<Open> { const s = await begin(t, me, more); const l = dial(t, s, lastEventId); await inside(t, l); return { s, l }; }
async function cut(l: Line) { l.end(); await until(() => l.closed); }
/** Does something, and waits for what came of it. */
async function acts(t: Tester, l: Line, action: object, idempotencyKey = longKey()): Promise<Of<'action'> | Of<'problem'>> {
  const answer = () => l.said.findLast((m) => (m.type === 'action' || m.type === 'problem') && m.idempotencyKey === idempotencyKey) as Of<'action'> | undefined; const had = answer();
  l.send({ type: 'action', idempotencyKey, action }); await until(() => answer() !== had || l.closed); const got = answer(); t.expect(got && got !== had, 'a live action got no answer'); return got;
}
/** Makes a few things happen that everybody there is told of. */
async function stir(t: Tester, me: Me, times = 1) {
  for (let i = 0; i < times; i++) { const s = await t.scene(me); const item = t.harmless(s)[i]; if (item) await t.act(me, { menuId: s.menu.id, item: item.number }); const x = await another(t); if (x) await t.call({ operation: 'endVisit', ...x.me }); }
}
/** Whether these are all the events there were after `cursor`, in order. A `gap` answers for what is missing before it. */
async function complete(t: Tester, me: Me, cursor: string, l: Line, when: string): Promise<number> {
  const all = (await t.events(me, cursor)).filter((e) => e.type !== 'gap').map((e) => e.id); const got = () => l.of('event').map((m) => m.event); const last = all.at(-1); if (last === undefined) return 0; await until(() => l.closed || got().some((e) => e.id === last));
  const came = got(); const gap = came.findLastIndex((e: Event) => e.type === 'gap'); const ids = came.slice(gap + 1).map((e) => e.id); const missing = (gap < 0 ? all : all.slice(Math.max(0, all.indexOf(ids[0] ?? last)))).filter((id) => !ids.includes(id));
  t.expect(!missing.length, `${when}, ${missing.length} of ${all.length} events never came, and nothing said so`);
  const order = ids.filter((id) => all.includes(id)); t.expect(order.every((id, i) => !i || all.indexOf(id) > all.indexOf(order[i - 1]!)), `${when}, events came out of order or twice`); return all.length;
}
const gone = (r: Reply) => r.status >= 400 && r.status < 500;

export const checks: Record<string, Check> = {
  async 'LIVE-1'(t: Tester) {
    const a = await comes(t); const one = await ticket(t, a.me); const b = await another(t); const missed: string[] = [];
    if (b) { const r = await starts(t, b.me, one.ticket); t.expect(gone(r), `somebody else's ticket answered ${say(r)}`); } else missed.push('there was no room for somebody else to try its ticket');
    await begin(t, a.me); const two = await ticket(t, a.me); const r = await starts(t, a.me, two.ticket); t.expect(r.status === 201, `a new ticket answered ${say(r)}`);
    // by the host's own clock: the session began after the ticket was made
    t.expect(Date.parse(two.expiresAt) - Date.parse(r.body.createdAt) <= 61_000, 'a ticket lasts for more than 60 seconds');
    const again = await starts(t, a.me, two.ticket); t.expect(gone(again), `a ticket that was used answered ${say(again)}`);
    const fresh = await begin(t, a.me); await inside(t, dial(t, fresh)); const copy = dial(t, fresh); await until(() => copy.said.length || copy.closed, 2); t.expect(!copy.of('connected').length, 'a connectToken that was used let somebody in again');
    if ((t.options.patienceSeconds ?? 5) < 61) missed.push("it didn't wait a minute to see them run out"); else {
      const late = await begin(t, a.me); const old = await ticket(t, a.me); for (let i = 0; i < 4; i++) { await Bun.sleep(15_250); await t.scene(a.me); }
      const x = await starts(t, a.me, old.ticket); t.expect(gone(x), `a ticket of 61 seconds ago answered ${say(x)}`); const l = dial(t, late); await until(() => l.said.length || l.closed, 2); t.expect(!l.of('connected').length, 'a connectToken of 61 seconds ago let somebody in');
    }
    if (missed.length) return missed.join(', and ');
  },
  async 'LIVE-2'(t: Tester) {
    const { me } = await comes(t); const { s, l } = await open(t, me); if (!s.limits.resumeSeconds) t.skip('sessions here can\'t be resumed'); await cut(l);
    const next = await begin(t, me, { resumeToken: s.resumeToken }); t.expect(next.resumeToken !== s.resumeToken, 'resuming gives the same resumeToken again');
    const r = await starts(t, me, (await ticket(t, me)).ticket, { resumeToken: s.resumeToken }); t.expect(gone(r), `a resumeToken that was used answered ${say(r)}`);
  },
  async 'LIVE-3'(t: Tester) {
    const { me } = await comes(t); const { l } = await open(t, me); const key = longKey(); const answer = (m: Of<'action'> | Of<'problem'>) => (m.type === 'action' ? `${m.action.status} ${m.action.code ?? ''}` : `${m.problem.status} ${m.problem.code}`).trim(); const http = (r: Reply) => (r.status < 400 ? `${r.body?.status} ${r.body?.code ?? ''}` : `${r.status} ${r.body?.code}`).trim();
    const first = await acts(t, l, LOOK, key); t.expect(first.type === 'action', `looking round live answered ${answer(first)}`);
    const same = await t.act(me, LOOK, key); t.expect(same.body?.id === first.action.id, 'sent again over HTTP with the same key, a live action was done twice');
    const kept = await t.call({ operation: 'getAction', ...me, action: first.action.id }); t.expect(kept.status === 200, `the receipt of a live action answered ${say(kept)} over HTTP`);
    for (const [what, action] of [['something it never heard of', { verb: 'unheard_of' }], ['nothing at all', {}], ['an item that is not on the menu', { menuId: 'menu_none', item: 9999 }]] as const) { const live = answer(await acts(t, l, action)); const r = await t.act(me, action); t.expect(live === http(r), `asked for ${what}, it says ${live} live and ${http(r)} over HTTP`); }
    const live = answer(await acts(t, l, { verb: 'unheard_of' }, key)); const r = await t.act(me, { verb: 'unheard_of' }, key); t.expect(live === http(r), `a key used for something else gets ${live} live and ${http(r)} over HTTP`);
    // twice, in case a new minute begins between the two
    const left = async () => (await t.call({ operation: 'getScene', ...me })).rate?.remaining;
    for (let tries = 0; ; tries++) { const before = await left(); if (before === undefined || Number.isNaN(before)) return "it isn't told how many calls it has left, so there was no telling whether live ones count"; for (let i = 0; i < 4; i++) await acts(t, l, LOOK); const now = (await left())!; if (before - now >= 5) return; t.expect(!tries, `four live actions and one call took ${before - now} off the calls it has left`); }
  },
  async 'LIVE-4'(t: Tester) {
    const { me, scene } = await comes(t); const { s, l } = await open(t, me, {}, scene.lastEventId); if (!s.limits.resumeSeconds) t.skip('sessions here can\'t be resumed');
    await stir(t, me); await complete(t, me, scene.lastEventId, l, 'connected all the while'); await cut(l); const last = l.of('event').at(-1)?.event.id ?? scene.lastEventId;
    await stir(t, me); const back = await open(t, me, { resumeToken: s.resumeToken }, last); await stir(t, me);
    if (!await complete(t, me, last, back.l, 'after a break')) t.skip('nothing happened to be told of');
  },
  async 'LIVE-5'(t: Tester) {
    const { me } = await comes(t); const { s, l } = await open(t, me); t.expect(!s.video && !s.audioTracks?.length && !s.placements, 'somebody who asked for nothing was promised pictures, sound or placements'); await Bun.sleep(1500);
    t.expect(!l.media.length, `somebody who asked for no ${l.media[0]?.kind === 'sound' ? 'sound' : 'pictures'} got some`); t.expect(!l.of('placements').length, "somebody who didn't ask where things are was told"); await t.tidy(); const missed: string[] = [];
    for (const [module, kind, ask] of [['sight', 'picture', { video: EVERYTHING.video! }], ['hearing', 'sound', { audioLayouts: ['binaural'] }]] as const) {
      if (!t.world.modules[module]) continue; if (t.world.modules[module].required) { missed.push(`nobody gets in here without ${module}`); continue; }
      const modules = Object.fromEntries(Object.entries(t.allModules()).filter(([id]) => id !== module)); const b = await comes(t, { modules }); const r = await starts(t, b.me, (await ticket(t, b.me)).ticket, ask as Request); if (r.status !== 201) { await t.tidy(); continue; }
      t.expect(!(module === 'sight' ? r.body.video : r.body.audioTracks?.length), `a visitor without ${module} was promised ${kind === 'sound' ? 'sound' : 'pictures'}`); const x = dial(t, r.body); await inside(t, x); if (module === 'sight') x.send({ type: 'still' }); await Bun.sleep(1500);
      t.expect(!x.media.some((m) => m.kind === kind) && !(module === 'sight' && x.of('still').length), `a visitor without ${module} was sent ${kind === 'sound' ? 'sound' : 'a picture'}`); await t.tidy();
    }
    if (t.world.modules.hearing) {
      if (!t.world.modules.body) missed.push("this world doesn't have body, so nobody can have one ear"); else {
        const c = await comes(t, { body: ONE_EAR }); const { s, l } = await open(t, c.me, { audioLayouts: ['binaural', 'mono'] }); const track = s.audioTracks?.[0]; t.expect(!track || track.layout === 'mono', 'somebody with one ear was promised two channels'); await until(() => l.media.length > 5, 3);
        const wide = l.media.find((m) => m.kind === 'sound' && m.bytes.length !== (track?.sampleRate ?? 48_000) / 50 * 2); t.expect(!wide, `somebody with one ear was sent ${wide?.bytes.length} bytes of sound at a time, which isn't 20 ms of one channel`); if (track && !l.media.length) missed.push('no sound came');
      }
    }
    if (missed.length) return missed.join(', and ');
  },
  async 'LIVE-7'(t: Tester) {
    if (!t.world.modules.hearing && !t.world.modules.sight) t.skip('this world has no sound or pictures to fall behind with');
    const { me, scene } = await comes(t); const s = await begin(t, me, EVERYTHING); if (s.limits.maxSeconds < LONG_ENOUGH) t.skip(`sessions here end after ${s.limits.maxSeconds} seconds, which is too soon to fall behind`); const l = slow(t, s, scene.lastEventId); await inside(t, l); await Bun.sleep(300); l.hold();
    for (const from = performance.now(); performance.now() - from < STALL_SECONDS * 1000;) { await stir(t, me); await Bun.sleep(1000); }
    l.go(); await until(() => l.closed, 1); let there: Line = l; const last = () => l.of('event').at(-1)?.event.id ?? scene.lastEventId;
    if (l.closed && !l.of('ended').length && s.limits.resumeSeconds) { const cursor = last(); there = (await open(t, me, { resumeToken: s.resumeToken }, cursor)).l; if (!await complete(t, me, cursor, there, 'cut off for falling behind, and back again')) return 'nothing happened to be told of'; return; }
    t.expect(!l.closed, `somebody who couldn't keep up lost the session for good${l.of('ended')[0] ? ` (${l.of('ended')[0]!.reason})` : ''}`); if (!await complete(t, me, scene.lastEventId, l, 'to somebody who fell behind')) t.skip('nothing happened to be told of');
    const heard = l.media.filter((m) => m.kind === 'sound'); if (!s.audioTracks?.length) return 'no sound was agreed, so there was no telling what it leaves out'; if (!heard.some((m, i) => i && m.at - heard[i - 1]!.at > 100)) return `after ${STALL_SECONDS} seconds without reading, it had left out no sound. Something on the way may have kept it`;
  },
  async 'LIVE-8'(t: Tester) {
    const name = `Checker ${words()}`; const a = await comes(t, { character: { name } }); const b = await another(t); if (!b) t.skip('there was no room for somebody to be shown it');
    const shown = async () => (await t.scene(b.me)).beings?.find((x) => x.name === name); if (!await shown()) t.skip("the two visitors aren't shown each other"); t.expect(!(await shown())!.listening, 'somebody who is not live is shown as listening');
    const { s } = await open(t, a.me); t.expect((await shown())?.listening?.listener === 'person', `a person who listens live is shown as ${(await shown())?.listening?.listener ?? 'nobody who listens'}`);
    let now = s; if ((t.world.ruleCard.live as { modelsMayListen?: boolean } | undefined)?.modelsMayListen) { now = (await open(t, a.me, { listening: { listener: 'model', provider: 'Checker' } })).s; const how = (await shown())?.listening; t.expect(how?.listener === 'model' && how.provider === 'Checker', `a model of Checker that listens live is shown as ${how ? `${how.listener}${how.provider ? ` of ${how.provider}` : ''}` : 'nobody who listens'}`); }
    const r = await t.call({ operation: 'endLiveSession', ...a.me, session: now.id }); t.expect(r.status < 300, `ending a session answered ${say(r)}`); t.expect(!(await shown())?.listening, 'somebody whose session is over is still shown as listening');
  },
  async 'LIVE-9'(t: Tester) {
    const { me } = await comes(t); const { s, l } = await open(t, me); const left = l.of('connected')[0]!.remainingSeconds; const missed: string[] = []; t.expect(left <= s.limits.maxSeconds + 1, `a session of at most ${s.limits.maxSeconds} seconds has ${left} left`); let now = l;
    if (s.limits.resumeSeconds && s.limits.maxSeconds < LONG_ENOUGH) missed.push('sessions are too short to come back to one later'); else if (s.limits.resumeSeconds) { await Bun.sleep(3000); await cut(l); now = (await open(t, me, { resumeToken: s.resumeToken })).l; const then = now.of('connected')[0]!.remainingSeconds; t.expect(then <= left - 1, `resuming a session set its clock back: ${left} seconds were left, and 3 seconds later ${then}`); }
    await t.call({ operation: 'endVisit', ...me }); t.expect(await until(() => now.closed), 'a session went on after its visit ended'); t.expect(now.of('ended')[0]?.reason === 'visit_ended', `when the visit ended, the session ${now.of('ended')[0] ? `said ${now.of('ended')[0]!.reason}` : "didn't say why it closed"}`);
    if (s.limits.maxSeconds > (t.options.patienceSeconds ?? 5)) missed.push(`it didn't wait ${s.limits.maxSeconds} seconds to see one run out`); else {
      const b = await comes(t); const { l } = await open(t, b.me); t.expect(await until(() => l.closed, s.limits.maxSeconds + 2), `a session went on for more than its ${s.limits.maxSeconds} seconds`); t.expect(l.of('ended')[0]?.reason === 'time_limit', `out of time, a session ${l.of('ended')[0] ? `said ${l.of('ended')[0]!.reason}` : "didn't say why it closed"}`);
    }
    if (missed.length) return missed.join(', and ');
  },
  async 'LIVE-10'(t: Tester) {
    const a = await comes(t); const b = await another(t); const other = b && await open(t, b.me); const { l } = await open(t, a.me); let sent = 0;
    // of a kind that does nothing, so that only the number of them matters
    for (const from = performance.now(); !l.closed && performance.now() - from < 5000;) { for (let i = 0; i < 100; i++) l.send({ type: 'heard', eventId: a.scene.lastEventId, milliseconds: sent++ }); await Bun.sleep(50); }
    t.expect(await until(() => l.closed, 2), `${sent} messages in 5 seconds didn't end the session`); await t.scene(a.me); if (!other) return 'there was no room for somebody else, so there was no telling whether they are left alone';
    t.expect(!other.l.closed, "flooding one session ended somebody else's"); await acts(t, other.l, LOOK);
  },
};
