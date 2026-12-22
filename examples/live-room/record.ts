/**
 * Records the residents' lines, once, into `voices/`: bun run room:record <address of a voice service>
 * The service takes `POST /synth` with { text, voice, speed } and answers with a WAV file of one channel. Ours was Kokoro-82M.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { ANSWERS, TALK } from './room.ts';
import { unwav } from './sound.ts';
import { recording } from './voices.ts';

const VOICES: Record<string, { voice: string; speed: number }> = { marta: { voice: 'bf_isabella', speed: 0.95 }, otto: { voice: 'am_eric', speed: 0.9 } };
const service = process.argv[2]; if (!service) throw new Error('Say where the voice service is, such as http://127.0.0.1:8880');
for (const { who, text } of [...TALK.lines, ...Object.entries(ANSWERS).flatMap(([who, all]) => all.map(({ text }) => ({ who, text })))]) {
  const r = await fetch(new URL('/synth', service), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, ...VOICES[who]! }) }); if (!r.ok) throw new Error(`${r.status} for "${text}"`);
  const file = new Uint8Array(await r.arrayBuffer()); const seconds = unwav(file).length / 48_000; const path = recording(who, text); mkdirSync(dirname(path), { recursive: true }); await Bun.write(path, file); console.log(`${path.split('/').at(-1)}: ${seconds.toFixed(1)} s, ${Math.round(file.length / 1000)} kB`);
}
