/**
 * Live sessions (modules/live.md): sound, pictures and quick messages beside a visit. It knows the rules, and nothing about
 * WebSocket. A connection is a `Channel`. Everything here is forgotten when the host stops, and the visits are not.
 */
import { createHash, randomBytes } from 'node:crypto';
import { faults } from './schemas.ts';
import type { Action, Event, Placement, Problem, Reply, Source } from './types.ts';

// --- what a world with it provides -------------------------------------------------------------
/** What `Hearing` gives: 48,000 samples a second, 10 ms at a time. */
export const RATE = 48_000;
export const BLOCK = 480;
export type Layout = 'mono' | 'binaural';
export interface Hearing {
  channels: 1 | 2;
  /** The next 10 ms, or nothing if that hasn't happened yet. */
  next(): Float32Array[] | undefined;
  /** Who can be heard talking now. */
  talking?(): Source[];
}
export interface LiveWorld {
  /** What this visitor sees now, as a JPEG of at most `maxBytes`. It is best drawn on another thread: everything else waits meanwhile. */
  picture(guest: string, width: number, height: number, maxBytes: number): Promise<Uint8Array | undefined>;
  /** This visitor's ears, from now on. One ear gets one channel, whatever the layout. */
  listen(guest: string, layout: Layout): Hearing | undefined;
  /** Where this visitor is, and everybody it has in view. Nobody else (POSITIONS-3). */
  placements?(guest: string): Placements | undefined;
  /** This visitor turns its head: which way it faces now, and how far up. */
  turn?(guest: string, headingDegrees: number, pitchDegrees: number): void;
}
export interface Placements { self: Placement; beings: { id: string; placement: Placement }[] }

// --- the messages ------------------------------------------------------------------------------
export interface Size { width: number; height: number }
export interface Listening { listener: 'person' | 'model'; provider?: string }
export interface LiveSessionRequest {
  transport: 'websocket' | 'webrtc'; sdpOffer?: string; listening: Listening; video?: { framesPerSecond: number; size: Size }; audioLayouts?: Layout[]; audioSampleRate?: 16_000 | 24_000 | 48_000;
  speech?: boolean; controls?: string[]; placements?: { perSecond: number }; excludeFromModels?: boolean; shareTranscriptWithModels?: boolean; resumeToken?: string; lastEventId?: string;
}
export interface LiveSession {
  id: string; transport: 'websocket' | 'webrtc'; webSocketUrl?: string; connectToken?: string; sdpAnswer?: string; video?: { framesPerSecond: number; size: Size }; audioTracks?: { trackId: string; layout: Layout; sampleRate?: number }[];
  controls: string[]; placements?: { perSecond: number }; limits: { maxSeconds: number; warningSeconds: number; resumeSeconds: number; maxVideoSeconds?: number }; resumeToken: string; createdAt: string;
}
export type Ending = 'stopped' | 'visit_ended' | 'time_limit' | 'replaced' | 'flooded';
export type FromWorld =
  | { type: 'connected'; remainingSeconds: number }
  | { type: 'event'; event: Event }
  | { type: 'action'; idempotencyKey?: string; action: Action }
  | { type: 'problem'; idempotencyKey?: string; retryAfterSeconds?: number; problem: Problem }
  | { type: 'speaking'; source: Source; active: boolean }
  | { type: 'still'; jpeg: string }
  | ({ type: 'placements'; at: number } & Placements)
  | { type: 'warning'; remainingSeconds: number; text: string }
  | { type: 'ended'; reason: Ending; text: string };
export type FromVisitor =
  | { type: 'connect'; connectToken: string; lastEventId?: string }
  | { type: 'action'; idempotencyKey: string; action: Record<string, unknown> }
  | { type: 'target'; movement: 'look' | 'reach' | 'go'; target: string }
  | { type: 'still'; size?: Size }
  | { type: 'focus'; target: string | null } | { type: 'pose'; sequence: number; head: { position: number[]; rotation: number[] } } | { type: 'speaking'; active: boolean } | { type: 'heard'; eventId: string; milliseconds: number };
