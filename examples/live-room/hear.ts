/**
 * A listening test, for headphones: bun run room:hear [folder]
 * It saves one page with its sounds inside. Somebody shuts their eyes, plays a voice, points, and then says where it was. It also has
 * a minute of the room itself, with a walk in it.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Host } from '../../src/host.ts';
import type { Point } from '../../src/types.ts';
import { TALK } from './room.ts';
import { BLOCK, earsOf, Mixer, RATE, wav, type Layout, type Listener } from './sound.ts';
import { voice } from './voices.ts';
import { radioRoom } from './world.ts';

const folder = process.argv[2] ?? 'pictures'; mkdirSync(folder, { recursive: true });
const HEAD = { anchors: { 'ear.l': { position: [0.09, 1.6, 0] as Point }, 'ear.r': { position: [-0.09, 1.6, 0] as Point } } };
const data = (lines: Float32Array[], every = 1) => `data:audio/wav;base64,${Buffer.from(wav(lines, every)).toString('base64')}`;

/** One line said twice, two metres off, so far round to the right. With `sway`, the head turns a little each way, as people's do to tell front from back. */
function spoken(degrees: number, who: string, text: string, sway: boolean): string {
  const clip = voice(who, text); const mixer = new Mixer(earsOf(HEAD, 1.7)); const a = degrees * Math.PI / 180; const at: Point = [-Math.sin(a) * 2, 1.6, Math.cos(a) * 2]; const gap = clip.length / RATE + 0.4; const blocks = Math.ceil((gap * 2) * RATE / BLOCK); const out: Float32Array[] = [new Float32Array(blocks * BLOCK), new Float32Array(blocks * BLOCK)];
  for (let b = 0; b < blocks; b++) { const t = (b + 1) * BLOCK / RATE; const listener: Listener = { at: [0, 0, 0], heading: sway ? 20 * Math.sin(2 * Math.PI * t / 2.4) : 0 }; mixer.next(b * BLOCK / RATE, { listener, sources: [0, 1].map((n) => ({ id: `${n}`, at, clip, began: n * gap, level: 2 })) }).forEach((line, c) => out[c]!.set(line, b * BLOCK)); }
  return data(out, 2);
}
/** A minute in the room: a listen by the door, a walk to the radio, and a turn right round. */
function visit(layout: Layout): string {
  let now = Date.now(); const clock = () => now; const room = radioRoom({ now: clock }); const host = new Host([room], { now: clock });
  const r = host.call({ operation: 'createVisit', world: 'radio-room', body: { character: { name: 'Somebody' }, modules: { body: { version: '0.1' }, hearing: { version: '0.1' }, intents: { version: '0.2', kinds: ['look'] } }, body: HEAD } }).body; const me = { world: 'radio-room', visit: r.visit.id as string, credential: r.accessToken as string };
  const act = (body: object) => { const a = host.call({ operation: 'createAction', ...me, body }); if (a.status >= 400) throw new Error(JSON.stringify(a.body)); }; const hears = room.listen(me.visit, layout)!; const kept: Float32Array[][] = [];
  const plan: [number, object][] = [[14, { verb: 'go', target: 'radio' }], [22, { verb: 'look', arguments: { direction: 'behind' } }], [34, { verb: 'go', target: 'door' }]];
  for (let t = 0; t < 52; t += 0.05) { for (const p of [...plan]) if (t >= p[0]) { act(p[1]); plan.shift(); } now += 50; host.tick(); for (let b = hears.next(); b; b = hears.next()) kept.push(b); }
  return data(Array.from({ length: hears.channels }, (_, c) => { const line = new Float32Array(kept.length * BLOCK); kept.forEach((b, i) => line.set(b[c]!, i * BLOCK)); return line; }), 2);
}

