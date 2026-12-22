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
const reasons = parse(read('vocab/reasons.yaml'));
const used = [...`${read('bindings/http/openapi.yaml')}${read('examples/valid/visits.yaml')}`.matchAll(/reason: ([a-z_]+)/g)].map((m) => m[1]!);
for (const r of used) check(r in reasons, `the reason ${r} is used and isn't in vocab/reasons.yaml`);

// --- pages
const files = [...new Bun.Glob('**/*.{md,yaml}').scanSync({ cwd: root })].filter((f) => !f.startsWith('node_modules'));
for (const f of files.filter((n) => n.endsWith('.md'))) {
  const text = read(f);
  for (const [, link] of text.matchAll(/\]\(([^)#\s]+)[^)]*\)/g)) {
    if (!/^https?:/.test(link!)) check(existsSync(join(root, dirname(f), link!)), `${f}: broken link ${link}`);
  }
  for (const [, body] of text.matchAll(/```json\n([\s\S]*?)```/g)) {
    try { check(shape('core#ActionBody')(JSON.parse(body!)) as boolean, `${f}: an example isn't an action`); } catch (e) { problems.push(`${f}: ${(e as Error).message}`); }
  }
}
for (const f of files.filter((n) => /^(spec|bindings|modules|vocab|examples)\//.test(n))) {
  check(!/agentia/i.test(read(f)), `${f} names the project; the protocol must not`);
}

for (const p of problems) console.error(`✗ ${p}`);
console.log(`${passed} passed, ${problems.length} failed`);
process.exit(problems.length ? 1 : 0);
