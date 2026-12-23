/** The checks for the `door` module. A few need to be told how to get through: see README.md. */
import type { Reply } from 'visit/types';
import type { Check } from './checks.ts';
import { letters, longKey, say, type Tester } from './tester.ts';

const FULL = ['world_full', 'world_closed', 'mind_not_allowed'];
interface Knock { id: string; status: string; wayId: string; ask?: { id: string; kind: string; form: string; problem?: string; fields?: { name: string }[] }; entry?: string; key?: string; entryExpiresAt?: string }
interface Way { id: string; locks: { kind: string }[] }

async function ways(t: Tester): Promise<Way[]> { const r = await t.call({ operation: 'getDoor' }); t.expect(r.status === 200, `asking for the ways in answered ${say(r)}`); return r.body.ways; }
async function knock(t: Tester, wayId?: string, name = 'Checker'): Promise<{ knock: Knock; token: string }> { const r = await t.call({ operation: 'createKnock', body: { character: { name }, ...(wayId ? { wayId } : {}) } }); t.expect(r.status === 201, `knocking answered ${say(r)}`); return { knock: r.body.knock, token: r.body.knockToken }; }
const answer = (t: Tester, k: Knock, token: string | undefined, fields: Record<string, string>) => t.call({ operation: 'createKnockAnswer', knock: k.id, ...(token ? { credential: token } : {}), body: { askId: k.ask?.id ?? 'ask_none', fields } });
/** A way that has something in it, by which nobody has got in yet. */
async function shut(t: Tester) { for (const w of await ways(t)) if (w.locks.length) return { way: w, ...(await knock(t, w.id)) }; return t.skip('every way in is open to anybody, or there is none'); }

export const checks: Record<string, Check> = {
  async 'DOOR-1'(t: Tester) {
    const all = await ways(t); if (!all.length) return 'nobody can knock there now, so nothing was asked';
    t.expect(new Set(all.map((w) => w.id)).size === all.length, 'two ways in have the same id');
    for (const w of all) { const { knock: k } = await knock(t, w.id); t.expect(k.wayId === w.id, 'it knocked by one way, and was put at another'); if (k.status === 'waiting') t.expect(w.locks[0]?.kind === k.ask?.kind, `it lists ${w.locks[0]?.kind ?? 'no lock'} first on a way, and asks for ${k.ask?.kind}`); }
    return "nobody can tell from outside whether a lock learns more than it says";
  },
  async 'DOOR-2'(t: Tester) {
    const { way, knock: k, token } = await shut(t); if (k.status === 'refused') t.skip('it was turned away'); t.expect(k.status === 'waiting' && !k.entry && !k.key, `a way with ${way.locks.map((l) => l.kind).join(' and ')} was open before anything was asked`);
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
    let at: { knock: Knock; token: string } | undefined; for (const w of await ways(t)) { if (!w.locks.length) continue; const k = await knock(t, w.id); if (k.knock.ask?.form === 'fields') { at = k; break; } } if (!at) t.skip('no way in begins with something to fill in');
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
    const first: Reply = await come(open.entry!, key); if (FULL.includes(first.body?.code)) t.skip(`couldn't get in: ${first.body.code}`); t.expect(first.status === 201, `arriving with an entry answered ${say(first)}`);
    t.expect(first.body.visit.characterName === 'Pebble', `Pebble knocked, and ${first.body.visit.characterName} came in`);
    const again = await come(open.entry!, key); t.expect(again.status === 201 && again.body.visit?.id === first.body.visit.id, `the same arrival, sent again, answered ${say(again)}${again.status === 201 ? ' with another visit' : ''}`);
    for (const [k, what] of [[longKey(), 'another key'], [undefined, 'no key']] as const) { const r = await come(open.entry!, k); t.expect(r.status === 401, `a used entry with ${what} answered ${say(r)}`); }
    return "it didn't try the entry at another world, or wait to see it run out";
  },
};
