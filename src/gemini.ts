/**
 * Google's Gemini Live as a `LiveMind`, over its WebSocket and with no library of theirs. Written from Google's pages as they
 * were on 2026-12-23: https://aistudio.google.com/api-reference/live. What those pages leave open is marked "not documented" here.
 *
 * The voice it makes stops here. What it said is taken from the transcript Google sends with it.
 */
import type { LiveMind, LiveMindEvents } from './live-mind.ts';
import type { Tool } from './tools.ts';

export const GOOGLE = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
type Kind = 'TEXT' | 'AUDIO' | 'IMAGE' | 'VIDEO';
/** `gemini-live-1` on the paid tier: dollars for a million tokens, and for a minute of use. */
export const PRICES = {
  read: { TEXT: 0.75, AUDIO: 3, IMAGE: 1, VIDEO: 1 } as Record<Kind, number>, again: { TEXT: 0.0375, AUDIO: 0.15, IMAGE: 0.05, VIDEO: 0.05 } as Record<Kind, number>, made: { TEXT: 4.5, AUDIO: 12 } as Partial<Record<Kind, number>>,
  minute: { heard: 0.005, seen: 0.015, said: 0.018 },
};

/** What Google says it counted. It comes with some of its messages. */
export interface Usage {
  promptTokenCount?: number; cachedContentTokenCount?: number; responseTokenCount?: number; toolUsePromptTokenCount?: number; thoughtsTokenCount?: number;
  promptTokensDetails?: Count[]; cacheTokensDetails?: Count[]; responseTokensDetails?: Count[]; toolUsePromptTokensDetails?: Count[];
}
interface Count { modality?: string; tokenCount?: number }
const count = (n: unknown) => (typeof n === 'number' && n > 0 && n < 1e9 ? n : 0);
/** Whatever isn't said to be one kind or another is taken to be the dearest. */
function price(total: unknown, parts: Count[] | undefined, by: Partial<Record<Kind, number>>): number {
  const most = Math.max(...Object.values(by)); let left = count(total); let sum = 0;
  for (const p of Array.isArray(parts) ? parts : []) { const n = count(p?.tokenCount); left -= n; sum += n * (by[p?.modality as Kind] ?? most); }
  return (sum + Math.max(0, left) * most) / 1e6;
}
/** What one of its counts comes to at list price. `dollars` leaves out the discount for what Google had kept, and `kept` is that discount. */
export function cost(u: Usage): { dollars: number; kept: number } {
  const dollars = price(u.promptTokenCount, u.promptTokensDetails, PRICES.read) + price(u.toolUsePromptTokenCount, u.toolUsePromptTokensDetails, PRICES.read) + price(u.responseTokenCount, u.responseTokensDetails, PRICES.made) + count(u.thoughtsTokenCount) * PRICES.made.AUDIO! / 1e6;
  let kept = 0; for (const p of Array.isArray(u.cacheTokensDetails) ? u.cacheTokensDetails : []) { const k = p?.modality as Kind; if (Object.hasOwn(PRICES.read, k)) kept += count(p.tokenCount) * (PRICES.read[k] - PRICES.again[k]) / 1e6; }
  return { dollars, kept: Math.min(kept, dollars) };
}

/**
 * Two ways of reading the price list. Google charges every turn for all that is still in the session, and gives a price for
 * each minute too, and doesn't say whether that is the same money. Until a bill has settled it, the owner's cap goes by both added up.
 */
export interface Bill { /** All the counts, at list price. */ counts: number; /** How much of that a discount may take off. */ kept: number; /** The minutes heard, seen and said. */ minutes: number; /** A turn that was cut off, and never counted. */ guess: number; turns: number }
export const most = (b: Bill) => b.counts + b.minutes + b.guess;

/** One thing that happened, for the owner to read. There is no key, sound or picture in it. */
export interface Note { at: number; what: string; [more: string]: unknown }
export interface GeminiOptions {
  /** From a paid account: Google learns from what a free one is sent. */
  key: string; model?: string; url?: string;
  /** What it may keep in mind, in tokens. Past the first it is cut back to the second. Every turn is charged for all of it. */
  keep?: { most: number; cutTo: number };
  note?: (n: Note) => void;
}
/** With nothing from Google for this long, it isn't busy any more, whatever it said last. */
const QUIET = 20_000;
const LATE = 15_000;
/** Letters. Every line is one of those its owner allows. */
const SHORT = 25;
const DONE = /[.!?…。！？]\W*$/;
/** Sound and pictures wait their turn on a slow network. More than this and they are old news, so they are left out. */
const BEHIND = 1_000_000;

