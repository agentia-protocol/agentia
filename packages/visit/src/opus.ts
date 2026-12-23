/**
 * Opus, for sound over WebRTC. It is libopus as the `opusscript` package builds it, but not that package's own wrapper: that one
 * writes the samples at twice the address it was given, into whatever is there. Here every encoder also has a memory to itself, so
 * nobody's sound is ever near anybody else's.
 */
// @ts-expect-error it has no types
import make from 'opusscript/build/opusscript_native_wasm.js';

interface Native { HEAPU8: Uint8Array; HEAPU16: Uint16Array; _malloc(bytes: number): number; OpusScriptHandler: new (rate: number, channels: number, application: number) => { _encode(from: number, samples: number, to: number, frame: number): number; _decode(from: number, bytes: number, to: number): number; _encoder_ctl(what: number, value: number): number } }
const AUDIO = 2049; const BITRATE = 4002; const RATE = 48_000;
/** 20 ms, which is all that is ever sent, and the longest packet there can be. */
const FRAME = 960; const PACKET = 3828;

export class Opus {
  readonly #m: Native; readonly #codec: InstanceType<Native['OpusScriptHandler']>; readonly #samples: number; readonly #packet: number;
  constructor(readonly channels: 1 | 2, bitsPerSecond: number) {
    this.#m = (make as () => Native)(); this.#codec = new this.#m.OpusScriptHandler(RATE, channels, AUDIO); if (this.#codec._encoder_ctl(BITRATE, bitsPerSecond) < 0) throw new Error("Opus won't take that rate");
    // each byte of sound takes two here. What it decodes may be six frames long
    this.#samples = this.#m._malloc(FRAME * 6 * channels * 4); this.#packet = this.#m._malloc(PACKET); if (!this.#samples || !this.#packet) throw new Error('there is no memory for Opus');
  }
  /** 20 ms of 16-bit samples, as one packet. */
  encode(pcm: Uint8Array): Uint8Array {
    const samples = FRAME * this.channels; if (pcm.length !== samples * 2) throw new Error(`Opus takes ${samples * 2} bytes at a time, and got ${pcm.length}`);
    this.#m.HEAPU16.set(pcm, this.#samples / 2); const n = this.#codec._encode(this.#samples, samples, this.#packet, FRAME); if (n < 0) throw new Error(`Opus failed (${n})`); return this.#m.HEAPU8.slice(this.#packet, this.#packet + n);
  }
  /** One packet, as 16-bit samples. */
  decode(packet: Uint8Array): Int16Array {
    if (packet.length > PACKET) throw new Error('that packet is too long for Opus'); this.#m.HEAPU8.set(packet, this.#packet); const n = this.#codec._decode(this.#packet, packet.length, this.#samples); if (n < 0) throw new Error(`Opus failed (${n})`);
    return new Int16Array(Uint8Array.from(this.#m.HEAPU16.subarray(this.#samples / 2, this.#samples / 2 + n * this.channels * 2)).buffer);
  }
}
