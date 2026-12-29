/** The MCP version: each revision's opening, then a visit through the official client, as an AI app would make it. */
import { afterAll, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ferryLanding } from '../examples/text-world/game.ts';
import { Host } from 'visit/host';
import { serve } from 'visit/http';
import { mcp, type Message } from 'visit/mcp';
import { Runner } from 'visit/runner';
import { tools } from 'visit/tools';

const KEY = 'inv_for_testing_only_0123456789';
const landing = serve(new Host([ferryLanding({ pace: 0.05, world: { access: 'invitation' } })], { invitations: { [KEY]: 'Shell' } })); const dir = mkdtempSync(join(tmpdir(), 'visit-mcp-'));
afterAll(async () => { await landing.stop(); rmSync(dir, { recursive: true }); });
const ask = (method: string, params: object = {}, id: unknown = 1) => ({ jsonrpc: '2.0', id, method, params });
const NOW = { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} } };
const server = () => { const s = mcp(new Runner({ address: landing.url })); return async (m: unknown) => (await s(m)) as any; };

test('the current revision: every request says its version', async () => {
  const s = server();
  expect((await s(ask('server/discover', NOW))).result).toMatchObject({ resultType: 'complete', capabilities: { tools: {} }, ttlMs: expect.any(Number), cacheScope: 'public', supportedVersions: expect.arrayContaining(['2026-07-28', '2025-11-25']) });
  expect((await s(ask('tools/list', NOW))).result).toMatchObject({ resultType: 'complete', ttlMs: expect.any(Number), cacheScope: 'public', tools });
  expect((await s(ask('tools/call', { ...NOW, name: 'look', arguments: {} }))).result).toMatchObject({ resultType: 'complete', isError: true, content: [{ type: 'text' }] });
  expect((await s(ask('tools/list'))).error.code).toBe(-32602); expect((await s(ask('tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } }))).error.code).toBe(-32602);
  expect((await s(ask('tools/list', { _meta: { ...NOW._meta, 'io.modelcontextprotocol/protocolVersion': '1900-01-01' } }))).error).toMatchObject({ code: -32022, data: { requested: '1900-01-01', supported: expect.arrayContaining(['2026-07-28']) } });
  expect((await s(ask('tools/call', { ...NOW, name: 'fetch' }))).error).toEqual({ code: -32602, message: 'Unknown tool' }); expect((await s(ask('resources/list', NOW))).error.code).toBe(-32601);
});
test('earlier revisions: initialize first, and nothing they would not know', async () => {
  const s = server(); expect((await s(ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } }))).result).toMatchObject({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'visit' } });
  expect(await s({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeUndefined(); expect(Object.keys((await s(ask('tools/list'))).result)).toEqual(['tools']); expect((await s(ask('ping'))).result).toEqual({});
  expect((await server()(ask('initialize', { protocolVersion: '2099-01-01' }))).result.protocolVersion).toBe('2025-11-25');
});
test('what is not a request gets an error, and what is cancelled gets nothing', async () => {
  const s = server(); for (const m of [null, [], 'x', [ask('tools/list')], { id: 1, method: 'x' }, { ...ask('x'), id: {} }]) expect((await s(m)).error.code).toBe(-32600);
  const slow = mcp({ tools, use: () => Bun.sleep(30).then(() => ({ text: 'late' })) } as unknown as Runner); const a = slow(ask('tools/call', { ...NOW, name: 'look' }, 7)); await slow({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 7 } } as Message);
  expect(await a).toBeUndefined(); expect(((await slow(ask('tools/call', { ...NOW, name: 'look' }, 7))) as any).result.content[0].text).toBe('late');
});

const command = (from: string, more: string[] = [], env: Record<string, string> = { VISIT_INVITATION: KEY }) => ({ command: process.execPath, args: [resolve(import.meta.dir, '../examples/ai-visitor/mcp.ts'), from, ...more], env: { PATH: process.env.PATH!, ...env } });
for (const mode of ['auto', 'legacy'] as const) test(`a whole visit through the official client (${mode})`, async () => {
  const record = join(dir, `${mode}.jsonl`); const file = join(dir, `${mode}.yaml`); writeFileSync(file, `address: ${landing.url}\nlimits: { lines: 3 }\n`);
  const client = new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode } }); await client.connect(new StdioClientTransport({ ...command(file, ['--record', record]), stderr: 'pipe' }));
  const use = async (name: string, args: Record<string, unknown>) => { const r = (await client.callTool({ name, arguments: args })) as any; return { text: r.content[0].text as string, isError: r.isError }; };
  expect((await client.listTools()).tools.map((t) => t.name)).toEqual(['worlds', 'find', 'arrive', 'peek', 'look', 'act', 'interact', 'try', 'say', 'leave']);
  const { text } = await use('arrive', { name: 'Pebble' }); const visit = /visit_[a-z0-9]{12}/.exec(text)![0]; expect(text).toContain('You have 3 lines.');
  expect((await use('act', { visit, item: 1 })).isError).toBe(false); expect((await use('say', { visit, text: 'Is that your cat?' })).text).toContain('Done');
  await client.close(); await Bun.sleep(300);
  // the app went away without leaving, so the runner left for it
  const kept = readFileSync(record, 'utf8'); expect(kept).toContain('"what":"left"'); expect(kept).not.toContain(KEY);
}, 20_000);
test('a visitor file that would let too much through, or holds a key, stops it before it starts', async () => {
  const run = async (yaml: string) => { const file = join(dir, 'bad.yaml'); writeFileSync(file, yaml); const { command: c, args, env } = command(file); const p = Bun.spawn([c, ...args], { env, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' }); return { code: await p.exited, out: await new Response(p.stdout).text(), err: await new Response(p.stderr).text() }; };
  expect(await run(`address: ${landing.url}\nlimits: { alow: [public] }\n`)).toMatchObject({ code: 2, out: '', err: expect.stringContaining('limits has no alow') });
  const key = await run(`address: ${landing.url}\ninvitation: ${KEY}\n`); expect(key).toMatchObject({ code: 2, out: '' }); expect(key.err).not.toContain(KEY);
});
