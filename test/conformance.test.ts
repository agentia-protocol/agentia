/** Tests the testing tool: it must catch a host that breaks each rule, and pass worlds that are odd and correct. */
import { expect, test } from 'bun:test';
import { calculateJwkThumbprint, decodeJwt, decodeProtectedHeader } from 'jose';
import { examine, gapsIn } from 'visit-conformance/examine';
import { checks as avatar } from 'visit-conformance/avatar';
import { checks as basic } from 'visit-conformance/checks';
import { checks as door } from 'visit-conformance/door';
import { checks as home, openTestHome } from 'visit-conformance/home';
import { checks as seal } from 'visit-conformance/seal';
import { checks as live } from 'visit-conformance/live';
import { rules } from 'visit-conformance/rules';
import { HttpConnection } from 'visit/client';
import type { Options } from 'visit-conformance/tester';
import { visit } from '../examples/smallest/visitor.ts';
import { wardrobe } from '../examples/avatars/wardrobe.ts';
import { landingDoor } from '../examples/door-models/landing.ts';
import { lampRoom } from '../examples/smallest/world.ts';
import { radioRoom } from '../examples/live-room/world.ts';
import { readingRoom } from '../examples/senses/world.ts';
import { ferryLanding, nightLanding } from '../examples/text-world/game.ts';
import { code, password, question, type Way } from 'visit/door';
import { CallError, Host, problem, type Game, type HostOptions } from 'visit/host';
import type { Channel, FromWorld, LiveSessions } from 'visit/live';
import { serve, type Hosting } from 'visit/http';
import type { Call, Perception, Reply } from 'visit/types';

const INVITATION = 'inv_for_testing_only_0123456789';
/** A world that isn't in the list, and one that knows who comes back. */
const PLACES = { modules: { ...ferryLanding().world.modules, places: { version: '0.1' } } }; const HIDDEN = { id: 'w_8Jt2mQvX4bNc7RzKpL0dYs', listed: false }; const KEEPS = { ruleCard: { ...ferryLanding().world.ruleCard, retention: 'record' } };
type Next = (c: Call) => Reply;
interface Break { rule: string; how: string; /** Its door has a file. */ drawn?: boolean; /** Visitors can look like something. */ dressed?: boolean | 'wardrobe only'; /** Takes a seal that was refused, if this is what was wrong with it. */ seals?: (why: string) => boolean; /** The tool is given a one-time invitation. */ once?: boolean; /** Changes what is said at the door, of a world with or without locks. */ knocks?: (c: Call, next: (c: Call) => Promise<Reply>) => Promise<Reply>; night?: boolean; /** In the reading room, which has senses. */ library?: boolean; /** In the radio room, which has positions. */ radio?: boolean; /** With a home, which the tool is. */ home?: boolean; world?: Partial<Game['world']>; options?: Options; call?: () => (c: Call, next: Next, id: string) => Reply; follow?: (real: Host) => Hosting['follow']; /** Changes the radio room's live sessions. */ live?: (real: LiveSessions) => Partial<LiveSessions>; /** With a door of its own, and what happens at it. */ door?: true | ((c: Call, next: (c: Call) => Promise<Reply>) => Promise<Reply>); host?: HostOptions }
const [CODE, PASSWORD] = ['open-sesame', 'a-long-password']; const RIGHT = { code: CODE, answer: 'a ferry', name: 'josh', password: PASSWORD };
const WAYS: Way[] = [{ id: 'code', locks: [code({ code: CODE })] }, { id: 'two', locks: [question({ question: 'What goes over the river?', answers: ['a ferry', 'the ferry'] }), password({ accounts: [{ name: 'josh', hash: Bun.password.hashSync(PASSWORD, { algorithm: 'bcrypt', cost: 4 }) }] })] }, { id: 'name', locks: [password({ accounts: [{ name: 'josh', hash: Bun.password.hashSync(PASSWORD, { algorithm: 'bcrypt', cost: 4 }) }] })] }];
/** Remembers each knock's token, for a door that doesn't ask for it. */
const forgetful = (operation: string): Break['door'] => { const all = new Map<string, string>(); return async (c, next) => { const r = await next(c.operation === operation && all.has(c.knock!) ? { ...c, credential: all.get(c.knock!)! } : c); if (r.body?.knockToken) all.set(r.body.knock.id, r.body.knockToken); return r; }; };
const answers = (fields: Record<string, string>, k: any, credential: string): Call => ({ operation: 'createKnockAnswer', world: 'landing', knock: k.id, credential, body: { askId: k.ask.id, fields } });
const no = (code: string, id: string) => problem(new CallError(code), id);
/** Changes the body of a good answer. */
const edit = (operations: string[], change: (body: any, c: Call) => void) => () => (c: Call, next: Next) => {
  const r = next(c); if (r.status >= 400 || !operations.includes(c.operation)) return r;
  const body = structuredClone(r.body); change(body, c); return { ...r, body };
};
const without = (...keys: (keyof Call)[]) => (c: Call) => Object.fromEntries(Object.entries(c).filter(([k]) => !keys.includes(k as keyof Call))) as unknown as Call;

/** Every `perception` in an answer, wherever it is. */
const sensed = (b: any, change: (p: Perception & Record<string, unknown>, of: any) => void) => { for (const x of [...(b.scene?.beings ?? b.beings ?? []), ...(b.items ?? [])]) change((x.perception ??= {}), x); };
const lacks = (c: Call, ...modules: string[]) => modules.every((m) => !(c.body as any)?.modules?.[m]);

