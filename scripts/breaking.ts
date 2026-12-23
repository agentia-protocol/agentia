/**
 * Names every change since an earlier version that would break somebody: bun run breaking [git ref].
 * A break needs a new draft number now, and a new major version after 1.0.0 (STABLE-2).
 *
 * What a visitor sends and what it is sent are different. Asking for more breaks a sender, and promising less
 * breaks a reader. This looks at shapes. A field that keeps its shape and changes its meaning needs a person.
 */
import { readFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { parse } from 'yaml';

type Read = (path: string) => string | undefined;
type Node = Record<string, any>;
type Way = 'sent' | 'received';
const API = 'bindings/http/openapi.yaml';
const LISTS = ['verbs', 'codes', 'effects', 'events', 'end-reasons', 'entrances', 'doors'].map((f) => `vocab/${f}.yaml`);

class Version {
  readonly #files = new Map<string, Node>();
  constructor(readonly read: Read) {}
  file(path: string): Node { let f = this.#files.get(path); if (!f) { f = parse(this.read(path) ?? '{}') as Node; this.#files.set(path, f); } return f; }
  /** Follows `$ref`, keeping what is written next to it. */
  at(n: Node | undefined, file: string): { n: Node | undefined; file: string; id: string } {
    let id = '';
    while (n && typeof n.$ref === 'string') {
      const { $ref, ...beside }: Node = n; const [p, pointer] = $ref.split('#') as [string, string]; if (p) file = posix.join(posix.dirname(file), p);
      let to: any = this.file(file); for (const k of pointer.split('/').slice(1)) to = to?.[k.replaceAll('~1', '/').replaceAll('~0', '~')];
      id = `${file}#${pointer}`; n = to && { ...to, ...beside };
    }
    return { n, file, id };
  }
}

export function breaking(readOld: Read, readNew: Read): { from: string; to: string; breaks: string[] } {
  const a = new Version(readOld); const b = new Version(readNew); const breaks = new Set<string>(); const seen = new Set<string>();
  const say = (where: string, what: string) => breaks.add(`${where}: ${what}`);

  const compare = (x: Node | undefined, xf: string, y: Node | undefined, yf: string, way: Way, where: string) => {
    const o = a.at(x, xf); const w = b.at(y, yf);
    // a shared shape is looked at once each way, and named after itself
    if (o.id || w.id) { const k = `${o.id} ${w.id} ${way}`; if (seen.has(k)) return; seen.add(k); where = `${(o.id || w.id).split('/').at(-1)} (${way})`; }
    if (o.n === undefined || w.n === undefined || typeof o.n !== 'object' || typeof w.n !== 'object') { if (o.n !== undefined && !same(o.n, w.n)) say(where, 'is gone'); return; }
    const [p, q] = [o.n, w.n]; const sent = way === 'sent';
    if (p.type !== q.type && !(p.type === undefined && !sent)) say(where, `was ${p.type ?? 'anything'}, and is ${q.type ?? 'anything'}`);
    if (!same(p.const, q.const)) say(where, `was always ${p.const}, and is ${q.const}`);
    if (!same(p.enum, q.enum)) { const [from, to] = [p.enum ?? [], q.enum ?? []] as [unknown[], unknown[]]; const odd = !p.enum || !q.enum ? (sent === !p.enum ? ['a list of its own'] : []) : sent ? from.filter((v) => !to.includes(v)) : to.filter((v) => !from.includes(v)); if (odd.length) say(where, sent ? `no longer takes ${odd.join(', ')}` : `can now be ${odd.join(', ')}`); }
    for (const [k, up] of [['minLength', true], ['minimum', true], ['exclusiveMinimum', true], ['minItems', true], ['maxLength', false], ['maximum', false], ['exclusiveMaximum', false], ['maxItems', false], ['maxProperties', false]] as const) {
      const [from, to] = [p[k] ?? (up ? -Infinity : Infinity), q[k] ?? (up ? -Infinity : Infinity)]; const tighter = up ? to > from : to < from;
      if (from !== to && tighter === sent) say(where, `${k} was ${p[k] ?? 'not there'}, and is ${q[k] ?? 'not there'}`);
    }
    for (const k of ['pattern', 'format'] as const) if (p[k] !== q[k] && (sent ? q[k] !== undefined : p[k] !== undefined)) say(where, `its ${k} changed`);
    const [had, has] = [new Set<string>(p.required), new Set<string>(q.required)];
    if (sent) for (const r of has) if (!had.has(r)) say(where, `now has to have ${r}`);
    if (!sent) for (const r of had) if (!has.has(r)) say(where, `may now leave out ${r}`);
    if (sent && q.additionalProperties === false && p.additionalProperties !== false) say(where, 'takes nothing extra any more');
    for (const [k, v] of Object.entries((p.properties ?? {}) as Record<string, Node>)) { const next = q.properties?.[k]; if (next === undefined) say(where, `${k} is gone`); else compare(v, o.file, next, w.file, way, `${where}.${k}`); }
    for (const k of ['items', 'propertyNames', 'additionalProperties'] as const) if (typeof p[k] === 'object' || typeof q[k] === 'object') { if (typeof p[k] === 'object' && typeof q[k] === 'object') compare(p[k], o.file, q[k], w.file, way, `${where}[${k}]`); else if (sent ? typeof q[k] === 'object' : typeof p[k] === 'object') say(where, `its ${k} changed`); }
    for (const k of ['oneOf', 'anyOf'] as const) {
      const [from, to] = [(p[k] ?? []) as Node[], (q[k] ?? []) as Node[]]; if (sent ? to.length < from.length || (!from.length && to.length) : to.length > from.length) say(where, `has ${to.length} forms, and had ${from.length}`);
      from.slice(0, to.length).forEach((f, i) => compare(f, o.file, to[i], w.file, way, `${where}[${k} ${i + 1}]`));
    }
    // conditions, one by one: a new one binds whoever sends, and a dropped one frees whoever answers
    const conditions = (n: Node) => [...(n.if ? [{ if: n.if, then: n.then, else: n.else }] : []), ...((n.allOf ?? []) as Node[]).filter((c) => c.if)]; const parts = (n: Node) => ((n.allOf ?? []) as Node[]).filter((c) => !c.if);
    const [c1, c2] = [conditions(p), conditions(q)]; const [more, less] = [c2.filter((c) => !c1.some((d) => same(c, d))), c1.filter((c) => !c2.some((d) => same(c, d)))]; for (const c of sent ? more : less) say(where, `${sent ? 'has a new condition' : 'a condition is gone'}: ${JSON.stringify(c.then ?? c.else)}`);
    const [p1, p2] = [parts(p), parts(q)]; if (sent ? p2.length > p1.length : p2.length < p1.length) say(where, 'is put together differently'); p1.slice(0, p2.length).forEach((c, i) => compare(c, o.file, p2[i], w.file, way, `${where}[part ${i + 1}]`));
  };

  const calls = (v: Version) => new Map(Object.entries(v.file(API).paths as Record<string, Node>).flatMap(([path, item]) => ['get', 'post', 'put', 'patch', 'delete'].filter((m) => item[m]).map((m) => [`${m.toUpperCase()} ${path}`, { ...item[m], parameters: [...(item.parameters ?? []), ...(item[m].parameters ?? [])] } as Node] as const)));
  const [before, after] = [calls(a), calls(b)];
  for (const [at, op] of before) {
    const now = after.get(at); if (!now) { say(at, 'is gone'); continue; }
    if (op.operationId !== now.operationId) say(at, `was ${op.operationId}, and is ${now.operationId}`);
    if (op['x-level'] === 'production' && now['x-level'] === 'basic') say(at, 'every Basic host now has to serve it');
    for (const s of (op.security ?? []) as Node[]) { const name = (x: Node) => Object.entries(x).map(([k, v]) => `${k} ${(v as string[]).join(' ')}`.trim()).join(' and ') || 'nothing'; if (!((now.security ?? []) as Node[]).some((x) => name(x) === name(s))) say(at, `no longer takes ${name(s)}`); }
    const list = (v: Version, o: Node) => new Map((o.parameters as Node[]).map((p) => { const { n, file } = v.at(p, API); return [`${n!.in} ${n!.name}`, { n: n!, file }]; })); const [had, has] = [list(a, op), list(b, now)];
    for (const [k, { n, file }] of had) { const next = has.get(k); if (!next) say(at, `${k} is gone`); else { compare(n.schema, file, next.n.schema, next.file, 'sent', `${at} ${k}`); if (next.n.required && !n.required) say(at, `now has to have ${k}`); } }
    for (const [k, { n }] of has) if (n.required && !had.has(k)) say(at, `now has to have ${k}`);
    if (now.requestBody?.required && !op.requestBody?.required) say(at, 'now has to have a body');
    const body = (o: Node | undefined, type: string) => o?.content?.[type]?.schema ?? o?.content?.[type]?.itemSchema;
    if (op.requestBody) compare(body(op.requestBody, 'application/json'), API, body(now.requestBody, 'application/json'), API, 'sent', `${at} body`);
    for (const [code, r] of Object.entries(op.responses as Record<string, Node>)) {
      const next = now.responses[code]; if (!next) { if (code < '400') say(at, `no longer answers ${code}`); continue; }
      const [x, y] = [a.at(r, API), b.at(next, API)]; for (const h of Object.keys(x.n!.headers ?? {})) if (!y.n!.headers?.[h]) say(at, `${code} no longer has ${h}`);
      for (const type of Object.keys(x.n!.content ?? {})) compare(body(x.n, type), x.file, body(y.n, type), y.file, 'received', `${at} ${code}`);
    }
  }
  // (a call for a module that is new itself asks nothing of anybody who doesn't take the module)
  const fresh = (op: Node) => op['x-module'] !== undefined && a.read(`modules/${op['x-module']}.md`) === undefined;
  for (const [at, op] of after) if (op['x-level'] === 'basic' && before.get(at)?.['x-module'] && !op['x-module']) say(at, `was only for hosts with \`${before.get(at)!['x-module']}\`, and now every Basic host has to serve it`);
  for (const [at, op] of after) if (!before.has(at) && op['x-level'] === 'basic' && !fresh(op)) say(at, `is new, and every ${op['x-module'] ? `host with \`${op['x-module']}\`` : 'Basic host'} has to serve it`);
  const WS = 'spec/schema/websocket.yaml'; if (a.read(WS)) for (const [k, way] of [['FromVisitor', 'sent'], ['FromHost', 'received']] as const) compare({ $ref: `#/$defs/${k}` }, WS, { $ref: `#/$defs/${k}` }, WS, way, k);
  for (const f of LISTS) for (const w of Object.keys(a.file(f))) if (!(w in b.file(f))) say(f, `${w} is gone`);
  return { from: a.file(API).info.version, to: b.file(API).info.version, breaks: [...breaks] };
}

/** Whether the version number admits to what changed. */
export function honest({ from, to, breaks }: ReturnType<typeof breaking>): boolean {
  if (!breaks.length) return true;
  return from.includes('-') ? from !== to : from.split('.')[0] !== to.split('.')[0];
}

if (import.meta.main) {
  const ref = process.argv[2] ?? 'origin/main'; const root = resolve(import.meta.dir, '..');
  if (Bun.spawnSync(['git', 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd: root }).exitCode) { console.error(`There is no ${ref} to compare with.`); process.exit(2); }
  const result = breaking((p) => { const r = Bun.spawnSync(['git', 'show', `${ref}:${p}`], { cwd: root }); return r.exitCode ? undefined : r.stdout.toString(); }, (p) => { try { return readFileSync(join(root, p), 'utf8'); } catch { return undefined; } });
  for (const b of result.breaks) console.log(`- ${b}`);
  const ok = honest(result);
  console.log(`${result.breaks.length} breaking changes from ${result.from} (${ref}) to ${result.to}.${ok ? '' : result.from.includes('-') ? ' They need a new draft number.' : ' They need a new major version.'}`);
  process.exit(ok ? 0 : 1);
}
