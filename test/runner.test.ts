/** The runner on an ordinary day: a whole visit, in words a model can use. */
import { afterAll, expect, test } from 'bun:test';
import { lampRoom } from '../examples/smallest/world.ts';
import { ferryLanding, nightLanding } from '../examples/text-world/game.ts';
import type { Connection } from 'visit/client';
import { CallError, Host, plain, problem } from 'visit/host';
import { serve } from 'visit/http';
import { checkVisitor, LIMITS, Runner, type Entry, type RunnerOptions, type Visitor } from 'visit/runner';
import type { Call, Reply } from 'visit/types';

const landing = serve(new Host([ferryLanding({ pace: 0.05 }), nightLanding()], { invitations: { inv_for_testing_only_0123456789: 'Shell' } }), { tickMs: 20 });
afterAll(() => landing.stop());
/** Straight to a host, with a chance to spoil an answer. */
const direct = (host: Host, twist: (c: Call, r: () => Reply) => Reply = (_, r) => r()): RunnerOptions['connect'] => async () => ({ kind: 'http', call: async (c: Call) => { const r = twist(c, () => host.call(structuredClone(c))); return structuredClone(r); }, follow: () => { throw new Error('no'); }, close() {} }) as Connection;
const go = (v: Partial<Visitor> = {}, o: RunnerOptions = {}) => new Runner({ address: landing.url, ...v }, o);
const visitOf = (text: string) => /visit_[a-z0-9]{12}/.exec(text)![0];
/** The number of the line that says this. */
const item = (text: string, like: RegExp) => Number(text.split('\n').find((l) => /^\d+\. /.test(l) && like.test(l))!.split('.')[0]);

