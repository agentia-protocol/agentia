/**
 * A person's side of a live session, over WebRTC. It runs in a browser and needs nothing but this file: the visit is plain HTTP, and
 * the session is what every browser has. When the connection breaks, it picks up where it was.
 */
import type { FromVisitor, FromWorld, LiveSession, LiveSessionRequest } from '../../../src/live.ts';
import type { Action, Scene, Visit } from '../../../src/types.ts';

export interface PersonHandlers {
  message(m: FromWorld): void;
  /** The world's sound: one track, for both ears. Another comes after a break. */
  sound(track: MediaStreamTrack): void;
  /** `away` while it is trying to get back. */
  state(s: 'live' | 'away' | 'over', why?: string): void;
}
/** Somebody 1.7 m tall with two ears, who can look anywhere. */
const BODY = {
  heightMeters: 1.7, anchors: { 'eye.c': { position: [0, 1.6, 0] }, 'ear.l': { position: [0.09, 1.6, 0] }, 'ear.r': { position: [-0.09, 1.6, 0] } },
  senses: [{ kind: 'sight', anchors: ['eye.c'], fieldOfView: { horizontalDegrees: 360, verticalDegrees: 180 } }, { kind: 'hearing', anchors: ['ear.l', 'ear.r'], layout: 'binaural' }],
};
const MODULES = { body: '0.1', sight: '0.1', hearing: '0.1', speech: '0.1', positions: '0.1', intents: '0.2', live: '0.2' };
const words = (body: any) => String(body?.detail ?? body?.title ?? 'Something went wrong.');
/** Without this, a browser asks for one channel, and mixes both ears into it. */
export const forTwoEars = (sdp: string) => sdp.replace(/a=rtpmap:(\d+) opus\/48000\/2/i, (line, n: string) => { const has = new RegExp(`a=fmtp:${n} [^\r\n]*stereo=1`).test(sdp); return has ? line : `${line}\r\na=x-for-two-ears:${n}`; })
  .replace(/\r\na=x-for-two-ears:(\d+)([\s\S]*)/, (_, n: string, rest: string) => { const fmtp = new RegExp(`(a=fmtp:${n} [^\r\n]*)`); return fmtp.test(rest) ? rest.replace(fmtp, '$1;stereo=1') : `\r\na=fmtp:${n} stereo=1${rest}`; });

export class Person {
  visit!: Visit; scene!: Scene; session?: LiveSession; over = false;
  #pc?: RTCPeerConnection; #dc?: RTCDataChannel; #last?: string; #token = ''; #sequence = 0;
  readonly #acts = new Map<string, { m: FromVisitor; ok: (a: Action) => void; no: (e: Error) => void }>();
  private constructor(readonly api: string, readonly world: string, readonly on: PersonHandlers, readonly Peer: typeof RTCPeerConnection) {}

