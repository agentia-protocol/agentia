/** bun run conformance <address> [world] [--no-speech] [--patience <seconds>] [--json]. An invitation goes in VISIT_INVITATION. */
import { parseArgs } from 'node:util';
import { examine, worldsAt } from './examine.ts';

const { positionals: [root, only], values } = parseArgs({ allowPositionals: true, options: { 'no-speech': { type: 'boolean' }, patience: { type: 'string' }, json: { type: 'boolean' } } });
const patienceSeconds = Number(values.patience ?? 5);
if (!root || Number.isNaN(patienceSeconds)) { console.error('Usage: bun run conformance <address> [world] [--no-speech] [--patience <seconds>] [--json]'); process.exit(2); }
let failed = 0; const all = [];
try {
  for (const id of only ? [only] : await worldsAt(root)) {
    const r = await examine(root, id, { speak: !values['no-speech'], patienceSeconds, ...(process.env.VISIT_INVITATION ? { invitation: process.env.VISIT_INVITATION } : {}) });
    const by = (o: string) => r.results.filter((x) => x.outcome === o); failed += by('failed').length; all.push(r);
    if (values.json) continue;
    console.log(`\n${r.world.name} (${id})\n`);
    for (const x of r.results) console.log(`  ${{ passed: '✓', failed: '✗', not_checked: '–' }[x.outcome]} ${x.rule.id.padEnd(11)}${x.outcome === 'failed' ? `${x.note}\n${' '.repeat(15)}The rule: ${x.rule.text}` : x.outcome === 'not_checked' ? `Not checked: ${x.note}` : (x.note ? `Passed, but ${x.note}` : 'Passed')}`);
    for (const m of r.unknownModules) console.log(`  – ${m}: there are no checks for this module`);
    console.log(`\n  ${by('failed').length ? 'Does not pass Basic' : 'Passes what can be checked of Basic from outside'}: ${by('passed').length} passed, ${by('failed').length} failed, ${by('not_checked').length} not checked.`);
    console.log(`  A person has to check ${r.review.length} more: ${r.review.map((x) => x.id).join(', ')}.`);
  }
} catch (e) { console.error((e as Error).message); process.exit(2); }
if (values.json) console.log(JSON.stringify(all, null, 2));
process.exit(failed ? 1 : 0);
