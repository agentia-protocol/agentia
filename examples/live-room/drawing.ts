/** Draws pictures on a thread of their own, so that sound and everything else goes on meanwhile. One thread, and first come, first served. */
import type { Camera } from './picture.ts';
import type { Shape } from './shapes.ts';

export interface Order { shapes: Shape[]; camera: Camera; width: number; height: number; maxBytes: number }
let worker: Worker | undefined; let n = 0; const waiting = new Map<number, { ok: (jpeg: Uint8Array) => void; no: (e: Error) => void }>();
export function drawApart(order: Order): Promise<Uint8Array> {
  worker ??= hire();
  return new Promise((ok, no) => { waiting.set(++n, { ok, no }); worker!.postMessage({ n, order }); });
}
function hire(): Worker {
  const w = new Worker(new URL('./drawer.ts', import.meta.url).href);
  // it doesn't keep a program going that is otherwise done
  (w as unknown as { unref(): void }).unref();
  w.onmessage = ({ data: { n, jpeg, error } }: MessageEvent<{ n: number; jpeg?: Uint8Array; error?: string }>) => { const p = waiting.get(n); waiting.delete(n); if (jpeg) p?.ok(jpeg); else p?.no(new Error(error)); };
  // whatever broke it, the next picture gets a new one
  w.onerror = (e) => { worker = undefined; w.terminate(); for (const p of waiting.values()) p.no(new Error(e.message)); waiting.clear(); };
  return w;
}
