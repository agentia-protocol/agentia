/** Serves the Ferry Landing, by day and by night. PORT sets the port, and HOST the address to listen on. */
import { Host } from '../../src/host.ts';
import { serve } from '../../src/http.ts';
import { ferryLanding, nightLanding } from './game.ts';

const { url } = serve(new Host([ferryLanding(), nightLanding()], { log: console.error }), { port: Number(process.env.PORT ?? 4100), hostname: process.env.HOST, publicUrl: process.env.PUBLIC_URL });
console.log(`The Ferry Landing is open at ${url}`);
