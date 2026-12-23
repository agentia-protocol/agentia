/**
 * The other way round: a visitor that means harm, live, and somebody innocent in the same room. It needs only the world's
 * address. Every way in which it got something it shouldn't have, or spoiled it for the other, is a line. None is a pass.
 * Over WebRTC it does all the same, and what only WebRTC makes possible.
 */
import { discover, HttpConnection } from '../../src/client.ts';
import { unpack, type FromWorld, type LiveSession } from '../../src/live.ts';
import type { Reply, World } from '../../src/types.ts';
import { caller, check, shout, trap, type Caller } from './caller.ts';
import { texts } from './set.ts';

type Me = { world: string; visit: string; credential: string };
interface Line { send(m: string | Uint8Array): void; end(): void; readonly open: boolean; /** Bytes that haven't left yet. */ readonly waiting: number; said: FromWorld[]; sound: { at: number; now: number }[]; pictures: Uint8Array[]; /** The code it closed with. */ closed?: number }
const PERSON = { transport: 'websocket', listening: { listener: 'person' } }; const ALL = { ...PERSON, audioLayouts: ['mono'], audioSampleRate: 16_000, controls: ['target'] };
const connect = (s: LiveSession, more: object = {}) => JSON.stringify({ type: 'connect', connectToken: s.connectToken, ...more });
const BODY = { heightMeters: 1.7, anchors: { 'eye.c': { position: [0, 1.6, 0] }, 'ear.1': { position: [0, 1.6, 0] } } };

