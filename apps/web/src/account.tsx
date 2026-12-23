import { useState } from 'react';
import type { Act } from './app.tsx';
import { ask } from './ask.ts';
import { ago, Button, Given, Line, Sure } from './parts.tsx';
import { addPasskey } from './passkeys.ts';
import type { Site, SignIns, Snapshot } from './snapshot.ts';

/** What goes in the visitor's own settings file. */
function settings(me: Snapshot, key: string): string {
  const first = me.sharedWithYou[0];
  const at = first && new URL(first.url);
  return [
    ...(at ? [`address: ${at.origin}`, `world: ${decodeURIComponent(at.pathname.split('/').at(-1)!)}`] : []),
    'home:',
    `  address: ${me.home}`,
    `  key: ${key}`,
  ].join('\n');
}

export function Character({ me, act, busy }: { me: Snapshot; act: Act; busy: boolean }) {
  const [key, setKey] = useState<string>();
  const make = () =>
    act(async () => {
      const r = await ask<Site & { extra: { key: string } }>('software/new', {});
      setKey(r.extra.key);
      return r;
    });
  return (
    <section aria-labelledby="character">
      <header>
        <h2 id="character">Your character</h2>
        <Button disabled={busy} onClick={() => void make()}>
          {me.software ? 'Make a new key' : 'Connect it'}
        </Button>
      </header>
      {key ? (
        <div className="panel">
          <p>Put this in your visitor’s settings, on your own computer. It is shown only now.</p>
          <Given text={settings(me, key)} label="Copy settings" />
          <p className="hint">
            It is for your own software. Never send it to anybody, not even a friend: they have their own.
          </p>
        </div>
      ) : me.software ? (
        <p>
          Connected {ago(me.software.createdAt)}
          {me.software.usedAt ? `, and last used ${ago(me.software.usedAt)}` : ', and not used yet'}. A new key replaces
          this one.{' '}
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => void act(() => ask('software/remove', {}))}
          >
            Disconnect
          </button>
        </p>
      ) : (
        <p className="empty">
          Connect the software your character runs in once. The same key gets it into every world a friend opens to you.
        </p>
      )}
    </section>
  );
}

export function Account({
  me,
  act,
  busy,
  discord,
}: {
  me: Snapshot & { signIns: SignIns };
  act: Act;
  busy: boolean;
  discord: boolean;
}) {
  const [closing, close] = useState(false);
  const { passkeys, discord: linked } = me.signIns;
  const ways = passkeys.length + (linked ? 1 : 0);
  return (
    <section aria-labelledby="account">
      <header>
        <h2 id="account">Your account</h2>
        <Button look="quiet" disabled={busy} onClick={() => void act(() => ask('account/signout', {}))}>
          Sign out
        </Button>
      </header>
      <Line
        key={me.name}
        label="Your name"
        button="Save"
        start={me.name}
        busy={busy}
        maxLength={80}
        onDone={(name) => void act(() => ask('account/rename', { name }))}
      />
      <h3>Ways to sign in</h3>
      <ul className="friends">
        {passkeys.map((p) => (
          <li key={p.id}>
            <div className="friend">
              <div>
                <strong>Passkey</strong>
                <span className="state">
                  Added {ago(p.createdAt)}
                  {p.usedAt ? `, last used ${ago(p.usedAt)}` : ''}
                </span>
              </div>
              {ways > 1 && (
                <Button
                  look="quiet"
                  disabled={busy}
                  onClick={() => void act(() => ask('passkeys/remove', { id: p.id }))}
                >
                  Remove
                </Button>
              )}
            </div>
          </li>
        ))}
        {linked && (
          <li>
            <div className="friend">
              <div>
                <strong>Discord</strong>
                <span className="state">{linked.name}</span>
              </div>
              {ways > 1 && (
                <Button look="quiet" disabled={busy} onClick={() => void act(() => ask('discord/remove', {}))}>
                  Remove
                </Button>
              )}
            </div>
          </li>
        )}
      </ul>
      <div className="row">
        <Button disabled={busy} onClick={() => void act(addPasskey)}>
          Add a passkey
        </Button>
        {discord && !linked && (
          <a className="button plain" href="/api/discord/go">
            Add Discord
          </a>
        )}
      </div>
      {ways < 2 && <p className="hint">If you lose your only way in, nobody can give it back. Add a second one.</p>}
      <div className="row last">
        <Button look="quiet" disabled={busy} onClick={() => void act(() => ask('account/signout-everywhere', {}))}>
          Sign out everywhere
        </Button>
        <Button look="quiet" disabled={busy} onClick={() => close(true)}>
          Delete account
        </Button>
      </div>
      {closing && (
        <Sure
          title="Delete your account?"
          yes="Delete it"
          onNo={() => close(false)}
          onYes={() => {
            close(false);
            void act(() => ask('account/delete', {}));
          }}
        >
          <p>Your friends, worlds and sharing go now, and everybody is shown out. This can’t be undone.</p>
          <p>
            Until every world has confirmed, we keep its address, an id we made up for who has to leave, and the key to
            tell it with.
          </p>
        </Sure>
      )}
    </section>
  );
}
