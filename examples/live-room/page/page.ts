/** The Radio Room in a browser: look round, walk to things, talk, and hear the room from where you stand. */
import type { FromWorld } from '../../../src/live.ts';
import type { Event, Scene } from '../../../src/types.ts';
import { Drawn } from './drawn.ts';
import { Person } from './visit.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T; const world = document.documentElement.dataset.world ?? `${location.protocol}//${location.hostname}:4200`;
const canvas = $<HTMLCanvasElement>('room'); const drawn = new Drawn(canvas); const ears = $<HTMLAudioElement>('ears'); let me: Person | undefined; const names = new Map<string, string>();
drawn.placements(0, { position: [0, 0, -2.4], headingDegrees: 12, pitchDegrees: -14 }, []);
const frame = () => { drawn.draw(); requestAnimationFrame(frame); }; requestAnimationFrame(frame); addEventListener('resize', () => drawn.size());

// --- what is said and done. Other people's words are only ever text
const WHERE: Record<string, string> = { ahead: 'ahead', left: 'on your left', right: 'on your right', behind: 'behind you' };
function line(text: string, who?: string, where?: string) {
  const p = document.createElement('p'); if (who) { const b = document.createElement('b'); b.textContent = `${who} `; p.append(b); } p.append(text); if (where) { const i = document.createElement('i'); i.textContent = ` (${where})`; p.append(i); }
  const log = $('heard'); log.append(p); while (log.children.length > 5) log.firstChild!.remove(); setTimeout(() => p.remove(), 14_000);
}
function happened(e: Event) {
  if (e.type === 'thinking' || !e.text) return; const mine = e.source.id === me?.visit.id;
  if (e.type === 'speech') line(e.text, mine ? 'You' : e.source.name ?? 'Somebody', WHERE[e.perception?.direction ?? '']); else line(e.text);
  if (['arrival', 'departure', 'action_updated'].includes(e.type)) void look();
}
const state = (text = '', button?: string, press?: () => void) => { const s = $('state'); s.hidden = !text; s.textContent = text; if (button) { const b = document.createElement('button'); b.textContent = button; b.onclick = press!; s.append(b); } };

// --- where to go, and who is here
function show(s: Scene) {
  const all = [...(s.beings ?? []), ...(s.things ?? [])]; names.clear(); for (const x of all) names.set(x.id, x.name); const can = all.filter((x) => x.verbs?.some((v) => v.verb === 'go')); const list = $('go');
  if (list.dataset.of !== can.map((x) => x.id).join()) { list.dataset.of = can.map((x) => x.id).join(); list.replaceChildren(...can.map((x) => { const b = document.createElement('button'); b.textContent = x.name.replace(/^the /, ''); b.setAttribute('aria-label', `Go to ${x.name}`); b.onclick = () => void go(x.id); return b; })); }
  $('who').replaceChildren(...(s.beings ?? []).map((b) => { const li = document.createElement('li'); li.textContent = b.name; const small = document.createElement('small'); const l = b.listening; small.textContent = l ? l.listener === 'model' ? `Listening live: an AI, through ${l.provider}` : 'Listening live' : b.activity ?? ''; li.append(small); return li; }));
}
const look = async () => { try { if (me && !me.over) show(await me.look()); } catch { /* the next one will do */ } };
async function doing(action: Record<string, unknown>) { try { const a = await me!.act(action); if (a.status === 'refused') line(a.message); return a; } catch (e) { line((e as Error).message); } }
const go = (target: string) => { delete drawn.own; $('label').hidden = true; return doing({ verb: 'go', target }); };

