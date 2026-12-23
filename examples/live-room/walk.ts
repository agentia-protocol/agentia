/**
 * Walk round the Radio Room yourself, in a browser, with headphones on: bun run room:walk
 * It opens the room on this computer, serves the page beside it, and sends in a scripted visitor for company.
 */
import { join } from 'node:path';
import { Host } from '../../src/host.ts';
import { serve } from '../../src/http.ts';
import { tour } from './visitor.ts';
import { radioRoom } from './world.ts';

/** The page, for a world at `world`. It is served from an address of its own, as any visitor's would be. */
export async function servePage(world: string, port = 0): Promise<{ url: string; stop(): Promise<void> }> {
  const folder = join(import.meta.dir, 'page'); const built = await Bun.build({ entrypoints: [join(folder, 'page.ts')], target: 'browser', minify: true }); if (!built.success) throw new AggregateError(built.logs, "the page didn't build");
  const script = await built.outputs[0]!.text(); const style = await Bun.file(join(folder, 'page.css')).text(); const html = (await Bun.file(join(folder, 'index.html')).text()).replace('<html lang="en">', `<html lang="en" data-world="${new URL(world).origin}">`);
  const headers = { 'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: mediastream:; connect-src ${new URL(world).origin}; form-action 'none'; base-uri 'none'; frame-ancestors 'self'`, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' };
  const files: Record<string, [string, string]> = { '/': [html, 'text/html; charset=utf-8'], '/page.js': [script, 'text/javascript; charset=utf-8'], '/page.css': [style, 'text/css; charset=utf-8'] };
  const server = Bun.serve({ port, hostname: '127.0.0.1', fetch: (req) => { const f = files[new URL(req.url).pathname]; return f ? new Response(f[0], { headers: { ...headers, 'Content-Type': f[1] } }) : new Response('Nothing here.', { status: 404, headers }); } });
  return { url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) };
}

if (import.meta.main) {
  const room = serve(new Host([radioRoom()]), { port: 4200, rtc: { address: '127.0.0.1' } }); const page = await servePage(room.url, 4201);
  console.log(`Put headphones on, and open ${page.url}`);
  if (!process.argv.includes('--alone')) for (;;) { await tour(room.url).catch((e) => console.error(`The tourist gave up: ${(e as Error).message}`)); await Bun.sleep(5000); }
}