  /** Comes in. The session itself starts with `listen`. */
  static async come(root: string, world: string, name: string, on: PersonHandlers, Peer = globalThis.RTCPeerConnection): Promise<Person> {
    const found = await (await fetch(new URL('/.well-known/visit', root))).json(); const api = found.versions.find((v: { version: string }) => v.version === '1').url as string;
    const p = new Person(api, world, on, Peer); const r = await p.#call('POST', '/visits', { agent: { mind: 'person', detail: 'full' }, character: { name }, body: BODY, modules: Object.fromEntries(Object.entries(MODULES).map(([k, version]) => [k, { version }])) });
    p.visit = r.visit; p.scene = r.scene; p.#token = r.accessToken; p.#last = r.scene.lastEventId; return p;
  }
  async #call(method: string, path: string, body?: object, credential = this.#token, more: RequestInit = {}): Promise<any> {
    const r = await fetch(`${this.api}/worlds/${this.world}${path}`, { method, redirect: 'error', headers: { ...(credential ? { Authorization: `Bearer ${credential}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), ...more });
    const text = await r.text(); const answer = text ? JSON.parse(text) : undefined; if (!r.ok) throw Object.assign(new Error(words(answer)), { code: answer?.code }); return answer;
  }
  get #here() { return `/visits/${this.visit.id}`; }
  async look(): Promise<Scene> { return (this.scene = await this.#call('GET', `${this.#here}/scene`)); }
  /** Starts another session, or resumes the one it had. */
  async listen(resumeToken?: string): Promise<void> {
    this.#hangUp(); this.over = false; const pc = new this.Peer({ iceServers: [], bundlePolicy: 'max-bundle' }); this.#pc = pc; const mine = () => this.#pc === pc;
    pc.addTransceiver('audio', { direction: 'recvonly' }); pc.ontrack = (e) => { if (mine()) this.on.sound(e.track); };
    const dc = pc.createDataChannel('visit'); this.#dc = dc; let live = false; const lost = () => { if (mine() && live && !this.over) void this.#again(); };
    // the host needs no address of ours, so there is nothing to wait for
    const offer = await pc.createOffer(); const sdp = forTwoEars(offer.sdp!); await pc.setLocalDescription({ type: 'offer', sdp });
    const { ticket } = await this.#call('POST', `${this.#here}/live-tickets`, {}); const request: LiveSessionRequest = { transport: 'webrtc', sdpOffer: sdp, listening: { listener: 'person' }, audioLayouts: ['binaural'], controls: ['target', 'pose'], placements: { perSecond: 10 }, ...(resumeToken ? { resumeToken } : {}), ...(this.#last ? { lastEventId: this.#last } : {}) };
    this.session = await this.#call('POST', `${this.#here}/live-sessions`, request, ticket) as LiveSession;
    await new Promise<void>((ok, no) => {
      const late = setTimeout(() => no(new Error("The room didn't answer.")), 10_000);
      dc.onmessage = ({ data }) => { const m = JSON.parse(String(data)) as FromWorld; if (m.type === 'connected') { clearTimeout(late); live = true; this.#sequence = 0; for (const a of this.#acts.values()) this.send(a.m); this.on.state('live'); ok(); } if (mine()) this.#hear(m); };
      dc.onclose = () => { no(new Error('The connection closed.')); lost(); }; pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) { no(new Error("The connection didn't open.")); lost(); } };
      pc.setRemoteDescription({ type: 'answer', sdp: this.session!.sdpAnswer! }).catch(no);
    });
  }
  #hear(m: FromWorld) {
    if (m.type === 'event') this.#last = m.event.id;
    if ((m.type === 'action' || m.type === 'problem') && m.idempotencyKey) { const a = this.#acts.get(m.idempotencyKey); this.#acts.delete(m.idempotencyKey); if (m.type === 'action') a?.ok(m.action); else a?.no(new Error(words(m.problem))); return; }
    if (m.type === 'ended') { this.over = true; for (const a of this.#acts.values()) a.no(new Error(m.text)); this.#acts.clear(); this.#hangUp(); this.on.state('over', m.text); }
    this.on.message(m);
  }
  async #again() {
    this.on.state('away'); let token: string | undefined = this.session?.resumeToken;
    for (let wait = 250; wait < 20_000 && !this.over; wait *= 2) { try { return await this.listen(token); } catch (e) { const { code } = e as { code?: string }; if (code === 'unauthorized') token = undefined; if (code === 'visit_ended' || code === 'not_found') break; await new Promise((ok) => setTimeout(ok, wait)); token &&= this.session?.resumeToken; } }
    if (!this.over) { this.over = true; this.#hangUp(); this.on.state('over', "The room couldn't be reached."); }
  }
  send(m: FromVisitor) { if (this.#dc?.readyState === 'open') this.#dc.send(JSON.stringify(m)); }
  /** Does something. After a break it is sent again with the same key, so it is never done twice. */
  act(action: Record<string, unknown>): Promise<Action> { const idempotencyKey = crypto.randomUUID(); return new Promise((ok, no) => { const m = { type: 'action', idempotencyKey, action } as const; this.#acts.set(idempotencyKey, { m, ok, no }); this.send(m); }); }
  /** Turns the head. 0 is +Z, and right is positive. */
  turn(headingDegrees: number, pitchDegrees: number) {
    const [y, x] = [-headingDegrees * Math.PI / 360, -pitchDegrees * Math.PI / 360]; const n = (v: number) => Math.round(v * 1e4) / 1e4;
    this.send({ type: 'pose', sequence: this.#sequence++, head: { position: [0, 1.6, 0], rotation: [n(Math.cos(y) * Math.sin(x)), n(Math.sin(y) * Math.cos(x)), n(-Math.sin(y) * Math.sin(x)), n(Math.cos(y) * Math.cos(x))] } });
  }
  /** Breaks the connection, as a bad network would. */
  cut() { this.#dc?.close(); }
  #hangUp() { const pc = this.#pc; this.#pc = undefined; this.#dc = undefined; pc?.close(); }
  /** Goes home. It works while the page is closing, too. */
  async leave(): Promise<string> { this.over = true; this.#hangUp(); const r = await this.#call('DELETE', this.#here, undefined, undefined, { keepalive: true }); return String(r?.text ?? ''); }
}
