/** Who somebody is: passkeys, Discord if it is set up, and the session that follows. No passwords, and no email addresses. */
import type { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { SignIns } from '../src/snapshot.ts';
import { hashOf, newSecret } from './db.ts';
import { goodName, Refused, type Homes } from './homes.ts';

const DAY = 86_400_000;
const CEREMONY = 10 * 60_000;
export const SESSION_DAYS = 30;
const MOST_PASSKEYS = 10;

type Kind = 'join' | 'signin' | 'passkey' | 'discord';
interface Ceremony {
  secret: string;
  name: string | null;
  owner: string | null;
}
interface PasskeyRow {
  id: string;
  owner: string;
  public_key: Uint8Array<ArrayBuffer>;
  counter: number;
  transports: string;
  created_at: number;
  used_at: number | null;
}
export interface DiscordApp {
  clientId: string;
  clientSecret: string;
  /** To try it without Discord. */
  api?: string;
}
export interface SignInOptions {
  db: Database;
  homes: Homes;
  origin: string;
  siteName: string;
  discord?: DiscordApp;
  now?: () => number;
}

export class SignIn {
  readonly #o: SignInOptions;
  readonly #now: () => number;
  readonly #rp: string;
  constructor(o: SignInOptions) {
    this.#o = o;
    this.#now = o.now ?? Date.now;
    this.#rp = new URL(o.origin).hostname;
  }
  #one<T>(sql: string, ...values: (string | number | null)[]): T | undefined {
    return (this.#o.db.query(sql).get(...values) as T | null) ?? undefined;
  }
  #run(sql: string, ...values: (string | number | null | Uint8Array)[]): number {
    return this.#o.db.query(sql).run(...values).changes;
  }

  // --- sessions
  open(owner: string): string {
    const token = newSecret();
    this.#run(
      'INSERT INTO session (hash, owner, until) VALUES (?, ?, ?)',
      hashOf(token),
      owner,
      this.#now() + SESSION_DAYS * DAY,
    );
    return token;
  }
  ownerOf(token: string | undefined): string | undefined {
    if (!token) return undefined;
    return this.#one<{ owner: string }>(
      'SELECT owner FROM session WHERE hash = ? AND until > ?',
      hashOf(token),
      this.#now(),
    )?.owner;
  }
  close(token: string): void {
    this.#run('DELETE FROM session WHERE hash = ?', hashOf(token));
  }
  closeAll(owner: string): void {
    this.#run('DELETE FROM session WHERE owner = ?', owner);
  }

  // --- something begun in one call and finished in another, by the same browser
  #begin(kind: Kind, secret: string, { name = null, owner = null }: Partial<Ceremony> = {}): string {
    const ticket = newSecret();
    this.#run(
      'INSERT INTO ceremony (hash, kind, secret, name, owner, until) VALUES (?, ?, ?, ?, ?, ?)',
      hashOf(ticket),
      kind,
      secret,
      name,
      owner,
      this.#now() + CEREMONY,
    );
    return ticket;
  }
  /** Works once. */
  #finish(kind: Kind, ticket: string | undefined): Ceremony {
    const c = this.#one<Ceremony>(
      'DELETE FROM ceremony WHERE hash = ? AND kind = ? AND until > ? RETURNING secret, name, owner',
      hashOf(ticket ?? ''),
      kind,
      this.#now(),
    );
    if (!c) throw new Refused('That took too long. Try again.');
    return c;
  }

  // --- passkeys
  async #askForPasskey(kind: 'join' | 'passkey', name: string, owner?: string) {
    const had = owner ? this.#passkeys(owner) : [];
    if (had.length >= MOST_PASSKEYS) throw new Refused(`${MOST_PASSKEYS} passkeys is the most there can be.`);
    const options = await generateRegistrationOptions({
      rpName: this.#o.siteName,
      rpID: this.#rp,
      userName: name,
      userDisplayName: name,
      // who made it isn't asked, because it changes nothing
      attestationType: 'none',
      excludeCredentials: had.map((p) => ({ id: p.id, transports: JSON.parse(p.transports) as string[] })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    return { options, ticket: this.#begin(kind, options.challenge, { name, owner: owner ?? null }) };
  }
  async #newPasskey(response: unknown, challenge: string) {
    const r = await verifyRegistrationResponse({
      response: response as Parameters<typeof verifyRegistrationResponse>[0]['response'],
      expectedChallenge: challenge,
      expectedOrigin: this.#o.origin,
      expectedRPID: this.#rp,
      requireUserVerification: true,
    }).catch(() => undefined);
    if (!r?.verified) throw new Refused('That passkey didn’t work. Try again.');
    const { id, publicKey, counter, transports } = r.registrationInfo.credential;
    if (this.#one('SELECT 1 FROM passkey WHERE id = ?', id))
      throw new Refused('That passkey is in use already. Sign in with it.');
    return (owner: string) =>
      this.#run(
        'INSERT INTO passkey (id, owner, public_key, counter, transports, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        id,
        owner,
        publicKey,
        counter,
        JSON.stringify(transports ?? []),
        this.#now(),
      );
  }
  join(name: unknown) {
    return this.#askForPasskey('join', goodName(name, 80));
  }
  /** A new owner, by their first passkey. */
  async joined(ticket: string | undefined, response: unknown): Promise<string> {
    const { secret, name } = this.#finish('join', ticket);
    const save = await this.#newPasskey(response, secret);
    const owner = await this.#o.homes.addOwner(name!);
    save(owner);
    return owner;
  }
  addPasskey(owner: string, name: string) {
    return this.#askForPasskey('passkey', name, owner);
  }
  async addedPasskey(owner: string, ticket: string | undefined, response: unknown): Promise<void> {
    const c = this.#finish('passkey', ticket);
    if (c.owner !== owner) throw new Refused('That took too long. Try again.');
    (await this.#newPasskey(response, c.secret))(owner);
  }
  async signIn() {
    // nobody is named, so nobody learns who has an account
    const options = await generateAuthenticationOptions({ rpID: this.#rp, userVerification: 'required' });
    return { options, ticket: this.#begin('signin', options.challenge) };
  }
  async signedIn(ticket: string | undefined, response: unknown): Promise<string> {
    const { secret } = this.#finish('signin', ticket);
    const id = (response as { id?: unknown } | undefined)?.id;
    const p = typeof id === 'string' ? this.#one<PasskeyRow>('SELECT * FROM passkey WHERE id = ?', id) : undefined;
    if (!p) throw new Refused('There is no account here with that passkey. It may have been removed.', 401);
    const r = await verifyAuthenticationResponse({
      response: response as Parameters<typeof verifyAuthenticationResponse>[0]['response'],
      expectedChallenge: secret,
      expectedOrigin: this.#o.origin,
      expectedRPID: this.#rp,
      credential: { id: p.id, publicKey: new Uint8Array(p.public_key), counter: p.counter },
      requireUserVerification: true,
    }).catch(() => undefined);
    if (!r?.verified) throw new Refused('That passkey didn’t work. Try again.', 401);
    this.#run(
      'UPDATE passkey SET counter = ?, used_at = ? WHERE id = ?',
      r.authenticationInfo.newCounter,
      this.#now(),
      p.id,
    );
    return p.owner;
  }
  #passkeys(owner: string): PasskeyRow[] {
    return this.#o.db.query('SELECT * FROM passkey WHERE owner = ? ORDER BY created_at').all(owner) as PasskeyRow[];
  }
  signIns(owner: string): SignIns {
    const discord = this.#one<{ name: string }>('SELECT name FROM discord WHERE owner = ?', owner);
    const passkeys = this.#passkeys(owner).map((p) => ({
      id: p.id,
      createdAt: p.created_at,
      ...(p.used_at ? { usedAt: p.used_at } : {}),
    }));
    return { passkeys, ...(discord ? { discord } : {}) };
  }
  /** Never the last one, or there would be no way back in. */
  #mayLose(owner: string) {
    const { passkeys, discord } = this.signIns(owner);
    if (passkeys.length + (discord ? 1 : 0) < 2) throw new Refused('That is your only way in. Add another one first.');
  }
  removePasskey(owner: string, id: string): void {
    this.#mayLose(owner);
    this.#run('DELETE FROM passkey WHERE id = ? AND owner = ?', id, owner);
  }
  removeDiscord(owner: string): void {
    this.#mayLose(owner);
    this.#run('DELETE FROM discord WHERE owner = ?', owner);
  }

  // --- Discord: only who somebody is. Not their friends, servers or email address
  get hasDiscord() {
    return !!this.#o.discord;
  }
  /** Where to send the browser. `owner`: they are signed in, and are adding it. */
  toDiscord(owner?: string): { url: string; ticket: string } {
    if (!this.#o.discord) throw new Refused('Signing in with Discord isn’t set up here.', 404);
    // the ticket stays in the browser that began this, and `state` proves that it is the one coming back
    const verifier = newSecret();
    const ticket = this.#begin('discord', verifier, { owner: owner ?? null });
    const q = new URLSearchParams({
      client_id: this.#o.discord.clientId,
      response_type: 'code',
      redirect_uri: `${this.#o.origin}/api/discord/back`,
      scope: 'identify',
      state: hashOf(`state ${ticket}`),
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      prompt: 'none',
    });
    return { url: `https://discord.com/oauth2/authorize?${q}`, ticket };
  }
  /** Their account here, made now if there is none. `now`: who is signed in in this browser. */
  async fromDiscord(
    ticket: string | undefined,
    state: string | null,
    code: string | null,
    now?: string,
  ): Promise<string> {
    const app = this.#o.discord;
    if (!app) throw new Refused('Signing in with Discord isn’t set up here.', 404);
    const c = this.#finish('discord', ticket);
    if (state !== hashOf(`state ${ticket}`)) throw new Refused('That didn’t come from this browser. Try again.');
    if (!code) throw new Refused('Discord didn’t say who you are.');
    if (c.owner && c.owner !== now) throw new Refused('You signed out in the meantime. Try again.');
    const api = app.api ?? 'https://discord.com/api/v10';
    const ask = async (path: string, init: RequestInit) => {
      const r = await fetch(`${api}${path}`, { ...init, redirect: 'error', signal: AbortSignal.timeout(10_000) }).catch(
        () => undefined,
      );
      if (!r?.ok) throw new Refused('Discord didn’t answer properly. Try again in a moment.', 502);
      return (await r.json()) as Record<string, unknown>;
    };
    const { access_token } = await ask('/oauth2/token', {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${app.clientId}:${app.clientSecret}`).toString('base64')}` },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: `${this.#o.origin}/api/discord/back`,
        code_verifier: c.secret,
      }),
    });
    const who = await ask('/users/@me', { headers: { Authorization: `Bearer ${String(access_token)}` } });
    if (typeof who.id !== 'string' || !/^\d{5,25}$/.test(who.id))
      throw new Refused('Discord didn’t say who you are.', 502);
    const known = this.#one<{ owner: string }>('SELECT owner FROM discord WHERE id = ?', who.id)?.owner;
    const called = [who.global_name, who.username, 'Somebody'].map(tidy).find(Boolean)!;
    if (c.owner) {
      if (known && known !== c.owner) throw new Refused('That Discord account belongs to another account here.');
      this.#keepDiscord(who.id, c.owner, called);
      return c.owner;
    }
    const owner = known ?? (await this.#o.homes.addOwner(called));
    this.#keepDiscord(who.id, owner, called);
    return owner;
  }
  #keepDiscord(id: string, owner: string, name: string) {
    this.#run('DELETE FROM discord WHERE owner = ? AND id <> ?', owner, id);
    this.#run(
      'INSERT INTO discord (id, owner, name) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name',
      id,
      owner,
      name,
    );
  }
}
/** A name from somewhere else, if it will do as one here. */
function tidy(name: unknown): string {
  try {
    return goodName(name, 80);
  } catch {
    return '';
  }
}
