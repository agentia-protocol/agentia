import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readmeProblems } from '../scripts/readme.ts';

const read = (f: string) => readFileSync(join(import.meta.dir, '..', f), 'utf8');
const there = (f: string) => existsSync(join(import.meta.dir, '..', f));
const pkg = JSON.parse(read('package.json')); const readme = read('README.md');

test('our README follows Standard Readme', () => { expect(readmeProblems(readme, pkg, read, there)).toEqual([]); });

/** Each breaks one thing in our own README, and is caught for that. */
const broken: [string, (s: string) => string, string][] = [
  ['no package name in the title', (s) => s.replace(` (${pkg.name})`, ''), "package's name"],
  ['a section before the title', (s) => `## Hello\n\n${s}`, 'title has to come first'],
  ['a banner that is not there', (s) => s.replace('banner-dark.gif', 'banner-night.gif'), 'no picture at .github/assets/banner-night.gif'],
  ['a banner with nothing to read out', (s) => s.replace(/ alt="[^"]+"/, ''), 'needs alt text'],
  ['a still that GitHub would show to everybody', (s) => s.replace('(prefers-reduced-motion: reduce)', '(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)'), 'everybody with that theme'],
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
  expect(readmeProblems(text, pkg, read, there).join('\n')).toContain(says);
});
