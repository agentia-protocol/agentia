/** The `seal` module: a DPoP proof (RFC 9449) for arriving and knocking. How a visitor makes one, and how a world reads it. */
import { createPrivateKey, createPublicKey, hkdfSync, randomBytes, type KeyObject } from 'node:crypto';
import { calculateJwkThumbprint, decodeProtectedHeader, importJWK, jwtVerify, SignJWT, type JWK } from 'jose';
import { CallError } from './host.ts';

const TYP = 'dpop+jwt';
/** How old a proof may be, and how far clocks may differ, in seconds. */
const LASTS = 300; const SKEW = 60;
/** The calls that take one, and where each goes below a world's address. Both are a POST. */
export const SEALED: Record<string, string> = { createVisit: '/visits', createKnock: '/knocks' };

// --- the visitor's side
/** A new secret. Whoever has it is this visitor, at every world. */
export const newSeal = () => randomBytes(32).toString('base64url');
/** What a visitor's software knows itself by. The secret goes nowhere, and no two worlds see the same key (SEAL-7). */
export class Seal {
  readonly #secret: Buffer; readonly #keys = new Map<string, { key: KeyObject; jwk: JWK }>();
  constructor(secret: string) { this.#secret = Buffer.from(secret.trim(), 'base64url'); if (this.#secret.length !== 32) throw new Error('A seal is 32 random bytes, in base64url. Make one with newSeal()'); }
  #for(worldUrl: string) {
    let k = this.#keys.get(worldUrl); if (k) return k;
    // (an Ed25519 key is any 32 bytes, behind a header that is always the same)
    const seed = Buffer.from(hkdfSync('sha256', this.#secret, '', `visit seal ${worldUrl}`, 32)); const key = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]), format: 'der', type: 'pkcs8' });
    this.#keys.set(worldUrl, (k = { key, jwk: createPublicKey(key).export({ format: 'jwk' }) as JWK })); return k;
  }
  /** A proof for one call. `worldUrl` is where the world was found, and not what it says of itself. */
  proof(worldUrl: string, operation: string, now = Date.now()): Promise<string> {
    const { key, jwk } = this.#for(worldUrl); const to = SEALED[operation]; if (!to) throw new Error(`${operation} takes no seal`);
    return new SignJWT({ jti: randomBytes(16).toString('base64url'), htm: 'POST', htu: `${worldUrl}${to}` }).setProtectedHeader({ alg: 'EdDSA', typ: TYP, jwk }).setIssuedAt(Math.floor(now / 1000)).sign(key);
  }
}

// --- the world's side
const no = (why: string) => new CallError('seal_invalid', why);
/** Reads the seals of one host. Remembers which proofs were used, for as long as they would work. */
export class Seals {
  readonly #used = new Map<string, number>(); readonly #startedAt: number;
  constructor(/** The worlds with the module, by id. */ readonly worlds: ReadonlySet<string>, readonly now: () => number = Date.now, readonly most = 100_000) { this.#startedAt = now(); }
  /** The fingerprint of whoever sent it, or an error that says what is wrong (SEAL-1). */
  async read(proof: string, method: string, url: string): Promise<string> {
    const now = this.now(); let jwk: JWK;
    if (proof.length > 2048) throw no('It is too long.');
    try { ({ jwk } = decodeProtectedHeader(proof) as { jwk: JWK }); } catch { throw no('It is not a DPoP proof.'); }
    const good = jwk && !('d' in jwk) && ((jwk.kty === 'OKP' && jwk.crv === 'Ed25519') || (jwk.kty === 'EC' && jwk.crv === 'P-256')); if (!good) throw no('Its header needs a public key, for Ed25519 or P-256.');
    const { payload } = await (async () => jwtVerify(proof, await importJWK(jwk, jwk.kty === 'EC' ? 'ES256' : 'EdDSA'), { typ: TYP, algorithms: jwk.kty === 'EC' ? ['ES256'] : ['EdDSA', 'Ed25519'], requiredClaims: ['jti', 'iat'], maxTokenAge: LASTS, clockTolerance: SKEW, currentDate: new Date(now) }))()
      .catch((e) => { throw no((e as { claim?: string }).claim === 'iat' ? 'It is from another time. Is the clock right?' : 'It was not signed by the key in it.'); });
    if (payload.htm !== method || payload.htu !== url) throw no('It is for another call, or another address.');
    if (typeof payload.jti !== 'string' || payload.jti.length < 8) throw no('It needs an id of its own.');
    // nobody remembers what was used before the start, so nothing from before is taken
    if (payload.iat! < Math.floor(this.#startedAt / 1000)) throw no('It is from before this world started. Send a new one.');
    const by = await calculateJwkThumbprint(jwk); const id = `${by} ${payload.jti}`;
    if (this.#used.size >= this.most) for (const [k, until] of this.#used) if (until <= now) this.#used.delete(k);
    if (this.#used.has(id)) throw no('It was used before.');
    if (this.#used.size >= this.most) throw new CallError('busy', 'Too many are arriving at once.', {}, 60);
    this.#used.set(id, (payload.iat! + LASTS + SKEW + 1) * 1000); return by;
  }
}
