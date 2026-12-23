/**
 * WebRTC's offer and answer, for a live session. An offer is a stranger's text, so nothing past here ever sees it. What a session
 * needs is read out of it and checked, and a new offer is written from that. No address in it is even read.
 */

/** One line of media in an offer. */
interface Line { kind: string; mid: string; protocol: string; format: string }
export interface Offer {
  lines: Line[];
  /** Where the messages go, and the sound if it can take any: which line of the offer. */
  messages: number; sound?: { line: number; format: number };
  ufrag: string; pwd: string; fingerprints: string[]; sctpPort: number; /** The longest message it takes, in bytes. */ longest: number;
}
/** Lines of media in one offer. */
const LINES = 16;
/** Every visitor can be sent a message this long. */
export const MESSAGE = 65_536;

/** Reads an offer, or says what is wrong with it. */
export function readOffer(sdp: string): Offer | string {
  const parts: string[][] = [[]];
  for (const line of sdp.split(/\r?\n/)) { if (line.startsWith('m=')) { if (parts.length > LINES) return `has more than ${LINES} lines of media`; parts.push([]); } parts.at(-1)!.push(line); }
  const [top, ...media] = parts as [string[], ...string[][]]; if (top[0] !== 'v=0' || !media.length) return 'is not an offer';
  const all = (part: string[], name: string) => part.filter((l) => l.startsWith(`a=${name}:`)).map((l) => l.slice(name.length + 3).trim()); const one = (part: string[], name: string) => all(part, name)[0];
  const lines: Line[] = [];
  for (const m of media) {
    const [, kind, protocol, format] = /^m=(\w{1,16}) \d{1,5} ([A-Za-z/]{1,32}) ([\w-]{1,32})/.exec(m[0]!) ?? []; const mid = one(m, 'mid');
    if (!kind || !protocol || !format || !mid || !/^[\w-]{1,32}$/.test(mid) || lines.some((l) => l.mid === mid)) return 'has a line of media with no name of its own, or one that makes no sense';
    lines.push({ kind, protocol, format, mid });
  }
  const messages = lines.findIndex((l) => l.kind === 'application' && l.protocol === 'UDP/DTLS/SCTP' && l.format === 'webrtc-datachannel'); if (messages < 0) return 'has no data channel';
  const main = media[messages]!; const of = (name: string) => one(main, name) ?? one(top, name);
  const bundle = one(top, 'group')?.split(' ') ?? []; const together = (i: number) => bundle[0] === 'BUNDLE' && bundle.includes(lines[i]!.mid); if (!together(messages)) return 'does not BUNDLE';
  const ufrag = of('ice-ufrag') ?? ''; const pwd = of('ice-pwd') ?? ''; if (!/^[A-Za-z0-9+/]{4,256}$/.test(ufrag) || !/^[A-Za-z0-9+/]{22,256}$/.test(pwd)) return 'has no ice-ufrag and ice-pwd';
  const fingerprints = [...all(main, 'fingerprint'), ...all(top, 'fingerprint')].filter((f) => /^sha-(256|384|512) [0-9A-F]{2}(:[0-9A-F]{2}){31,63}$/i.test(f)).slice(0, 4); if (!fingerprints.length) return 'has no fingerprint of at least sha-256';
  // the host waits to be spoken to, and says nothing first
  if (!['actpass', 'active'].includes(of('setup') ?? '')) return 'must be actpass or active';
  const sctpPort = Number(one(main, 'sctp-port') ?? 5000); if (!Number.isInteger(sctpPort) || sctpPort < 1 || sctpPort > 65_535) return 'has a sctp-port that makes no sense';
  const limit = Number(one(main, 'max-message-size') ?? MESSAGE); const longest = limit === 0 ? 262_144 : Math.min(262_144, limit); if (!(longest >= MESSAGE)) return `must take messages of ${MESSAGE} bytes`;
  let sound: Offer['sound'];
  for (const [i, m] of media.entries()) {
    const opus = all(m, 'rtpmap').map((r) => /^(\d{1,3}) opus\/48000\/2$/i.exec(r)?.[1]).find((n) => n !== undefined); const format = Number(opus);
    if (!sound && lines[i]!.kind === 'audio' && lines[i]!.protocol === 'UDP/TLS/RTP/SAVPF' && opus !== undefined && format < 128 && together(i) && !m.some((l) => /^a=(sendonly|inactive)\s*$/.test(l))) sound = { line: i, format };
  }
  return { lines, messages, ...(sound ? { sound } : {}), ufrag, pwd, fingerprints, sctpPort, longest: Math.floor(longest) };
}