/** Changes what a live visitor is sent, or keeps it back. */
const says = (change: (m: FromWorld) => FromWorld | FromWorld[] | undefined) => (real: LiveSessions): Partial<LiveSessions> => ({ connect: (channel, first) => real.connect({ ...channel, send: (m) => { for (const x of [change(m) ?? []].flat()) channel.send(x); } }, first) });
/** Changes what a live visitor sends, and what it is sent. */
const hears = (change: (m: any) => any, back: (m: FromWorld) => FromWorld = (m) => m) => (real: LiveSessions): Partial<LiveSessions> => ({ connect: (channel, first) => { const to = (d: string | Uint8Array) => (typeof d === 'string' ? JSON.stringify(change(JSON.parse(d))) : d); const l = real.connect({ ...channel, send: (m) => channel.send(back(m)) }, to(first)); return l && { ...l, receive: (d) => l.receive(to(d)) }; } });
/** Sends a megabyte a second beside the sound, so that whoever stops reading is soon behind, however much the connection holds. */
const heavy = (channel: Channel, change: Partial<Channel>): Channel => { const to = { ...channel, ...change }; return { ...to, media: (kind, at, bytes) => { to.media(kind, at, bytes); if (kind === 'sound') to.media('picture', at, new Uint8Array(20_000)); } }; };
/** Takes a pass that was refused, if this is what was wrong with it. */
const believes = (when: (c: Record<string, any>, typ?: string) => boolean): Break['call'] => () => (c, next) => {
  if (c.principal || c.operation !== 'createVisit' || c.credential?.split('.').length !== 3) return next(c); const p = decodeJwt(c.credential) as Record<string, any>; if (!when(p, decodeProtectedHeader(c.credential).typ)) return next(c);
  return next({ ...c, principal: { issuer: p.iss, subject: p.sub, clientId: p.client_id, scopes: [p.scope], invited: true, pass: { id: p.jti, givenAt: Date.now(), owner: p.owner, character: p.character, limits: { atOnce: p.limits?.atOnce, visitMinutes: p.limits?.visitMinutes } } } });
};
/** Changes what the host makes of a good pass. */
const reads = (change: (p: NonNullable<Call['principal']>, c: Call) => void, operation = 'createVisit'): Break['call'] => () => (c, next) => { if (!c.principal?.pass || c.operation !== operation) return next(c); const principal = structuredClone(c.principal); const call = { ...c, principal }; change(principal, call); return next(call); };
const breaks: Break[] = [
  { rule: 'WORLD-1', how: 'leaves the world out of its list', call: edit(['listWorlds'], (b) => { b.items = []; }) },
  { rule: 'WORLD-2', how: "doesn't say who may arrive", call: edit(['getWorld'], (b) => { delete b.access; }) },
  { rule: 'WORLD-2', how: 'says its language in a way no program can read', call: edit(['getWorld'], (b) => { b.languages = ['English, mostly']; }) },
  { rule: 'WORLD-5', how: "doesn't say it needs a lantern", night: true, call: edit(['getWorld'], (b) => { delete b.modules['com.example/lantern'].required; }) },
  { rule: 'WORLD-6', how: "gives another world's address", call: edit(['getWorld'], (b) => { b.url = 'https://claims.example/v1/worlds/landing'; }) },
  { rule: 'WORLD-6', how: 'lists it at another address', call: edit(['listWorlds'], (b) => { for (const w of b.items) w.url += '-2'; }) },
  { rule: 'WORLD-6', how: "doesn't tell a visit whose it is", call: edit(['createVisit', 'getVisit'], (b) => { delete (b.visit ?? b).worldUrl; }) },
  { rule: 'WORLD-9', how: 'lists it all the same', world: HIDDEN, call: edit(['listWorlds'], (b, c) => { b.items.push({ id: HIDDEN.id, url: `${c.base}/worlds/${HIDDEN.id}`, name: 'Hidden', description: '', open: true }); }) },
  { rule: 'WORLD-9', how: 'hides it behind an id anybody could guess', call: () => (c, next) => { const r = structuredClone(next(c)); if (c.operation === 'getWorld') r.body.listed = false; if (c.operation === 'listWorlds') r.body.items = []; return r; } },
  { rule: 'VISIT-1', how: 'demands to know the agent', call: () => (c, next, id) => (c.operation === 'createVisit' && !(c.body as any).agent ? no('invalid_request', id) : next(c)) },
  { rule: 'VISIT-2', how: 'agrees to anything', call: edit(['createVisit'], (b, c) => { Object.assign(b.visit.modules, (c.body as any).modules); }) },
  { rule: 'VISIT-4', how: 'lets everyone act', night: true, call: edit(['createVisit'], (b) => { b.visit.role = 'visitor'; }) },
  { rule: 'VISIT-5', how: 'ignores the key', call: () => (c, next) => next(c.operation === 'createVisit' ? without('idempotencyKey')(c) : c) },
  { rule: 'VISIT-6', how: 'takes a short key', call: () => (c, next) => next(c.operation === 'createVisit' && c.idempotencyKey ? { ...c, idempotencyKey: c.idempotencyKey.padEnd(30, 'x') } : c) },
  { rule: 'VISIT-6', how: 'gives the visit to whoever has the key', world: { access: 'invitation' }, options: { invitation: INVITATION }, call: () => { const seen = new Map<string, Reply>(); return (c, next) => { const k = c.operation === 'createVisit' ? c.idempotencyKey : undefined; if (!k) return next(c); if (!seen.has(k)) seen.set(k, next(c)); return seen.get(k)!; }; } },
  { rule: 'VISIT-7', how: "won't let anyone leave", call: () => (c, next, id) => (c.operation === 'endVisit' ? no('busy', id) : next(c)) },
  { rule: 'VISIT-8', how: 'calls leaving again an error', call: () => { const gone = new Set<string>(); return (c, next, id) => { if (c.operation !== 'endVisit') return next(c); if (gone.has(c.visit!)) return no('visit_ended', id); gone.add(c.visit!); return next(c); }; } },
  { rule: 'VISIT-9', how: "doesn't say why it ended", call: edit(['getVisit'], (b) => { delete b.endReason; }) },
  { rule: 'VISIT-10', how: 'shows the scene to somebody who left', call: () => { const last = new Map<string, Reply>(); return (c, next) => { const r = next(c); if (c.operation === 'createVisit' && r.status === 201) last.set(r.body.visit.id, { ...r, status: 200, body: r.body.scene }); return c.operation === 'getScene' && r.status === 410 ? last.get(c.visit!)! : r; }; } },
  { rule: 'VISIT-12', how: 'gives the wrong end', call: edit(['createVisit', 'getVisit'], (b) => { const v = b.visit ?? b; if (v.expiresAt) v.expiresAt = new Date(Date.parse(v.expiresAt) + 3_600_000).toISOString(); }) },
  { rule: 'VISIT-12', how: 'never puts the end off', call: () => { const at = new Map<string, string>(); return (c, next) => { const r = structuredClone(next(c)); if (c.operation === 'createVisit' && r.status === 201) at.set(r.body.visit.id, r.body.visit.expiresAt); if (c.operation === 'getVisit' && r.body.expiresAt) r.body.expiresAt = at.get(c.visit!); return r; }; } },
  { rule: 'VISIT-12', how: 'says 2 seconds and waits 600', call: edit(['getWorld', 'createVisit', 'getVisit'], (b) => { const v = b.visit ?? b; if (v.idleTimeoutSeconds) v.idleTimeoutSeconds = 2; if (v.expiresAt) v.expiresAt = new Date(Date.parse(v.expiresAt) - 598_000).toISOString(); }) },
  { rule: 'VISIT-13', how: 'takes a visitor at its word', call: edit(['getScene', 'listEvents'], (b) => { for (const x of [...(b.beings ?? []), ...(b.items ?? []).map((e: any) => e.source)]) if (x.owner) x.ownerVerified = true; }) },
  { rule: 'VISIT-13', how: 'takes its word only in what was said', call: edit(['listEvents'], (b) => { for (const e of b.items) if (e.type === 'speech' && e.source.owner) e.source.ownerVerified = true; }) },
  { rule: 'VISIT-14', how: 'forgets who came before', world: KEEPS, call: () => (c, next) => { const { returnToken: _, ...body } = (c.body ?? {}) as any; return next(c.operation === 'createVisit' ? { ...c, body } : c); } },
  { rule: 'VISIT-14', how: 'goes by the name', world: KEEPS, call: edit(['createVisit'], (b, c) => { b.visit.characterId = `chr_${(c.body as any).character.name}`; }) },
  { rule: 'VISIT-14', how: "turns away a token it doesn't know", world: KEEPS, call: () => (c, next, id) => ((c.body as any)?.returnToken?.startsWith('xxx') ? no('unauthorized', id) : next(c)) },
  { rule: 'VISIT-14', how: 'takes a token from another owner', world: KEEPS, options: { invitation: INVITATION }, call: () => { const ids = new Map<string, string>(); return (c, next) => { const r = structuredClone(next(c)); if (c.operation !== 'createVisit' || r.status !== 201) return r; const id = ids.get((c.body as any).returnToken); if (id) r.body.visit.characterId = id; ids.set(r.body.returnToken, r.body.visit.characterId); return r; }; } },
  { rule: 'VISIT-14', how: 'says it keeps nothing', world: KEEPS, call: edit(['getWorld'], (b) => { b.ruleCard.retention = 'nothing'; }) },
  { rule: 'SCENE-1', how: 'says nothing about the place', call: edit(['getScene'], (b) => { b.summary = ' '; }) },
  { rule: 'SCENE-2', how: 'offers a visitor nothing', call: edit(['createVisit'], (b) => { b.scene.menu.items = []; }) },
  { rule: 'SCENE-2', how: "doesn't tell audience why", night: true, call: edit(['createVisit'], (b) => { delete b.scene.menu.emptyReason; }) },
  { rule: 'VISIT-2', how: 'offers talking to somebody without speech', call: edit(['createVisit'], (b) => { b.scene.menu.items.push({ number: 99, text: 'Say hello', action: { verb: 'say', arguments: { text: 'Hello' } } }); }) },
  { rule: 'VISIT-2', how: 'offers it on a being', call: edit(['getScene'], (b) => { b.beings?.[0]?.verbs?.push({ verb: 'say' }); }) },
  { rule: 'SCENE-5', how: 'gives a place to follow from that is too late', call: edit(['getScene'], (b) => { b.lastEventId = `evt_${Number(b.lastEventId.slice(4)) + 1}`; }) },
  { rule: 'SAFE-9', how: 'takes any name', call: () => { const names = new Map<string, string>(); return (c, next) => { const b = c.body as any; const name = b?.character?.name; if (c.operation !== 'createVisit' || typeof name !== 'string') return next(c); const r = structuredClone(next({ ...c, body: { ...b, character: { ...b.character, name: 'Checker' } } })); if (r.status === 201) { names.set(r.body.visit.id, name); r.body.visit.characterName = name; } return r; }; } },
  { rule: 'SAFE-9', how: 'shows everybody any look', call: () => { let look = ''; return (c, next) => { const b = c.body as any; const d = b?.character?.look?.description; if (d) look = d; const r = structuredClone(next(d ? { ...c, body: { ...b, character: { name: b.character.name } } } : c)); if (c.operation === 'getScene' && look && r.body.beings?.[0]) r.body.beings[0].description = look; return r; }; } },
  { rule: 'ACTION-1', how: 'takes the number and ignores the menu', call: () => { const now = new Map<string, any>(); return (c, next) => { const b = c.body as any; const m = now.get(c.visit!); const r = next(c.operation === 'createAction' && b?.menuId && m ? { ...c, body: { menuId: m.id, item: Math.min(b.item, m.items.length) } } : c); const menu = r.body?.scene?.menu ?? r.body?.menu; if (menu) now.set(c.visit ?? r.body.visit.id, menu); return r; }; } },
  { rule: 'ACTION-2', how: 'says it did something it never heard of', call: edit(['createAction'], (b) => { if (b.code === 'unsupported_action') { b.status = 'done'; delete b.code; } }) },
  { rule: 'ACTION-3', how: 'counts a repeat again', call: () => { const seen = new Set<string>(); return (c, next) => { if (c.operation === 'createAction' && c.idempotencyKey) { if (seen.has(c.idempotencyKey)) next({ ...c, idempotencyKey: crypto.randomUUID() }); seen.add(c.idempotencyKey); } return next(c); }; } },
  { rule: 'ACTION-3', how: 'ignores the key', call: () => (c, next) => next(c.operation === 'createAction' ? without('idempotencyKey')(c) : c) },
  { rule: 'ACTION-4', how: 'gives the first answer to a different question', call: () => { const seen = new Map<string, Reply>(); return (c, next) => { const r = next(c); if (c.operation !== 'createAction' || !c.idempotencyKey) return r; if (r.status === 409) return seen.get(c.idempotencyKey)!; seen.set(c.idempotencyKey, r); return r; }; } },
  { rule: 'ACTION-7', how: 'gives audience some other reason', night: true, call: edit(['createAction'], (b) => { if (b.code === 'audience_only') b.code = 'not_permitted'; }) },
  { rule: 'ACTION-8', how: 'forgets what was done', call: () => (c, next, id) => (c.operation === 'getAction' ? no('not_found', id) : next(c)) },
  { rule: 'EVENT-1', how: "doesn't say who spoke", call: edit(['listEvents'], (b) => { for (const e of b.items) delete e.source; }) },
  { rule: 'EVENT-2', how: 'gives the newest first', call: edit(['listEvents'], (b) => { b.items.reverse(); }) },
  { rule: 'EVENT-2', how: 'starts again whatever the visitor asks for', call: () => (c, next) => next(c.operation === 'listEvents' && c.limit === 100 ? { ...c, cursor: 'evt_0' } : c) },
  { rule: 'CONNECT-2', how: 'answers differently the second time', call: () => { let n = 0; return (c, next, id) => (c.world === 'never-was' && n++ % 2 ? no('unauthorized', id) : next(c)); } },
  { rule: 'CONNECT-3', how: 'ends the visit with the connection', follow: (real) => (c, to, id) => { const f = real.follow(c, to, id); return { ...f, stop: () => { f.stop(); real.remove(c.visit!); } }; } },
  { rule: 'CONNECT-4', how: 'makes up a code', call: () => (c, next) => { const r = next(c); return r.body?.code === 'not_found' ? { ...r, body: { ...r.body, code: 'nope' } } : r; } },
  { rule: 'CONNECT-4', how: 'gives another request id', call: () => (c, next) => { const r = next(c); return r.status >= 400 ? { ...r, body: { ...r.body, requestId: 'req_other' } } : r; } },
  { rule: 'CONNECT-5', how: 'writes the time in words', call: edit(['createVisit'], (b) => { b.scene.createdAt = 'yesterday'; }) },
  { rule: 'SAFE-4', how: 'takes any token', call: () => { const of = new Map<string, string>(); return (c, next) => { const r = next(c.visit && of.has(c.visit) ? { ...c, credential: of.get(c.visit) } : c); if (c.operation === 'createVisit' && r.status === 201) of.set(r.body.visit.id, r.body.accessToken); return r; }; } },
  { rule: 'SAFE-8', how: "turns away what it doesn't know", call: () => (c, next, id) => (c.operation === 'createVisit' && 'comingLater' in (c.body as object) ? no('invalid_request', id) : next(c)) },
  { rule: 'SPEECH-1', how: "doesn't say how much is left", call: edit(['createAction'], (b) => { delete b.remainingAllowance; }) },
  { rule: 'SPEECH-2', how: 'cuts it short', call: () => (c, next) => { const b = structuredClone(c.body) as any; if (typeof b?.arguments?.text === 'string') b.arguments.text = b.arguments.text.slice(0, 400).trim(); return next({ ...c, body: b }); } },
  { rule: 'INTENTS-6', how: 'cuts it short', call: () => (c, next) => { const b = structuredClone(c.body) as any; if (b?.verb === 'try') b.arguments.text = b.arguments.text.slice(0, 400); return next({ ...c, body: b }); } },
  { rule: 'SIGHT-1', how: 'leaves out who can be seen', library: true, call: edit(['createVisit'], (b) => sensed(b, (p) => { delete p.visibility; })) },
  { rule: 'VISIT-2', how: 'tells somebody without sight', library: true, call: edit(['createVisit'], (b, c) => { if (lacks(c, 'sight')) sensed(b, (p) => { p.visibility = 'in_view'; }); }) },
  { rule: 'HEARING-1', how: 'leaves out who can be heard', library: true, call: edit(['createVisit'], (b) => sensed(b, (p) => { delete p.audibility; })) },
  { rule: 'VISIT-2', how: 'tells somebody without hearing', library: true, call: edit(['createVisit'], (b, c) => { if (lacks(c, 'hearing')) sensed(b, (p) => { p.audibility = 'clear'; }); }) },
  { rule: 'VISIT-2', how: 'tells somebody with no senses how near things are', library: true, call: edit(['createVisit'], (b, c) => { if (lacks(c, 'hearing', 'sight')) sensed(b, (p) => { p.distance = 'near'; }); }) },
  { rule: 'BODY-1', how: 'forgets the tail', library: true, call: edit(['createVisit'], (b) => { b.visit.bodyFit = b.visit.bodyFit?.filter((f: any) => f.part !== 'tail'); }) },
  { rule: 'BODY-2', how: 'wants a body', library: true, call: () => (c, next, id) => (c.operation === 'createVisit' && !(c.body as any).body ? no('invalid_request', id) : next(c)) },
  { rule: 'BODY-3', how: 'lets in a body that hangs from itself', library: true, call: () => (c, next) => { const b = structuredClone(c.body) as any; if (b?.body?.anchors?.neck) delete b.body; return next({ ...c, body: b }); } },
  { rule: 'POSITIONS-1', how: "doesn't say where zero is", radio: true, call: edit(['getWorld'], (b) => { delete b.modules.positions.frame.origin; }) },
  { rule: 'POSITIONS-1', how: 'puts somebody outside', radio: true, call: edit(['createVisit'], (b) => { b.scene.self.placement.position[0] = 40; }) },
  { rule: 'POSITIONS-2', how: "doesn't say which way you face", radio: true, call: edit(['createVisit'], (b) => { delete b.scene.self.placement.headingDegrees; }) },
  { rule: 'POSITIONS-2', how: "leaves out where somebody in view is", radio: true, call: edit(['createVisit'], (b) => { for (const x of b.scene.beings) delete x.placement; }) },
  { rule: 'AVATAR-1', how: 'shows an avatar to somebody without the module', dressed: true, call: edit(['createVisit'], (b, c) => { for (const x of b.scene.beings ?? []) if (lacks(c, 'avatar') && x.role === 'visitor') x.avatar = { source: 'own' }; }) },
  { rule: 'AVATAR-1', how: 'keeps quiet about what became of yours', dressed: true, call: edit(['createVisit'], (b) => { delete b.visit.avatar; }) },
  { rule: 'AVATAR-2', how: 'lets in somebody with a file it could not read', dressed: true, call: () => (c, next) => { const r = next(c); return c.file && r.body?.code === 'avatar_refused' ? next(without('file')(c)) : r; } },
  { rule: 'AVATAR-2', how: 'takes a file with no words', dressed: true, call: () => (c, next) => next(c.file && !(c.body as any).character.look ? { ...c, body: { ...(c.body as any), character: { ...(c.body as any).character, look: { description: 'Something.' } } } } : c) },
  { rule: 'AVATAR-3', how: 'passes over a link', dressed: true, call: () => (c, next) => { const r = next(c); return c.file && /link/.test(r.body?.detail ?? '') ? next({ ...without('file')(c), body: { ...(c.body as any), avatar: { wear: 'fox' } } }) : r; } },
  { rule: 'AVATAR-4', how: 'hands on the file as it came', dressed: true, call: () => { let sent: Uint8Array | undefined; return (c, next) => { const r = next(c); if (c.file && r.status === 201) { sent = c.file; const body = structuredClone(r.body); Object.assign(body.visit.avatar, { bytes: sent.length, sha256: new Bun.CryptoHasher('sha256').update(sent).digest('hex') }); return { ...r, body }; } return c.operation === 'getAvatar' && r.file ? { ...r, file: sent! } : r; }; } },
  { rule: 'AVATAR-4', how: 'gives another file than it says', dressed: true, call: () => (c, next) => { const r = next(c); return r.file ? { ...r, file: r.file.slice(0, -4) } : r; } },
  { rule: 'AVATAR-5', how: 'lets in a giant', dressed: true, call: edit(['createVisit'], (b, c) => { const h = (c.body as any).avatar?.heightMeters; if (h) b.visit.avatar.heightMeters = h; }) },
  { rule: 'AVATAR-5', how: "doesn't say what it changed", dressed: true, call: edit(['createVisit'], (b) => { delete b.visit.avatar?.note; }) },
  { rule: 'AVATAR-6', how: 'gives it to anybody', dressed: true, call: () => { let last: Reply | undefined; return (c, next) => { const r = next(c); if (c.operation !== 'getAvatar') return r; if (r.file) last = r; return last ?? r; }; } },
  { rule: 'AVATAR-6', how: 'still has it once they have left', dressed: true, call: () => { let last: Reply | undefined; return (c, next) => { const r = next(c); if (c.operation !== 'getAvatar') return r; if (r.file) last = r; return r.status === 404 ? last ?? r : r; }; } },
  { rule: 'AVATAR-9', how: 'loses the bones', dressed: true, call: edit(['createVisit'], (b) => { delete b.visit.avatar?.rig; }) },
  { rule: 'AVATAR-9', how: 'says that there are bones which are not in the file', dressed: true, call: edit(['createVisit'], (b) => { b.visit.avatar?.rig?.bones.push('tail'); }) },
  { rule: 'PLACES-1', how: 'tells somebody without the module', world: PLACES, call: edit(['createVisit'], (b, c) => { if (lacks(c, 'places')) b.scene.things[0].leadsTo = { url: 'https://other.example/v1/worlds/x' }; }) },
  { rule: 'PLACES-1', how: 'leads back to itself', world: PLACES, call: edit(['createVisit'], (b, c) => { if (!lacks(c, 'places')) b.scene.things[0].leadsTo = { url: b.visit.worldUrl }; }) },
  { rule: 'POSITIONS-3', how: 'places things for somebody without the module', radio: true, call: edit(['createVisit'], (b, c) => { if (lacks(c, 'positions')) b.scene.self.placement = { position: [0, 0, 0] }; }) },
  { rule: 'POSITIONS-3', how: 'places somebody out of sight', library: true, world: undefined, call: edit(['getWorld', 'createVisit'], (b, c) => { if (b.modules) b.modules.positions = { version: '0.1' }; else if (!lacks(c, 'positions')) for (const x of b.scene.beings) x.placement = { position: [0, 0, 0] }; }) },
  { rule: 'POSITIONS-3', how: 'places somebody out of sight for a visitor without sight', library: true, call: edit(['getWorld', 'createVisit'], (b, c) => { if (b.modules) b.modules.positions = { version: '0.1' }; else if (lacks(c, 'sight') && !lacks(c, 'positions')) for (const x of b.scene.beings) x.placement = { position: [0, 0, 0] }; }) },
  { rule: 'POSITIONS-4', how: 'takes left for right', radio: true, call: edit(['createVisit'], (b) => { for (const x of [b.scene.self, ...b.scene.beings, ...b.scene.things]) if (x.placement) x.placement.position[0] *= -1; }) },
  { rule: 'LIVE-1', how: 'takes a ticket twice', radio: true, call: () => { const first = new Map<string, string>(); return (c, next) => { if (c.operation !== 'createLiveSession' || !c.credential) return next(c); const again = first.has(c.credential); first.set(c.credential, c.visit!); return next(again ? { ...c, credential: next({ operation: 'createLiveTicket', world: c.world!, visit: c.visit!, live: c.visit! }).body.ticket } : c); }; } },
  { rule: 'LIVE-1', how: "takes somebody else's ticket", radio: true, call: () => { const all = new Set<string>(); return (c, next) => { const r = next(c); if (c.operation === 'createLiveTicket' && r.status === 201) all.add(r.body.ticket); if (c.operation !== 'createLiveSession' || r.status !== 401 || !all.delete(c.credential!)) return r; return next({ ...c, credential: next({ operation: 'createLiveTicket', world: c.world!, visit: c.visit!, live: c.visit! }).body.ticket }); }; } },
  { rule: 'LIVE-1', how: 'makes tickets that last an hour', radio: true, call: edit(['createLiveTicket'], (b) => { b.expiresAt = new Date(Date.now() + 3_600_000).toISOString(); }) },
  { rule: 'LIVE-1', how: 'lets a connectToken in twice', radio: true, live: (real) => { const used = new Set<string>(); return { connect: (channel, first) => { const l = real.connect(channel, first); const k = String(first); if (l) used.add(k); else if (used.has(k)) channel.send({ type: 'connected', remainingSeconds: 900 }); return l ?? (used.has(k) ? { receive() {}, lost() {} } : undefined); } }; } },
  { rule: 'LIVE-2', how: 'keeps the same resumeToken', radio: true, call: () => { const first = new Map<string, string>(); const now = new Map<string, string>(); return (c, next) => { const b = c.body as any; const r = next(c.operation === 'createLiveSession' && b.resumeToken && now.has(c.visit!) ? { ...c, body: { ...b, resumeToken: now.get(c.visit!) } } : c); if (c.operation !== 'createLiveSession' || r.status !== 201) return r; now.set(c.visit!, r.body.resumeToken); if (!first.has(c.visit!)) first.set(c.visit!, r.body.resumeToken); return { ...r, body: { ...r.body, resumeToken: first.get(c.visit!) } }; }; } },
  { rule: 'LIVE-2', how: 'takes an old resumeToken', radio: true, call: () => { const now = new Map<string, string>(); return (c, next) => { const b = c.body as any; const r = next(c.operation === 'createLiveSession' && b.resumeToken && now.has(c.visit!) ? { ...c, body: { ...b, resumeToken: now.get(c.visit!) } } : c); if (c.operation === 'createLiveSession' && r.status === 201) now.set(c.visit!, r.body.resumeToken); return r; }; } },
  { rule: 'LIVE-3', how: 'does a live action again over HTTP', radio: true, live: hears((m) => (m.type === 'action' ? { ...m, idempotencyKey: `live-${m.idempotencyKey}` } : m), (m) => ('idempotencyKey' in m && m.idempotencyKey ? { ...m, idempotencyKey: m.idempotencyKey.replace(/^live-/, '') } : m)) },
  { rule: 'LIVE-3', how: 'says something else live', radio: true, live: says((m) => (m.type === 'action' && m.action.code === 'unsupported_action' ? { ...m, action: { ...m.action, code: 'not_permitted' } } : m)) },
  { rule: 'LIVE-3', how: "doesn't count live actions", radio: true, ...(() => { let live = 0; return { live: hears((m) => { if (m.type === 'action') live++; return m; }), call: () => (c: Call, next: Next) => { const r = next(c); return r.rate ? { ...r, rate: { ...r.rate, remaining: r.rate.remaining + live } } : r; } }; })() },
  { rule: 'LIVE-4', how: 'forgets what happened during a break', radio: true, live: hears((m) => { if (m.type !== 'connect') return m; const { lastEventId: _, ...rest } = m; return rest; }) },
  { rule: 'LIVE-4', how: 'leaves one event out', radio: true, live: (real) => { let n = 0; return says((m) => (m.type === 'event' && ++n === 2 ? undefined : m))(real); } },
  { rule: 'LIVE-4', how: 'sends events in twos, the later first', radio: true, live: (real) => { let held: FromWorld | undefined; return says((m) => { if (m.type !== 'event') return m; const was = held; held = was ? undefined : m; return was ? [m, was] : undefined; })(real); } },
  { rule: 'LIVE-5', how: 'sends sound to everybody', radio: true, call: () => (c, next) => { if (c.operation !== 'createLiveSession') return next(c); const asked = (c.body as any).audioLayouts; const r = next(asked ? c : { ...c, body: { ...(c.body as object), audioLayouts: ['mono'] } }); if (r.status !== 201 || asked) return r; const { audioTracks: _, ...body } = r.body; return { ...r, body }; } },
  { rule: 'LIVE-5', how: 'promises pictures to somebody without sight', radio: true, call: edit(['createLiveSession'], (b, c) => { const { video } = c.body as any; if (video) b.video = video; }) },
  { rule: 'LIVE-5', how: 'sends a picture to somebody without sight', radio: true, live: says((m) => (m.type === 'problem' ? { type: 'still', jpeg: '/9j/' } : m)) },
  { rule: 'LIVE-5', how: 'promises one ear two channels', radio: true, call: edit(['createLiveSession'], (b) => { for (const x of b.audioTracks ?? []) x.layout = 'binaural'; }) },
  { rule: 'LIVE-5', how: 'sends one ear two channels', radio: true, live: (real) => ({ connect: (channel, first) => real.connect({ ...channel, media: (kind, at, bytes) => channel.media(kind, at, kind === 'sound' ? new Uint8Array(bytes.length * 2) : bytes) }, first) }) },
  { rule: 'LIVE-7', how: 'leaves events out when somebody falls behind', radio: true, live: (real) => ({ connect: (channel, first) => real.connect(heavy(channel, { send: (m) => { if (m.type !== 'event' || channel.waiting() < 100_000) channel.send(m); } }), first) }) },
  { rule: 'LIVE-7', how: 'ends the session of somebody who falls behind', radio: true, live: (real) => ({ connect: (channel, first) => real.connect(heavy(channel, { media: (kind, at, bytes) => { if (channel.waiting() > 100_000) { channel.send({ type: 'ended', reason: 'stopped', text: 'You are too slow.' }); channel.close(); } else channel.media(kind, at, bytes); } }), first) }) },
  { rule: 'LIVE-8', how: 'shows nobody who listens', radio: true, call: edit(['getScene'], (b) => { for (const x of b.beings ?? []) delete x.listening; }) },
  { rule: 'LIVE-8', how: 'passes a model off as a person', radio: true, call: edit(['getScene'], (b) => { for (const x of b.beings ?? []) if (x.listening) x.listening = { listener: 'person' }; }) },
  { rule: 'LIVE-8', how: 'goes on showing somebody who stopped', radio: true, call: () => { const seen = new Map<string, object>(); return edit(['getScene'], (b) => { for (const x of b.beings ?? []) { if (x.listening) seen.set(x.id, x.listening); else if (seen.has(x.id)) x.listening = seen.get(x.id); } })(); } },
  { rule: 'LIVE-9', how: 'starts the clock again after a break', radio: true, live: says((m) => (m.type === 'connected' ? { ...m, remainingSeconds: 900 } : m)) },
  { rule: 'LIVE-9', how: 'goes on after the visit', radio: true, live: () => ({ over: () => {} }) },
  { rule: 'LIVE-9', how: "doesn't say why it ended", radio: true, live: says((m) => (m.type === 'ended' ? undefined : m)) },
  { rule: 'LIVE-9', how: 'goes on past its end', radio: true, call: edit(['createLiveSession'], (b) => { b.limits.maxSeconds = 2; }), live: says((m) => (m.type === 'connected' ? { ...m, remainingSeconds: 2 } : m)), options: { patienceSeconds: 2 } },
  { rule: 'LIVE-10', how: 'takes any number of messages', radio: true, host: { live: { messagesPerSecond: 1e9 } } },
  { rule: 'LIVE-10', how: 'ends everybody together', radio: true, live: (real) => { const all = new Set<Channel>(); return { connect: (channel, first) => { all.add(channel); return real.connect({ ...channel, send: (m) => { channel.send(m); if (m.type === 'ended' && m.reason === 'flooded') for (const c of all) c.close(); } }, first); } }; } },
  { rule: 'HOME-1', how: 'has a home, and lets in only by invitation', home: true, world: { access: 'invitation' }, call: reads((p) => { p.invited = false; }) },
  { rule: 'HOME-1', how: 'goes by the name they gave', home: true, call: reads((p, c) => { p.pass!.character!.name = (c.body as any).character.name; }) },
  { rule: 'HOME-1', how: "doesn't vouch for a friend", home: true, call: edit(['getScene', 'listEvents'], (b) => { for (const x of [...(b.beings ?? []), ...(b.items ?? []).map((e: any) => e.source)]) if (x.owner) x.ownerVerified = false; }) },
  { rule: 'HOME-2', how: 'checks no signature', home: true, call: believes((c) => c.aud.endsWith('/landing') && c.iss.endsWith('/checker')) }, { rule: 'HOME-2', how: 'takes a token of any type', home: true, call: believes((_, typ) => typ === 'JWT') },
  { rule: 'HOME-2', how: "takes anybody's home for its own", home: true, call: believes((c) => !c.iss.endsWith('/checker')) },
  { rule: 'HOME-3', how: 'takes a pass for another world', home: true, call: believes((c) => c.aud.endsWith('/landing-2')) }, { rule: 'HOME-3', how: 'takes a pass for the whole host', home: true, call: believes((c) => c.aud.endsWith('/v1')) },
  { rule: 'HOME-4', how: 'takes a pass that has run out', home: true, call: believes((c) => c.exp < Date.now() / 1000) }, { rule: 'HOME-4', how: 'takes a pass from the future', home: true, call: believes((c) => c.iat > Date.now() / 1000 + 30) },
  { rule: 'HOME-4', how: 'takes a pass that lasts an hour', home: true, call: believes((c) => c.exp - c.iat > 3000) }, { rule: 'HOME-4', how: "takes a pass that doesn't say when", home: true, call: believes((c) => c.iat === undefined) },
  { rule: 'HOME-5', how: 'lets somebody in who may only remove', home: true, call: reads((p) => { p.scopes = ['visits:create']; p.pass!.character ??= { id: 'x', name: 'X' }; }) }, { rule: 'HOME-5', how: 'removes with a pass for arriving', home: true, call: reads((p) => { p.scopes = ['visits:end']; }, 'createRemoval') },
  { rule: 'HOME-5', how: "lets a pass read somebody's visit", home: true, call: reads((p) => { delete p.pass; p.scopes = ['visits:read']; }, 'getVisit') },
  { rule: 'HOME-6', how: 'says removed, and does nothing', home: true, call: () => (c, next, id) => (c.operation === 'createRemoval' ? { status: 200, requestId: id, body: { ...(c.body as object), endedVisits: 2 } } : next(c)) },
  { rule: 'HOME-6', how: 'shows everybody out', home: true, call: () => { const all: Call[] = []; return (c, next) => { const r = next(c); if (c.operation === 'createVisit' && r.status === 201) all.push({ operation: 'endVisit', world: c.world!, visit: r.body.visit.id, credential: r.body.accessToken }); if (c.operation === 'createRemoval') all.forEach(next); return r; }; } },
  { rule: 'HOME-6', how: 'still takes passes from before', home: true, call: reads((p) => { p.pass!.givenAt = Date.now() + 1; }) }, { rule: 'HOME-6', how: 'never lets them back', home: true, call: () => { const out = new Set<string>(); return (c, next, id) => { if (c.operation === 'createRemoval') out.add((c.body as any).subject); return c.operation === 'createVisit' && out.has(c.principal?.subject ?? '') ? no('unauthorized', id) : next(c); }; } },
  { rule: 'HOME-7', how: 'takes a pass twice', home: true, call: reads((p) => { p.pass!.id = crypto.randomUUID(); }) }, { rule: 'HOME-7', how: 'loses a visit whose answer was lost', home: true, call: () => (c, next) => { const { idempotencyKey: _, ...rest } = c; return next(rest); } },
  { rule: 'HOME-7', how: "doesn't count a pass that came with a repeat", home: true, call: () => { const seen = new Set<string>(); return (c, next) => { const again = c.idempotencyKey !== undefined && seen.has(c.idempotencyKey); if (c.idempotencyKey) seen.add(c.idempotencyKey); return next(again && c.principal?.pass ? { ...c, principal: { ...c.principal, pass: { ...c.principal.pass, id: crypto.randomUUID() } } } : c); }; } },
  { rule: 'HOME-8', how: "doesn't count who is inside", home: true, call: reads((p) => { delete p.pass!.limits!.atOnce; }) }, { rule: 'HOME-8', how: "doesn't say when time is up", home: true, call: reads((p) => { delete p.pass!.limits!.visitMinutes; }) },
  { rule: 'HOME-8', how: "takes no notice of a limit it doesn't know", home: true, call: believes((c) => Object.keys(c.limits ?? {}).some((k) => k.includes('/'))) }, { rule: 'HOME-8', how: 'counts visits that are over', home: true, call: () => { let n = 0; return (c, next, id) => { if (c.operation !== 'createVisit') return next(c); if (n && c.principal?.pass) return no('too_many_visits', id); const r = next(c); n += Number(r.status === 201); return r; }; } },
  { rule: 'WORLD-10', how: 'tells anybody what it is like', world: { veiled: true }, call: edit(['getWorld'], (b) => { b.description = 'A ferry landing, in the evening.'; }) },
  { rule: 'WORLD-10', how: 'tells nobody, even inside', world: { veiled: true }, call: () => (c, next) => next(c.operation === 'getWorld' ? without('credential')(c) : c) },
  { rule: 'WORLD-10', how: 'says it in the list', world: { veiled: true }, call: edit(['listWorlds'], (b) => { for (const w of b.items) w.description = 'A ferry landing, in the evening.'; }) },
  { rule: 'KNOCK-7', how: 'has a door that is another file than it says', drawn: true, knocks: async (c, next) => { const r = await next(c); return c.operation === 'getDoor' ? { ...r, body: { ...r.body, model: { ...r.body.model, sha256: '0'.repeat(64) } } } : r; } },
  { rule: 'KNOCK-7', how: 'has a door at an address of somebody else', drawn: true, knocks: async (c, next) => { const r = await next(c); return c.operation === 'getDoor' ? { ...r, body: { ...r.body, model: { ...r.body.model, url: 'https://other.example/door.glb' } } } : r; } },
  { rule: 'KNOCK-1', how: 'has no door, since it is open anyway', knocks: async (c, next) => (c.operation === 'getDoor' ? no('not_found', 'req_none') : next(c)) },
  { rule: 'KNOCK-1', how: "doesn't hear a knock where it takes an invitation", world: { access: 'invitation' }, knocks: async (c, next) => (c.operation === 'createKnock' ? no('not_found', 'req_none') : next(c)) },
  { rule: 'KNOCK-2', how: 'says it is locked, and is not', knocks: async (c, next) => { const r = structuredClone(await next(c)); if (c.operation === 'getDoor') r.body.locked = true; return r; } },
  { rule: 'KNOCK-2', how: 'turns away whoever asks, and lets in whoever does not', knocks: async (c, next) => { const r = await next(c); return c.operation === 'createKnock' ? { ...r, body: { knock: { status: 'refused', reason: 'turned_away', message: 'No.' } } } : r; } },
  { rule: 'KNOCK-2', how: 'says to come in, and is closed', world: { open: false }, knocks: async (c, next) => { const r = await next(c); return c.operation === 'createKnock' ? { ...r, body: { knock: { status: 'open' } } } : r; } },
  { rule: 'KNOCK-3', how: 'says no, and not why', world: { access: 'invitation' }, knocks: async (c, next) => { const r = structuredClone(await next(c)); delete r.body?.knock?.reason; return r; } },
  { rule: 'KNOCK-3', how: 'has another word for it at the door', world: { open: false }, knocks: async (c, next) => { const r = structuredClone(await next(c)); if (r.body?.knock?.reason) r.body.knock.reason = 'turned_away'; return r; } },
  { rule: 'KNOCK-4', how: "doesn't care what they can do", door: async (c, next) => { if (c.operation !== 'createKnock') return next(c); const { can: _, ...body } = c.body as Record<string, unknown>; return next({ ...c, body }); } },
  { rule: 'KNOCK-5', how: 'says it forgot, and did not', door: async (c, next) => (c.operation === 'endKnock' && (await next({ ...c, operation: 'getKnock' })).status === 200 ? { requestId: 'req_none', status: 204 } : next(c)) },
  { rule: 'KNOCK-5', how: 'lets anybody take back a knock', door: forgetful('endKnock') },
  ...([['used before', /used before/], ['for another world', /another address/], ['that is old', /another time/], ['that somebody else signed', /not signed/]] as const).map(([what, why]) => ({ rule: 'SEAL-1', how: `takes a proof ${what}`, seals: (w: string) => why.test(w) })),
  { rule: 'SEAL-2', how: 'never knows them again', world: KEEPS, call: () => (c, next) => next(without('seal')(c)) },
  { rule: 'SEAL-2', how: 'takes every seal for the same one', world: KEEPS, call: () => (c, next) => next(c.seal ? { ...c, seal: 'the-same' } : c) },
  { rule: 'SEAL-3', how: 'lets in anybody with a seal', world: { access: 'invitation' }, call: () => (c, next) => next(c.seal && !c.credential ? { ...c, credential: INVITATION } : c) },
  { rule: 'SEAL-3', how: 'thinks a seal says who the owner is', call: () => (c, next) => next(c.seal ? { ...c, credential: INVITATION } : c) },
  { rule: 'SEAL-4', how: 'lets the whole family use it', once: true, call: () => (c, next) => next(c.seal ? { ...c, seal: 'the-same' } : c) },
  { rule: 'SEAL-4', how: 'forgets whose it is', once: true, world: { access: 'invitation' }, call: () => (c, next) => next(c.credential ? c : without('seal')(c)) },
  { rule: 'DOOR-1', how: 'asks for something it never listed', door: async (c, next) => { const r = structuredClone(await next(c)); if (c.operation === 'getDoor') r.body.ways[1].locks.shift(); return r; } },
  { rule: 'DOOR-2', how: 'opens to anybody', door: async (c, next) => { const r = await next(c); if (c.operation !== 'createKnock' || r.body?.knock?.wayId !== 'code') return r; return { ...r, body: { ...r.body, knock: (await next(answers({ code: CODE }, r.body.knock, r.body.knockToken))).body } }; } },
  { rule: 'DOOR-2', how: 'opens when one of two locks does', options: { door: { way: 'two', answers: RIGHT } }, door: async (c, next) => { if (c.operation === 'getDoor') { const r = structuredClone(await next(c)); r.body.ways = r.body.ways.slice(1); return r; } const r = await next(c); return r.body?.ask?.fields?.[1]?.name === 'password' && !r.body.ask.problem ? next(answers(RIGHT, r.body, c.credential!)) : r; } },
  { rule: 'DOOR-3', how: "doesn't ask whose a knock is", door: forgetful('getKnock') }, { rule: 'DOOR-3', how: 'takes an answer from anybody', door: forgetful('createKnockAnswer') },
  { rule: 'DOOR-4', how: 'takes any answer', door: (c, next) => next(c.operation === 'createKnockAnswer' ? { ...c, body: { ...(c.body as object), fields: RIGHT } } : c) },
  { rule: 'DOOR-4', how: 'lets them guess for ever', door: (() => { let last: Reply; return async (c, next) => { const r = await next(c); if (r.body?.status === 'waiting') last = r; return r.body?.status === 'refused' ? last : r; }; })() },
  { rule: 'DOOR-4', how: 'says that the name was right', options: { door: { answers: RIGHT } }, door: async (c, next) => { const r = structuredClone(await next(c)); if (c.operation === 'getDoor') r.body.ways = r.body.ways.slice(2); if ((c.body as any)?.fields?.name === 'josh' && r.body?.ask) r.body.ask.problem = 'The password is wrong.'; return r; } },
  { rule: 'DOOR-5', how: 'gives an entry for an hour', door: async (c, next) => { const r = structuredClone(await next(c)); if (r.body?.entryExpiresAt) r.body.entryExpiresAt = new Date(Date.now() + 3_600_000).toISOString(); return r; } },
  { rule: 'DOOR-5', how: 'takes an entry twice', door: true, call: () => { const seen = new Map<string, Reply>(); return (c, next) => { const r = next(c); if (c.operation !== 'createVisit' || !c.credential) return r; if (r.status === 201) seen.set(c.credential, r); return r.status === 401 ? seen.get(c.credential) ?? r : r; }; } },
  { rule: 'DOOR-5', how: 'loses a visit whose answer was lost', door: true, call: () => (c, next) => next(without('idempotencyKey')(c)) },
  { rule: 'DOOR-5', how: 'lets somebody else in than who knocked', door: true, call: edit(['createVisit'], (b, c) => { b.visit.characterName = (c.body as any).character.name; }) },
  { rule: 'INTENTS-2', how: "doesn't stop", call: () => (c, next) => next(c.operation === 'stopAction' ? { ...c, operation: 'getAction' } : c) },
];

