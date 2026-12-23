/** A visitor's end of a WebRTC connection, for the raid: it does what a browser does, and what one never would. */
import { createHmac, randomBytes } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { MediaStreamTrack, RTCPeerConnection, RTCRtpCodecParameters, RtpHeader, RtpPacket, type RTCDataChannel } from 'werift';
import type { FromWorld } from '../../src/live.ts';

export interface Caller {
  pc: RTCPeerConnection; visit: RTCDataChannel; /** What to send the host. */ offer: string; said: FromWorld[]; /** When each packet of sound came. */ sound: { at: number; now: number; bytes: Uint8Array }[]; closed?: number;
  /** Takes the host's answer, and tries to connect. */
  answer(sdp: string): Promise<void>; send(m: string | Uint8Array): void; close(): Promise<void>;
}
/** `tracks`: sends sound and pictures nobody asked for. */
export async function caller({ tracks = 0, sound = true, label = 'visit' } = {}): Promise<Caller> {
  const pc = new RTCPeerConnection({ iceServers: [], iceUseDefaultStunServer: false, iceUseIpv6: false, iceInterfaceAddresses: { udp4: '127.0.0.1' }, codecs: { audio: [new RTCRtpCodecParameters({ mimeType: 'audio/opus', clockRate: 48_000, channels: 2, parameters: 'stereo=1' })], video: [new RTCRtpCodecParameters({ mimeType: 'video/VP8', clockRate: 90_000 })] } });
  if (sound) pc.addTransceiver('audio', { direction: 'recvonly' }); for (let i = 0; i < tracks; i++) pc.addTransceiver(new MediaStreamTrack({ kind: i % 2 ? 'video' : 'audio' }), { direction: 'sendrecv' });
  const visit = pc.createDataChannel(label); const c: Caller = {
    pc, visit, offer: '', said: [], sound: [], send: (m) => visit.send(typeof m === 'string' ? m : Buffer.from(m)), close: () => pc.close(), answer: async (sdp) => { await pc.setRemoteDescription({ type: 'answer', sdp }); },
  };
  visit.onMessage.subscribe((m) => { try { c.said.push(JSON.parse(String(m))); } catch { /* not one of ours */ } }); visit.stateChanged.subscribe((s) => { if (s === 'closed') c.closed ??= Date.now(); }); pc.connectionStateChange.subscribe((s) => { if (s === 'failed' || s === 'closed') c.closed ??= Date.now(); });
  let from: number | undefined; pc.onTrack.subscribe((t) => { t.onReceiveRtp.subscribe((r) => { from ??= r.header.timestamp; c.sound.push({ at: ((r.header.timestamp - from) >>> 0) / 48, now: performance.now(), bytes: r.payload }); }); });
  await pc.setLocalDescription(await pc.createOffer()); c.offer = pc.localDescription!.sdp; return c;
}
/** So much sound or video, as if it had been agreed. */
export function shout(c: Caller, packets: number) { const sender = c.pc.getTransceivers().find((t) => t.sender.track)?.sender ?? c.pc.getTransceivers()[0]!.sender; for (let i = 0; i < packets; i++) void c.pc.dtlsTransports[0]!.sendRtp(Buffer.alloc(1100, 7), new RtpHeader({ sequenceNumber: i & 0xffff, timestamp: i * 960, payloadType: 96, ssrc: (sender.ssrc + i % 50) >>> 0 })).catch(() => {}); }
export const quiet = (n: number) => new RtpPacket(new RtpHeader({ sequenceNumber: n, timestamp: n * 960, payloadType: 96, ssrc: 1 }), Buffer.from([0xfc, 0xff, 0xfe]));

/** Listens on this computer, for a host that contacts whatever address it is given. */
export async function trap(): Promise<{ port: number; caught: Buffer[]; send(b: Buffer, port: number): void; close(): void }> {
  const s = createSocket('udp4'); const caught: Buffer[] = []; s.on('message', (m) => caught.push(m)); await new Promise<void>((ok) => { s.bind(0, '127.0.0.1', ok); });
  return { port: s.address().port, caught, send: (b, port) => { s.send(b, port, '127.0.0.1'); }, close: () => { s.close(); } };
}
/** A connection check with the right password (RFC 8489), which asks for everything to be sent here from now on. */
export function check(username: string, password: string): Buffer {
  const part = (type: number, value: Buffer) => { const out = Buffer.alloc(4 + Math.ceil(value.length / 4) * 4); out.writeUInt16BE(type, 0); out.writeUInt16BE(value.length, 2); value.copy(out, 4); return out; }; const number = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
  const head = (length: number) => { const h = Buffer.alloc(20); h.writeUInt16BE(1, 0); h.writeUInt16BE(length, 2); h.writeUInt32BE(0x2112a442, 4); id.copy(h, 8); return h; }; const id = randomBytes(12);
  let body = Buffer.concat([part(0x0006, Buffer.from(username)), part(0x0024, number(2_130_706_431)), part(0x802a, randomBytes(8)), part(0x0025, Buffer.alloc(0))]);
  body = Buffer.concat([body, part(0x0008, createHmac('sha1', password).update(Buffer.concat([head(body.length + 24), body])).digest())]);
  return Buffer.concat([head(body.length + 8), body, part(0x8028, number(Bun.hash.crc32(Buffer.concat([head(body.length + 8), body])) ^ 0x5354554e))]);
}
