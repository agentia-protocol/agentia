/** The checks for knocking, at every world, and for the `door` module. A few need to be told how to get through: see README.md. */
import type { Reply } from 'visit/types';
import type { Check } from './checks.ts';
import { letters, longKey, say, type Tester } from './tester.ts';

const FULL = ['world_full', 'world_closed', 'mind_not_allowed'];
interface Knock { id: string; status: string; wayId: string; ask?: { id: string; kind: string; form: string; problem?: string; fields?: { name: string }[] }; entry?: string; key?: string; entryExpiresAt?: string }
interface Settled { status: string; reason?: string; retryAfterSeconds?: number }
/** What it answers to somebody, whether that is settled at once or not. */
async function asks(t: Tester, body: object = {}): Promise<{ status: number; knock: Settled & Partial<Knock>; token?: string }> { const r = await t.call({ operation: 'createKnock', body: { character: { name: 'Checker' }, ...body } }); t.expect(r.status === 200 || r.status === 201, `knocking answered ${say(r)}`); return { status: r.status, knock: r.body.knock, token: r.body.knockToken }; }
interface Way { id: string; locks: { kind: string }[] }

async function ways(t: Tester): Promise<Way[]> { const r = await t.call({ operation: 'getDoor' }); t.expect(r.status === 200, `asking for the ways in answered ${say(r)}`); return r.body.ways; }
async function knock(t: Tester, wayId?: string, name = 'Checker', more: object = {}): Promise<{ knock: Knock; token: string }> { const r = await t.call({ operation: 'createKnock', body: { character: { name }, ...(wayId ? { wayId } : {}), ...more } }); if (r.status === 200 && r.body.knock?.status === 'refused') t.skip(`it was turned away at the door: ${r.body.knock.reason}`, 'no_way_in'); t.expect(r.status === 201, `knocking answered ${say(r)}`); return { knock: r.body.knock, token: r.body.knockToken }; }
const answer = (t: Tester, k: Knock, token: string | undefined, fields: Record<string, string>) => t.call({ operation: 'createKnockAnswer', knock: k.id, ...(token ? { credential: token } : {}), body: { askId: k.ask?.id ?? 'ask_none', fields } });
/** A way that has something in it, by which nobody has got in yet. */
async function shut(t: Tester) { for (const w of await ways(t)) if (w.locks.length) return { way: w, ...(await knock(t, w.id)) }; return t.skip('every way in is open to anybody, or there is none', 'not_there'); }