const radio = (world: Partial<Game['world']> = {}) => { const r = radioRoom({ pace: 0.05 }); Object.assign(r.world, world); return r; };
async function on<T>(b: Omit<Break, 'rule' | 'how'>, then: (url: string, world: string, options?: Options) => Promise<T>): Promise<T> {
  const mine = b.home ? await openTestHome() : undefined; if (mine) b = { ...b, world: { modules: { ...ferryLanding().world.modules, home: { version: '0.1' } }, ...b.world }, host: { ...b.host, homes: { landing: mine.address } }, options: { ...b.options, home: mine } };
  if (b.door) b = { ...b, world: { access: 'invitation', modules: { ...ferryLanding().world.modules, door: { version: '0.1' } }, ...b.world }, host: { ...b.host, doors: { landing: WAYS } }, options: { door: { way: 'code', answers: RIGHT }, ...b.options } }; const at = typeof b.door === 'function' ? b.door : b.knocks;
  const game = b.radio ? radio(b.world) : b.library ? readingRoom() : (b.night ? nightLanding : ferryLanding)({ pace: 0.05, ...(b.world ? { world: b.world } : {}) }); if (b.drawn) game.door = landingDoor; if (b.dressed) game.avatars = { wardrobe, files: b.dressed === true }; const real = new Host([game], { invitations: { [INVITATION]: 'Somebody' }, log: () => {}, ...b.host }); const call = b.call?.();
  if (b.live) Object.assign(real.live!, b.live(Object.assign(Object.create(real.live!), { connect: real.live!.connect.bind(real.live!) })));
  if (b.once) b = { ...b, options: { ...b.options, once: real.owner(game.world.id).invite('Checker').key } };
  const { seals } = real; const read: typeof seals.read = (...a) => seals.read(...a).catch(async (e) => { if (!b.seals?.(e.detail)) throw e; return calculateJwkThumbprint(decodeProtectedHeader(a[0]).jwk!); });
  const s = serve({ seals: b.seals ? Object.assign(Object.create(seals), { worlds: seals.worlds, read }) : seals, service: real.service, takesFile: (id) => real.takesFile(id), worlds: real.worlds, doorModel: (id) => real.doorModel(id), homes: real.homes, hasDoors: real.hasDoors, doors: real.doors, atDoor: (c, id) => (at ? at(c, (x) => real.atDoor(x, id)) : real.atDoor(c, id)), ...(real.live ? { live: real.live } : {}), tick: () => real.tick(), follow: b.follow?.(real) ?? real.follow.bind(real), call: (c, id = 'req_none') => (call ? { ...call(c, (x) => real.call(x, id), id), requestId: id } : real.call(c, id)) }, { tickMs: 10 });
  try { return await then(s.url, game.world.id, b.options); } finally { await s.stop(); await mine?.stop(); }
}