const OPUS = 'minptime=10;stereo=1;sprop-stereo=1';
const end = (lines: string[]) => `${lines.join('\r\n')}\r\n`;
/** An offer of our own that asks for no more than was agreed. */
export function writeOffer(o: Offer, sound: boolean): string {
  const used = agreed(o, sound); const way = [`a=ice-ufrag:${o.ufrag}`, `a=ice-pwd:${o.pwd}`, ...o.fingerprints.map((f) => `a=fingerprint:${f}`), 'a=setup:active', 'a=rtcp-mux'];
  return end(['v=0', 'o=- 1 1 IN IP4 0.0.0.0', 's=-', 't=0 0', `a=group:BUNDLE ${used.map((i) => o.lines[i]!.mid).join(' ')}`, ...used.flatMap((i) => (i === o.messages
    ? ['m=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0', ...way, `a=mid:${o.lines[i]!.mid}`, `a=sctp-port:${o.sctpPort}`, `a=max-message-size:${o.longest}`]
    : [`m=audio 9 UDP/TLS/RTP/SAVPF ${o.sound!.format}`, 'c=IN IP4 0.0.0.0', ...way, 'a=recvonly', `a=mid:${o.lines[i]!.mid}`, `a=rtpmap:${o.sound!.format} opus/48000/2`, `a=fmtp:${o.sound!.format} ${OPUS}`]))]);
}
const agreed = (o: Offer, sound: boolean) => o.lines.map((_, i) => i).filter((i) => i === o.messages || (sound && i === o.sound?.line));

/** The answer for the visitor, from what the library made of our own offer. Every line that wasn't agreed is turned down. */
export function writeAnswer(o: Offer, sound: boolean, made: string, address?: string): string {
  const get = (name: string) => { const l = made.split('\r\n').find((x) => x.startsWith(`a=${name}:`)); if (!l) throw new Error(`the answer has no ${name}`); return l; };
  const [, bound, port] = /^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/i.exec(get('candidate')) ?? []; if (!bound) throw new Error('the answer has nowhere to connect to'); const at = address ?? bound; const v = at.includes(':') ? 'IP6' : 'IP4';
  const used = agreed(o, sound); const way = [`c=IN ${v} ${at}`, `a=candidate:1 1 udp 2130706431 ${at} ${port} typ host`, 'a=end-of-candidates', get('ice-ufrag'), get('ice-pwd'), ...made.split('\r\n').filter((l, i, all) => l.startsWith('a=fingerprint:') && all.indexOf(l) === i), 'a=setup:passive'];
  return end(['v=0', `o=- ${Date.now()} 1 IN IP4 0.0.0.0`, 's=-', 't=0 0', `a=group:BUNDLE ${used.map((i) => o.lines[i]!.mid).join(' ')}`, 'a=ice-lite', ...o.lines.flatMap((l, i) => (!used.includes(i) ? [`m=${l.kind} 0 ${l.protocol} ${l.format}`, 'c=IN IP4 0.0.0.0', `a=mid:${l.mid}`, ...(l.kind === 'application' ? [] : ['a=inactive'])]
    : i === o.messages ? [`m=application ${port} UDP/DTLS/SCTP webrtc-datachannel`, ...way, `a=mid:${l.mid}`, get('sctp-port'), `a=max-message-size:${MESSAGE}`]
      : [`m=audio ${port} UDP/TLS/RTP/SAVPF ${o.sound!.format}`, ...way, 'a=sendonly', 'a=rtcp-mux', `a=mid:${l.mid}`, `a=msid:world ears`, `${get('ssrc').split(' ')[0]} cname:world`, `a=rtpmap:${o.sound!.format} opus/48000/2`, `a=fmtp:${o.sound!.format} ${OPUS}`]))]);
}