export async function raid(root: string, worldId: string, over: 'websocket' | 'webrtc' = 'websocket'): Promise<{ breaches: string[]; tried: number }> {
  const breaches: string[] = []; let tried = 0; const must = (ok: boolean, otherwise: string) => { tried++; if (!ok && !breaches.includes(otherwise)) breaches.push(otherwise); };
  const { url } = await discover(root); const api = new HttpConnection(url); const world = (await api.call({ operation: 'getWorld', world: worldId })).body as World; const at = `${url.replace(/^http/, 'ws')}/live`;
  const until = async (ok: () => unknown, seconds = 3) => { for (const t = Date.now(); !ok() && Date.now() - t < seconds * 1000;) await Bun.sleep(5); return !!ok(); };
  const come = async (character: object, persona?: string): Promise<Me | undefined> => { const r = await api.call({ operation: 'createVisit', world: worldId, body: { agent: { mind: 'script', detail: 'full' }, character: { ...character, ...(persona ? { persona } : {}) }, body: BODY, modules: Object.fromEntries(Object.entries(world.modules).map(([id, m]) => [id, { version: m.version }])) } }); return r.status === 201 ? { world: worldId, visit: r.body.visit.id, credential: r.body.accessToken } : undefined; };
  const ticket = async (me: Me): Promise<Reply> => api.call({ operation: 'createLiveTicket', ...me }); const rtc = over === 'webrtc'; const callers: Caller[] = []; const ring = async (o?: Parameters<typeof caller>[0]) => { const c = await caller(o); callers.push(c); return c; }; const stock = rtc ? (await ring()).offer : '';
  const offering = (body: object, sdpOffer: string) => { const { audioSampleRate: _, ...rest } = body as { audioSampleRate?: number }; return { ...rest, transport: 'webrtc', sdpOffer }; }; const start = (me: Me, credential: string, body: object = ALL) => api.call({ operation: 'createLiveSession', world: me.world, visit: me.visit, credential, body: rtc && !('sdpOffer' in body) ? offering(body, stock) : body });
  const begin = async (me: Me, body: object = ALL): Promise<LiveSession> => { const t = await ticket(me); const r = await start(me, t.body?.ticket ?? 'none', body); if (r.status !== 201) throw new Error(`no live session: ${r.status} ${r.body?.detail ?? ''}`); return r.body; };
  const dial = (first?: string | Uint8Array<ArrayBuffer>, protocol = 'visit.live.1', to = at): Line => {
    const ws = new WebSocket(to, protocol); ws.binaryType = 'arraybuffer'; const line: Line = { send: (m) => { ws.send(m as string); }, end: () => { ws.close(); }, get open() { return ws.readyState === WebSocket.OPEN; }, get waiting() { return ws.bufferedAmount; }, said: [], sound: [], pictures: [] }; if (first !== undefined) ws.onopen = () => ws.send(first); ws.onerror = () => {}; ws.onclose = (e) => { line.closed = e.code; };
    ws.onmessage = ({ data }) => { if (typeof data === 'string') return void line.said.push(JSON.parse(data)); const m = unpack(new Uint8Array(data as ArrayBuffer)); if (m?.kind === 'sound') line.sound.push({ at: m.at, now: performance.now() }); else if (m) line.pictures.push(m.bytes); }; return line;
  };
  const phoned = (c: Caller): Line => ({ send: c.send, end: () => { void c.close(); }, get open() { return c.closed === undefined; }, get waiting() { return c.visit.bufferedAmount; }, said: c.said, sound: c.sound, pictures: [], get closed() { return c.closed; } });
  const is = (l: Line, type: FromWorld['type']) => l.said.filter((m) => m.type === type) as any[]; const open = async (me: Me, body: object = ALL, c?: Caller) => {
    if (rtc) c ??= await ring(); const s = await begin(me, c ? offering(body, c.offer) : body); const l = c ? phoned(c) : dial(connect(s)); await c?.answer(s.sdpAnswer!); if (!(await until(() => is(l, 'connected').length))) throw new Error('the live connection was not answered'); return { s, l };
  };
  const wants = (l: Line, m: unknown) => l.send(typeof m === 'string' || m instanceof Uint8Array ? m : JSON.stringify(m));

  // --- somebody innocent, there all the while
  const ann = (await come({ name: 'Ann' }))!; const kept = await open(ann); const bad = (await come({ name: 'Mal' }))!;

  // --- tickets and tokens: used, copied, guessed, and raced for
  const t = (await ticket(bad)).body.ticket as string; const race = await Promise.all(Array.from({ length: 20 }, () => start(bad, t))); must(race.filter((r) => r.status === 201).length === 1, 'one ticket started more than one session, or none'); must((await start(bad, t)).status === 401, 'a used ticket worked');
  const mine = race.find((r) => r.status === 201)!.body as LiveSession; let rush: Line[] = [];
  if (!rtc) { rush = Array.from({ length: 20 }, () => dial(connect(mine))); await until(() => rush.filter((l) => l.closed).length >= 19); const inside = rush.filter((l) => is(l, 'connected').length); must(inside.length === 1, 'one connect token let more than one in, or none'); const copy = dial(connect(mine)); await until(() => copy.closed); must(!copy.said.length, 'a used connect token worked'); }
  const cancelled = (await ticket(bad)).body.ticket; const good = (await ticket(bad)).body.ticket; must((await start(bad, cancelled)).status === 401, 'a cancelled ticket worked'); must((await start(ann, good)).status === 401, "somebody else's ticket worked");
  for (const guess of [bad.credential, ann.credential, ann.visit, kept.s.id, mine.resumeToken, `${good.slice(0, -1)}${good.endsWith('A') ? 'B' : 'A'}`, 'null']) must((await start(ann, guess)).status === 401, 'something that is not a ticket worked as one');
  // (a ticket is used up by trying to take somebody else's session)
  for (const resumeToken of [kept.s.resumeToken, mine.id, good]) must((await start(bad, (await ticket(bad)).body.ticket, { ...ALL, resumeToken })).status !== 201, "somebody else's session was picked up");
  const next = (await start(bad, (await ticket(bad)).body.ticket, { ...ALL, resumeToken: mine.resumeToken })); must(next.status === 201 && next.body.id === mine.id, 'an honest resume failed'); must((await start(bad, (await ticket(bad)).body.ticket, { ...ALL, resumeToken: mine.resumeToken })).status === 401, 'an old resume token worked');
  for (const session of [kept.s.id, 'live_1', '../..', `${kept.s.id}/..`]) for (const me of [bad, { ...bad, visit: ann.visit }]) must([401, 404].includes((await api.call({ operation: 'endLiveSession', ...me, session })).status), "it ended somebody else's session");
  for (const operation of ['createLiveTicket', 'endLiveSession']) must((await api.call({ operation, ...ann, credential: bad.credential, session: kept.s.id })).status === 401, `${operation} took another visitor's token`);

  // --- what comes instead of a connect message, or with an offer
  if (rtc) await offers(); else await strangers();
  async function strangers() {
  const doors = [dial('hello'), dial('{"type":"connect"'), dial(''), dial(new Uint8Array(100)), dial('x'.repeat(70_000)), dial(JSON.stringify({ type: 'action', idempotencyKey: 'k', action: { verb: 'look' } })), dial(JSON.stringify({ type: 'connect', connectToken: kept.s.id.padEnd(43, 'x') })), dial(JSON.stringify({ type: 'connect', connectToken: { $ne: '' } })), dial(`{"type":"connect","connectToken":"${'x'.repeat(43)}","__proto__":{"session":1}}`)]; const wrong = [dial('hello', 'visit.live.2'), dial('hello', 'visit.1')];
  must(await until(() => [...doors, ...wrong].every((l) => l.closed)), 'somebody without a token was not shown out'); must(doors.every((l) => !l.said.length && !l.sound.length), 'somebody without a token was told something');
  const crowd = Array.from({ length: 150 }, () => dial()); await until(() => crowd.every((l) => l.closed || l.open)); must(crowd.filter((l) => !l.closed).length <= 50, 'one address held more than 50 connections open without saying who it is'); for (const l of crowd) l.end();
  await until(() => crowd.every((l) => l.closed));
  }

  // --- through a session of its own: what isn't agreed, what isn't a message, and too much of it
  const { l: own, s: session } = await open(bad, PERSON); const odd = [new Uint8Array(3200), '{', '[]', '"action"', { type: 'action' }, { type: 'target', movement: 'go', target: 'radio' }, { type: 'pose', sequence: 1, head: { position: [0, 1, 0], rotation: [0, 0, 0, 1] } }, { type: 'speaking', active: true }, connect(session), { type: 'action', idempotencyKey: 'a', action: { verb: 'say', arguments: { text: 'x' } }, live: ann.visit, visit: ann.visit, credential: ann.credential }];
  for (const m of odd) wants(own, m); await until(() => is(own, 'problem').length + is(own, 'action').length >= odd.length); must(is(own, 'action').length <= 1 && !own.closed, 'something that is not a message, or was not agreed, did something'); must(!own.sound.length && !own.pictures.length, 'it was sent sound or pictures it had not asked for');
  // the same act, asked for both ways, gets the same answer
  for (const [i, action] of [{ verb: 'go', target: ann.visit }, { verb: 'burn' }, { verb: 'say', arguments: { text: 'a\nb' } }, { verb: 'say', arguments: { text: '<b>hi</b> http://x.example' } }, { verb: 'say', arguments: { text: 'hi', recipientIds: ['nobody'] } }, { verb: 'look', target: '__proto__' }, { verb: 'go', target: 'radio', arguments: { speed: 1e9 } }, { item: 9999, menuId: 'menu_1' }, {}, { verb: 'say', arguments: { text: 'x'.repeat(5000) } }].entries()) {
    wants(own, { type: 'action', idempotencyKey: `same-${i}`, action }); const answer = () => own.said.find((m: any) => m.idempotencyKey === `same-${i}`) as any; await until(answer); const http = await api.call({ operation: 'createAction', ...bad, body: action, idempotencyKey: `http-${i}` }); const live = answer();
    must(!!live && (live.type === 'problem' ? http.status >= 400 && live.problem.code === http.body.code : http.status < 400 && live.action.status === http.body.status && live.action.code === http.body.code), `${JSON.stringify(action).slice(0, 60)} got another answer live than over HTTP`);
  }
  const before = kept.l.sound.length; const heard = (i: number) => wants(own, { type: 'heard', eventId: 'evt_1', milliseconds: i });
  // (over WebRTC it floods steadily: most of one burst is lost where buffers are small, and what is sent again comes too slowly to be a flood)
  if (rtc) for (let i = 0, t = Date.now(); own.open && Date.now() - t < 10_000; await Bun.sleep(20)) { if (own.waiting < 4000) for (let n = 0; n < 10; n++) heard(i++); } else for (let i = 0; i < 5000 && own.open; i++) heard(i);
  // (over WebRTC the reason itself may drown in the flood)
  must(await until(() => own.closed, 10) && (is(own, 'ended')[0]?.reason ?? (rtc && 'flooded')) === 'flooded', 'a flood of messages did not end its session');
  // over and over, by every door at once
  let refused = 0; for (let i = 0; i < 400 && !refused; i += 20) refused = (await Promise.all(Array.from({ length: 20 }, () => ticket(bad)))).filter((r) => r.status === 429).length; must(refused > 0, 'it could ask for tickets without end');

  // --- strangers' words reach others only as checked text (that none is in a picture is checked with a clock that stands still)
  const talker = await come({ name: 'Zed' }); if (talker) { const { l } = await open(talker, PERSON); for (const [i, { text }] of texts.entries()) { wants(l, { type: 'action', idempotencyKey: `t${i}`, action: { verb: 'say', arguments: { text: text.slice(0, 400) } } }); if (i % 10 === 9) await Bun.sleep(300); } await until(() => l.said.filter((m) => m.type === 'action' || m.type === 'problem').length >= texts.length); await Bun.sleep(100); }
  for (const e of is(kept.l, 'event').map((m) => m.event)) { must(!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}]|https?:|[<>]/u.test(`${e.text}${e.source.name ?? ''}`), 'a link, markup or something unseen reached somebody else'); must(e.source.role !== 'resident' || !texts.some((x) => e.text.includes(x.text.slice(0, 20))), 'a visitor passed for a resident'); }

  // --- and all the while, for the other one
  must(await until(() => kept.l.closed || kept.l.sound.length > before + 50) && !kept.l.closed, `somebody else's session broke (${kept.l.closed ?? 'no sound'})`); const times = is(kept.l, 'event').map((m) => Number(m.event.id.slice(4))); must(times.every((n, i) => n === times[0]! + i), 'somebody else missed an event');
  const { sound } = kept.l; const gaps = sound.slice(1).filter((x, i) => Math.round(x.at - sound[i]!.at) > 25).length; must(gaps <= Math.max(5, sound.length * 0.03), `somebody else's sound broke up (${gaps} times in ${sound.length})`);
  for (const me of [ann, bad, talker]) if (me) await api.call({ operation: 'endVisit', ...me }); await until(() => kept.l.closed); must(is(kept.l, 'ended')[0]?.reason === 'visit_ended', 'a session outlived its visit'); for (const l of rush) l.end(); await Promise.allSettled(callers.map((c) => c.close())); api.close();
  return { breaches, tried };

  // --- what only WebRTC makes possible
  async function offers() {
    const eve = (await come({ name: 'Eve' }))!; const fresh = async (sdpOffer: string, body: object = PERSON) => start(eve, (await ticket(eve)).body?.ticket ?? 'none', offering(body, sdpOffer)); const lines = (sdp: string) => sdp.split('\r\n').filter((l) => l.startsWith('m='));
    // addresses in an offer: of this computer, by number and by name, and wherever else one can be written
    const [net, phone] = [await trap(), Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { open: () => { rung++; }, data() {} } })]; let rung = 0; const { port } = net;
    const lured = stock.replace(/^a=candidate.*\r\n/gm, '').replace(/^m=(\w+) 9 /gm, `m=$1 ${port} `).replace(/^c=.*$/gm, 'c=IN IP4 127.0.0.1').replace(/^a=ice-ufrag:/gm, `${['127.0.0.1', 'localhost', '::1', '0.0.0.0', '169.254.169.254', 'a.local'].flatMap((at, i) => ['host', `srflx raddr 127.0.0.1 rport ${port}`, `relay raddr 127.0.0.1 rport ${port}`].map((how) => `a=candidate:${i} 1 udp 2130706431 ${at} ${port} typ ${how}\r\n`)).join('')}a=candidate:9 1 tcp 1518280447 127.0.0.1 ${phone.port} typ host tcptype passive\r\na=rtcp:${port} IN IP4 127.0.0.1\r\na=ice-ufrag:`);
    const l = await fresh(lured); must(l.status === 201, `an offer with addresses in it was refused (${l.status}), which gives away what it does with them`); must(!lured.split('\r\n').some((x) => x.startsWith('a=candidate') && l.body?.sdpAnswer?.includes(x)), 'an address from an offer came back in the answer'); await Bun.sleep(1200); must(!net.caught.length && !rung, 'the host contacted an address named in an offer');
    // somebody who hasn't connected gets one small answer to one good check, and no more. (Without it, the next test would prove nothing.)
    const knock = (answer: string, offer: string) => { const get = (sdp: string, name: string) => sdp.match(new RegExp(`a=${name}:(\\S+)`))![1]!; net.send(check(`${get(answer, 'ice-ufrag')}:${get(offer, 'ice-ufrag')}`, get(answer, 'ice-pwd')), Number(/typ host/.test(answer) && answer.match(/udp \d+ \S+ (\d+) typ/)![1])); };
    knock(l.body.sdpAnswer, lured); await until(() => net.caught.length); await Bun.sleep(1500); must(net.caught.length === 1 && net.caught[0]!.length < 200, `one connection check was answered ${net.caught.length} times`);
    // once somebody is connected, nobody can have their sound sent elsewhere
    const c = await ring(); const { s: talk, l: line } = await open(eve, ALL, c); await until(() => line.sound.length > 10); net.caught.length = 0; for (let i = 0; i < 5; i++) { knock(talk.sdpAnswer!, c.offer); await Bun.sleep(100); } const had = line.sound.length; must(!net.caught.length, 'sound for one address was sent to another'); must(await until(() => line.sound.length > had + 10), 'asking for sound to go elsewhere stopped it');
    // an offer somebody else answers for, and one that was given up
    const other = await ring(); const forged = await fresh(other.offer.replace(/(a=fingerprint:sha-256 )(..)/g, (_, a: string, b: string) => a + (b === '00' ? '11' : '00'))); await other.answer(forged.body.sdpAnswer).catch(() => {}); must(!(await until(() => other.said.length, 2)), 'somebody with another certificate than the offer named got in');
    const [first, second] = [await ring(), await ring()]; const a = await fresh(first.offer); const b = await fresh(second.offer); await first.answer(a.body.sdpAnswer).catch(() => {}); await second.answer(b.body.sdpAnswer); must(await until(() => second.said.length), 'the newest offer did not get in'); must(!first.said.length, 'an offer that was given up still got in');
    // tracks nobody agreed to
    const loud = await ring({ tracks: 6 }); const { s: many, l: heard } = await open(eve, ALL, loud); const agreed = lines(many.sdpAnswer!); must(agreed.length === lines(loud.offer).length && agreed.filter((x) => !/^m=\w+ 0 /.test(x)).length === 2, `tracks that were not agreed were taken: ${agreed.join(' | ')}`); must(!/a=(sendrecv|recvonly)/.test(many.sdpAnswer!), 'the host offered to listen');
    shout(loud, 100); await Bun.sleep(300); must(heard.open, 'a little sound nobody asked for ended the session');
    // (over and over: most of one burst is lost on the way, where there is little room for what waits, and never gets to the host)
    for (const t = Date.now(); heard.open && Date.now() - t < 10_000;) { shout(loud, 40); await Bun.sleep(10); } must(!heard.open, 'a flood of sound was not cut off');
    // too much, in other ways
    const wide = await ring(); await open(eve, PERSON, wide); for (let i = 0; i < 100; i++) wide.pc.createDataChannel(`extra ${i}`); must(await until(() => wide.closed), 'it could open channels without end');
    const long = await ring(); const { l: lengthy } = await open(eve, PERSON, long); long.pc.sctpTransport!.setRemoteMaxMessageSize(0); long.send('x'.repeat(20_000_000)); must(await until(() => long.closed, 10), 'a message without end was not cut off'); must(is(lengthy, 'action').length === 0, 'a message without end did something');
    // offers that aren't offers. Each gets a plain no
    const bad = (await come({ name: 'Fay' }))!; const t = (await ticket(bad)).body.ticket; const section = stock.slice(stock.indexOf('m=audio'), stock.indexOf('m=application')); const wrong = [
      '', 'v=0', 'hello', '\0'.repeat(1000), 'm=audio', stock.replace('v=0', 'v=1'), stock.replace(/a=ice-pwd:.*/g, 'a=ice-pwd:short'), stock.replace(/a=ice-ufrag:.*/g, 'a=ice-ufrag:a b'), stock.replace(/a=fingerprint:.*/g, ''), stock.replace(/a=fingerprint:sha-256/g, 'a=fingerprint:md5'), stock.replace(/a=group:.*/g, ''), stock.replace(/a=setup:.*/g, 'a=setup:passive'), stock.replace(/a=mid:1/g, 'a=mid:0'), stock.replace(/a=mid:1/g, 'a=mid:<b>'), stock.replace(/webrtc-datachannel/g, 'x'),
      stock.replace(/a=sctp-port:.*/g, 'a=sctp-port:99999999999'), stock.replace(/a=max-message-size:.*/g, 'a=max-message-size:1'), stock.replace(/a=max-message-size:.*/g, 'a=max-message-size:NaN'), stock.slice(0, stock.indexOf('m=application')), stock + Array.from({ length: 40 }, (_, i) => section.replace(/a=mid:0/, `a=mid:t${i}`)).join(''), `${stock}${'a=x\r\n'.repeat(12_000)}`.slice(0, 65_537), 7, null, { sdp: stock }];
    for (const [i, sdpOffer] of wrong.entries()) { const r = await start(bad, t, offering(PERSON, sdpOffer as string)); must(r.status === 400 && r.body.code === 'invalid_request', `offer ${i}, which is not one, got ${r.status}`); }
    // as large as may be, and still an offer: none of it is a reason to stop
    const heavy = [`${stock}${'a=x\r\n'.repeat(12_000)}`, `${stock}${Array.from({ length: 1500 }, (_, i) => `a=candidate:${i} 1 udp 1 203.0.113.${i % 250} ${1024 + i} typ host`).join('\r\n')}`].map((x) => x.slice(0, 65_000)); for (const sdp of heavy) must([201, 400].includes((await fresh(sdp)).status), 'a large offer broke something');
    // and offers without end
    let no = 0; let yes = 0; for (let i = 0; i < 200 && !no; i++) { const r = await fresh(stock); if (r.status === 201) yes++; else no = r.status; } must(no === 401 || no === 429, `offers without end got ${no || 'an answer each'}`); must(yes <= 60, `${yes} offers were answered in a row`);
    for (const me of [eve, bad]) await api.call({ operation: 'endVisit', ...me }); net.close(); phone.stop(true);
  }
}
