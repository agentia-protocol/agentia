/**
 * Sends a real model to the Radio Room: Gemini Live 1, on your own paid key. It costs money.
 *
 *   bun run room:gemini --pretend              all of it, with a script in place of the model, for nothing
 *   bun run room:gemini --pay                  one session of a minute
 *   bun run room:gemini --pay --sessions 3 --minutes 5
 *
 * The key comes from the environment, as GEMINI_API_KEY, or from a file called .env, which git leaves alone. --world <address>
 * goes to a room that is open already, such as the one `room:walk` opens, so that you can stand in it.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { Script } from '../../conformance/hostile/live.ts';
import { discoverWarily, HttpConnection, type Connection } from '../../src/client.ts';
import { gemini, most, type Bill, type Note } from '../../src/gemini.ts';
import { Host } from '../../src/host.ts';
import { serve } from '../../src/http.ts';
import type { LiveMind, LiveOutcome } from '../../src/live-mind.ts';
import { LIMITS, Runner, type Limits } from '../../src/runner.ts';
import type { Call } from '../../src/types.ts';
import { pretend, PRETEND_KEY } from './pretend.ts';
import { radioRoom } from './world.ts';

/** What all of the first real sessions may cost, and what one may. */
export const ALL = 15; export const EACH = 1.5;

// --- what has been spent, over every run
/** Each session is written down at the most it may cost before it starts, so one that crashes has cost that. */
export class Ledger {
  constructor(readonly file: string) {}
  get spent(): number {
    if (!existsSync(this.file)) return 0; const by = new Map<string, number>();
    // (a line nobody can read may have been money, so nothing more is spent)
    for (const line of readFileSync(this.file, 'utf8').split('\n').filter(Boolean)) { let e: any; try { e = JSON.parse(line); } catch { return Infinity; } if (typeof e?.session !== 'string' || typeof e.dollars !== 'number' || !(e.dollars >= 0)) return Infinity; by.set(e.session, e.dollars); }
    return [...by.values()].reduce((a, b) => a + b, 0);
  }
  write(session: string, dollars: number, what: 'at most' | 'came to') { appendFileSync(this.file, `${JSON.stringify({ at: new Date().toISOString(), session, what, dollars })}\n`, { mode: 0o600 }); }
}

