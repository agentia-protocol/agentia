/** A passkey made of software, for tests: what a browser and a phone do together. */
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';

type Cbor = number | string | Buffer | Map<number | string, Cbor>;
function cbor(v: Cbor): Buffer {
  const head = (major: number, n: number) =>
    n < 24
      ? Buffer.from([(major << 5) | n])
      : n < 256
        ? Buffer.from([(major << 5) | 24, n])
        : Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === 'string') return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]);
}
const sha = (b: string | Buffer) => createHash('sha256').update(b).digest();
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

export class Passkey {
  readonly id = randomBytes(16);
  readonly #private: KeyObject;
  readonly #public: Map<number, Cbor>;
  #counter = 0;
  constructor(
    readonly origin: string,
    readonly rp = new URL(origin).hostname,
  ) {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.#private = privateKey;
    const { x, y } = publicKey.export({ format: 'jwk' });
    this.#public = new Map<number, Cbor>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(x!, 'base64url')],
      [-3, Buffer.from(y!, 'base64url')],
    ]);
  }
  #data(flags: number, more: Buffer = Buffer.alloc(0)) {
    const n = Buffer.alloc(4);
    n.writeUInt32BE(++this.#counter);
    return Buffer.concat([sha(this.rp), Buffer.from([flags]), n, more]);
  }
  #client(type: string, challenge: string) {
    return Buffer.from(JSON.stringify({ type, challenge, origin: this.origin, crossOrigin: false }));
  }
  create({ challenge }: { challenge: string }) {
    const key = Buffer.concat([Buffer.alloc(16), Buffer.from([0, 16]), this.id, cbor(this.#public)]);
    // here, checked, and with a key
    const authData = this.#data(0x45, key);
    const attestation = cbor(
      new Map<string, Cbor>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', authData],
      ]),
    );
    return {
      id: b64(this.id),
      rawId: b64(this.id),
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64(this.#client('webauthn.create', challenge)),
        attestationObject: b64(attestation),
        transports: ['internal'],
      },
    };
  }
  get({ challenge }: { challenge: string }, checked = true) {
    const client = this.#client('webauthn.get', challenge);
    const authData = this.#data(checked ? 5 : 1);
    return {
      id: b64(this.id),
      rawId: b64(this.id),
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64(client),
        authenticatorData: b64(authData),
        signature: b64(sign('sha256', Buffer.concat([authData, sha(client)]), this.#private)),
      },
    };
  }
}
