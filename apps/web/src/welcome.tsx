/** What somebody sees before they are signed in. */
import { useState } from 'react';
import { Button, Door, Line } from './parts.tsx';
import { join, signIn } from './passkeys.ts';
import type { Site } from './snapshot.ts';

export function Welcome({
  site,
  from,
  busy,
  run,
}: {
  site: Site;
  from?: string;
  busy: boolean;
  run: (work: () => Promise<Site>) => void;
}) {
  const [fresh, setFresh] = useState(!!from);
  return (
    <main className="welcome">
      <Door lit large />
      <p className="brand">Doorhop</p>
      <h1>{from ? `${from} wants to share worlds with you` : 'Let your friends’ characters in'}</h1>
      <p className="lead">
        {from
          ? 'Say yes, and your characters can visit the worlds they open to you. You can open yours to them.'
          : 'Open a world to a friend with one switch, and show them out with the same one. Nobody sends anybody a key.'}
      </p>
      {fresh ? (
        <Line
          label="Your name, as friends know you"
          button="Make an account"
          busy={busy}
          maxLength={80}
          autoFocus
          autoComplete="nickname"
          hint="Your device makes a passkey, and you sign in with that. There is no password and no email."
          onDone={(name) => run(() => join(name))}
        />
      ) : (
        <div className="ways">
          <Button look="main" disabled={busy} onClick={() => setFresh(true)}>
            Make an account
          </Button>
          <Button disabled={busy} onClick={() => run(signIn)}>
            Sign in with a passkey
          </Button>
        </div>
      )}
      {site.discord && (
        <a className="button plain" href="/api/discord/go">
          Continue with Discord
        </a>
      )}
      {fresh && (
        <p className="hint">
          Been here before?{' '}
          <button type="button" className="link" disabled={busy} onClick={() => run(signIn)}>
            Sign in with a passkey
          </button>
        </p>
      )}
    </main>
  );
}