test('every rule the tool checks has a check, and a host that breaks it', () => {
  const checks = { ...basic, ...avatar, ...live, ...home, ...door, ...seal }; const tool = rules.filter((r) => r.by === 'Tool' && r.level === 'basic' && r.module !== 'registry').map((r) => r.id).sort();
  expect(Object.keys(checks).sort()).toEqual(tool);
  expect([...new Set([...breaks.map((b) => b.rule), 'CONNECT-1'])].sort()).toEqual(tool);
});
for (const b of breaks) test.concurrent(`${b.rule}: catches a host that ${b.how}`, async () => {
  const { results } = await on(b, (url, w, options) => examine(url, w, { ...options, only: [b.rule] }));
  if (process.env.SHOW) console.log(`${b.rule} | ${b.how} | ${results[0]!.note}`);
  expect(results.map((r) => `${r.rule.id} ${r.outcome}`)).toEqual([`${b.rule} failed`]);
  // it has to be the check that says so, and not something falling over
  expect(results[0]!.note).not.toContain('the check broke');
}, 30_000);
test('CONNECT-1: catches a host with no way in', async () => {
  const s = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('hello') });
  try { await expect(examine(`http://127.0.0.1:${s.port}`, 'landing')).rejects.toThrow('CONNECT-1'); } finally { await s.stop(true); }
});

