/** bun run conformance <address> [world] [--level basic|production] [--restart <command>] [--no-speech] [--patience <seconds>] [--json]. See README.md for what goes in the environment. */
import { parseArgs } from 'node:util';
import { examine, worldsAt } from './examine.ts';

const { positionals: [root, only], values } = parseArgs({ allowPositionals: true, options: { 'no-speech': { type: 'boolean' }, patience: { type: 'string' }, json: { type: 'boolean' }, level: { type: 'string' }, restart: { type: 'string' } } });
const patienceSeconds = Number(values.patience ?? 5);
if (!root || Number.isNaN(patienceSeconds) || !['basic', 'production', undefined].includes(values.level)) { console.error('Usage: bun run conformance <address> [world] [--level basic|production] [--restart <command>] [--no-speech] [--patience <seconds>] [--json]'); process.exit(2); }
const { VISIT_INVITATION: invitation, VISIT_ISSUER: issuer, VISIT_CLIENT_ID: id, VISIT_CLIENT_SECRET: secret } = process.env;
if (id && (!issuer || !secret)) { console.error('To sign in, set VISIT_ISSUER and VISIT_CLIENT_SECRET as well as VISIT_CLIENT_ID.'); process.exit(2); }
/** Runs the command, and waits for the host to be back. */
const restart = values.restart && (async () => {
  const done = await Bun.spawn(['sh', '-c', values.restart!], { stdout: 'ignore', stderr: 'inherit' }).exited; if (done) throw new Error(`the restart command ended with ${done}`);
  for (let n = 0; n < 150; n++) { if (await fetch(`${root}/.well-known/visit`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false)) return; await Bun.sleep(200); }
  throw new Error("the host didn't come back within 30 seconds");
});
let failed = 0; const all = [];
try {
  for (const w of only ? [only] : await worldsAt(root)) {
    const r = await examine(root, w, { speak: !values['no-speech'], patienceSeconds, ...(values.level ? { level: values.level as 'basic' | 'production' } : {}), ...(invitation ? { invitation } : {}), ...(id ? { client: { issuer: issuer!, id, secret: secret! } } : {}), ...(restart ? { restart } : {}) });
    const by = (o: string) => r.results.filter((x) => x.outcome === o); failed += by('failed').length; all.push(r);
    if (values.json) continue;
    console.log(`\n${r.world.name} (${w}), at the ${r.level === 'basic' ? 'Basic' : 'Production'} level\n`);
    for (const x of r.results) console.log(`  ${{ passed: '✓', failed: '✗', not_checked: '–' }[x.outcome]} ${x.rule.id.padEnd(11)}${x.outcome === 'failed' ? `${x.note}\n${' '.repeat(15)}The rule: ${x.rule.text}` : x.outcome === 'not_checked' ? `Not checked: ${x.note}` : (x.note ? `Passed, but ${x.note}` : 'Passed')}`);
    for (const m of r.unknownModules) console.log(`  – ${m}: there are no checks for this module`);
    console.log(`\n  ${by('failed').length ? `Does not pass ${r.level === 'basic' ? 'Basic' : 'Production'}` : `Passes what was checked of ${r.level === 'basic' ? 'Basic' : 'Production'}`}: ${by('passed').length} passed, ${by('failed').length} failed, ${by('not_checked').length} not checked.`);
    console.log(`  A person has to check ${r.review.length} more: ${r.review.map((x) => x.id).join(', ')}.`);
  }
} catch (e) { console.error((e as Error).message); process.exit(2); }
if (values.json) console.log(JSON.stringify(all, null, 2));
process.exit(failed ? 1 : 0);
