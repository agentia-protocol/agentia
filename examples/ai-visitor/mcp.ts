/**
 * Lets an AI app visit a world: an MCP server on standard input and output.
 *
 *   bun run mcp <address or visitor file> [--record <file>]
 *
 * With an address alone, the visitor has the strictest limits. A visitor file (see visitor.yaml) says who they are
 * and what they may do. The invitation, if the world needs one, comes from the environment: VISIT_INVITATION.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';
import { mcp } from '../../src/mcp.ts';
import { checkVisitor, Runner } from '../../src/runner.ts';

// standard output is for the protocol alone
const stop = (why: string): never => { console.error(why); process.exit(2); };
let runner!: Runner;
try {
  const { values: { record }, positionals: [from] } = parseArgs({ args: process.argv.slice(2), allowPositionals: true, options: { record: { type: 'string' } } });
  if (!from) stop('usage: bun run mcp <address or visitor file> [--record <file>]');
  const said = /^https?:/.test(from!) ? { address: from } : parse(readFileSync(from!, 'utf8'));
  if (said?.invitation) stop('An invitation is a key. Take it out of the file, and put it in VISIT_INVITATION');
  if (record) appendFileSync(record, '', { mode: 0o600 });
  runner = new Runner(checkVisitor({ ...said, ...(process.env.VISIT_INVITATION ? { invitation: process.env.VISIT_INVITATION } : {}) }), record ? { record: (e) => appendFileSync(record, `${JSON.stringify(e)}\n`) } : {});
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
