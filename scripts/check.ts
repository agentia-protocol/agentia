/**
 * Checks the message model: every schema compiles, every example in examples/valid matches its
 * shape, and every one in examples/invalid fails for the reason it gives. Also the word lists, the
 * links between pages, and that the protocol never carries the project's name (it may change).
 */
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parse } from 'yaml';
import { file as toolsFile, written as tools } from './mcp.ts';

const root = resolve(import.meta.dir, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const problems: string[] = [];
let passed = 0;
const check = (ok: boolean, what: string) => { if (ok) passed++; else problems.push(what); };

// --- schemas
const ajv = new Ajv2020({ strict: true, strictRequired: false, strictTypes: false, allErrors: true });
addFormats(ajv);
const base = 'https://schemas.invalid/';
const schemas = readdirSync(join(root, 'spec/schema')).filter((f) => f.endsWith('.yaml'));
const defs = new Map<string, string[]>();
for (const f of schemas) {
  const s = parse(read(`spec/schema/${f}`));
  ajv.addSchema({ ...s, $id: base + f });
  defs.set(f.replace('.yaml', ''), Object.keys(s.$defs));
}
const shape = (ref: string) => {
  const [file, def] = ref.split('#');
  if (!defs.get(file!)?.includes(def!)) throw new Error(`no such shape: ${ref}`);
  return ajv.getSchema(`${base}${file}.yaml#/$defs/${def}`)!;
};
for (const [file, names] of defs) for (const n of names) {
  try { shape(`${file}#${n}`); passed++; } catch (e) { problems.push(`schema ${file}#${n}: ${(e as Error).message}`); }
}

// every required field is described where it is required (conditions, in `if` and `then`, aside)
const walk = (node: unknown, at: string) => {
  if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${at}/${i}`));
  if (!node || typeof node !== 'object') return;
  const s = node as Record<string, unknown>;
  if (Array.isArray(s.required) && s.properties) for (const r of s.required) check(r in (s.properties as object), `${at}: requires ${r}, which it doesn't describe`);
  for (const [k, v] of Object.entries(s)) if (!['if', 'then'].includes(k)) walk(v, `${at}/${k}`);
};
for (const f of [...schemas.map((n) => `spec/schema/${n}`), 'bindings/http/openapi.yaml']) walk(parse(read(f)), f);

// --- examples
interface Example { name: string; shape: string; value: unknown; fails?: string }
const examples = (dir: string) =>
  readdirSync(join(root, 'examples', dir)).flatMap((f) => parse(read(`examples/${dir}/${f}`)) as Example[]);
for (const x of examples('valid')) {
  const v = shape(x.shape);
  check(v(x.value) as boolean, `should match ${x.shape}: ${x.name}: ${ajv.errorsText(v.errors)}`);
}
for (const x of examples('invalid')) {
  const v = shape(x.shape);
  const ok = v(x.value) as boolean;
  check(!ok, `should be refused by ${x.shape}: ${x.name}`);
  if (!ok) check(v.errors!.some((e) => e.keyword === x.fails), `refused for the wrong reason (${ajv.errorsText(v.errors)}): ${x.name}`);
}

// --- word lists
const word = shape('core#Word');
for (const f of readdirSync(join(root, 'vocab')).filter((n) => n.endsWith('.yaml'))) {
  const list = parse(read(`vocab/${f}`)) as Record<string, Record<string, string>>;
  for (const [w, entry] of Object.entries(list)) {
    check(word(w) as boolean, `vocab/${f}: ${w} isn't a word`);
    check(typeof entry.means === 'string' && Object.keys(entry).every((k) => ['means', 'or', 'module', 'at'].includes(k)), `vocab/${f}: ${w} is malformed`);
    if (entry.or) check(entry.or in list, `vocab/${f}: ${w} falls back to ${entry.or}, which isn't listed`);
  }
}
const known = {
  code: parse(read('vocab/codes.yaml')),
  endReason: parse(read('vocab/end-reasons.yaml')),
};
const written = `${read('bindings/http/openapi.yaml')}\n${read('examples/valid/visits.yaml')}`;
for (const [field, list] of Object.entries(known)) {
  for (const [, w] of written.matchAll(new RegExp(`\\b${field}: ([a-z_]+)`, 'g'))) check(w! in list, `${field} ${w} is used and isn't in the word list`);
}
// each problem's page is named after its code
for (const [, page, code] of written.matchAll(/problems\/([a-z-]+)'.*?\bcode: ([a-z_]+)/g)) check(page!.replaceAll('-', '_') === code, `the problem page ${page} doesn't match its code ${code}`);

// --- conventions (bindings/http/README.md)
const api = parse(read('bindings/http/openapi.yaml'));
for (const path of Object.keys(api.paths)) for (const part of path.split('/').filter(Boolean)) {
  check(/^(\{[a-z]+\}|\.well-known|[a-z]+(-[a-z]+)*)$/.test(part), `${path}: ${part} isn't lower-case words with hyphens`);
}
const operations = Object.entries(api.paths as Record<string, Record<string, any>>).flatMap(([path, item]) =>
  ['get', 'post', 'put', 'patch', 'delete'].filter((m) => item[m]).map((m) => ({ at: `${m.toUpperCase()} ${path}`, method: m, op: item[m] })));
for (const { at, method, op } of operations) {
  check(['basic', 'production'].includes(op['x-level']), `${at} doesn't say its level`);
  const replies = Object.entries(op.responses as Record<string, any>);
  check(replies.some(([c]) => c === '429') || method === 'delete', `${at} doesn't describe 429`);
  for (const [code, r] of replies) if (code.startsWith('2')) {
    check(!!r.headers?.['X-Request-Id'], `${at} ${code} has no X-Request-Id`);
    if (code === '201' && !path201Exempt(at)) check(!!r.headers.Location, `${at} creates something and doesn't say where`);
  }
  if (method === 'post' && op.requestBody && !/\/(live-sessions|removals|knocks|answers|listings|reports)$/.test(at)) check(JSON.stringify(op.parameters ?? []).includes('IdempotencyKey'), `${at} can't be retried safely`);
}
// a ticket and a key are shown once and never read again, so they have no address
function path201Exempt(at: string) { return at.endsWith('/live-tickets') || at.endsWith('/keys'); }
const names = (node: unknown, at: string) => {
  if (Array.isArray(node)) return node.forEach((n) => names(n, at));
  if (!node || typeof node !== 'object') return;
  const n = node as Record<string, any>;
  if (n.properties && (n.type === 'object' || n.required)) for (const [k, v] of Object.entries(n.properties as Record<string, any>)) {
    // (client_id is the JWT standards' name)
    check(/^[a-z][a-zA-Z0-9]*$/.test(k) || k === 'client_id', `${at}: ${k} isn't camelCase`);
    const time = JSON.stringify(v ?? '').includes('Timestamp') || v?.format === 'date-time';
    if (time) check(k.endsWith('At'), `${at}: ${k} is a time, so its name should end in At`);
  }
  for (const v of Object.values(n)) names(v, at);
};
for (const f of schemas) names(parse(read(`spec/schema/${f}`)), f);

// --- the MCP tools are made from the schemas, and never by hand
check(existsSync(join(root, toolsFile)) && read(toolsFile) === tools, `${toolsFile} is out of date. Run: bun run mcp:tools`);

// --- a rule that a person has to check says why
const reviewed = ['spec/rules.md', 'spec/production.md', ...readdirSync(join(root, 'modules')).map((f) => `modules/${f}`)].flatMap((f) => [...read(f).matchAll(/^\| ([A-Z]+-\d+) \| .+ \| Review \|$/gm)].map((m) => m[1]!));
const explained = [...read('spec/review.md').matchAll(/^\| ([A-Z]+-\d+) \| /gm)].map((m) => m[1]!);
for (const id of reviewed) check(explained.filter((x) => x === id).length === 1, `${id} is for a person, and spec/review.md doesn't say why, or says it twice`);
for (const id of explained) check(reviewed.includes(id), `spec/review.md explains ${id}, which isn't marked Review`);

// --- every module says how settled it is, the same in both places, and nothing is Steady by one maker's word
const table = read('modules/README.md');
for (const f of readdirSync(join(root, 'modules')).filter((n) => n !== 'README.md')) {
  const [, state, why] = /^# .+\n\n\*\*\[(Steady|Trying|Sketch)\]\(README\.md#how-settled-each-one-is\)\.\*\* (.+)$/m.exec(read(`modules/${f}`)) ?? [];
  check(!!state, `modules/${f} doesn't say how settled it is, under its heading`);
  const row = table.split('\n').find((l) => l.startsWith('| [') && l.includes(`](${f})`));
  check(!!row?.includes(`**${state}**`), `modules/README.md doesn't say that ${f} is ${state}`);
  if (state === 'Steady') check(/Served by .+ and .+/.test(why!), `modules/${f} is Steady, and doesn't name two makers: "Served by … and …"`);
}

// --- pages
const quoted = readdirSync(join(root, 'examples/smallest')).map((f) => read(`examples/smallest/${f}`));
const files = [...new Bun.Glob('**/*.{md,yaml}').scanSync({ cwd: root })].filter((f) => !/(^|\/)node_modules\//.test(f));
for (const f of files.filter((n) => n.endsWith('.md'))) {
  const text = read(f);
  for (const [, link] of text.matchAll(/\]\(([^)#\s]+)[^)]*\)/g)) {
    if (!/^https?:/.test(link!)) check(existsSync(join(root, dirname(f), link!)), `${f}: broken link ${link}`);
  }
  // code quoted from a file is the file
  for (const [, code] of text.matchAll(/```ts\n([\s\S]*?)```/g)) check(quoted.some((q) => q.trim() === code!.trim()), `${f}: quotes code that isn't in examples/smallest`);
  for (const [, body] of text.matchAll(/```json\n([\s\S]*?)```/g)) {
    try { check(shape('core#ActionRequest')(JSON.parse(body!)) as boolean, `${f}: an example isn't an action`); } catch (e) { problems.push(`${f}: ${(e as Error).message}`); }
  }
}
// somebody may build a world from this page alone, so what it shows has to be right
const shown = [...read('guides/five-calls.md').matchAll(/```jsonc\n([\s\S]*?)```/g)].map(([, b]) => b!.replace(/ +\/\/ .*$/gm, '').trim());
const oneCall = ['core#World', 'core#VisitRequest', 'core#VisitCreated', 'core#Scene', 'core#ActionRequest', 'core#Action', 'core#Recap', 'core#Event', 'core#Problem'];
check(shown.length === oneCall.length, 'guides/five-calls.md has another number of examples than scripts/check.ts knows');
for (const [i, name] of oneCall.entries()) for (const one of name.startsWith('core#Action') ? (shown[i] ?? '').split('\n') : [shown[i] ?? '']) {
  // (the token and the scene on arriving are only hinted at)
  try { const v = JSON.parse(one); const s = shape(name === 'core#VisitCreated' ? 'core#Visit' : name); check(s(name === 'core#VisitCreated' ? v.visit : v) as boolean, `guides/five-calls.md: the example of ${name} is wrong: ${ajv.errorsText(s.errors)}`); } catch (e) { problems.push(`guides/five-calls.md: the example of ${name}: ${(e as Error).message}`); }
}
for (const f of files.filter((n) => /^(spec|bindings|modules|vocab|examples|guides|packages)\//.test(n))) {
  check(!/agentia/i.test(read(f)), `${f} names the project; the protocol must not`);
}

for (const f of files.filter((n) => /^(spec|bindings|modules|vocab|examples|guides|packages)\//.test(n))) {
  check(!/\bspaces?\b/i.test(read(f)), `${f} says space; the word is world`);
}

for (const p of problems) console.error(`✗ ${p}`);
console.log(`${passed} passed, ${problems.length} failed`);
process.exit(problems.length ? 1 : 0);
