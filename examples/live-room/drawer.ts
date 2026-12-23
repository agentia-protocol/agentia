/** The thread that draws. See drawing.ts. */
import { parentPort } from 'node:worker_threads';
import type { Order } from './drawing.ts';
import { draw, jpeg } from './picture.ts';

// only whoever started this thread can send to this port
const port = parentPort!;
port.on('message', async ({ n, order: { shapes, camera, width, height, maxBytes } }: { n: number; order: Order }) => {
  try { port.postMessage({ n, jpeg: await jpeg(draw(shapes, camera, width, height), maxBytes) }); } catch (e) { port.postMessage({ n, error: String(e) }); }
});