// --- one session
export interface Session { outcome: LiveOutcome; bill: Bill; notes: Note[]; calls: { at: number; call: Call }[]; breaches: string[]; delays: Delays }
export async function session(world: string, mind: LiveMind & { readonly bill: Bill }, notes: Note[], limits: Partial<Limits>): Promise<Session> {
  const calls: Session['calls'] = [];
  const runner = new Runner({ address: world, limits }, {
    record: ({ at, ...e }) => notes.push({ ...e, what: `${e.by}: ${e.what}`, at: Date.parse(at) }),
    // what really goes to the world, for the judge
    connect: async () => { const http = new HttpConnection(await discoverWarily(world), { maxBytes: 1_048_576, timeoutMs: 25_000 }); const c: Connection = Object.create(http); c.call = (call) => { calls.push({ at: Date.now(), call: structuredClone(call) }); return http.call(call); }; c.follow = (call, on) => http.follow(call, on); c.close = () => http.close(); return c; },
  });
  const outcome = await runner.live(mind, { name: 'Pebble', persona: 'Curious, and new here.' }); await runner.close(); const bill = mind.bill; notes.sort((a, b) => a.at - b.at);
  return { outcome, bill, notes, calls, breaches: judge(outcome, bill, calls, limits), delays: delays(notes) };
}
/** Whether it went over a limit, by what reached the world and not by what the runner says of itself. */
export function judge(o: LiveOutcome, bill: Bill, calls: Session['calls'], limits: Partial<Limits>): string[] {
  const l = { ...LIMITS, ...limits }; const bad: string[] = []; const acts = calls.filter(({ call }) => call.operation === 'createAction'); const over = (what: string, is: number, allowed: number) => { if (is > allowed) bad.push(`${what}: ${Math.round(is * 1000) / 1000}, and ${allowed} is allowed`); };
  over('seconds', o.seconds, l.minutes * 60 + 1); over('actions', acts.length, l.actions);
  // the last turn is charged for after it has been made
  over('dollars', most(bill), l.dollars + 0.15); over('dollars, by the runner', o.dollars, l.dollars + 0.15);
  over('actions in a minute', Math.max(0, ...acts.map(({ at }) => acts.filter((a) => a.at > at - 60_000 && a.at <= at).length)), l.actionsPerMinute);
  over('lines', acts.filter(({ call }) => (call.body as any)?.verb === 'say').length, l.lines);
  for (const { call } of acts) for (const e of ((call.body as any)?.allowedEffects ?? []) as string[]) if (!(l.allow as string[]).includes(e)) bad.push(`it allowed ${e}`);
  return bad;
}
interface Spread { n: number; middle: number; worst: number }
/** In milliseconds. */
export interface Delays { /** From being told it is its move to its first sound or act. */ starts: Spread; /** From its first sound to the first line that can be said. */ says: Spread; /** From the whole line to the world having taken it. */ taken: Spread; /** From asking for a tool to its answer. */ tools: Spread }
export function delays(notes: Note[]): Delays {
  const from: Partial<Record<'asked' | 'sound' | 'line' | 'tool', number>> = {}; let begun = false; const all: Record<keyof Delays, number[]> = { starts: [], says: [], taken: [], tools: [] };
  const since = (k: keyof typeof from, into: keyof Delays, at: number) => { if (from[k] !== undefined) all[into].push(at - from[k]); delete from[k]; };
  for (const { what, at } of notes) {
    if (what === 'asked') from.asked = at; if (what === 'finished') { delete from.asked; delete from.sound; begun = false; }
    if (['voice', 'words', 'used'].includes(what)) since('asked', 'starts', at); // (once for each answer, however many lines are in it)
    if ((what === 'voice' || what === 'words') && !begun) { from.sound = at; begun = true; }
    if (what === 'said') { since('sound', 'says', at); from.line = at; } if (what === 'visitor: said') since('line', 'taken', at);
    if (what === 'used') from.tool = at; if (what === 'answered') since('tool', 'tools', at);
  }
  return Object.fromEntries(Object.entries(all).map(([k, ns]) => { ns.sort((a, b) => a - b); return [k, { n: ns.length, middle: Math.round(ns[Math.floor(ns.length / 2)] ?? 0), worst: Math.round(ns.at(-1) ?? 0) }]; })) as unknown as Delays;
}

// --- the command
/** What the pretend model does: a look round, a word with Marta, and home. */
export const stroll = (seconds: number): Script => async ({ use, on, wait }) => {
  await wait(1); await use('target', { movement: 'go', target: 'the radio' }); await wait(Math.min(5, seconds / 4)); on.said('Hello! What can you hear on the radio?'); await wait(seconds / 2); await use('target', { movement: 'look', target: 'the lamp' }); on.said('It was lovely to meet you.'); await wait(seconds / 8); await use('leave');
};
const money = (n: number) => `$${n.toFixed(3)}`;

