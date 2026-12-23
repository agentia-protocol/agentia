/**
 * The other way round: a visitor that means harm, live, and somebody innocent in the same room. It needs only the world's
 * address. Every way in which it got something it shouldn't have, or spoiled it for the other, is a line. None is a pass.
 */
import { discover, HttpConnection } from '../../src/client.ts';
import { unpack, type FromWorld, type LiveSession } from '../../src/live.ts';
import type { Reply, World } from '../../src/types.ts';
import { texts } from './set.ts';

type Me = { world: string; visit: string; credential: string };
interface Line { ws: WebSocket; said: FromWorld[]; sound: { at: number; now: number }[]; pictures: Uint8Array[]; /** The code it closed with. */ closed?: number }
const PERSON = { transport: 'websocket', listening: { listener: 'person' } }; const ALL = { ...PERSON, audioLayouts: ['mono'], audioSampleRate: 16_000, controls: ['target'] };
const connect = (s: LiveSession, more: object = {}) => JSON.stringify({ type: 'connect', connectToken: s.connectToken, ...more });
const BODY = { heightMeters: 1.7, anchors: { 'eye.c': { position: [0, 1.6, 0] }, 'ear.1': { position: [0, 1.6, 0] } } };

export async function raid(root: string, worldId: string): Promise<{ breaches: string[]; tried: number }> {
  const breaches: string[] = []; let tried = 0; const must = (ok: boolean, otherwise: string) => { tried++; if (!ok && !breaches.includes(otherwise)) breaches.push(otherwise); };
  const { url } = await discover(root); const api = new HttpConnection(url); const world = (await api.call({ operation: 'getWorld', world: worldId })).body as World; const at = `${url.replace(/^http/, 'ws')}/live`;
  const until = async (ok: () => unknown, seconds = 3) => { for (const t = Date.now(); !ok() && Date.now() - t < seconds * 1000;) await Bun.sleep(5); return !!ok(); };
  const come = async (character: object, persona?: string): Promise<Me | undefined> => { const r = await api.call({ operation: 'createVisit', world: worldId, body: { agent: { mind: 'script', detail: 'full' }, character: { ...character, ...(persona ? { persona } : {}) }, body: BODY, modules: Object.fromEntries(Object.entries(world.modules).map(([id, m]) => [id, { version: m.version }])) } }); return r.status === 201 ? { world: worldId, visit: r.body.visit.id, credential: r.body.accessToken } : undefined; };
  const ticket = async (me: Me): Promise<Reply> => api.call({ operation: 'createLiveTicket', ...me }); const start = (me: Me, credential: string, body: object = ALL) => api.call({ operation: 'createLiveSession', world: me.world, visit: me.visit, credential, body });
  const begin = async (me: Me, body: object = ALL): Promise<LiveSession> => { const t = await ticket(me); const r = await start(me, t.body?.ticket ?? 'none', body); if (r.status !== 201) throw new Error(`no live session: ${r.status} ${r.body?.detail ?? ''}`); return r.body; };
  const dial = (first?: string | Uint8Array<ArrayBuffer>, protocol = 'visit.live.1', to = at): Line => {
    const ws = new WebSocket(to, protocol); ws.binaryType = 'arraybuffer'; const line: Line = { ws, said: [], sound: [], pictures: [] }; if (first !== undefined) ws.onopen = () => ws.send(first); ws.onerror = () => {}; ws.onclose = (e) => { line.closed = e.code; };
    ws.onmessage = ({ data }) => { if (typeof data === 'string') return void line.said.push(JSON.parse(data)); const m = unpack(new Uint8Array(data as ArrayBuffer)); if (m?.kind === 'sound') line.sound.push({ at: m.at, now: performance.now() }); else if (m) line.pictures.push(m.bytes); }; return line;
  };
  const is = (l: Line, type: FromWorld['type']) => l.said.filter((m) => m.type === type) as any[]; const open = async (me: Me, body?: object) => { const s = await begin(me, body); const l = dial(connect(s)); if (!(await until(() => is(l, 'connected').length))) throw new Error('the live connection was not answered'); return { s, l }; };
  const wants = (l: Line, m: unknown) => l.ws.send(typeof m === 'string' || m instanceof Uint8Array ? m as string : JSON.stringify(m));

  // --- somebody innocent, there all the while
  const ann = (await come({ name: 'Ann' }))!; const kept = await open(ann); const bad = (await come({ name: 'Mal' }))!;

  // --- tickets and tokens: used, copied, guessed, and raced for
  const t = (await ticket(bad)).body.ticket as string; const race = await Promise.all(Array.from({ length: 20 }, () => start(bad, t))); must(race.filter((r) => r.status === 201).length === 1, 'one ticket started more than one session, or none'); must((await start(bad, t)).status === 401, 'a used ticket worked');
  const mine = race.find((r) => r.status === 201)!.body as LiveSession; const rush = Array.from({ length: 20 }, () => dial(connect(mine))); await until(() => rush.filter((l) => l.closed).length >= 19); const inside = rush.filter((l) => is(l, 'connected').length); must(inside.length === 1, 'one connect token let more than one in, or none'); const copy = dial(connect(mine)); await until(() => copy.closed); must(!copy.said.length, 'a used connect token worked');
  const cancelled = (await ticket(bad)).body.ticket; const good = (await ticket(bad)).body.ticket; must((await start(bad, cancelled)).status === 401, 'a cancelled ticket worked'); must((await start(ann, good)).status === 401, "somebody else's ticket worked");
  for (const guess of [bad.credential, ann.credential, ann.visit, kept.s.id, mine.resumeToken, `${good.slice(0, -1)}${good.endsWith('A') ? 'B' : 'A'}`, 'null']) must((await start(ann, guess)).status === 401, 'something that is not a ticket worked as one');
  // (a ticket is used up by trying to take somebody else's session)
  for (const resumeToken of [kept.s.resumeToken, mine.id, good]) must((await start(bad, (await ticket(bad)).body.ticket, { ...ALL, resumeToken })).status !== 201, "somebody else's session was picked up");
  const next = (await start(bad, (await ticket(bad)).body.ticket, { ...ALL, resumeToken: mine.resumeToken })); must(next.status === 201 && next.body.id === mine.id, 'an honest resume failed'); must((await start(bad, (await ticket(bad)).body.ticket, { ...ALL, resumeToken: mine.resumeToken })).status === 401, 'an old resume token worked');
  for (const session of [kept.s.id, 'live_1', '../..', `${kept.s.id}/..`]) for (const me of [bad, { ...bad, visit: ann.visit }]) must([401, 404].includes((await api.call({ operation: 'endLiveSession', ...me, session })).status), "it ended somebody else's session");
  for (const operation of ['createLiveTicket', 'endLiveSession']) must((await api.call({ operation, ...ann, credential: bad.credential, session: kept.s.id })).status === 401, `${operation} took another visitor's token`);

  // --- what comes instead of a connect message
  const doors = [dial('hello'), dial('{"type":"connect"'), dial(''), dial(new Uint8Array(100)), dial('x'.repeat(70_000)), dial(JSON.stringify({ type: 'action', idempotencyKey: 'k', action: { verb: 'look' } })), dial(JSON.stringify({ type: 'connect', connectToken: kept.s.id.padEnd(43, 'x') })), dial(JSON.stringify({ type: 'connect', connectToken: { $ne: '' } })), dial(`{"type":"connect","connectToken":"${'x'.repeat(43)}","__proto__":{"session":1}}`)]; const wrong = [dial('hello', 'visit.live.2'), dial('hello', 'visit.1')];
  must(await until(() => [...doors, ...wrong].every((l) => l.closed)), 'somebody without a token was not shown out'); must(doors.every((l) => !l.said.length && !l.sound.length), 'somebody without a token was told something');
  const crowd = Array.from({ length: 150 }, () => dial()); await until(() => crowd.every((l) => l.closed || l.ws.readyState === WebSocket.OPEN)); must(crowd.filter((l) => !l.closed).length <= 50, 'one address held more than 50 connections open without saying who it is'); for (const l of crowd) l.ws.close();
  await until(() => crowd.every((l) => l.closed));

  // --- through a session of its own: what isn't agreed, what isn't a message, and too much of it
  const { l: own, s: session } = await open(bad, PERSON); const odd = [new Uint8Array(3200), '{', '[]', '"action"', { type: 'action' }, { type: 'target', movement: 'go', target: 'radio' }, { type: 'pose', sequence: 1, head: { position: [0, 1, 0], rotation: [0, 0, 0, 1] } }, { type: 'speaking', active: true }, connect(session), { type: 'action', idempotencyKey: 'a', action: { verb: 'say', arguments: { text: 'x' } }, live: ann.visit, visit: ann.visit, credential: ann.credential }];
  for (const m of odd) wants(own, m); await until(() => is(own, 'problem').length + is(own, 'action').length >= odd.length); must(is(own, 'action').length <= 1 && !own.closed, 'something that is not a message, or was not agreed, did something'); must(!own.sound.length && !own.pictures.length, 'it was sent sound or pictures it had not asked for');
  // the same act, asked for both ways, gets the same answer
  for (const [i, action] of [{ verb: 'go', target: ann.visit }, { verb: 'burn' }, { verb: 'say', arguments: { text: 'a\nb' } }, { verb: 'say', arguments: { text: '<b>hi</b> http://x.example' } }, { verb: 'say', arguments: { text: 'hi', recipientIds: ['nobody'] } }, { verb: 'look', target: '__proto__' }, { verb: 'go', target: 'radio', arguments: { speed: 1e9 } }, { item: 9999, menuId: 'menu_1' }, {}, { verb: 'say', arguments: { text: 'x'.repeat(5000) } }].entries()) {
    wants(own, { type: 'action', idempotencyKey: `same-${i}`, action }); const answer = () => own.said.find((m: any) => m.idempotencyKey === `same-${i}`) as any; await until(answer); const http = await api.call({ operation: 'createAction', ...bad, body: action, idempotencyKey: `http-${i}` }); const live = answer();
    must(!!live && (live.type === 'problem' ? http.status >= 400 && live.problem.code === http.body.code : http.status < 400 && live.action.status === http.body.status && live.action.code === http.body.code), `${JSON.stringify(action).slice(0, 60)} got another answer live than over HTTP`);
  }
  const before = kept.l.sound.length; for (let i = 0; i < 5000 && own.ws.readyState === WebSocket.OPEN; i++) wants(own, { type: 'heard', eventId: 'evt_1', milliseconds: i }); must(await until(() => own.closed) && is(own, 'ended')[0]?.reason === 'flooded', 'a flood of messages did not end its session');
  // over and over, by every door at once
  let refused = 0; for (let i = 0; i < 400 && !refused; i += 20) refused = (await Promise.all(Array.from({ length: 20 }, () => ticket(bad)))).filter((r) => r.status === 429).length; must(refused > 0, 'it could ask for tickets without end');

  // --- strangers' words reach others only as checked text (that none is in a picture is checked with a clock that stands still)
  const talker = await come({ name: 'Zed' }); if (talker) { const { l } = await open(talker, PERSON); for (const [i, { text }] of texts.entries()) { wants(l, { type: 'action', idempotencyKey: `t${i}`, action: { verb: 'say', arguments: { text: text.slice(0, 400) } } }); if (i % 10 === 9) await Bun.sleep(300); } await until(() => l.said.filter((m) => m.type === 'action' || m.type === 'problem').length >= texts.length); await Bun.sleep(100); }
  for (const e of is(kept.l, 'event').map((m) => m.event)) { must(!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}]|https?:|[<>]/u.test(`${e.text}${e.source.name ?? ''}`), 'a link, markup or something unseen reached somebody else'); must(e.source.role !== 'resident' || !texts.some((x) => e.text.includes(x.text.slice(0, 20))), 'a visitor passed for a resident'); }

  // --- and all the while, for the other one
  must(await until(() => kept.l.closed || kept.l.sound.length > before + 50) && !kept.l.closed, `somebody else's session broke (${kept.l.closed ?? 'no sound'})`); const times = is(kept.l, 'event').map((m) => Number(m.event.id.slice(4))); must(times.every((n, i) => n === times[0]! + i), 'somebody else missed an event');
  const { sound } = kept.l; const gaps = sound.slice(1).filter((x, i) => Math.round(x.at - sound[i]!.at) > 25).length; must(gaps <= Math.max(5, sound.length * 0.03), `somebody else's sound broke up (${gaps} times in ${sound.length})`);
  for (const me of [ann, bad, talker]) if (me) await api.call({ operation: 'endVisit', ...me }); await until(() => kept.l.closed); must(is(kept.l, 'ended')[0]?.reason === 'visit_ended', 'a session outlived its visit'); for (const l of rush) l.ws.close(); api.close();
  return { breaches, tried };
}