export function gemini({ key, model = 'gemini-live-1', url = GOOGLE, keep = { most: 24_000, cutTo: 12_000 }, note = () => {} }: GeminiOptions): LiveMind & { readonly bill: Bill } {
  const bill: Bill = { counts: 0, kept: 0, minutes: 0, guess: 0, turns: 0 }; let ws: WebSocket | undefined; let on: LiveMindEvents | undefined; let ready = false; let over = false;
  let busy = false; let heardFrom = 0; let saying = ''; let last = 0; let since = 0; let due = false; const waiting: string[] = []; const calls = new Map<string, string>();
  const jot = (what: string, more: object = {}) => note({ at: Date.now(), what, ...more });
  // (a reason of Google's could quote the address it was asked for, and the key is in it)
  const plain = (s: unknown) => String(s ?? '').replaceAll(key, '[key]').replaceAll(encodeURIComponent(key), '[key]').slice(0, 300);
  const send = (m: object) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
  const media = (m: object) => { if (over || !ready || ws!.bufferedAmount > BEHIND) return false; send({ realtimeInput: m }); return true; };
  const meter = (minutes: number) => { bill.minutes += minutes; since += minutes; if (since > 0.0005) { since = 0; on?.spent(most(bill)); } };
  const begin = () => { busy = true; heardFrom = Date.now(); };
  const idle = () => !calls.size && !busy;
  /** What it is told waits until it has finished, because a message in the middle of an answer cuts it off. */
  const pass = () => {
    if (over || !ready || !idle() || !waiting.length) return; const parts = waiting.splice(0).map((text) => ({ text })); const turnComplete = due; due = false;
    send({ clientContent: { turns: [{ role: 'user', parts }], turnComplete } }); jot(turnComplete ? 'asked' : 'told', { texts: parts.map((p) => p.text) }); if (turnComplete) begin();
  };
  const watch = setInterval(() => { if (busy && !calls.size && Date.now() - heardFrom > QUIET) { jot('quiet'); busy = false; pass(); } }, 1000); (watch as unknown as { unref?(): void }).unref?.();
  const speak = () => { const text = saying.trim(); saying = ''; if (text) { jot('said', { text }); on!.said(text); } };
  /** What is finished can be said while it is still talking. A few words alone wait for the sentence after them, and "3." may be half a number. */
  const whole = () => { const end = [...saying.matchAll(/[.!?…]["'”’)]*\s|[^\d.][.!?…]["'”’)]*$|[。！？]/g)].at(-1); if (!end) return; const at = end.index + end[0].length; if (at < SHORT) return; const rest = saying.slice(at); saying = saying.slice(0, at); speak(); saying = rest; };

  function got(m: any) {
    heardFrom = Date.now(); const c = m.serverContent;
    // (first, or a turn that is over and counted would be taken for one that was cut off)
    if (c?.turnComplete) busy = false;
    if (m.usageMetadata) { const { dollars, kept } = cost(m.usageMetadata); bill.counts += dollars; bill.kept += kept; bill.turns++; last = dollars; jot('counted', { usage: m.usageMetadata, dollars }); on!.spent(most(bill)); if (over) return; }
    if (c) {
      if ((c.modelTurn || c.outputTranscription) && !busy) begin();
      for (const p of Array.isArray(c.modelTurn?.parts) ? c.modelTurn.parts : []) if (typeof p?.inlineData?.data === 'string') { jot('voice', { seconds: p.inlineData.data.length * 0.75 / 48_000 }); meter(p.inlineData.data.length * 0.75 / 48_000 / 60 * PRICES.minute.said); if (over) return; }
      if (typeof c.outputTranscription?.text === 'string' && saying.length < 20_000) { jot('words', { text: c.outputTranscription.text }); saying += c.outputTranscription.text; whole(); if (over) return; }
      // half a sentence is not worth saying
      if (c.interrupted) { jot('interrupted', { lost: saying }); if (!DONE.test(saying)) saying = ''; }
      if (c.generationComplete) jot('complete');
      if (c.generationComplete || c.interrupted || c.turnComplete) speak(); if (over) return;
      if (c.turnComplete) { jot('finished'); busy = false; }
    }
    if (m.voiceActivity) jot('hearing', { type: plain(m.voiceActivity.type) });
    if (m.toolCallCancellation) for (const id of Array.isArray(m.toolCallCancellation.ids) ? m.toolCallCancellation.ids : []) calls.delete(id);
    if (m.toolCall) {
      // it goes on with its sentence after a tool, but not after it has left
      begin(); if (DONE.test(saying) || (Array.isArray(m.toolCall.functionCalls) && m.toolCall.functionCalls.some((f: any) => f?.name === 'leave'))) speak();
      for (const f of Array.isArray(m.toolCall.functionCalls) ? m.toolCall.functionCalls : []) { if (over) return; if (typeof f?.id !== 'string' || typeof f.name !== 'string') continue; calls.set(f.id, f.name); jot('used', { tool: f.name, args: f.args }); on!.use(f.id, f.name, f.args ?? {}); }
    }
    if (m.goAway) jot('closing soon', { timeLeft: plain(m.goAway.timeLeft) });
    pass();
  }

  return {
    get bill() { return { ...bill }; },
    provider: 'Google', dollarsPerMinute: PRICES.minute.heard + PRICES.minute.seen + PRICES.minute.said, hears: 16_000, sees: { framesPerSecond: 1, size: { width: 640, height: 360 } },
    start: ({ instructions, tools }, events) => new Promise<void>((ok, no) => {
      on = events; const to = new URL(url);
      if (to.protocol !== 'wss:' && !(to.protocol === 'ws:' && to.hostname === '127.0.0.1')) return no(new Error('a key is only sent over an encrypted connection'));
      // (the only way documented for a key of this kind)
      to.searchParams.set('key', key); ws = new WebSocket(to); ws.binaryType = 'arraybuffer'; const late = setTimeout(() => { no(new Error('Google took too long to answer')); ws?.close(); }, LATE);
      ws.onopen = () => send({ setup: {
        model: `models/${model}`, systemInstruction: { parts: [{ text: instructions }] }, tools: [{ functionDeclarations: tools.map(declared) }], outputAudioTranscription: {},
        generationConfig: { responseModalities: ['AUDIO'], mediaResolution: 'MEDIA_RESOLUTION_LOW' },
        // its voice is never heard, so somebody talking has nothing to interrupt
        realtimeInputConfig: { activityHandling: 'NO_INTERRUPTION' }, contextWindowCompression: { triggerTokens: keep.most, slidingWindow: { targetTokens: keep.cutTo } },
      } });
      ws.onmessage = ({ data }) => {
        if (over) return; let m: any; try { m = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data as ArrayBuffer)); } catch { return; } if (!m || typeof m !== 'object') return;
        if (!ready) { if (!m.setupComplete) return; ready = true; clearTimeout(late); jot('ready'); ok(); return; }
        got(m);
      };
      ws.onclose = ({ code, reason }) => { clearTimeout(late); clearInterval(watch); if (over) return; jot('gone', { code, reason: plain(reason) }); if (!ready) no(new Error(`Google closed the connection (${code}) ${plain(reason)}`.trim())); else { speak(); cutOff(); on!.gone(); } };
    }),
    tell(text, turn = false) { waiting.push(text); due ||= turn; pass(); },
    hear(pcm) { if (media({ audio: { data: Buffer.from(pcm).toString('base64'), mimeType: 'audio/pcm;rate=16000' } })) meter(pcm.length / 32_000 / 60 * PRICES.minute.heard); },
    see(jpeg) { if (media({ video: { data: Buffer.from(jpeg).toString('base64'), mimeType: 'image/jpeg' } })) meter(1 / 60 * PRICES.minute.seen); },
    answer(id, a) {
      const name = calls.get(id); if (over || name === undefined) return; calls.delete(id);
      send({ toolResponse: { functionResponses: [{ id, name, response: a.isError ? { error: a.text } : { result: a.text } }] } }); jot('answered', { tool: name, text: a.text, ...(a.isError ? { isError: true } : {}) }); begin();
    },
    close() { if (over) return; over = true; clearInterval(watch); ws?.close(); cutOff(); jot('closed'); },
  };
  /** Google may charge for a turn that was cut off, and nothing will say so. It is taken to be as dear as the one before. */
  function cutOff() { if (idle() || bill.guess) return; bill.guess = Math.max(last, 0.01); on?.spent(most(bill)); }
}

/** A tool, in the few words of JSON Schema that Google's pages show. The runner checks what comes back against the whole of it. */
function declared(t: Tool) {
  const { properties = {}, required = [] } = t.inputSchema as { properties?: Record<string, Record<string, unknown>>; required?: string[] };
  const few = Object.fromEntries(Object.entries(properties).map(([name, p]) => [name, Object.fromEntries(['type', 'description', 'enum'].filter((k) => p[k] !== undefined).map((k) => [k, p[k]]))]));
  // it waits for the answer, or it would say it had done what was refused
  return { name: t.name, description: t.description, behavior: 'BLOCKING', ...(Object.keys(few).length ? { parameters: { type: 'object', properties: few, ...(required.length ? { required } : {}) } } : {}) };
}
