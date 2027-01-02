/**
 * Lets an AI app visit a world: an MCP server on standard input and output.
 *
 *   bun run mcp <address, invitation link or visitor file> [--record <file>] [--keys <file>] [--seal <file>] [--local]
 *
 * With an address alone, the visitor has the strictest limits. A visitor file (see visitor.yaml) says who they are
 * and what they may do. An invitation is a link, or a key. It can also come from the environment: VISIT_INVITATION. So
 * does what to answer at its door, as JSON by the name of each field: VISIT_DOOR_ANSWERS. With --keys, a door that has opened
 * once is remembered in that file, which is a secret. With --seal, worlds that take seals know the visitor as the one who came
 * before (modules/seal.md). The file is made if it isn't there. Whoever has it is this visitor, so keep it, and keep a copy.
 * If it may `wander`, it can also look for worlds in a registry: the one in its file, or else the one that everybody shares. `registry: none` is none.
 * It goes only to public addresses in either way. With --local, also to ones on this machine, to try things out.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';
import { mcp } from 'visit/mcp';
import { checkVisitor, Runner } from 'visit/runner';
import { newSeal } from 'visit/seal';
import { REGISTRY } from './registry.ts';

// standard output is for the protocol alone
const stop = (why: string): never => { console.error(why); process.exit(2); };
let runner!: Runner;
try {
  const { values: { record, keys, seal, local }, positionals: [from] } = parseArgs({ args: process.argv.slice(2), allowPositionals: true, options: { local: { type: 'boolean' }, record: { type: 'string' }, keys: { type: 'string' }, seal: { type: 'string' } } });
  const { VISIT_INVITATION: invitation } = process.env;
  if (!from && !invitation) stop('usage: bun run mcp <address, invitation link or visitor file> [--record <file>] [--keys <file>] [--seal <file>] [--local]');
  const said = !from ? {} : /^https?:/.test(from) ? { address: from } : parse(readFileSync(from, 'utf8'));
  if (said?.invitation || (!/^https?:/.test(from ?? '') && String(said?.address).includes('#'))) stop('An invitation is a key. Take it out of the file, and put it in VISIT_INVITATION');
  if (said?.door?.answers) stop('What opens a door is a secret. Take it out of the file, and put it in VISIT_DOOR_ANSWERS');
  // (their files are beside the visitor file)
  for (const a of Object.values((said?.avatars ?? {}) as Record<string, { file?: unknown } | null>)) if (typeof a?.file === 'string') { a.file = resolve(dirname(from!), a.file); if (!existsSync(a.file as string)) stop(`There is no file ${a.file as string}`); }
  if (said?.avatars) console.error('What it wears is sent to each world it goes to that draws its visitors. A rare one can be recognised from one world to the next, and where the public may watch, anybody watching can copy its shape');
  const answers = process.env.VISIT_DOOR_ANSWERS ? JSON.parse(process.env.VISIT_DOOR_ANSWERS) : undefined;
  // (never written over: a lost one can't be made again)
  if (seal && !existsSync(seal)) writeFileSync(seal, `${newSeal()}\n`, { mode: 0o600, flag: 'wx' });
  if (!seal && (invitation ?? from)?.includes('#invitation=')) console.error('An invitation for one visitor needs --seal <file>, so that the world knows it again');
  if (record) appendFileSync(record, '', { mode: 0o600 });
  const { registry = REGISTRY, ...who } = said ?? {}; const roams = who.limits?.wander && who.limits.wander !== 'no' && registry !== 'none';
  if (roams) console.error(`It may look for worlds in ${String(registry)}, which sees what it looks for`);
  runner = new Runner(checkVisitor({ ...who, ...(registry !== 'none' ? { registry } : {}), ...(invitation ? { invitation } : {}), ...(answers ? { door: { ...who.door, answers } } : {}) }), {
    ...(record ? { record: (e) => appendFileSync(record, `${JSON.stringify(e)}\n`) } : {}),
    ...(local ? { reach: { allowLocal: true } } : {}),
    ...(seal ? { seal: readFileSync(seal, 'utf8') } : {}),
    ...(keys ? { keys: { load: () => (existsSync(keys) ? JSON.parse(readFileSync(keys, 'utf8')) : {}), save: (all) => writeFileSync(keys, JSON.stringify(all), { mode: 0o600 }) } } : {}),
  });
} catch (e) { stop((e as Error).message); }

const answer = mcp(runner); const working = new Set<Promise<void>>();
const send = (m: object) => process.stdout.write(`${JSON.stringify(m)}\n`);
const lines = createInterface({ input: process.stdin });
lines.on('line', (line) => {
  if (!line.trim()) return;
  let m: unknown; try { m = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not JSON' } }); return; }
  const work = answer(m).then((a) => { if (a) send(a); }).catch((e) => console.error((e as Error).message)).finally(() => working.delete(work)); working.add(work);
});
// the app has gone: leave, rather than stand about in somebody's world
const bye = async () => { await Promise.race([Promise.all(working).then(() => runner.close()), new Promise((ok) => setTimeout(ok, 5000))]); process.exit(0); };
lines.on('close', () => void bye()); for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => void bye());
