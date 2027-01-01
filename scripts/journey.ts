/**
 * Goes the way the guide sends people, on the real internet: bun run journey. It takes the visitor file and the question out of guides/sending-an-ai.md,
 * looks in the registry that everybody shares, and peeks at what it finds. At least one world has to let that visitor in. It goes into none of them, unless
 * you add --enter: then it walks into the first that would have it, and leaves again.
 *
 * It isn't part of `bun run test`, because worlds come and go whatever is in this repository. CI runs it every day (.github/workflows/journey.yml).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { checkVisitor, Runner, type RunnerOptions, type Visitor } from 'visit/runner';
import { REGISTRY } from '../examples/ai-visitor/registry.ts';

export const GUIDE = join(import.meta.dir, '../guides/sending-an-ai.md');
/** What the guide says to write in the file, and to ask for. */
export function fromGuide(text: string): { visitor: Visitor; question: string } {
  const part = text.split('**So that it finds worlds by itself,**')[1] ?? '';
  const file = part.match(/```yaml\n([\s\S]*?)```/)?.[1]; const question = part.match(/ask for "([^"]+)"/)?.[1];
  if (!file || !question) throw new Error('the guide no longer says how an AI finds worlds by itself, or says it in another way');
  const said = parse(file) as object;
  return { visitor: checkVisitor({ registry: REGISTRY, ...said }), question };
}

export interface Journey { found: number; open: string[]; closed: { name: string; why: string }[]; visited?: string; problems: string[] }
/** Most of a minute's allowance of looking is left over. */
const MOST = 10;
export async function journey(visitor: Visitor, question: string, { enter = false, ...o }: { enter?: boolean } & RunnerOptions = {}): Promise<Journey> {
  const r = new Runner(visitor, o); const out: Journey = { found: 0, open: [], closed: [], problems: [] };
  try {
    const seen = await r.use('find', { words: question });
    const names = [...seen.text.matchAll(/^- (found \d+): ("(?:[^"\\]|\\.)*")/gm)].slice(0, MOST).map(([, handle, name]) => ({ handle: handle!, name: JSON.parse(name!) as string }));
    out.found = names.length;
    if (!names.length) { out.problems.push(`asked for "${question}", and was shown no world: ${seen.text}`); return out; }
    for (const { handle, name } of names) {
      const { text, isError } = await r.use('peek', { world: handle });
      if (!isError && text.includes('To go in, `arrive`')) out.open.push(name);
      else out.closed.push({ name, why: text.split('\n').at(-1)! });
      if (enter && out.visited === undefined && out.open.at(-1) === name) {
        const inside = await r.use('arrive', { name: 'Pebble', world: handle }); const visit = /\b(visit_[a-z0-9]{12})\b/.exec(inside.text)?.[1];
        if (inside.isError || !visit) { out.problems.push(`${name} said to come in, and then: ${inside.text}`); continue; }
        const left = await r.use('leave', { visit }); if (left.isError) out.problems.push(`couldn't leave ${name}: ${left.text}`); out.visited = name;
      }
    }
    if (!out.open.length) out.problems.push('found worlds, and may go into none of them');
  } finally { await r.close(); }
  return out;
}

if (import.meta.main) {
  const { visitor, question } = fromGuide(readFileSync(GUIDE, 'utf8')); let j!: Journey;
  // (a world that restarts just now is no reason to wake anybody)
  for (let go = 1; go <= 3; go++) { if (go > 1) await Bun.sleep(15_000); j = await journey(visitor, question, { enter: process.argv.includes('--enter') }); if (!j.problems.length) break; }
  console.log(`Asked ${visitor.registry} for "${question}", and was shown ${j.found}`);
  for (const name of j.open) console.log(`  may go in    ${name}${name === j.visited ? ' (went in, and left)' : ''}`);
  for (const { name, why } of j.closed) console.log(`  stays out    ${name}: ${why}`);
  for (const p of j.problems) console.error(`✗ ${p}`);
  process.exit(j.problems.length ? 1 : 0);
}