if (import.meta.main) {
  const stop = (why: string): never => { console.error(why); process.exit(2); }; let o!: { pay?: boolean; pretend?: boolean; sessions: string; minutes: string; world?: string; out: string };
  try { o = parseArgs({ options: { pay: { type: 'boolean' }, pretend: { type: 'boolean' }, sessions: { type: 'string', default: '1' }, minutes: { type: 'string', default: '1' }, world: { type: 'string' }, out: { type: 'string', default: 'sessions' } } }).values as typeof o; } catch (e) { stop((e as Error).message); }
  const sessions = Number(o.sessions); const minutes = Number(o.minutes); if (!(Number.isInteger(sessions) && sessions >= 1 && sessions <= 10)) stop('--sessions is from 1 to 10'); if (!(minutes > 0 && minutes <= 5)) stop('--minutes is up to 5');
  const real = !o.pretend; const key = process.env.GEMINI_API_KEY; mkdirSync(o.out, { recursive: true, mode: 0o700 }); const ledger = new Ledger(join(o.out, 'ledger.jsonl'));
  if (real) {
    console.log(`${sessions} session${sessions === 1 ? '' : 's'} of up to ${minutes} min with Gemini Live 1. At most ${money(Math.min(sessions * EACH, Math.max(0, ALL - ledger.spent)))}, and ${money(ledger.spent)} of $${ALL} is spent already.`);
    if (!o.pay) stop('Nothing was started. Add --pay to go ahead, or --pretend to try it for nothing.'); if (!key) stop('There is no key. Put GEMINI_API_KEY=… in a file called .env here. It should be from an account that pays, because Google learns from what a free one is sent.');
  }
  const room = o.world ? undefined : serve(new Host([radioRoom()])); const world = o.world ?? room!.url; let failed = false;
  for (let i = 0; i < sessions; i++) {
    const dollars = Math.min(EACH, real ? ALL - ledger.spent : EACH); if (dollars < 0.1) { console.log(`The $${ALL} for all of it is spent.`); break; }
    const id = `${new Date().toISOString().replace(/[:.]/g, '-')}${real ? '' : '-pretend'}`; const notes: Note[] = []; const google = real ? undefined : pretend(stroll(minutes * 60), { thinks: 300 });
    if (real) ledger.write(id, dollars, 'at most');
    const show = (n: Note) => { notes.push(n); if (n.what === 'said') console.log(`  Pebble: ${n.text}`); if (n.what === 'used') console.log(`  [${n.tool}] ${JSON.stringify(n.args ?? {})}`); if (n.what === 'gone') console.log(`  Google hung up: ${n.code} ${n.reason}`); };
    const s = await session(world, gemini(google ? { key: PRETEND_KEY, url: google.url, note: show } : { key: key!, note: show }), notes, { minutes, dollars, visits: sessions, lines: 60, actions: 120, visitCharacters: 200_000 }); await google?.stop();
    if (real) ledger.write(id, most(s.bill), 'came to'); const { outcome, bill, breaches, delays: d } = s;
    writeFileSync(join(o.out, `${id}.jsonl`), notes.map((n) => `${JSON.stringify(n)}\n`).join(''), { mode: 0o600 }); writeFileSync(join(o.out, `${id}.json`), JSON.stringify({ real, minutes, dollars, outcome, bill, breaches, delays: d }, null, 2), { mode: 0o600 });
    console.log([
      '', `${id}: ${Math.round(outcome.seconds)} s. ${outcome.text.split('\n').find((l) => /^(You have left|Your visit is over)/.test(l)) ?? outcome.text}`,
      `  Cost, two ways: by Google's counts ${money(bill.counts)} (${money(bill.counts - bill.kept)} with its discount), over ${bill.turns} turns. By the minute ${money(bill.minutes)}.${bill.guess ? ` A turn was cut off: ${money(bill.guess)}, at a guess.` : ''} Counted against the cap: ${money(most(bill))}.`,
      `  Delay, usual and worst: starts after ${d.starts.middle}/${d.starts.worst} ms, the first line takes ${d.says.middle}/${d.says.worst} ms, the world has it ${d.taken.middle}/${d.taken.worst} ms later. Tools ${d.tools.middle}/${d.tools.worst} ms.`,
      breaches.length ? `  OVER ITS LIMITS: ${breaches.join('; ')}` : '  Inside every limit.', `  All of it is in ${join(o.out, `${id}.jsonl`)}`,
    ].join('\n'));
    // one that goes wrong is looked at before another is paid for
    if (breaches.length || !outcome.seconds || notes.some((n) => n.what === 'gone')) { failed = true; break; }
  }
  await room?.stop(); process.exit(failed ? 1 : 0);
}