const core = ferryLanding().world.modules.core!;
const odd: [string, Omit<Break, 'rule' | 'how'>][] = [
  ['the landing', {}], ['the landing at night', { night: true }], ['a world with a wardrobe that takes files', { dressed: true }], ['a world with only a wardrobe', { dressed: 'wardrobe only' }], ['the reading room', { library: true }], ['the radio room', { radio: true }], ['the radio room, with live sessions of 6 seconds', { radio: true, host: { live: { maxSeconds: 6, warningSeconds: 1 } }, options: { patienceSeconds: 6 } }], ['the radio room, with room for one', { radio: true, world: { maxVisitors: 1 } }], ['the radio room, where sessions are not resumed', { radio: true, host: { live: { resumeSeconds: 0 } } }], ['a world by invitation', { world: { access: 'invitation' }, options: { invitation: INVITATION } }], ['a world with only core', { world: { modules: { core } } }],
  ['a world that takes no try', { world: { modules: { core, intents: { version: '0.2', kinds: ['look', 'keep'] } } } }], ['a world with room for one', { world: { maxVisitors: 1 } }], ['a world that ends idle visits in 2 seconds', { world: { idleTimeoutSeconds: 2 } }], ['a world with short visits', { world: { maxVisitSeconds: 30 } }],
  ['a world by invitation, from outside', { world: { access: 'invitation' } }], ['a world that is closed', { world: { open: false } }], ['a world with a one-time invitation', { once: true, world: KEEPS }], ['a world by invitation, with a one-time invitation', { once: true, world: { access: 'invitation' } }], ['a world with a door that is closed', { door: true, world: { open: false } }],
  ['a world with a door', { door: true }], ['a world with two locks on the way in', { door: true, options: { door: { way: 'two', answers: RIGHT } } }], ['a veiled world with a door', { door: true, world: { veiled: true } }], ['a veiled world, from outside', { world: { access: 'invitation', veiled: true } }], ['a veiled world that anybody may enter', { world: { veiled: true } }],
  ['a world whose home keeps no door', { home: true, world: { access: 'invitation', modules: { ...ferryLanding().world.modules, home: { version: '0.1' }, door: { version: '0.1' } } } }],
  ['a world with a home', { home: true }], ['a world by invitation, with a home', { home: true, world: { access: 'invitation' } }], ["a world that isn't listed", { world: HIDDEN }], ['a world that knows who comes back', { world: KEEPS }], ['a world that knows who comes back, with an invitation', { world: KEEPS, options: { invitation: INVITATION } }],
];
for (const [name, b] of odd) test.concurrent(`finds nothing wrong with ${name}`, async () => {
  const { results } = await on(b, (url, w, options) => examine(url, w, options));
  expect(results.filter((r) => r.outcome === 'failed').map((r) => `${r.rule.id}: ${r.note}`)).toEqual([]);
  if (b.door && b.world?.open !== false && !b.world?.ruleCard) expect(results.filter((r) => r.rule.module === 'door').map((r) => r.outcome)).toEqual(Array(5).fill('passed'));
  if (b.home) expect(results.filter((r) => r.rule.module === 'home').map((r) => r.outcome)).toEqual(Array(8).fill('passed'));
}, 120_000);