const lines = TALK.lines; const round = [-90, 45, 0, -135, 90, -45, 180, 135, -90, 45]; // two of them twice, to see whether the answers agree
// never in the same order, or the second go would be from memory
const order = round.map((d) => ({ d, by: Math.random() })).sort((a, b) => a.by - b.by).map(({ d }) => d);
const tries = order.map((d, i) => { const l = lines[i % lines.length]!; return { at: d, still: spoken(d, l.who, l.text, false), sway: spoken(d, l.who, l.text, true) }; });
const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Where is the voice?</title>
<style>
:root{color-scheme:light dark;font:17px/1.5 system-ui,sans-serif}body{max-width:36rem;margin:2rem auto;padding:0 1rem}h1{font-size:1.5rem}h2{font-size:1.15rem;margin-top:2.5rem}
button{font:inherit;padding:.6rem 1rem;border-radius:.5rem;border:1px solid currentColor;background:none;color:inherit;cursor:pointer}button:disabled{opacity:.4;cursor:default}button:focus-visible{outline:3px solid Highlight;outline-offset:2px}
#ring{position:relative;width:20rem;height:20rem;max-width:100%;margin:1.5rem auto}#ring button{position:absolute;width:6.4rem;padding:.45rem 0;transform:translate(-50%,-50%);font-size:.85rem}#you{position:absolute;inset:0;display:grid;place-items:center;font-size:.9rem;pointer-events:none}
audio{width:100%}ol{padding-left:1.5rem}
</style>
<h1>Where is the voice?</h1>
<p>Put headphones on, with the left one on your left ear. Shut your eyes, play a voice, point at it, and then open them and pick where you pointed. There are ${tries.length}.</p>
<p>“Play the voice” keeps your head still, so front and back can sound the same. That is expected, and it is counted separately. “With a turning head” plays the same voice while your head turns a little to each side.</p>
<p><button id="check">Check left, then right</button></p>
<p id="now" aria-live="polite"></p>
<p><button id="play">Play the voice</button> <button id="sway">With a turning head</button></p>
<div id="ring"><div id="you">you, facing up</div></div>
<div id="score" aria-live="polite"></div>
<h2>A minute in the room</h2>
<p>You listen by the door for 14 seconds, with the radio ahead and to the left. Then you walk to it, turn round at 22 seconds, and go back to the door at 34.</p>
<p>With two ears:</p><audio controls src="${visit('binaural')}"></audio>
<p>With one channel, as an AI hears it:</p><audio controls src="${visit('mono')}"></audio>
<script>
const tries=${JSON.stringify(tries)},names={0:'Ahead',45:'Ahead right',90:'Right',135:'Behind right',180:'Behind','-135':'Behind left','-90':'Left','-45':'Ahead left'};
const $=(id)=>document.getElementById(id),picks=[];let i=0,sound,heard=false,swayed=false;
const play=(src)=>{sound?.pause();sound=new Audio(src);sound.play();};
const show=()=>{const over=i>=tries.length;$('now').textContent=over?'That is all of them.':'Voice '+(i+1)+' of '+tries.length;$('play').disabled=$('sway').disabled=over;for(const b of $('ring').querySelectorAll('button'))b.disabled=over||!heard;};
const diff=(a,b)=>Math.abs(((a-b+180)%360+360)%360-180),flip=(d)=>diff(180-d,0)===180?180:((180-d+180)%360+360)%360-180;
for(const d of [0,45,90,135,180,-135,-90,-45]){const b=document.createElement('button');b.textContent=names[d];b.style.left=50+40*Math.sin(d*Math.PI/180)+'%';b.style.top=50-42*Math.cos(d*Math.PI/180)+'%';b.onclick=()=>{picks.push({at:tries[i].at,said:d,swayed});sound?.pause();i++;heard=swayed=false;show();if(i>=tries.length)score();};$('ring').append(b);}
$('play').onclick=()=>{play(tries[i].still);heard=true;show();};$('sway').onclick=()=>{play(tries[i].sway);heard=swayed=true;show();};
$('check').onclick=()=>{const c=new AudioContext();[-1,1].forEach((side,n)=>{const o=c.createOscillator(),p=c.createStereoPanner(),g=c.createGain();g.gain.value=.15;p.pan.value=side;o.frequency.value=n?660:440;o.connect(g).connect(p).connect(c.destination);o.start(c.currentTime+n*.9);o.stop(c.currentTime+n*.9+.6);});};
function score(){const exact=picks.filter(p=>diff(p.at,p.said)===0).length,mirror=picks.filter(p=>diff(p.at,p.said)!==0&&diff(flip(p.at),p.said)===0).length,sides=picks.filter(p=>Math.sin(p.at*Math.PI/180)**2>.1),wrong=sides.filter(p=>Math.sin(p.at*Math.PI/180)*Math.sin(p.said*Math.PI/180)<-.1).length;
$('score').innerHTML='<h2>What you heard</h2><p>'+exact+' of '+picks.length+' exactly right, '+mirror+' right but with front and back swapped, and '+wrong+' on the wrong side.</p><ol>'+picks.map(p=>'<li>'+names[p.at]+', and you said '+names[p.said].toLowerCase()+(p.swayed?' (with a turning head)':'')+'</li>').join('')+'</ol>';}
show();
</script></html>`;
const path = join(folder, 'where-is-the-voice.html'); await Bun.write(path, page); console.log(`${path}: ${(page.length / 1e6).toFixed(1)} MB. Open it in a browser, with headphones on.`);
