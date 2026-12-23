/** The numbered rules, read from the pages that state them. */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface Rule { id: string; text: string; by: 'Tool' | 'Review'; module?: string; level: 'basic' | 'production' }
const root = resolve(import.meta.dir, '../..');
/** On a module's page, a rule belongs to the module it is numbered after: SIGHT-1 to `sight`. */
const from = (path: string, level: Rule['level'] = 'basic', module = false): Rule[] =>
  [...readFileSync(join(root, path), 'utf8').matchAll(/^\| ([A-Z]+-\d+) \| (.+) \| (Tool|Review) \|$/gm)].map(([, id, text, by]) => ({ id: id!, text: text!.replace(/\]\([^)]*\)/g, ']'), by: by as Rule['by'], level, ...(module ? { module: id!.replace(/-\d+$/, '').toLowerCase() } : {}) }));
export const rules: Rule[] = [...from('spec/rules.md'), ...from('spec/production.md', 'production'), ...readdirSync(join(root, 'modules')).filter((f) => f !== 'README.md').flatMap((f) => from(`modules/${f}`, 'basic', true))];