export const checks: Record<string, Check> = {
  async 'KNOCK-7'(t: Tester) {
    const { model } = (await t.call({ operation: 'getDoor' })).body as { model?: { url: string; bytes: number; sha256: string } }; if (!model) return t.skip('its door has no model', 'not_there');
    const home = new URL(t.world.url).origin; t.expect(new URL(model.url).origin === home, `its door's model is at ${new URL(model.url).origin}, and the world is at ${home}`);
    const r = await (t.options.fetch ?? fetch)(model.url, { redirect: 'error', signal: AbortSignal.timeout(20_000) }).catch(() => undefined); t.expect(r?.status === 200, `its door's model can't be read${r ? ` (${r.status})` : ''}`);
    const sum = new Bun.CryptoHasher('sha256'); let size = 0; for await (const part of r!.body as unknown as AsyncIterable<Uint8Array>) { size += part.length; if (size > model.bytes) break; sum.update(part); }
    t.expect(size === model.bytes, `its door's model should have ${model.bytes} bytes, and has ${size > model.bytes ? 'more' : size}`); t.expect(sum.digest('hex') === model.sha256, "its door's model isn't the file that `sha256` says");
  },
  async 'KNOCK-1'(t: Tester) {
    const r = await t.call({ operation: 'getDoor' }); t.expect(r.status === 200, `looking at the door answered ${say(r)}`); t.expect(typeof r.body.locked === 'boolean', "the door doesn't say whether it is locked");
    const { status, knock: k, token } = await asks(t); t.expect(['open', 'waiting', 'refused'].includes(k.status), `a knock is ${k.status}`); t.expect(status === 200 || (k.id && token), 'there is a knock to follow, and nothing to follow it with'); t.expect(status === 201 || k.status !== 'waiting', 'it says to wait, and gives nothing to follow');
  },
  async 'KNOCK-2'(t: Tester) {
    const { locked } = (await t.call({ operation: 'getDoor' })).body; t.expect(locked === (t.world.access !== 'anyone'), `the world is for ${t.world.access === 'anyone' ? 'anyone' : 'whoever is invited'}, and its door says locked: ${locked}`); if (locked) return;
    const { knock: k } = await asks(t); const r = await t.tryArriving({}); const inside = r.status === 201; t.expect(inside || FULL.includes(r.body?.code), `arriving without knocking answered ${say(r)}`);
    // (somebody may take the last place in between)
    if (r.body?.code === 'world_full' || k.reason === 'world_full') t.skip('it is full', 'no_way_in'); t.expect((k.status === 'open') === inside, `a knock was ${k.status}, and arriving answered ${say(r)}`);
  },
  async 'KNOCK-3'(t: Tester) {
    const said: { knock: Settled; what: string }[] = []; const minds = t.world.ruleCard.allowedMinds as string[]; const other = ['person', 'ai', 'script', 'mixed'].find((m) => !minds.includes(m));
    if (other) { const { knock: k } = await asks(t, { mind: other }); t.expect(k.status === 'refused', `it takes no ${other}, and a knock from one was ${k.status}`); if (t.world.open) t.expect(k.reason === 'mind_not_allowed' && !k.retryAfterSeconds, `it takes no ${other}, and says ${k.reason}${k.retryAfterSeconds ? ', and to come back' : ''}`); said.push({ knock: k, what: `a knock from ${other}` }); }
    if (!t.world.open) { const { knock: k } = await asks(t); t.expect(k.status === 'refused' && k.reason === 'world_closed', `it is closed now, and a knock was ${k.status}${k.reason ? `, ${k.reason}` : ''}`); said.push({ knock: k, what: 'a knock while it is closed' }); }
    if (t.world.access === 'invitation') { const { ways: all } = (await t.call({ operation: 'getDoor' })).body; if (!all.length) { const { knock: k } = await asks(t); t.expect(k.status === 'refused', `it has no way in, and a knock was ${k.status}`); said.push({ knock: k, what: 'a knock where there is no way in' }); } }
    if (!said.length) t.skip('it turns nobody away that this tool could be', t.world.access === 'anyone' ? 'not_there' : 'not_seen'); for (const { knock: k, what } of said) t.expect(k.reason, `${what} was refused, with no reason`);
  },
  async 'KNOCK-4'(t: Tester) {
    const { locked } = (await t.call({ operation: 'getDoor' })).body; if (!locked) t.skip('it asks for nothing', 'not_there');
    for (const can of [['wait'], ['fields', 'wait'], ['page']]) for (const w of [undefined, ...(await ways(t))]) {
      const { knock: k, token } = await asks(t, { can, ...(w ? { wayId: w.id } : {}) }); const form = k.ask?.form; t.expect(!form || can.includes(form) || (form === 'fields' && can.includes('page')), `it was told ${can.join(' and ')}, and asked with ${form}`);
      if (k.status === 'refused') t.expect(k.reason, 'it refused with no reason'); if (k.id && token) await t.call({ operation: 'endKnock', knock: k.id, credential: token });
    }
  },
  async 'KNOCK-5'(t: Tester) {
    const { knock: k, token } = await asks(t); if (!k.id || !token) t.skip('a knock is settled at once here', 'not_there'); const other = await asks(t);
    if (other.token) { const r = await t.call({ operation: 'endKnock', knock: k.id, credential: other.token }); t.expect(r.status === 401 || r.status === 404, `taking back somebody else's knock answered ${say(r)}`); const still = await t.call({ operation: 'getKnock', knock: k.id, credential: token }); t.expect(still.status === 200, "somebody else's token took it back"); }
    const r = await t.call({ operation: 'endKnock', knock: k.id, credential: token }); t.expect(r.status === 204, `taking a knock back answered ${say(r)}`); const after = await t.call({ operation: 'getKnock', knock: k.id, credential: token }); t.expect(after.status === 404, `a knock that was taken back answered ${say(after)}`);
    return 'nobody can tell from outside whether its owner is still asked';
  },
  async 'DOOR-1'(t: Tester) {
    const all = await ways(t); if (!all.length) return 'nobody can knock there now, so nothing was asked';
    t.expect(new Set(all.map((w) => w.id)).size === all.length, 'two ways in have the same id');
    for (const w of all) { const { knock: k } = await knock(t, w.id); t.expect(k.wayId === w.id, 'it knocked by one way, and was put at another'); if (k.status === 'waiting') t.expect(w.locks[0]?.kind === k.ask?.kind, `it lists ${w.locks[0]?.kind ?? 'no lock'} first on a way, and asks for ${k.ask?.kind}`); }
    return "nobody can tell from outside whether a lock learns more than it says";
  },
  async 'DOOR-2'(t: Tester) {
    const { way, knock: k, token } = await shut(t); if (k.status === 'refused') t.skip('it was turned away', 'no_way_in'); t.expect(k.status === 'waiting' && !k.entry && !k.key, `a way with ${way.locks.map((l) => l.kind).join(' and ')} was open before anything was asked`);
    for (const [what, credential] of [['a knock that is waiting', token], ['the id of a knock', k.id]] as const) { const r = await t.tryArriving({}, undefined, undefined, credential); t.expect(r.status === 401 || r.status === 403, `arriving with ${what} answered ${say(r)}`); }
    if (k.ask?.form !== 'fields') { const r = await answer(t, k, token, { nothing: 'nothing' }); t.expect(r.body?.status !== 'open' && !r.body?.entry, 'an answer to something that takes none opened the door'); }
    if (way.locks.length < 2 || !t.options.door) return way.locks.length < 2 ? undefined : "it wasn't told how to open the first lock, to see that the second still holds";
    const r = await t.answerDoor(k, token, 1); t.expect(r.status !== 'open' && !r.entry, 'one lock opened, and with it the whole way');
  },
  async 'DOOR-3'(t: Tester) {
    const { way, knock: k, token } = await shut(t); const other = await knock(t, way.id); t.expect(token !== other.token, 'two knocks have the same token');
    for (const [what, credential] of [['no token', undefined], ["another knock's token", other.token], ['its id for a token', k.id]] as const) {
      const r = await t.call({ operation: 'getKnock', knock: k.id, ...(credential ? { credential } : {}) }); t.expect(r.status === 401 || r.status === 404, `reading a knock with ${what} answered ${say(r)}`);
      const a = await answer(t, k, credential, { nothing: 'nothing' }); t.expect(a.status === 401 || a.status === 404, `answering for a knock with ${what} answered ${say(a)}`);
    }
    const mine = await t.call({ operation: 'getKnock', knock: k.id, credential: token }); t.expect(mine.status === 200 && mine.body.id === k.id, `reading a knock with its own token answered ${say(mine)}`);
  },
  async 'DOOR-4'(t: Tester) {
    let at: { knock: Knock; token: string } | undefined; for (const w of await ways(t)) { if (!w.locks.length) continue; const k = await knock(t, w.id); if (k.knock.ask?.form === 'fields') { at = k; break; } } if (!at) t.skip('no way in begins with something to fill in', 'not_there');
    const { token } = at; let k = at.knock; const problems = new Set<string | undefined>(); let tries = 0; const right = t.options.door?.answers ?? {}; const names = k.ask!.fields!.map((f) => f.name);
    while (k.status === 'waiting' && tries < 10) {
      // one field is right now and then, where there are more: it mustn't say so
      const near = names.length > 1 && tries % 2 && names.slice(0, -1).every((n) => right[n] !== undefined); const r = await answer(t, k, token, Object.fromEntries(names.map((n, i) => [n, near && i < names.length - 1 ? right[n]! : `wrong ${letters(12)}`]))); tries++;
      t.expect(r.status === 200, `a wrong answer answered ${say(r)}`); k = r.body; t.expect(k.status !== 'open' && !k.entry && !k.key, 'a made-up answer opened the door'); if (k.status === 'waiting') { t.expect(k.ask?.problem, "it doesn't say that the answer was wrong"); problems.add(k.ask!.problem); }
    }
    t.expect(k.status === 'refused', `after ${tries} wrong answers it still asks`); t.expect(problems.size <= 1, `it says different things about different wrong answers: ${[...problems].join(' / ')}`);
    if (names.length > 1 && !names.slice(0, -1).every((n) => right[n] !== undefined)) return "it wasn't told what is right, to see whether an answer that is half right says so";
  },
  async 'DOOR-5'(t: Tester) {
    const open = await t.throughDoor('Pebble'); const lasts = (Date.parse(open.entryExpiresAt!) - Date.now()) / 1000; t.expect(lasts > 0 && lasts <= 330, `an entry says it is good for ${Math.round(lasts)} seconds`);
    const come = (entry: string, key?: string) => t.tryArriving({ character: { name: 'Somebody else' } }, key, undefined, entry); const key = longKey();
    const elsewhere = await t.call({ operation: 'getWorld', credential: open.entry! }); t.expect(elsewhere.status === 200 || elsewhere.status === 401, `an entry broke something else: ${say(elsewhere)}`);
    const first: Reply = await come(open.entry!, key); if (FULL.includes(first.body?.code)) t.skip(`couldn't get in: ${first.body.code}`, 'no_way_in'); t.expect(first.status === 201, `arriving with an entry answered ${say(first)}`);
    t.expect(first.body.visit.characterName === 'Pebble', `Pebble knocked, and ${first.body.visit.characterName} came in`);
    const again = await come(open.entry!, key); t.expect(again.status === 201 && again.body.visit?.id === first.body.visit.id, `the same arrival, sent again, answered ${say(again)}${again.status === 201 ? ' with another visit' : ''}`);
    for (const [k, what] of [[longKey(), 'another key'], [undefined, 'no key']] as const) { const r = await come(open.entry!, k); t.expect(r.status === 401, `a used entry with ${what} answered ${say(r)}`); }
    return "it didn't try the entry at another world, or wait to see it run out";
  },
};