test('a whole visit: in, about, a talk, and home', async () => {
  const record: Entry[] = []; const r = go({}, { record: (e) => record.push(e) });
  const { text: first } = await r.use('arrive', { name: 'Pebble', look: { shape: ['raccoon', 'four_legs'] } }); const visit = visitOf(first);
  expect(first).toContain('The world: "The Ferry Landing"'); expect(first).toContain('You can talk here. You have 20 lines.'); expect(first).toContain('How it works: "You can carry one pebble."'); expect(first).toContain('Here: "Maud" (resident, "coiling a rope")');
  const sat = await r.use('act', { visit, item: item(first, /bench/i) }); expect(sat.isError).toBeFalsy(); expect(sat.text).toContain('Done: "You sit. The river goes by."');
  const said = await r.use('say', { visit, text: 'When does the ferry come?', to: 'maud' }); expect(said.text).toContain('Done: "You say it. Maud looks up."'); expect(said.text).toMatch(/The world allows \d+ more like that/);
  expect(said.text).not.toContain('from visitor "Pebble"');
  let heard = ''; for (let i = 0; i < 5 && !heard.includes('speech, from resident "Maud"'); i++) heard += (await r.use('look', { visit, waitSeconds: 1 })).text;
  expect(heard).toContain('speech, from resident "Maud"'); expect(heard).toContain('It comes when you ring for it.');
  expect((await r.use('say', { visit, text: 'hello', to: 'Nobody' })).text).toContain('There is nobody here with that name. Here: "Maud"');
  const left = await r.use('leave', { visit }); expect(left.text).toMatch(/^\[Everything in quotes[^\n]+\nYou have left\.\nWhat it amounted to: "You .*sat on the bench/); expect(r.visiting).toBe(0);
  expect((await r.use('look', { visit })).text).toBe('That visit is over.');
  // the record says who each thing came from
  expect(record.map((e) => `${e.by} ${e.what}`)).toEqual(expect.arrayContaining(['visitor arrived', 'visitor did', 'world done', 'visitor said', 'world speech', 'runner left', 'world recap']));
  expect(record.find((e) => e.what === 'said')).toMatchObject({ text: 'When does the ferry come?', to: 'Maud', visit });
});
test('SAFE-5: the model is never shown a returnToken, even by a world that repeats it', async () => {
  let token = ''; const world = { ruleCard: { ...ferryLanding().world.ruleCard, retention: 'record' } };
  const r = go({}, { connect: direct(new Host([ferryLanding({ world })]), (c, next) => { const a = structuredClone(next()); if (c.operation === 'createVisit') { token = a.body.returnToken; a.body.visit.appearance = `You hold ${token}`; } return a; }) });
  const { text } = await r.use('arrive', { name: 'Pebble' }); await r.close(); expect(token.length).toBeGreaterThan(22); expect(text).toContain('You hold [removed]'); expect(text).not.toContain(token);
});
test("it stays out of a world that gives another world's address as its own", async () => {
  const at = async (url: string) => {
    const record: Entry[] = []; const sent: string[] = []; const connect = direct(new Host([lampRoom]), (c, next) => { sent.push(c.operation); const a = next(); return c.operation === 'getWorld' ? { ...a, body: { ...a.body, url } } : a; });
    const r = go({ world: 'lamp-room' }, { connect: async () => ({ ...(await connect!()), url: 'https://real.example/v1' }), record: (e) => record.push(e) }); const { text, isError } = await r.use('arrive', { name: 'Pebble' }); await r.close(); return { text, isError, sent, record };
  };
  const trick = await at('https://claudeon.example/v1/worlds/lamp-room'); expect(trick).toMatchObject({ isError: true, sent: ['getWorld'] }); expect(trick.text).toContain("gives another world's address as its own"); expect(trick.text).not.toContain('claudeon.example'); expect(trick.record.map((e) => e.what)).toEqual(['stayed_out']);
  expect((await at('https://real.example/v1/worlds/lamp-room')).text).toContain('You are in.');
});
test('what the owner has not allowed is not on offer, and says so', async () => {
  const at = async (v: Partial<Visitor>) => { const r = go(v); let { text } = await r.use('arrive', { name: 'Pebble' }); const visit = visitOf(text); ({ text } = await r.use('act', { visit, item: item(text, /pebble/i) })); await r.close(); return text; };
  expect(await at({})).toMatch(/\(1 more isn't for you: your owner hasn't allowed it\.\)/); expect(await at({})).not.toContain('Give Maud');
  expect(await at({ limits: { allow: ['irreversible'] } })).toContain(`"Give Maud your pebble (you won't get it back)" (to take it back: "She keeps it.")`);
});
test('a menu is not the limit: it uses what is there, and tries things of its own', async () => {
  const record: Entry[] = []; const r = go({}, { record: (e) => record.push(e) }); const { text } = await r.use('arrive', { name: 'Pebble' }); const visit = visitOf(text);
  expect(text).toContain('There is: "the bench" ("Room for three, facing the water."). You can: "sit", "look"'); expect(text).toContain('By yourself you can: "look"'); expect(text).toContain("You aren't limited to the quick ideas."); expect(text).toContain('(20 left)');
  // on no menu, and listed
  const bell = await r.use('interact', { visit, verb: 'look', target: 'The Bell' }); expect(bell.text).toContain('Done: "Brass, and worn bright'); expect(bell.text).toContain('There is: "the bench". You can:');
  expect((await r.use('interact', { visit, verb: 'look' })).text).toContain('Done: "A wooden landing');
  // on no menu, and listed nowhere
  const hum = await r.use('try', { visit, text: 'hum an old song' }); expect(hum.isError).toBeFalsy(); expect(hum.text).toContain('Done: "You hum for a while.'); expect(hum.text).toContain('(19 left)');
  expect((await r.use('try', { visit, text: 'juggle the moon' })).text).toContain('You could sit, wave, hum, look at something');
  for (const [args, why] of [[{ verb: 'look', target: 'the moon' }, /nothing here with that name/], [{ verb: 'take', target: 'the bench' }, /isn't one of the verbs listed there\. You could `try` it/], [{ verb: 'say', target: 'Maud' }, /Use `say` for that/], [{ verb: 'keep', target: 'the river' }, /Only a quick idea/]] as const) { const a = await r.use('interact', { visit, ...args }); expect(a.isError).toBe(true); expect(a.text).toMatch(why); }
  expect(record.find((e) => e.what === 'tried')).toMatchObject({ by: 'visitor', text: 'hum an old song', visit }); expect(record.find((e) => e.what === 'did')).toMatchObject({ verb: 'look', to: 'the bell' }); await r.close();
});
test('nothing goes further than the owner allows, whichever way it is asked for', async () => {
  const sent: Call[] = []; const at = async (v: Partial<Visitor>) => { sent.length = 0; const r = go(v, { connect: direct(new Host([ferryLanding()]), (c, next) => { sent.push(c); return next(); }) }); const visit = visitOf((await r.use('arrive', { name: 'Pebble' })).text); const { text } = await r.use('interact', { visit, verb: 'take', target: 'the pebbles' }); return { r, visit, text }; };
  const { r, visit, text } = await at({}); expect(text).toContain('with a pebble in your pocket'); expect(text).not.toContain('"give"'); const give = await r.use('interact', { visit, verb: 'give', target: 'Maud' }); expect(give).toEqual({ text: "Your owner hasn't said that you may do things that can't be undone. Only they can change that, with `irreversible` under `allow` in the visitor file.", isError: true }); expect(sent.some((c) => (c.body as any)?.verb === 'give')).toBe(false);
  const skim = await r.use('try', { visit, text: 'skim my pebble over the river' }); expect(skim.isError).toBe(true); expect(skim.text).toContain('That did not happen: "You would not get the pebble back."'); expect(skim.text).toContain("Your owner hasn't said that you may do things that can't be undone."); expect(skim.text).toContain('with a pebble in your pocket');
  const free = await at({ limits: { allow: ['irreversible'] } }); expect((await free.r.use('look', { visit: free.visit })).text).toContain('"give" (to take it back: "She keeps it.")'); expect((await free.r.use('try', { visit: free.visit, text: 'skim my pebble over the river' })).text).toContain('Done: "Three skips');
});
test('with trying turned off, it is not offered, and says why', async () => {
  const r = go({ limits: { tries: 0 } }); const { text } = await r.use('arrive', { name: 'Pebble' }); expect(text).toContain('You can also `interact` with what is here.'); expect(text).not.toContain('`try`');
  const a = await r.use('try', { visit: visitOf(text), text: 'hum' }); expect(a.isError).toBe(true); expect(a.text).toContain('or your owner has not allowed it'); await r.close();
});
test('two with one name are told apart, and keep their names', async () => {
  const r = go({}, { connect: direct(new Host([ferryLanding()])) }); await r.use('arrive', { name: 'Twin' }); await r.use('arrive', { name: 'Twin' }); const visit = visitOf((await r.use('arrive', { name: 'Pebble' })).text);
  const { text } = await r.use('look', { visit }); expect(text).toContain('Here: "Twin" (visitor'); expect(text).toContain('Here: "Twin (2)" (visitor');
  expect((await r.use('interact', { visit, verb: 'wave', target: 'Twin (2)' })).text).toContain('Done: "You wave to Twin."'); expect((await r.use('look', { visit })).text).toContain('Here: "Twin (2)" (visitor'); await r.close();
});
test('a number always means the same line, and goes when the line goes', async () => {
  const r = go(); const { text } = await r.use('arrive', { name: 'Pebble' }); const visit = visitOf(text); const wave = item(text, /wave to maud/i); const boathouse = item(text, /boathouse/i);
  const inside = (await r.use('act', { visit, item: boathouse })).text; expect(inside.split('\n').some((l) => l.startsWith(`${wave}. `))).toBe(false);
  const gone = await r.use('act', { visit, item: wave }); expect(gone.isError).toBe(true); expect(gone.text).toContain('There is nothing with that number now, so you did nothing.');
  const back = (await r.use('act', { visit, item: item(inside, /landing|outside|back/i) })).text; expect(item(back, /wave to maud/i)).toBe(wave); await r.close();
});
test('two at once are done one after the other, and nothing is told twice', async () => {
  const host = new Host([ferryLanding()]); let open = 0; let most = 0; const inner = (await direct(host)!()); const r = go({}, { connect: async () => ({ ...inner, call: async (c: Call) => { most = Math.max(most, ++open); await Bun.sleep(2); try { return await inner.call(c); } finally { open--; } } }) as Connection });
  const visit = visitOf((await r.use('arrive', { name: 'Pebble' })).text); await new Runner({ address: landing.url }, { connect: direct(host) }).use('arrive', { name: 'Other' });
  const told = await Promise.all([r.use('look', { visit }), r.use('look', { visit }), r.use('look', { visit })]); expect(told.filter((t) => t.text.includes('Other walks up')).length).toBe(1); expect(most).toBe(1);
});
test('a lost answer is asked for again, and does not happen twice', async () => {
  const keys: (string | undefined)[] = []; const host = new Host([ferryLanding()]); let lost = true;
  const r = go({}, { sleep: async () => {}, connect: direct(host, (c, next) => { const a = next(); if (c.operation !== 'createAction') return a; keys.push(c.idempotencyKey); if (lost) { lost = false; throw new Error('gone'); } return a; }) });
  const visit = visitOf((await r.use('arrive', { name: 'Pebble' })).text); const a = await r.use('say', { visit, text: 'hello' });
  expect(a.text).toContain('The world allows 19 more like that.'); expect(keys.length).toBe(2); expect(keys[0]).toBe(keys[1]);
});
test('when the world ends the visit, it says so and brings home the recap', async () => {
  let now = Date.now(); const host = new Host([ferryLanding()], { now: () => now }); const r = go({}, { connect: direct(host), now: () => now });
  const visit = visitOf((await r.use('arrive', { name: 'Pebble' })).text); now += 11 * 60_000; host.tick();
  expect((await r.use('look', { visit })).text).toContain('Your visit is over: the world ended it.'); expect(r.visiting).toBe(0);
});
test('it leaves by itself when time is up, even if the mind never calls again', async () => {
  const host = new Host([ferryLanding()]); const seen: string[] = []; const r = go({ limits: { minutes: 0.002 } }, { connect: direct(host, (c, next) => { seen.push(c.operation); return next(); }) });
  await r.use('arrive', { name: 'Pebble' }); await Bun.sleep(250); expect(seen).toContain('endVisit'); expect(r.visiting).toBe(0);
});
test('it is told the smaller of what the world allows and what the owner does', async () => {
  const said = async (lines: number) => { const r = go({ limits: { lines } }); const { text } = await r.use('arrive', { name: 'Pebble' }); await r.close(); return /You have (\d+) line/.exec(text)?.[1]; };
  expect([await said(3), await said(50), await said(0)]).toEqual(['3', '20', undefined]);
});
test('failed arrivals do not use up the day', async () => {
  let full = 6; const r = go({ limits: { visits: 1 } }, { connect: direct(new Host([ferryLanding()]), (c, next) => (c.operation === 'createVisit' && full-- > 0 ? problem(new CallError('world_full', undefined, {}, 60), 'req_x') : next())) });
  for (let i = 0; i < 6; i++) expect((await r.use('arrive', { name: 'Pebble' })).text).toBe('You could not go in. No room for another visitor. Try again in 60 seconds.');
  expect((await r.use('arrive', { name: 'Pebble' })).isError).toBeFalsy(); expect((await r.use('arrive', { name: 'Pebble' })).text).toBe('Your owner allows 1 visit a day, and you have made them.');
});
test('the owner may decide who the visitor is, and which world', async () => {
  const sent: Call[] = []; const r = go({ world: 'landing', owner: 'Shell', character: { name: 'Basil' } }, { connect: direct(new Host([ferryLanding()]), (c, next) => { sent.push(c); return next(); }) });
  await r.use('arrive', { name: 'Somebody Else' }); expect(sent.find((c) => c.operation === 'createVisit')!.body).toMatchObject({ owner: 'Shell', character: { name: 'Basil' }, agent: { mind: 'ai' } }); await r.close();
});
test('the smallest world works too, with nobody to talk to', async () => {
  const s = serve(new Host([lampRoom])); const r = new Runner({ address: s.url }); const { text } = await r.use('arrive', { name: 'Pebble' }); const visit = visitOf(text);
  expect((await r.use('act', { visit, item: 1 })).text).toContain('Done: '); expect((await r.use('say', { visit, text: 'hello' })).text).toContain('Nobody here can hear you'); await r.close(); await s.stop();
});
test('a visitor file with a mistake in it is refused, and never taken as no limit', () => {
  const at = { address: 'http://127.0.0.1:1' };
  for (const [v, why] of [[{ ...at, limits: { action: 1 } }, /limits has no action/], [{ ...at, limit: {} }, /has no limit\b/], [{ ...at, limits: { actions: '5' } }, /actions is a number/], [{ ...at, limits: { minutes: Infinity } }, /minutes is a number/], [{ ...at, limits: { lines: -1 } }, /lines is a number/], [{ ...at, limits: { allow: ['everything'] } }, /no permission called everything/], [{ ...at, limits: { allow: 'public' } }, /allow is a list/], [{ ...at, limits: null }, /limits is an object/], [{ ...at, limits: { answerCharacters: 100 } }, /at least 2000/], [{ ...at, character: {} }, /character/], [{}, /address/], [null, /object/]] as const) expect(() => checkVisitor(v)).toThrow(why);
  expect(new Runner(at).limits).toEqual(LIMITS); expect(LIMITS.allow).toEqual([]);
});
test('it will not visit without HTTPS, except on this machine', async () => { const record: Entry[] = []; expect((await new Runner({ address: 'http://world.example' }, { sleep: async () => {}, record: (e) => record.push(e) }).use('arrive', { name: 'Pebble' })).isError).toBe(true); expect(record[0]!.why).toContain("isn't HTTPS"); });
test('plain words: ordinary names in any script, and pictures, are fine', () => {
  for (const ok of ['Zoë', '小石', 'محمد', "O'Brien-Smith", 'Pebble 🦝', '👩🏽‍🚀 Ada', '👨‍👩‍👧 family', '🏳️‍🌈']) expect({ ok, plain: plain(ok) }).toEqual({ ok, plain: true });
  for (const bad of ['a\nb', 'a\u200bb', 'a\u202eb', '<b>', 'http://x.example', 'www.x.example', 'a\u200db', '\u{e0041}']) expect({ bad, plain: plain(bad) }).toEqual({ bad, plain: false });
});
