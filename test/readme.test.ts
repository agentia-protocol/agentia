import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readmeProblems } from '../scripts/readme.ts';

const read = (f: string) => readFileSync(join(import.meta.dir, '..', f), 'utf8');
const pkg = JSON.parse(read('package.json')); const readme = read('README.md');

test('our README follows Standard Readme', () => { expect(readmeProblems(readme, pkg, read)).toEqual([]); });

/** Each breaks one thing in our own README, and is caught for that. */
const broken: [string, (s: string) => string, string][] = [
  ['no package name in the title', (s) => s.replace(` _(${pkg.name})_`, ''), "package's name"],
  ['another description', (s) => s.replace(`\n${pkg.description}\n`, '\nSomething else\n'), "package.json's description"],
  ['a required section gone', (s) => s.replace('\n## Install\n', '\n### Install\n'), 'no Install section'],
  ['a section out of order', (s) => s.replace('\n## Security\n', '\n## Usage\n'), "can't come after"],
  ['something after the licence', (s) => `${s}\n## Afterword\n`, 'License has to be the last'],
  ['a section missing from the contents', (s) => s.replace('- [Status](#status)\n', ''), 'table of contents'],
  ['a link to no heading', (s) => s.replace('(#cli)', '(#clip)'), '#clip'],
  ['contents that lead to the wrong section', (s) => s.replace('- [Status](#status)', '- [Status](#usage)'), 'table of contents'],
  ['a link to no heading on another page', (s) => s.replace('#what-is-not-covered', '#what-is-covered'), 'spec/threat-model.md has no heading'],
  ['an old draft number', (s) => s.replace(/This is `[^`]+`/, 'This is `1.0.0-draft.0`'), 'wherever it gives a version'],
  ['an old Bun', (s) => s.replace(/(bun\.sh\) )[\d.]+/, '$11.0.0'), 'version of Bun'],
  ['an option the testing tool lacks', (s) => s.replace('[--no-speech]', '[--silent]'), "testing tool's options"],
  ['a command that is not there', (s) => s.replace('bun run landing', 'bun run landings'), 'landings'],
];
for (const [name, breakIt, says] of broken) test(`caught: ${name}`, () => {
  const text = breakIt(readme); expect(text).not.toBe(readme);
  expect(readmeProblems(text, pkg, read).join('\n')).toContain(says);
});