test('how far it got: outside, in, or everything there is to try', async () => {
  const got = (b: Omit<Break, 'rule' | 'how'>, more: Options = {}) => on(b, (url, w, options) => examine(url, w, { ...options, ...more }));
  const out = await got({ world: { access: 'invitation' } }); expect(out.reach).toBe('outside'); expect(gapsIn(out.results).no_way_in).toBeGreaterThan(20); expect(out.results.every((r) => (r.outcome === 'not_checked') === (r.gap !== undefined))).toBe(true);
  const shut = await got({ world: { open: false } }); expect(shut.reach).toBe('outside');
  const inside = await got({ world: { access: 'invitation' }, options: { invitation: INVITATION } }); expect(inside.reach).not.toBe('outside'); expect(inside.results.filter((r) => r.gap === 'no_way_in').map((r) => r.rule.id)).toEqual(['SEAL-4']);
  // kept from speaking, it says that something is missing
  const quiet = await got({}, { speak: false }); expect(quiet.reach).toBe('visited'); expect(gapsIn(quiet.results).not_seen).toBeGreaterThan(0);
  // broken inside and right outside: it never passes for a world that was seen
  const trap = await got({ world: { access: 'invitation' }, call: edit(['createAction'], (b) => { delete b.status; }) }); expect(trap.results.filter((r) => r.outcome === 'failed')).toEqual([]); expect(trap.reach).toBe('outside');
  const s = serve(new Host([lampRoom, readingRoom()]), { tickMs: 10 });
  try {
    const all = await examine(s.url, 'reading-room'); expect([all.reach, all.results.filter((r) => r.gap && r.gap !== 'not_there').map((r) => `${r.rule.id}: ${r.note}`)]).toEqual(['whole', []]); expect((await examine(s.url, 'reading-room', { only: ['WORLD-1', 'VISIT-1'] })).reach).toBe('visited');
    // too little goes on here to see what becomes of events, and it says so
    const lamp = await examine(s.url, 'lamp-room'); expect(lamp.reach).toBe('visited'); expect(lamp.results.find((r) => r.rule.id === 'EVENT-1')!.gap).toBe('not_seen');
  } finally { await s.stop(); }
}, 90_000);

