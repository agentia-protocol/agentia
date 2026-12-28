/** The message model from spec/schema, compiled, and the calls from the HTTP API. */
import Ajv2020, { type ErrorObject, type ValidateFunction } from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';

const root = resolve(import.meta.dir, '../../..');
const yaml = (path: string) => parse(readFileSync(join(root, path), 'utf8'));

const ajv = new Ajv2020({ strict: true, strictRequired: false, strictTypes: false, allErrors: true });
addFormats(ajv);
const base = 'https://schemas.invalid/';
const written = new Map<string, Record<string, unknown>>();
for (const f of readdirSync(join(root, 'spec/schema')).filter((n) => n.endsWith('.yaml'))) {
  const s = yaml(`spec/schema/${f}`); ajv.addSchema({ ...s, $id: base + f });
  for (const [def, d] of Object.entries(s.$defs)) written.set(`${f.replace('.yaml', '')}#${def}`, d as Record<string, unknown>);
}
/** A shape as it is written, by name. */
export function definition(name: string): Record<string, unknown> {
  const d = written.get(name); if (!d) throw new Error(`no such shape: ${name}`);
  return d;
}
/** Compiles a shape that isn't one of the messages. */
export const compile = (schema: object): ValidateFunction => ajv.compile(schema);

/** A shape by name: `core#Visit`. */
export function shape(name: string): ValidateFunction {
  const [file, def] = name.split('#');
  const v = ajv.getSchema(`${base}${file}.yaml#/$defs/${def}`);
  if (!v) throw new Error(`no such shape: ${name}`);
  return v;
}

/** What is wrong with a value, or nothing. */
export function faults(name: string, value: unknown): { pointer: string; detail: string }[] {
  const v = shape(name);
  if (v(value)) return [];
  return (v.errors ?? []).slice(0, 10).map((e: ErrorObject) => ({ pointer: e.instancePath || '/', detail: e.message ?? 'is not valid' }));
}

export interface Operation {
  id: string;
  method: string;
  /** `/worlds/{world}/visits` */
  path: string;
  level: 'basic' | 'production';
  /** Takes a body. */
  body: boolean;
  /** The statuses its page lists. */
  statuses: number[];
  /** Its 200s have the RateLimit headers. */
  limited: boolean;
  /** The scopes that will do, if it takes an access token. */
  scopes: string[];
}
const api = yaml('bindings/http/openapi.yaml');
/** What a host of worlds serves. A registry is a service of its own (registry.ts). */
export const operations: Operation[] = Object.entries(api.paths as Record<string, Record<string, any>>).flatMap(([path, item]) =>
  ['get', 'post', 'delete'].filter((m) => item[m] && item[m]['x-module'] !== 'registry').map((m) => ({ id: item[m].operationId, method: m.toUpperCase(), path, level: item[m]['x-level'], body: !!item[m].requestBody, statuses: Object.keys(item[m].responses).map(Number), limited: Object.entries(item[m].responses as Record<string, any>).some(([k, r]) => k.startsWith('2') && r.headers?.['RateLimit-Limit']), scopes: ((item[m].security ?? []) as Record<string, string[]>[]).flatMap((s) => s.oauth ?? []) })));

export const vocabulary = {
  verbs: yaml('vocab/verbs.yaml') as Record<string, { means: string; or?: string; module?: string }>,
  codes: yaml('vocab/codes.yaml') as Record<string, { means: string; at: 'call' | 'action' | 'knock' }>,
  effects: yaml('vocab/effects.yaml') as Record<string, { means: string }>,
  events: yaml('vocab/events.yaml') as Record<string, { means: string }>,
  entrances: yaml('vocab/entrances.yaml') as Record<string, { means: string }>,
  endReasons: yaml('vocab/end-reasons.yaml') as Record<string, { means: string }>,
};
