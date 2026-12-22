/** Saves what visitors of a few heights see from the door, to look at: bun run room:look [folder] [seconds after opening] */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Host } from '../../src/host.ts';
import { jpeg } from './picture.ts';
import { radioRoom } from './world.ts';

const [folder = 'pictures', after = '5'] = process.argv.slice(2); let now = Date.now(); const clock = () => now; const room = radioRoom({ now: clock }); const host = new Host([room], { now: clock }); mkdirSync(folder, { recursive: true });
for (const height of [0.4, 1.1, 1.8]) {
  // one at a time, so that all of them stand in the same spot
  const { visit, accessToken } = host.call({ operation: 'createVisit', world: 'radio-room', body: { character: { name: 'Somebody' }, modules: { body: { version: '0.1' } }, body: { heightMeters: height, senses: [{ kind: 'sight', anchors: ['eye.c'], fieldOfView: { horizontalDegrees: 90, verticalDegrees: 60 } }], anchors: { 'eye.c': { position: [0, height * 0.94, 0] } } } } }).body;
  const opened = now; now += Number(after) * 1000; const from = performance.now(); const picture = room.picture(visit.id)!; const took = Math.round(performance.now() - from); now = opened; const file = await jpeg(picture); const path = join(folder, `${height}m.jpg`);
  await Bun.write(path, file); console.log(`${path}: ${Math.round(file.length / 1000)} kB, drawn in ${took} ms. In it: ${[...picture.seen.keys()].filter((k) => !['floor', 'wall', 'ceiling'].includes(k)).join(', ')}`);
  host.call({ operation: 'endVisit', world: 'radio-room', visit: visit.id, credential: accessToken });
}
