/**
 * Live sessions over WebRTC (bindings/webrtc). The visitor calls, and the host only ever answers: it sends nothing to an address
 * that hasn't proved it is the visitor. Messages go over a data channel called `visit`, and sound as Opus on a track of its own.
 */
import { isIP } from 'node:net';
import { MediaStreamTrack, RtpHeader, RtpPacket, RTCPeerConnection, RTCRtpCodecParameters, type RTCDataChannel } from 'werift';
import type { Channel, LiveSession, LiveSessions } from './live.ts';
import { Opus } from './opus.ts';
import { MESSAGE, readOffer, writeAnswer, writeOffer } from './sdp.ts';

export interface RtcOptions {
  /** The address of this machine to listen on. */
  address: string;
  /** The address others reach it at, if that is another one, as behind NAT. */
  publicAddress?: string;
  /** The UDP ports to use. Each session takes one. */
  ports?: [first: number, last: number];
  /** How long a visitor has to connect, and how long one may be silent. */
  connectSeconds?: number; silentSeconds?: number;
}
/** Bits a second: enough that where a voice comes from survives (test/rtc.test.ts). */
export const BITS = { 1: 48_000, 2: 96_000 } as const;
/** A visitor's messages are small. More bytes than this from one in a second, or in a minute, is a flood. */
const FLOOD = { second: 262_144, minute: 1_048_576 };
/** Like a socket's: whoever has this much waiting is disconnected, and can resume. */
const STUCK = 1_048_576;
/** Addresses one visitor may try from before it is connected, and channels it may open besides its own. */
const PLACES = 16; const CHANNELS = 4;
/** Time for the last message to get there, at least and at most. */
const LAST = { least: 250, most: 1000 };

interface Peer {
  pc: RTCPeerConnection; visit: string; until: number; places: Set<string>; /** The only address listened to, once it has proved itself. */ home?: string; heard: number; bytes: { at: number; n: number }[]; channels: number;
  wire?: RTCDataChannel; link?: NonNullable<ReturnType<LiveSessions['connect']>>; encoder?: { opus: Opus; track: MediaStreamTrack; n: number }; closing?: number; gone: boolean;
}

