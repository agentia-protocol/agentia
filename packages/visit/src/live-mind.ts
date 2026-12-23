/**
 * What the runner (runner.ts) needs from a model that sees and hears as it happens, and what the model may be sent. A
 * `LiveMind` wraps one maker's model. It is our own software and is trusted to say what it costs. The model in it isn't.
 */
import type { Size } from './live.ts';
import type { Answer } from './runner.ts';
import type { Tool } from './tools.ts';

export interface LiveMind {
  /** The company whose model it is. Everybody there is shown it. */
  provider: string;
  /** What a minute costs at list price, with sound and pictures both ways. The owner's cap goes by it, or by `spent` if that is more. */
  dollarsPerMinute: number;
  /** What it can take: one channel of sound at this many samples a second, and pictures. */
  hears?: 16_000 | 24_000 | 48_000;
  sees?: { framesPerSecond: number; size: Size };
  /** Gets it going, with these tools and no others. */
  start(o: { instructions: string; tools: Tool[] }, on: LiveMindEvents): Promise<void>;
  /** `turn`: it is its move now. Without that, it is only something to know. */
  tell(text: string, turn?: boolean): void;
  hear(pcm: Uint8Array): void;
  see(jpeg: Uint8Array): void;
  answer(id: string, a: Answer): void;
  /** At once, whatever it is in the middle of. It costs nothing after this. */
  close(): void;
}
export interface LiveMindEvents {
  /** What it said, as text, when it has finished saying it. */
  said(text: string): void;
  use(id: string, tool: string, args: unknown): void;
  /** What this session has cost so far, as far as anybody can tell. It counts if it is more than the clock makes it. */
  spent(dollars: number): void;
  gone(): void;
}
export interface LiveOutcome { /** What it amounted to, in quotes where the world wrote it. */ text: string; isError?: boolean; seconds: number; dollars: number }

/** The width and height a JPEG says it has, if it is one. */
export function jpegSize(b: Uint8Array): Size | undefined {
  if (b[0] !== 0xff || b[1] !== 0xd8) return undefined;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return undefined; const kind = b[i + 1]!; if (kind === 0xff) { i++; continue; }
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return { height: b[i + 5]! * 256 + b[i + 6]!, width: b[i + 7]! * 256 + b[i + 8]! };
    if (kind === 0xda || kind === 0xd9) return undefined; const long = b[i + 2]! * 256 + b[i + 3]!; if (long < 2) return undefined; i += 2 + long;
  }
  return undefined;
}

/** Lets through what was asked for, no faster than it could happen. Whatever a world sends beyond that would only cost the owner. */
export class Gate {
  #heard = 0; #saw = -Infinity;
  constructor(readonly want: Pick<LiveMind, 'hears' | 'sees'>, readonly from: number) {}
  sound(pcm: Uint8Array, now: number): boolean {
    const { hears } = this.want; if (!hears || !pcm.length || pcm.length % 2) return false;
    // (a second to spare, for a network that holds some back and then sends it all)
    const samples = pcm.length / 2; if (this.#heard + samples > (Math.max(0, now - this.from) / 1000 + 1) * hears) return false;
    this.#heard += samples; return true;
  }
  picture(jpeg: Uint8Array, now: number): boolean {
    const { sees } = this.want; if (!sees || jpeg.length > 262_144 || now - this.#saw < 900 / sees.framesPerSecond) return false;
    const is = jpegSize(jpeg); if (!is || !is.width || !is.height || is.width > sees.size.width || is.height > sees.size.height) return false;
    this.#saw = now; return true;
  }
}
/** What it said, in lines short enough to say in a world, cut where a sentence ends if there is one. */
export function lines(text: string, longest = 400): string[] {
  const out: string[] = []; let rest = text.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ').trim();
  while (rest) {
    if (rest.length <= longest) { out.push(rest); break; }
    const head = rest.slice(0, longest); const end = Math.max(...['. ', '! ', '? ', '。', '！', '？'].map((x) => head.lastIndexOf(x))); let at = end > 0 ? end + 1 : head.lastIndexOf(' ') > 0 ? head.lastIndexOf(' ') : longest;
    if (/[\ud800-\udbff]/.test(rest[at - 1]!)) at--; out.push(rest.slice(0, at).trim()); rest = rest.slice(at).trim();
  }
  return out;
}
