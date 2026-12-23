/** Each edit to the spec as it stands, and whether the check calls it a break. */
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { breaking, honest } from '../scripts/breaking.ts';

const read = (p: string) => { try { return readFileSync(join(import.meta.dir, '..', p), 'utf8'); } catch { return undefined; } };
const [API, CORE, WS] = ['bindings/http/openapi.yaml', 'spec/schema/core.yaml', 'spec/schema/websocket.yaml'];
const changed = (file: string, from: string | RegExp, to: string) => breaking(read, (p) => { const t = read(p); if (p !== file) return t; const n = t!.replace(from, to); if (n === t) throw new Error(`${from} isn't in ${file}`); return n; });

test('nothing changed, so nothing breaks', () => expect(breaking(read, read).breaks).toEqual([]));
const breaks: [string, string, string | RegExp, string, string][] = [
  ['a call is gone', API, '  /worlds/{world}/visits/{visit}/recap:', '  /worlds/{world}/visits/{visit}/summary:', '/recap: is gone'],
  ['a field in an answer is gone', CORE, '      appearance: { type: string, maxLength: 400, description: "How you', '      looks: { type: string, maxLength: 400, description: "How you', 'appearance is gone'],
  ['an answer may leave something out', CORE, 'required: [lastEventId, summary, menu, createdAt]', 'required: [lastEventId, menu, createdAt]', 'may now leave out summary'],
  ['a request has to have more', CORE, '    description: What a visitor sends to arrive.\n    required: [character]', '    description: What a visitor sends to arrive.\n    required: [character, owner]', 'now has to have owner'],
  ['a request may be shorter than it was', CORE, 'persona: { type: string, maxLength: 400', 'persona: { type: string, maxLength: 100', 'maxLength was 400, and is 100'],
  ['an answer may be longer than it was', CORE, 'message: { type: string, maxLength: 600 }', 'message: { type: string, maxLength: 900 }', 'maxLength was 600, and is 900'],
  ['a request may be longer, and is also given back', CORE, 'persona: { type: string, maxLength: 400', 'persona: { type: string, maxLength: 800', 'maxLength was 400, and is 800'],
  ['a fixed word is new in an answer', CORE, 'enum: [active, ended]', 'enum: [active, ended, paused]', 'can now be paused'],
  ['a fixed word is no longer taken', CORE, 'enum: [lean, full]', 'enum: [lean]', 'no longer takes full'],
  ['a type changed', CORE, 'remainingAllowance: { type: integer', 'remainingAllowance: { type: string', 'was integer, and is string'],
  ['a credential is no longer taken', API, 'security: [{}, { invitation: [] }, ', 'security: [{ invitation: [] }, ', 'no longer takes nothing'],
  ['a call for one module is now for every host', API, /(operationId: getKnock[\s\S]*?)      x-module: door\n/, '$1', 'and now every Basic host has to serve it'],
  ['every Basic host has more to do', API, /(operationId: listActions[\s\S]*?x-level: )production/, '$1basic', 'every Basic host now has to serve it'],
  ['a header is gone', API, "            Location: { $ref: '#/components/headers/Location' }\n", '', '201 no longer has Location'],
  ['a condition is new for whoever sends', WS, '    required: [type, id, operation]', '    if: { required: [follow] }\n    then: { required: [query] }\n    required: [type, id, operation]', 'has a new condition'],
  ['a shared word is gone', 'vocab/verbs.yaml', /^wave:/m, 'greet:', 'wave is gone'],
];
for (const [name, file, from, to, says] of breaks) test(`a break: ${name}`, () => { const r = changed(file, from, to); expect(r.breaks.join('\n')).toContain(says); expect(honest(r)).toBe(false); });
const fine: [string, string, string | RegExp, string][] = [
  ['a new field in an answer', CORE, '      endReason: { $ref: \'#/$defs/Word\', description: "From', '      mood: { type: string }\n      endReason: { $ref: \'#/$defs/Word\', description: "From'],
  ['a new optional field in a request', CORE, '    required: [character]\n    properties:\n', '    required: [character]\n    properties:\n      mood: { type: string }\n'],
  ['a request may be longer', CORE, 'owner: { type: string, minLength: 1, maxLength: 80', 'owner: { type: string, minLength: 1, maxLength: 160'], ['other words in a description', CORE, 'A world in a list.', 'One world, in a list.'], ['a new shared word', 'vocab/verbs.yaml', /^wave:/m, 'bow: { means: "Bow" }\nwave:'],
];
for (const [name, file, from, to] of fine) test(`not a break: ${name}`, () => expect(changed(file, from, to).breaks).toEqual([]));
test('a new call breaks worlds that had its module, and nobody if the module is as new', () => {
  const without = (page: boolean) => (p: string) => { const t = read(p); return p === 'modules/home.md' && !page ? undefined : p === API ? t!.replace(/  \/worlds\/\{world\}\/removals:\n[\s\S]*?(?=  \/worlds)/, '') : t; };
  expect(breaking(without(false), read).breaks).toEqual([]); expect(breaking(without(true), read).breaks.join()).toContain('/removals: is new');
});
test('a break is allowed with the right number', () => {
  const r = (from: string, to: string, breaks = ['x']) => honest({ from, to, breaks });
  expect([r('1.0.0-draft.4', '1.0.0-draft.5'), r('1.0.0-draft.4', '1.0.0-draft.4'), r('1.2.0', '1.3.0'), r('1.2.0', '2.0.0'), r('1.2.0', '1.3.0', [])]).toEqual([true, false, false, true, true]);
});
