/**
 * A scripted visitor to the Radio Room, live. It walks round, looks, listens and talks, has its connection cut half way, and
 * picks up again: bun run room:visit [address] [folder]. It saves what it saw and heard, and needs no model.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { discover, HttpConnection } from '../../src/client.ts';
import { LiveVisit } from '../../src/live-client.ts';
import type { Event, Scene, Visit } from '../../src/types.ts';

export interface Report { log: string[]; events: Event[]; pictures: { at: number; jpeg: Uint8Array }[]; /** Samples, left and right in turn if there are two channels. */ sound: Int16Array; rate: number; channels: number; resumed: number; ended: string }
const EARS = { 'eye.c': { position: [0, 1.6, 0] }, 'ear.l': { position: [0.09, 1.6, 0] }, 'ear.r': { position: [-0.09, 1.6, 0] } };
/** `pace` shrinks the waits, for a world that has been hurried as much. */
export async function tour(root: string, { pace = 1, say = () => {} }: { pace?: number; say?: (line: string) => void } = {}): Promise<Report> {
  const log: string[] = []; const note = (line: string) => { log.push(line); say(line); }; const api = new HttpConnection((await discover(root)).url); const wait = (seconds: number) => Bun.sleep(seconds * 1000 * pace);
  const r = await api.call({ operation: 'createVisit', world: 'radio-room', body: { agent: { mind: 'script', detail: 'full' }, character: { name: 'Tourist' }, body: { heightMeters: 1.7, anchors: EARS }, modules: Object.fromEntries(Object.entries({ body: '0.1', sight: '0.1', hearing: '0.1', speech: '0.1', positions: '0.1', intents: '0.2', live: '0.2' }).map(([k, version]) => [k, { version }])) } });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body)); const visit = r.body.visit as Visit; const scene = r.body.scene as Scene; const me = { world: 'radio-room', visit: visit.id, credential: r.body.accessToken as string };
  note(scene.summary); const events: Event[] = []; const pictures: Report['pictures'] = []; const sound: { at: number; pcm: Int16Array }[] = []; const waiting = new Map<string, () => void>(); const over = new Set<string>(); let resumed = 0;
  const live = await LiveVisit.start(api, me, { listening: { listener: 'person' }, video: { framesPerSecond: 1, size: { width: 640, height: 360 } }, audioLayouts: ['binaural'], audioSampleRate: 48_000, controls: ['target'] }, {
    event: (e) => { events.push(e); if (e.type !== 'thinking') note(`[${e.type}] ${e.source.name ? `${e.source.name}: ` : ''}${e.text}${e.perception?.direction ? ` (${e.perception.direction})` : ''}`); if (e.type === 'action_updated' && e.actionId) { over.add(e.actionId); waiting.get(e.actionId)?.(); } },
    media: (m) => { if (m.kind === 'picture') pictures.push({ at: m.at, jpeg: m.bytes.slice() }); else sound.push({ at: m.at, pcm: new Int16Array(m.bytes.slice().buffer) }); },
    message: (m) => { if (m.type === 'problem') note(`Problem: ${m.problem.detail ?? m.problem.title}`); else if (m.type === 'warning' || m.type === 'ended') note(m.text); },
    resumed: () => { resumed++; note('Back again, in the same session.'); },
  }, scene.lastEventId);
  const track = live.session.audioTracks![0]!; note(`Live: ${live.session.video!.framesPerSecond} picture a second, and ${track.layout} sound.`);
  const go = async (target: string) => { const a = await live.act({ verb: 'go', target }); note(a.message); if (a.status === 'pending' && !over.has(a.id)) await new Promise<void>((ok) => { waiting.set(a.id, ok); }); };
  await wait(3); await go('radio'); const asked = await live.act({ verb: 'say', arguments: { text: 'What can you hear on the radio?', recipientIds: ['marta'] } }); note(asked.message); await wait(4);
  // cut off on the way: the walk goes on without it, and it hears how that ended when it is back
  const away = go('screen'); await wait(0.5); note('(The connection is cut.)'); live.cut(); await away;
  live.send({ type: 'target', movement: 'look', target: 'marta' }); await wait(2); await go('door'); await wait(2);
  await live.end(); const ended = await live.done; const recap = await api.call({ operation: 'endVisit', ...me }); note(recap.body.text); api.close();
  // what was missed is left silent, so that the sound keeps its time
  const channels = track.layout === 'binaural' ? 2 : 1; const rate = track.sampleRate!; const long = sound.length ? Math.round(sound.at(-1)!.at * rate / 1000) * channels + sound.at(-1)!.pcm.length : 0; const all = new Int16Array(long); for (const { at, pcm } of sound) all.set(pcm, Math.round(at * rate / 1000) * channels);
  return { log, events, pictures, sound: all, rate, channels, resumed, ended };
}

if (import.meta.main) {
  const [root = 'http://127.0.0.1:4200', folder = 'pictures'] = process.argv.slice(2); const { pictures, sound, rate, channels } = await tour(root, { say: console.log }); mkdirSync(folder, { recursive: true });
  for (const { at, jpeg } of pictures) await Bun.write(join(folder, `tour-${String(Math.round(at / 1000)).padStart(3, '0')}s.jpg`), jpeg);
  const { wav } = await import('./sound.ts'); await Bun.write(join(folder, 'tour.wav'), wav(Array.from({ length: channels }, (_, c) => Float32Array.from({ length: sound.length / channels }, (_, i) => sound[i * channels + c]! / 32768))));
  console.log(`${pictures.length} pictures and ${Math.round(sound.length / channels / rate)} seconds of sound, in ${folder}/`);
}