export class Peers {
  readonly #peers = new Set<Peer>(); readonly #connect: number; readonly #silent: number;
  constructor(readonly sessions: LiveSessions, readonly o: RtcOptions, readonly log: (line: string) => void = () => {}) {
    for (const a of [o.address, o.publicAddress]) if (a !== undefined && !isIP(a)) throw new Error(`${a} isn't an IP address`);
    this.#connect = (o.connectSeconds ?? 10) * 1000; this.#silent = (o.silentSeconds ?? 10) * 1000;
  }
  get size() { return this.#peers.size; }

  /** Answers the offer that began this session. It takes the offer as it was sent, and `connectToken`, which stays here. */
  async answer(visit: string, request: { sdpOffer?: string; lastEventId?: string }, session: LiveSession): Promise<string> {
    const offer = readOffer(request.sdpOffer ?? ''); if (typeof offer === 'string') throw new Error(`the offer ${offer}`);
    // one that is still on its way has been given up for this one
    for (const p of this.#peers) if (p.visit === visit && !p.link) this.#close(p);
    const layout = session.audioTracks?.[0]?.layout; const v = isIP(this.o.address) as 4 | 6; const now = Date.now();
    const pc = new RTCPeerConnection({
      iceLite: true, iceServers: [], iceUseDefaultStunServer: false, iceUseTcp: false, iceUseIpv4: v === 4, iceUseIpv6: v === 6, iceInterfaceAddresses: { [`udp${v}`]: this.o.address }, ...(this.o.ports ? { icePortRange: this.o.ports } : {}), maxMessageSize: MESSAGE, dataChannelBinaryType: 'nodebuffer', dtlsHandshakeValidation: 'standard',
      codecs: { audio: [new RTCRtpCodecParameters({ mimeType: 'audio/opus', clockRate: 48_000, channels: 2, ...(offer.sound ? { payloadType: offer.sound.format } : {}) })], video: [] }, headerExtensions: { audio: [], video: [] },
      iceFilterStunResponse: (_, [host, port]) => {
        const from = `${host} ${port}`; if (p.gone || (p.home !== undefined && p.home !== from) || (p.places.size >= PLACES && !p.places.has(from))) return false;
        p.places.add(from); p.heard = Date.now(); return true;
      },
    });
    const p: Peer = { pc, visit, until: now + this.#connect, places: new Set(), heard: now, bytes: [], channels: 0, gone: false }; this.#peers.add(p);
    pc.onDataChannel.subscribe((dc) => this.#channel(p, dc, { type: 'connect', connectToken: session.connectToken!, ...(request.lastEventId === undefined ? {} : { lastEventId: request.lastEventId }) }));
    pc.connectionStateChange.subscribe((state) => {
      // whoever finished the handshake is there, and from now on nobody else is: or a visitor could have sound sent to a stranger
      if (state === 'connected') { const r = this.#pair(p)?.remoteAddr; if (r) p.home = `${r[0]} ${r[1]}`; } else if (state === 'failed' || state === 'closed') this.#close(p);
    });
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: writeOffer(offer, !!layout) });
      if (layout) {
        const channels = layout === 'binaural' ? 2 : 1; const track = new MediaStreamTrack({ kind: 'audio' }); p.encoder = { opus: new Opus(channels, BITS[channels]), track, n: 0 };
        const t = pc.getTransceivers()[0]!; await t.sender.replaceTrack(track); t.setDirection('sendonly');
      }
      await pc.setLocalDescription(await pc.createAnswer()); if (p.gone) throw new Error('it was given up');
      return writeAnswer(offer, !!layout, pc.localDescription!.sdp, this.o.publicAddress);
    } catch (e) { this.#close(p); throw e; }
  }
  #pair(p: Peer) { return p.pc.iceTransports[0]?.connection.nominated; }

  #channel(p: Peer, dc: RTCDataChannel, first: object) {
    if (++p.channels > 1 + CHANNELS) return this.#close(p);
    if (dc.label !== 'visit' || p.link || p.closing || !dc.ordered || dc.maxRetransmits != null || dc.maxPacketLifeTime != null) return dc.close();
    if (dc.readyState !== 'open') { let once = false; dc.stateChanged.subscribe((state) => { if (state === 'open' && !once) { once = true; this.#open(p, dc, first); } }); return; }
    this.#open(p, dc, first);
  }
  #open(p: Peer, dc: RTCDataChannel, first: object) {
    if (p.link || p.closing || p.gone) return dc.close();
    const channel: Channel = {
      // a message that can't be sent ends the connection: nothing is ever lost without the visitor finding out (LIVE-7)
      send: (m) => { if (dc.readyState !== 'open') return this.#close(p); try { dc.send(JSON.stringify(m)); } catch (e) { this.#close(p); throw e; } if (dc.bufferedAmount > STUCK) this.#close(p); },
      media: (kind, at, bytes) => { if (kind === 'sound') this.#sound(p, at, bytes); },
      waiting: () => dc.bufferedAmount,
      close: () => { p.closing = Date.now(); delete p.link; },
    };
    // it was let in with its ticket, and the certificate it named then is the one it has now
    const link = this.sessions.connect(channel, JSON.stringify(first)); if (!link || p.gone) { link?.lost(); return this.#close(p); }
    p.link = link; p.wire = dc; dc.onMessage.subscribe((data) => { p.link?.receive(typeof data === 'string' ? data : new Uint8Array(data)); }); dc.stateChanged.subscribe((state) => { if (state === 'closed') this.#close(p); });
  }
  /** 20 ms of 16-bit samples, on the track. Its time is the session's, so what is left out is a gap. */
  #sound(p: Peer, at: number, bytes: Uint8Array) {
    const e = p.encoder; if (!e || p.gone) return; let payload: Uint8Array;
    // one visitor's trouble stays its own
    try { payload = e.opus.encode(bytes); } catch (x) { this.log(`a visitor's sound failed: ${x}`); return this.#close(p); }
    e.track.writeRtp(new RtpPacket(new RtpHeader({ sequenceNumber: e.n++ & 0xffff, timestamp: Math.round(at * 48) >>> 0, payloadType: 96, ssrc: 1 }), Buffer.from(payload)));
  }

  /** Closes whoever is late, silent or sending too much. A server calls it every 20 ms or so. */
  tick() {
    const now = Date.now();
    for (const p of [...this.#peers]) {
      const pair = this.#pair(p); const n = pair?.bytesReceived ?? 0; const last = p.bytes.at(-1); if (!last || now - last.at >= 250) { p.bytes.push({ at: now, n }); while (p.bytes.length > 2 && p.bytes[1]!.at <= now - 60_000) p.bytes.shift(); }
      const since = (ms: number) => n - (p.bytes.findLast((b) => b.at <= now - ms) ?? p.bytes[0]!).n;
      if (since(1000) > FLOOD.second || since(60_000) > FLOOD.minute) { this.log('a live visitor sent too much, and was disconnected'); if (p.link) this.sessions.flooded(p.visit); else this.#close(p); continue; }
      if (p.closing ? now - p.closing >= (p.wire?.bufferedAmount ? LAST.most : LAST.least) : p.link ? now - p.heard > this.#silent : now >= p.until) this.#close(p);
    }
  }
  #close(p: Peer) {
    if (p.gone) return; p.gone = true; this.#peers.delete(p); const { link } = p; delete p.link; link?.lost(); delete p.encoder;
    p.pc.close().catch((e) => this.log(`a WebRTC connection didn't close: ${e}`));
  }
  async stop() { for (const p of [...this.#peers]) this.#close(p); }
}