// --- looking round: with a finger, a mouse or the arrow keys. The room is told, so the sound turns too
let held: { x: number; y: number; heading: number; pitch: number; far: number } | undefined; let told = 0; let later: ReturnType<typeof setTimeout> | undefined;
function face(heading: number, pitch: number) {
  drawn.own = { heading: ((heading % 360) + 540) % 360 - 180, pitch: Math.max(-75, Math.min(75, pitch)) }; clearTimeout(later); const send = () => { told = performance.now(); if (drawn.own) me?.turn(drawn.own.heading, drawn.own.pitch); };
  if (performance.now() - told > 60) send(); else later = setTimeout(send, 60);
}
const place = (e: PointerEvent) => [e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2] as const;
canvas.onpointerdown = (e) => { if (!me) return; canvas.setPointerCapture(e.pointerId); held = { x: e.clientX, y: e.clientY, ...drawn.facing, far: 0 }; canvas.classList.add('held'); };
canvas.onpointermove = (e) => {
  if (held) { const [dx, dy] = [e.clientX - held.x, e.clientY - held.y]; held.far = Math.max(held.far, Math.hypot(dx, dy)); if (held.far > 6) { $('label').hidden = true; face(held.heading - dx * 0.16, held.pitch + dy * 0.16); } return; }
  const id = me && drawn.under(...place(e)); const name = id && names.get(id); const l = $('label'); l.hidden = !name; canvas.classList.toggle('over', !!name); if (name) { l.textContent = `Go to ${name}`; l.style.left = `${e.clientX}px`; l.style.top = `${e.clientY}px`; }
};
canvas.onpointerup = (e) => { const h = held; held = undefined; canvas.classList.remove('held'); if (!h || h.far > 6) return; const id = drawn.under(...place(e)); if (id && names.has(id)) void go(id); };
canvas.onpointercancel = () => { held = undefined; canvas.classList.remove('held'); }; canvas.onpointerleave = () => { $('label').hidden = true; };
const KEYS: Record<string, [number, number]> = { ArrowLeft: [-15, 0], ArrowRight: [15, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] };
canvas.onkeydown = (e) => { const k = KEYS[e.key]; if (!k || !me) return; e.preventDefault(); const f = drawn.own ?? drawn.facing; face(f.heading + k[0], f.pitch + k[1]); };

// --- coming in, and the sound
function heard(m: FromWorld) {
  if (m.type === 'event') happened(m.event); else if (m.type === 'placements') drawn.placements(m.at, m.self, m.beings); else if (m.type === 'warning') line(m.text);
  else if (m.type === 'problem') line(m.problem.detail ?? m.problem.title);
}
const listen = async () => { drawn.restart(); await me!.listen(); };
$('enter').onsubmit = async (e) => {
  e.preventDefault(); const button = $('enter').querySelector('button')!; button.disabled = true; $('why').textContent = ''; const failed = (x: unknown) => { $('why').textContent = `${(x as Error).message} Try again in a moment.`; button.disabled = false; me = undefined; };
  // the press is what lets the page make a sound
  try {
    me = await Person.come(world, 'radio-room', $<HTMLInputElement>('name').value.trim() || 'Somebody', {
      message: heard, sound: (track) => { ears.srcObject = new MediaStream([track]); void ears.play().catch(() => state('Your browser is holding the sound back.', 'Play it', () => { void ears.play(); state(); })); },
      state: (s, why) => { if (s === 'live') { drawn.restart(); state(); } else if (s === 'away') state('The connection broke. Getting back…'); else state(why || 'It has ended.', 'Come in again', () => location.reload()); },
    });
    await listen(); show(me.scene); $('door').hidden = true; $('hud').hidden = false; canvas.focus({ preventScroll: true }); line(me.scene.summary);
  } catch (x) { failed(x); }
};
setInterval(() => void look(), 4000);
$('say').onsubmit = (e) => { e.preventDefault(); const w = $<HTMLInputElement>('words'); const text = w.value.trim(); if (!text || !me) return; w.value = ''; line(text, 'You'); void doing({ verb: 'say', arguments: { text } }); };
$('mute').onclick = () => { ears.muted = !ears.muted; $('mute').setAttribute('aria-pressed', String(ears.muted)); $('mute').textContent = ears.muted ? 'Unmute' : 'Mute'; };
const home = async () => { const p = me; me = undefined; if (p && !p.over) return p.leave().catch(() => ''); };
$('leave').onclick = async () => { const text = await home(); $('hud').hidden = true; state(text || 'You have left.', 'Come in again', () => location.reload()); }; addEventListener('pagehide', () => void home());
// for looking under the lid, and for the test that walks round
Object.assign(globalThis, { room: { drawn, ears, get me() { return me; } } });
