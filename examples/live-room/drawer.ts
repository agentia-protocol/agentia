/** The thread that draws. See drawing.ts. */
import type { Order } from './drawing.ts';
import { draw, jpeg } from './picture.ts';

declare const self: Worker;
self.onmessage = async ({ data: { n, order: { shapes, camera, width, height, maxBytes } } }: MessageEvent<{ n: number; order: Order }>) => {
  try { self.postMessage({ n, jpeg: await jpeg(draw(shapes, camera, width, height), maxBytes) }); } catch (e) { self.postMessage({ n, error: String(e) }); }
};