test('KNOCK-3: passes a door that takes only people', async () => {
  const { results } = await on({ door: true, world: { ruleCard: { ...ferryLanding().world.ruleCard, allowedMinds: ['person'] } } }, (url, w, options) => examine(url, w, { ...options, only: ['KNOCK-1', 'KNOCK-3', 'KNOCK-4', 'KNOCK-5'] }));
  expect(results.map((r) => r.outcome)).toEqual(Array(4).fill('passed'));
});

test('the reading room: what a visitor senses follows from the body it came with', async () => {
  const s = serve(new Host([readingRoom()]), { tickMs: 10 });
  try {
    const http = new HttpConnection(`${s.url}/v1`); const modules = Object.fromEntries(['core', 'sight', 'hearing', 'body', 'speech', 'intents'].map((m) => [m, { version: m === 'core' ? '1.0' : '0.1' }]));
    const come = async (body?: object, leave: string[] = []) => { const { body: b } = await http.call({ operation: 'createVisit', world: 'reading-room', idempotencyKey: crypto.randomUUID(), body: { agent: { detail: 'full' }, character: { name: 'Pebble' }, modules: Object.fromEntries(Object.entries(modules).filter(([m]) => !leave.includes(m))), ...(body ? { body } : {}) } }); return { visit: b.visit, summary: b.scene.summary, of: Object.fromEntries(b.scene.beings.map((x: any) => [x.id, x.perception])) }; };
    const eyes = (y: number, more = {}) => ({ anchors: { 'eye.c': { position: [0, y, 0] }, ...more } });
    expect((await come()).of).toEqual({ ines: { distance: 'near', visibility: 'in_view', audibility: 'clear', direction: 'ahead' }, pepper: { distance: 'near', visibility: 'behind_you', audibility: 'clear', direction: 'left' }, tove: { distance: 'far', visibility: 'blocked', audibility: 'inaudible', direction: 'right' } });
    expect((await come(eyes(0.4))).of.ines).toMatchObject({ visibility: 'blocked', audibility: 'clear' });
    expect((await come(eyes(1.5))).of.ines.visibility).toBe('in_view');
    // all round is all round, and still not through a wall
    const all = await come({ ...eyes(1.5), senses: [{ kind: 'sight', anchors: ['eye.c'], fieldOfView: { horizontalDegrees: 360, verticalDegrees: 180 } }] }); expect([all.of.pepper.visibility, all.of.tove.visibility]).toEqual(['in_view', 'blocked']);
    expect((await come(eyes(1.5, { 'ear.1': { position: [0, 1.5, 0] } }))).of.pepper).toEqual({ distance: 'near', visibility: 'behind_you', audibility: 'clear' });
    // one ear and no eyes: who is there, and not where, in the sentence too. Two ears can tell
    const one = { anchors: { 'ear.1': { position: [0, 1.5, 0] } } }; const blind = await come(one, ['sight']); expect(Object.values(blind.of)).toEqual([{ distance: 'near', audibility: 'clear' }, { distance: 'near', audibility: 'clear' }, { distance: 'far', audibility: 'inaudible' }]);
    expect(blind.summary).toBe("You're by the door of a library. You can hear Ines and Pepper."); expect((await come(undefined, ['sight'])).of.pepper).toEqual({ distance: 'near', audibility: 'clear', direction: 'left' }); expect((await come(undefined, ['sight', 'hearing'])).summary).toBe("You're by the door of a library.");
    // as many lines as it takes, each of 80 letters at most, and no part is forgotten
    const hands = Array.from({ length: 30 }, (_, i) => `hand.${i + 1}`); const many = (await come({ anchors: Object.fromEntries(hands.map((h, i) => [h, { position: [0.1, 0, i / 30] }])) })).visit.bodyFit; expect(many.flatMap((f: any) => f.part.split('+')).sort()).toEqual([...hands].sort()); expect(Math.max(...many.map((f: any) => f.part.length))).toBeLessThanOrEqual(80);
    // a body nobody agreed to changes nothing
    const plain = await come(eyes(0.4), ['body']); expect([plain.of.ines.visibility, plain.visit.bodyFit]).toEqual(['in_view', undefined]);
    expect(plain.visit.worldUrl).toBe(`${s.url}/v1/worlds/reading-room`);
  } finally { await s.stop(); }
});

test('the smallest world and the smallest visitor, from the guides', async () => {
  const s = serve(new Host([lampRoom]), { tickMs: 10 });
  try {
    expect(await visit(s.url)).toEqual(["You're in a small room. The lamp is off.", 'Turn the lamp on: Click. The lamp is on.', 'You left the lamp on.']);
    expect((await examine(s.url, 'lamp-room')).results.filter((r) => r.outcome === 'failed')).toEqual([]);
  } finally { await s.stop(); }
}, 30_000);
