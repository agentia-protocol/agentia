/**
 * A pretend Google, for everything but the bill: it speaks Gemini Live's side of the connection, with a script where the model
 * would be, and writes down whatever it is sent that Google's pages say it wouldn't take.
 */
import type { LivePlayed, Script } from '../../conformance/hostile/live.ts';
import { cost } from '../../src/gemini.ts';
import { jpegSize } from '../../src/live-mind.ts';

export const PRETEND_KEY = 'pretend-key-0123456789+/=';
export interface Pretend { url: string; played: LivePlayed; /** What Google wouldn't have taken. */ wrong: string[]; /** Dollars, for all it counted. */ charged(): number; turns: number; /** Anything at all, sent to the visitor. */ send(m: unknown): void; hangUp(code?: number, reason?: string): void; stop(): Promise<void> }
export interface PretendOptions { /** How long it thinks before it says or does a thing. */ thinks?: number; /** Changes what it sends. */ twist?: (m: any) => unknown[]; /** Doesn't let anybody in. */ shut?: boolean }

export function pretend(script: Script, { thinks = 5, twist = (m) => [m], shut = false }: PretendOptions = {}): Pretend {
  const played: LivePlayed = { live: true, shown: [], calls: 0, tools: [], late: 0, opened: 0, closed: 0, samples: 0, pictures: [], answers: [] };
  const wrong: string[] = []; const waiting = new Map<string, { name: string; ok: (a: string) => void }>(); let ws: Bun.ServerWebSocket<boolean> | undefined; let turn = false; let began = 0; let text = 0; let charged = 0; let saw = -Infinity; let queue = Promise.resolve();
  const bad = (what: string) => { if (!wrong.includes(what)) wrong.push(what); }; const only = (what: string, o: object, keys: string[]) => { for (const k of Object.keys(o ?? {})) if (!keys.includes(k)) bad(`${what} has no ${k}`); };
  const raw = (m: unknown) => { if (ws && !played.closed) ws.send(Buffer.from(typeof m === 'string' ? m : JSON.stringify(m))); }; const say = (m: object) => { for (const x of twist(m)) raw(x); };
  const usage = (said: number) => {
    // every turn is charged for all that is still in the session, up to where it is cut back
    const heard = Math.round(played.samples / 16_000 * 25); const seen = played.pictures.length * 70; const all = heard + seen + text; const k = Math.min(1, 24_000 / Math.max(1, all)); const of = (n: number) => Math.round(n * k);
    const u = { promptTokenCount: of(heard) + of(seen) + of(text), responseTokenCount: said, promptTokensDetails: [{ modality: 'TEXT', tokenCount: of(text) }, { modality: 'AUDIO', tokenCount: of(heard) }, { modality: 'IMAGE', tokenCount: of(seen) }], responseTokensDetails: [{ modality: 'AUDIO', tokenCount: said }] };
    out.turns++; charged += cost(u).dollars; return u;
  };
  const finish = (said = 0) => { if (!turn || waiting.size) return; turn = false; say({ serverContent: { turnComplete: true }, usageMetadata: usage(said) }); };
  const start = () => { if (!turn) began = Date.now(); turn = true; };
  /** One thing at a time, as a model does. */
  const next = (what: () => Promise<void>) => { queue = queue.then(what).catch((e) => bad(String(e))); return queue; };
  const speak = (words: string) => next(async () => {
    await Bun.sleep(thinks); if (played.closed) return; start(); const seconds = Math.min(8, words.length / 15); const parts = words.match(/[^]{1,20}/g) ?? [];
    say({ serverContent: { modelTurn: { role: 'model', parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(Math.round(seconds * 24_000) * 2).toString('base64') } }] } } });
    for (const p of parts) say({ serverContent: { outputTranscription: { text: p } } }); say({ serverContent: { generationComplete: true } }); finish(Math.round(seconds * 25));
  });
  const use = (tool: string, args: unknown = {}) => new Promise<string>((ok) => {
    if (played.closed) return ok(''); const id = `function-call-${played.calls++}`; waiting.set(id, { name: tool, ok });
    void next(async () => { await Bun.sleep(thinks); if (played.closed) return; start(); say({ toolCall: { functionCalls: [{ id, name: tool, args }] } }); });
  });

  function setup(s: any) {
    only('setup', s, ['model', 'generationConfig', 'systemInstruction', 'tools', 'realtimeInputConfig', 'sessionResumption', 'contextWindowCompression', 'inputAudioTranscription', 'outputAudioTranscription', 'proactivity']);
    if (s?.model !== 'models/gemini-live-1') bad(`there is no ${s?.model}`); if (s?.generationConfig?.responseModalities?.join() !== 'AUDIO') bad('it only answers in sound'); if (!s?.contextWindowCompression) bad('with pictures it would stop after two minutes');
    const { triggerTokens: from, slidingWindow } = s?.contextWindowCompression ?? {}; if (!(from <= 128_000 && slidingWindow?.targetTokens < from)) bad('a cut that cuts nothing');
    const all = (s?.tools ?? []).flatMap((t: any) => t.functionDeclarations ?? []);
    for (const f of all) { only('a function', f, ['name', 'description', 'behavior', 'parameters']); only('parameters', f.parameters, ['type', 'properties', 'required']); if (f.parameters && !Object.keys(f.parameters.properties ?? {}).length) bad('parameters with nothing in them'); for (const p of Object.values(f.parameters?.properties ?? {})) only('a parameter', p as object, ['type', 'description', 'enum']); }
    played.tools = all; played.shown.push(s?.systemInstruction?.parts?.map((p: any) => p.text).join('\n') ?? ''); played.opened = Date.now(); raw({ setupComplete: {} });
    void script({ use, on: { said: (t) => void speak(t), use: (_, tool, args) => void use(tool, args), spent: () => {}, gone: () => out.hangUp() }, played, wait: (s) => Bun.sleep(s * 1000) }).catch((e) => bad(String(e)));
  }
  function input(m: any) {
    if (m.audio) { only('audio', m.audio, ['data', 'mimeType']); if (m.audio.mimeType !== 'audio/pcm;rate=16000') bad(`sound as ${m.audio.mimeType}`); const b = Buffer.from(m.audio.data, 'base64'); if (!b.length || b.length % 2) bad('half a sample'); played.samples += b.length / 2; }
    else if (m.video) { only('video', m.video, ['data', 'mimeType']); const now = Date.now(); if (now - saw < 800) bad('more than a picture a second'); saw = now; const size = jpegSize(Buffer.from(m.video.data, 'base64')); if (m.video.mimeType !== 'image/jpeg' || !size) bad('a picture that is no JPEG'); played.pictures.push({ at: now, ...(size ?? { width: Infinity, height: Infinity }) }); }
    else bad(`input of ${Object.keys(m)}`);
  }
  const server = Bun.serve<boolean>({
    port: 0, hostname: '127.0.0.1',
    fetch: (req, s) => (s.upgrade(req, { data: new URL(req.url).searchParams.get('key') === PRETEND_KEY && !shut }) ? undefined : new Response('', { status: 404 })),
    websocket: {
      maxPayloadLength: 1_048_576,
      open(w) { if (!w.data) w.close(1007, `API key not valid: ${PRETEND_KEY}`); else if (ws) bad('it connected twice'); else ws = w; },
      message(w, data) {
        if (w !== ws || played.closed) return; let m: any; try { m = JSON.parse(String(data)); } catch { return bad('not JSON'); } const keys = Object.keys(m); if (keys.length !== 1) return bad(`a message with ${keys.length} things in it`);
        if (!played.opened && !m.setup) return bad('the first message was no setup'); if (m.setup) return played.opened ? bad('a second setup') : setup(m.setup);
        if (m.realtimeInput) return input(m.realtimeInput);
        if (m.clientContent) {
          only('clientContent', m.clientContent, ['turns', 'turnComplete']); /* (what it sent as an answer began, it couldn't have known) */ if (turn && Date.now() - began > 500) bad('it cut in on an answer');
          for (const t of m.clientContent.turns) { if (t.role !== 'user') bad(`words from ${t.role}`); for (const p of t.parts) { played.shown.push(p.text); text += Math.ceil(p.text.length / 4); } }
          if (m.clientContent.turnComplete) { start(); void next(async () => { await Bun.sleep(thinks); finish(); }); } return;
        }
        if (m.toolResponse) { for (const r of m.toolResponse.functionResponses) { only('an answer', r, ['id', 'name', 'response']); const w = waiting.get(r.id); if (w?.name !== r.name) { bad(`an answer to nothing it asked: ${r.name}`); continue; } waiting.delete(r.id); const a = r.response.error ?? r.response.result; if (typeof a !== 'string') bad('an answer without words'); played.shown.push(a); text += Math.ceil(a.length / 4); played.answers.push({ text: a, ...(r.response.error ? { isError: true } : {}) }); w!.ok(a); } setTimeout(finish, thinks); return; }
        bad(`a message called ${keys[0]}`);
      },
      close(w) { if (w !== ws || played.closed) return; played.closed = Date.now(); for (const { ok } of waiting.values()) ok(''); waiting.clear(); },
    },
  });
  const out: Pretend = { url: `ws://127.0.0.1:${server.port}/`, played, wrong, turns: 0, charged: () => charged, send: raw, hangUp: (code = 1011, reason = '') => ws?.close(code, reason), stop: () => server.stop(true) };
  return out;
}