/** Sound or a picture, in a binary frame: what it is, when it is from, and then the thing itself. */
export type Media = { kind: 'sound' | 'picture' | 'other'; at: number; bytes: Uint8Array };
const KINDS = { sound: 1, picture: 2 } as const;
export function pack(kind: 'sound' | 'picture', at: number, bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + bytes.length); out[0] = KINDS[kind]; new DataView(out.buffer).setUint32(4, Math.max(0, Math.round(at)), true); out.set(bytes, 8); return out;
}
export function unpack(frame: Uint8Array): Media | undefined {
  if (frame.length < 8) return undefined;
  return { kind: frame[0] === 1 ? 'sound' : frame[0] === 2 ? 'picture' : 'other', at: new DataView(frame.buffer, frame.byteOffset).getUint32(4, true), bytes: frame.subarray(8) };
}

/** One connection to one visitor. */
export interface Channel {
  send(m: FromWorld): void;
  media(kind: 'sound' | 'picture', at: number, bytes: Uint8Array): void;
  /** Bytes sent that haven't left yet. */
  waiting(): number;
  close(): void;
}

// --- sessions ----------------------------------------------------------------------------------
export interface LiveLimits { maxSeconds: number; warningSeconds: number; resumeSeconds: number; /** More than this from one visitor in one second ends its session. */ messagesPerSecond: number }
const TICKET_MS = 60_000; const CONNECT_MS = 30_000;
/** Largest picture, so that a `still` in base64 fits in a message of 64 KB. */
const PICTURE_BYTES = 45_000; const WIDEST: Size = { width: 640, height: 360 }; const PICTURES_PER_SECOND = 2; const PLACEMENTS_PER_SECOND = 10;
/** Media is left out while this much is waiting (LIVE-7). */
const BEHIND = 131_072;
/** Blocks in one frame of sound: 20 ms. */
const FRAME = 2;

/** What sessions need from their host. */
export interface LiveHost {
  now(): number;
  world(id: string): LiveWorld;
  /** The same call as over HTTP, for this visit. */
  act(visit: string, body: unknown, idempotencyKey?: string): Reply;
  /** Events after `cursor`, or from now. */
  follow(visit: string, cursor: string | undefined, to: { event(e: Event): void; ended(): void }): { reply: Reply; start: () => void; stop: () => void };
  /** What is wrong with a call, as an answer. */
  problem(code: string, detail?: string, retryAfterSeconds?: number): Reply;
  log(line: string): void;
}
/** Who is asking, as the host knows them. */
export interface Asking { visit: string; world: string; sight: boolean; hearing: boolean; positions: boolean }
interface Session {
  id: string; visit: string; world: string; sight: boolean; listening: Listening; resume: string; connect?: { hash: string; until: number };
  from: number; video?: LiveSession['video']; sound?: { layout: Layout; rate: 16_000 | 24_000 | 48_000 }; controls: string[];
  channel?: Channel; /** When it was last without one. */ lost: number; stop?: () => void; warned: boolean;
  hearing?: { ears: Hearing; from: number; blocks: number; held: Float32Array[][]; thin: Thinner }; talking: Map<string, Source>;
  placed?: { every: number; next: number; last: string }; sequence: number;
  drawing: boolean; nextPicture: number; nextStill: number; heard: number[];
}
const digest = (s: string) => createHash('sha256').update(s).digest('base64url');
const secret = () => randomBytes(32).toString('base64url');

export class LiveSessions {
  readonly limits: LiveLimits;
  readonly #tickets = new Map<string, { hash: string; until: number }>();
  /** By visit. Each has one at most. */
  readonly #sessions = new Map<string, Session>();
  /** Whether something here answers offers. Until then they are refused. */
  webrtc = false;
  constructor(readonly host: LiveHost, limits: Partial<LiveLimits> = {}) { this.limits = { maxSeconds: 900, warningSeconds: 30, resumeSeconds: 30, messagesPerSecond: 40, ...limits }; }

