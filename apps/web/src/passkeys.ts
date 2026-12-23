import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { ask, Problem } from './ask.ts';
import type { Site } from './snapshot.ts';

/** Closing the browser's own window isn't worth more than a calm word. */
const calmly = (e: unknown): never => {
  if (e instanceof Problem) throw e;
  const name = e instanceof Error ? e.name : '';
  throw new Problem(
    name === 'InvalidStateError'
      ? 'This device already has a passkey for this account.'
      : 'No passkey was used, so nothing has changed.',
    0,
  );
};
async function create(begin: string, finish: string, body: object): Promise<Site> {
  const { options } = await ask<{ options: PublicKeyCredentialCreationOptionsJSON }>(begin, body);
  const response = await startRegistration({ optionsJSON: options }).catch(calmly);
  return ask(finish, { response });
}
export const join = (name: string) => create('join/begin', 'join/finish', { name });
export const addPasskey = () => create('passkeys/begin', 'passkeys/finish', {});
export async function signIn(): Promise<Site> {
  const { options } = await ask<{ options: PublicKeyCredentialRequestOptionsJSON }>('signin/begin', {});
  const response = await startAuthentication({ optionsJSON: options }).catch(calmly);
  return ask('signin/finish', { response });
}
