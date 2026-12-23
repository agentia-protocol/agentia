/**
 * Holds README.md to Standard Readme (https://github.com/RichardLitt/standard-readme/blob/main/spec.md): the sections it
 * needs, in its order, a table of contents that lists them, and the package's own description. Also that every heading it
 * links to, here or on another page, and every command it tells people to run, is there, and that the versions and the
 * testing tool's options are the real ones, and that the pictures are there. scripts/check.ts checks the links to files.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

interface Package { name: string; description?: string; packageManager?: string; scripts?: Record<string, string> }

/** The sections Standard Readme names, in order. Any others go between Usage and API. */
const BEFORE = ['Table of Contents', 'Security', 'Background', 'Install', 'Usage'];
const AFTER = ['API', 'Maintainers', 'Thanks', 'Contributing', 'License'];
const REQUIRED = ['Table of Contents', 'Install', 'Usage', 'Contributing', 'License'];

/** The anchor GitHub gives a heading. */
const anchor = (heading: string) => heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');

/** A page without its code blocks: a comment in one isn't a heading. */
const proseOf = (text: string) => text.replace(/^```[\s\S]*?^```/gm, '');
const headingsOf = (prose: string) => [...prose.matchAll(/^(#{1,6}) (.+)$/gm)].map(([, hashes, name]) => ({ depth: hashes!.length, name: name!.trim() }));

/** What is wrong with a README. `read` gives another file of the repository, and `there` says whether there is one. */
export function readmeProblems(text: string, pkg: Package, read: (path: string) => string, there: (path: string) => boolean): string[] {
  const problems: string[] = [];
  const check = (ok: boolean, what: string) => { if (!ok) problems.push(what); };
  const prose = proseOf(text);

  // the title may be a picture with the name as its text, as in a banner
  const banner = prose.match(/<h1[\s\S]*?<\/h1>/)?.[0];
  const name = banner?.match(/<img [^>]*alt="([^"]+)"/)?.[1] ?? prose.match(/^# (.+)$/m)?.[1];
  check(!!name && !/^## /m.test(prose.slice(0, prose.indexOf(name))), 'the title has to come first');
  check(!!name && (name === pkg.name || name.replaceAll('_', '').includes(`(${pkg.name})`)), `the title has to give the package's name, ${pkg.name}`);

  const short = prose.replace(banner ?? /^# .+$/m, '').split('\n').find((l) => l.trim() && !/^(\[!\[|!\[|<\/?[a-z])/.test(l));
  check(!!pkg.description && short === pkg.description, "the line after the badges has to be package.json's description");
  check((short ?? '').length < 120, 'the short description has to be under 120 characters');

  const headings = headingsOf(prose);
  const sections = headings.filter((h) => h.depth === 2).map((h) => h.name);
  for (const r of REQUIRED) check(sections.includes(r), `there is no ${r} section`);
  check(sections.at(-1) === 'License', 'License has to be the last section');
  const place = (s: string) => (BEFORE.includes(s) ? BEFORE.indexOf(s) : AFTER.includes(s) ? BEFORE.length + 1 + AFTER.indexOf(s) : BEFORE.length);
  sections.forEach((s, i) => { if (i) check(place(s) >= place(sections[i - 1]!), `${s} can't come after ${sections[i - 1]}`); });

  const contents = prose.split(/^## Table of Contents$/m)[1]?.split(/^## /m)[0] ?? '';
  const listed = [...contents.matchAll(/^- \[(.+)\]\(#(.+)\)$/gm)].map(([, name, to]) => [name!, to!]);
  const expected = sections.filter((s) => s !== 'Table of Contents');
  check(JSON.stringify(listed) === JSON.stringify(expected.map((s) => [s, anchor(s)])), `the table of contents has to list: ${expected.join(', ')}`);

  const anchors = new Set(headings.map((h) => anchor(h.name)));
  for (const [, a] of prose.matchAll(/\]\(#([^)]+)\)/g)) check(anchors.has(a!), `there is no heading for #${a}`);
  for (const [, page, a] of prose.matchAll(/\]\(([^):#\s]+\.md)#([^)]+)\)/g)) check(headingsOf(proseOf(read(page!))).some((h) => anchor(h.name) === a), `${page} has no heading for #${a}`);
  for (const [, script] of text.matchAll(/\bbun run ([\w:-]+)/g)) check(!!pkg.scripts?.[script!], `there is no script called ${script}`);

  // a missing picture, or one that says nothing to somebody who can't see it
  for (const [tag] of prose.matchAll(/<(?:img|source) [^>]+>/g)) {
    const file = tag.match(/ (?:src|srcset)="([^"]+)"/)?.[1] ?? 'no file';
    if (!/^https?:/.test(file)) check(there(file), `there is no picture at ${file}`);
    if (tag.startsWith('<img')) check(/ alt="[^"]+"/.test(tag), `${file} needs alt text`);
  }

  check(!/reduced-motion[^"]*color-scheme|color-scheme[^"]*reduced-motion/.test(prose), 'GitHub shows a source that names both reduced motion and a colour scheme to everybody with that theme');

  // what goes out of date by itself
  const draft = read('bindings/http/openapi.yaml').match(/^  version: (\S+)$/m)?.[1] ?? 'no version';
  const named = [...text.matchAll(/\b\d+\.\d+\.\d+-+draft\.\d+/g)].map(([v]) => v.replace('--', '-'));
  check(named.length > 0 && named.every((v) => v === draft), `it has to say the protocol is ${draft}, wherever it gives a version`);
  const bun = pkg.packageManager?.replace('bun@', '');
  check(!!bun && text.includes(`[Bun](https://bun.sh) ${bun}`), `it has to say that the version of Bun is ${bun}`);
  const usage = read('packages/conformance/cli.ts').match(/'Usage: (.+?)'/)?.[1] ?? 'no usage';
  check(text.replace(/\s+/g, ' ').includes(usage), `it has to give the testing tool's options as: ${usage}`);
  return problems;
}

if (import.meta.main) {
  const root = resolve(import.meta.dir, '..');
  const read = (path: string) => readFileSync(join(root, path), 'utf8');
  const problems = readmeProblems(read('README.md'), JSON.parse(read('package.json')), read, (path) => existsSync(join(root, path)));
  for (const p of problems) console.error(`✗ README.md: ${p}`);
  if (!problems.length) console.log('README.md follows Standard Readme');
  process.exit(problems.length ? 1 : 0);
}