  // --- starting
  ticket(visit: string): { ticket: string; expiresAt: string } {
    const ticket = secret(); const until = this.host.now() + TICKET_MS; this.#tickets.set(visit, { hash: digest(ticket), until });
    return { ticket, expiresAt: new Date(until).toISOString() };
  }
  /** Whether that is this visit's ticket. It isn't used up by asking. */
  knows(visit: string, ticket: string): boolean { const t = this.#tickets.get(visit); return !!t && t.hash === digest(ticket) && t.until > this.host.now(); }
  /** Uses the ticket up, and starts a session or resumes one. Nothing if there's none to resume. */
  start(who: Asking, r: LiveSessionRequest): LiveSession | undefined {
    this.#tickets.delete(who.visit); const now = this.host.now(); const had = this.#sessions.get(who.visit); let s: Session;
    if (r.resumeToken !== undefined) {
      if (!had || had.resume !== digest(r.resumeToken)) return undefined;
      s = had; const { channel } = s; if (channel) { this.#drop(s); this.#say(channel, { type: 'ended', reason: 'replaced', text: 'This session goes on over another connection.' }); channel.close(); }
    } else {
      if (had) this.#end(had, 'replaced', 'You started another live session.');
      const { visit, world, sight } = who; s = { id: `live_${randomBytes(12).toString('base64url')}`, visit, world, sight, listening: r.listening, resume: '', from: now, controls: [], lost: now, warned: false, talking: new Map(), sequence: -1, drawing: false, nextPicture: 0, nextStill: 0, heard: [] };
      this.#sessions.set(who.visit, s);
    }
    const [connectToken, resumeToken] = [secret(), secret()]; s.connect = { hash: digest(connectToken), until: now + CONNECT_MS }; s.resume = digest(resumeToken); s.listening = r.listening; s.lost = now;
    // LIVE-5: only what was asked for, and what this visit's modules cover
    const world = this.host.world(who.world); const rtc = r.transport === 'webrtc'; delete s.video; delete s.sound; delete s.placed; s.controls = (r.controls ?? []).filter((c) => c === 'target' || (c === 'pose' && world.turn)); s.sequence = -1;
    // a browser draws for itself. It can still ask for one picture
    if (r.video && who.sight && !rtc) s.video = { framesPerSecond: Math.min(r.video.framesPerSecond, PICTURES_PER_SECOND), size: fit(r.video.size) };
    const ears = r.audioLayouts && who.hearing ? world.listen(who.visit, r.audioLayouts[0]!) : undefined;
    if (ears) s.sound = { layout: ears.channels === 2 ? 'binaural' : 'mono', rate: rtc ? 48_000 : r.audioSampleRate ?? 48_000 };
    const perSecond = Math.min(r.placements?.perSecond ?? 0, PLACEMENTS_PER_SECOND); if (perSecond && who.positions && world.placements) s.placed = { every: 1000 / perSecond, next: 0, last: '' };
    const { maxSeconds, warningSeconds, resumeSeconds } = this.limits;
    return {
      id: s.id, transport: r.transport, connectToken, ...(s.video ? { video: s.video } : {}), ...(s.sound ? { audioTracks: [{ trackId: 'ears', layout: s.sound.layout, ...(rtc ? {} : { sampleRate: s.sound.rate }) }] } : {}), ...(s.placed ? { placements: { perSecond } } : {}),
      controls: s.controls, limits: { maxSeconds, warningSeconds, resumeSeconds }, resumeToken, createdAt: new Date(s.from).toISOString(),
    };
  }
  /** Ends it, if it is that one. */
  stop(visit: string, session: string): boolean { const s = this.#sessions.get(visit); if (s?.id !== session) return false; this.#end(s, 'stopped', 'The live session was ended. Your visit goes on.'); return true; }
  /** Ends it for sending too much, however it was sent. */
  flooded(visit: string) { const s = this.#sessions.get(visit); if (s) this.#end(s, 'flooded', 'That was too much at once.'); }
  /** The visit is over, and everything here with it. */
  over(visit: string) { this.#tickets.delete(visit); const s = this.#sessions.get(visit); if (s) this.#end(s, 'visit_ended', 'Your visit is over.'); }
  /** How somebody here is listening live, if they are (LIVE-8). */
  listening(visit: string): Listening | undefined { return this.#sessions.get(visit)?.listening; }

  // --- a connection
  /** Takes the first message. What comes back takes every one after it. Nothing means it was no good, and nobody is told why. */
  connect(channel: Channel, first: string | Uint8Array): { receive(data: string | Uint8Array): void; lost(): void } | undefined {
    const m = read(first); if (!m || m.type !== 'connect') return undefined;
    const now = this.host.now(); const hash = digest(m.connectToken); const s = [...this.#sessions.values()].find((x) => x.connect?.hash === hash && x.connect.until > now); if (!s) return undefined;
    delete s.connect;
    const f = this.host.follow(s.visit, m.lastEventId, { event: (event) => { if (s.channel === channel) this.#say(channel, { type: 'event', event }); }, ended: () => {} });
    if (f.reply.status !== 200) { this.#say(channel, { type: 'problem', problem: f.reply.body }); s.lost = now; return undefined; }
    s.channel = channel; s.stop = f.stop; s.heard = []; s.talking.clear(); s.nextPicture = 0; if (s.placed) { s.placed.next = 0; s.placed.last = ''; }
    this.#say(channel, { type: 'connected', remainingSeconds: Math.max(0, Math.round((this.#ends(s) - now) / 1000)) }); f.start(); if (s.sound) this.#listen(s);
    return { receive: (data) => { if (s.channel === channel) this.#receive(s, channel, data); }, lost: () => { if (s.channel === channel) this.#drop(s); } };
  }
  #ends(s: Session) { return s.from + this.limits.maxSeconds * 1000; }
  #say(channel: Channel, m: FromWorld) { try { channel.send(m); } catch (e) { this.host.log(`a live message wasn't sent: ${e}`); } }
  #drop(s: Session) { s.stop?.(); delete s.stop; delete s.channel; delete s.hearing; s.lost = this.host.now(); }
  #end(s: Session, reason: Ending, text: string) {
    const { channel } = s; this.#drop(s); if (this.#sessions.get(s.visit) === s) this.#sessions.delete(s.visit);
    if (channel) { this.#say(channel, { type: 'ended', reason, text }); channel.close(); }
  }

  // --- what a visitor sends
  #receive(s: Session, channel: Channel, data: string | Uint8Array) {
    const now = this.host.now(); s.heard = s.heard.filter((t) => t > now - 1000); s.heard.push(now);
    if (s.heard.length > this.limits.messagesPerSecond) return this.#end(s, 'flooded', `That was over ${this.limits.messagesPerSecond} messages in a second.`);
    const no = (r: Reply, idempotencyKey?: string) => this.#say(channel, { type: 'problem', ...(idempotencyKey === undefined ? {} : { idempotencyKey }), ...(r.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: r.retryAfterSeconds }), problem: r.body });
    const m = read(data); if (!m) return no(this.host.problem('invalid_request', typeof data === 'string' ? "That isn't one of the messages a visitor can send." : 'Sound from you was not agreed.'), keyOf(data));
    switch (m.type) {
      case 'action': case 'target': {
        if (m.type === 'target' && !s.controls.includes('target')) return no(this.host.problem('invalid_request', 'target was not agreed.'));
        // LIVE-3: the very same call, so the same checks, limits and receipts
        const key = m.type === 'action' ? m.idempotencyKey : undefined; const r = this.host.act(s.visit, m.type === 'action' ? m.action : { verb: m.movement, target: m.target }, key);
        return r.status < 400 ? this.#say(channel, { type: 'action', ...(key === undefined ? {} : { idempotencyKey: key }), action: r.body }) : no(r, key);
      }
      case 'still': {
        if (!s.sight) return no(this.host.problem('invalid_request', 'A picture takes the sight module.'));
        if (now < s.nextStill) return no(this.host.problem('rate_limited', 'One picture a second.', 1));
        s.nextStill = now + 1000; const { width, height } = fit(m.size ?? WIDEST);
        void this.#look(s, width, height).then((jpeg) => { if (jpeg && s.channel === channel) this.#say(channel, { type: 'still', jpeg: Buffer.from(jpeg).toString('base64') }); }); return;
      }
      case 'pose': {
        if (!s.controls.includes('pose')) return no(this.host.problem('invalid_request', 'pose was not agreed.'));
        // an older one is late, and nobody waits for an answer to any
        if (m.sequence <= s.sequence) return; s.sequence = m.sequence; const to = facing(m.head.rotation); if (to) this.host.world(s.world).turn!(s.visit, to.heading, to.pitch); return;
      }
      // how much was heard is worth knowing only once somebody answers in real time
      case 'heard': return;
      default: return no(this.host.problem('invalid_request', `${m.type} was not agreed.`));
    }
  }
  async #look(s: Session, width: number, height: number): Promise<Uint8Array | undefined> {
    try { const jpeg = await this.host.world(s.world).picture(s.visit, width, height, PICTURE_BYTES); return jpeg && jpeg.length <= PICTURE_BYTES ? jpeg : undefined; } catch (e) { this.host.log(`a picture failed: ${(e as Error).stack ?? e}`); return undefined; }
  }

  // --- as time passes
  /** Sends what is due. A server calls it every 20 ms or so. */
  tick() {
    const now = this.host.now(); for (const [visit, t] of this.#tickets) if (t.until <= now) this.#tickets.delete(visit);
    for (const s of [...this.#sessions.values()]) {
      const left = this.#ends(s) - now; if (left <= 0) { this.#end(s, 'time_limit', `That was ${minutes(this.limits.maxSeconds)}. Your visit goes on.`); continue; }
      const { channel } = s; if (!channel) { if (now - s.lost > this.limits.resumeSeconds * 1000 && !(s.connect && s.connect.until > now)) this.#end(s, 'stopped', ''); continue; }
      if (!s.warned && left <= this.limits.warningSeconds * 1000) { s.warned = true; this.#say(channel, { type: 'warning', remainingSeconds: Math.ceil(left / 1000), text: 'The live session ends soon. Your visit goes on after it.' }); }
      // LIVE-7: whoever falls behind loses these first
      const behind = channel.waiting() > BEHIND; if (s.hearing) this.#hear(s, channel, now, behind);
      if (s.placed && !behind && now >= s.placed.next) {
        const p = this.host.world(s.world).placements!(s.visit); const last = p ? JSON.stringify(p) : ''; s.placed.next = Math.max(now, s.placed.next + s.placed.every);
        // nothing is said while nobody moves
        if (p && last !== s.placed.last) { s.placed.last = last; this.#say(channel, { type: 'placements', at: Math.round(now - s.from), ...p }); }
      }
      if (s.video && !s.drawing && !behind && now >= s.nextPicture) {
        const { size: { width, height }, framesPerSecond } = s.video; s.drawing = true; s.nextPicture = Math.max(now, s.nextPicture + 1000 / framesPerSecond);
        void this.#look(s, width, height).then((jpeg) => { s.drawing = false; if (jpeg && s.channel === channel) channel.media('picture', now - s.from, jpeg); });
      }
    }
  }
  #listen(s: Session) { const ears = this.host.world(s.world).listen(s.visit, s.sound!.layout); if (ears) s.hearing = { ears, from: this.host.now(), blocks: 0, held: [], thin: new Thinner(ears.channels, (RATE / s.sound!.rate) as 1 | 2 | 3) }; }
  #hear(s: Session, channel: Channel, now: number, behind: boolean) {
    // after a stall, what was missed is left out, and not played fast
    if (now - s.hearing!.from - s.hearing!.blocks * 1000 * BLOCK / RATE > 500) { this.#listen(s); return; }
    const h = s.hearing!;
    for (let b = h.ears.next(); b; b = h.ears.next()) {
      h.blocks++; h.held.push(b); if (h.held.length < FRAME) continue;
      const pcm = h.thin.next(h.held); h.held = []; if (!behind) channel.media('sound', h.from - s.from + (h.blocks - FRAME) * 1000 * BLOCK / RATE, new Uint8Array(pcm.buffer));
    }
    const talking = new Map((h.ears.talking?.() ?? []).map((who) => [who.id ?? who.role, who]));
    for (const [id, source] of talking) if (!s.talking.has(id)) this.#say(channel, { type: 'speaking', source, active: true });
    for (const [id, source] of s.talking) if (!talking.has(id)) this.#say(channel, { type: 'speaking', source, active: false });
    s.talking = talking;
  }
}
const minutes = (seconds: number) => (seconds % 60 ? `${seconds} seconds` : seconds === 60 ? 'a minute' : `${seconds / 60} minutes`);
/** Which action it was meant to be, or somebody would wait for its answer for ever. */
function keyOf(data: string | Uint8Array): string | undefined { try { const m = JSON.parse(String(data)); return m?.type === 'action' && !faults('live#FromWorld', { type: 'problem', idempotencyKey: m.idempotencyKey, problem: { type: 'about:blank', title: 'x', status: 400, code: 'invalid_request', requestId: 'req_x' } }).length ? m.idempotencyKey : undefined; } catch { return undefined; } }
/** Which way a head faces, from its rotation (x y z w): unturned, it faces +Z. */
export function facing([x = 0, y = 0, z = 0, w = 0]: number[]): { heading: number; pitch: number } | undefined {
  const size = Math.hypot(x, y, z, w); if (!(Math.abs(size - 1) <= 0.1)) return undefined;
  const k = 2 / (size * size); const [fx, fy, fz] = [k * (x * z + w * y), k * (y * z - w * x), 1 - k * (x * x + y * y)];
  return { heading: Math.atan2(-fx, fz) * 180 / Math.PI + 0, pitch: Math.asin(Math.max(-1, Math.min(1, fy))) * 180 / Math.PI };
}
/** One message from a visitor, or nothing. */
function read(data: string | Uint8Array): FromVisitor | undefined {
  if (typeof data !== 'string') return undefined;
  let m: unknown; try { m = JSON.parse(data); } catch { return undefined; }
  return faults('live#FromVisitor', m).length ? undefined : m as FromVisitor;
}
/** The same shape, no larger than we draw. */
function fit({ width, height }: Size): Size { const k = Math.min(1, WIDEST.width / width, WIDEST.height / height); return { width: Math.max(16, Math.round(width * k)), height: Math.max(16, Math.round(height * k)) }; }

/** Turns blocks at 48,000 into 16-bit samples at that, a half or a third, with what is too high for the new rate taken out first. */
export class Thinner {
  readonly #taps: Float32Array; readonly #before: Float32Array[];
  constructor(readonly channels: number, readonly every: 1 | 2 | 3) {
    const half = every === 1 ? 0 : 16 * every; const taps = Array.from({ length: 2 * half + 1 }, (_, i) => { const x = (i - half) * 0.9 / every; return (x ? Math.sin(Math.PI * x) / (Math.PI * x) : 1) * (half ? 0.5 + 0.5 * Math.cos(Math.PI * (i - half) / half) : 1); });
    const sum = taps.reduce((a, b) => a + b, 0); this.#taps = Float32Array.from(taps, (t) => t / sum); this.#before = Array.from({ length: channels }, () => new Float32Array(2 * half));
  }
  /** Blocks in a row, each with its channels. The samples come out one from each channel in turn. */
  next(blocks: Float32Array[][]): Int16Array {
    const { every, channels } = this; const taps = this.#taps; const n = blocks.length * BLOCK; const out = new Int16Array(n / every * channels);
    for (let c = 0; c < channels; c++) {
      const before = this.#before[c]!; const line = new Float32Array(before.length + n); line.set(before); blocks.forEach((b, i) => line.set(b[c]!, before.length + i * BLOCK));
      for (let i = 0, at = c; i < n; i += every, at += channels) { let y = 0; for (let k = 0; k < taps.length; k++) y += taps[k]! * line[i + k]!; out[at] = Math.round(Math.max(-1, Math.min(1, y)) * 32767); }
      before.set(line.subarray(n));
    }
    return out;
  }
}
