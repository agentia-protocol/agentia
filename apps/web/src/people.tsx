import { useState } from 'react';
import type { Act } from './app.tsx';
import { ask } from './ask.ts';
import { Button, Given, plural, Sure } from './parts.tsx';
import type { Person, Site, Snapshot } from './snapshot.ts';

/** Somebody said yes to a link. It may have gone astray, so its owner says whether it is them. */
export function Waiting({ me, act, busy }: { me: Snapshot; act: Act; busy: boolean }) {
  return me.waiting.map((w) => (
    <section key={w.id} className="notice" aria-label={`${w.name} used your link`}>
      <div>
        <h2>{w.name} used your link</h2>
        <p>Is it who you sent it to? Ask them, if you aren’t sure. Your worlds will show this name.</p>
      </div>
      <div className="row">
        <Button look="main" disabled={busy} onClick={() => void act(() => ask('waiting/confirm', { id: w.id }))}>
          Yes, it’s them
        </Button>
        <Button disabled={busy} onClick={() => void act(() => ask('waiting/decline', { id: w.id }))}>
          No
        </Button>
        <Button look="quiet" disabled={busy} onClick={() => void act(() => ask('friends/block', { id: w.id }))}>
          Block
        </Button>
      </div>
    </section>
  ));
}

export function Friends({ me, act, busy }: { me: Snapshot; act: Act; busy: boolean }) {
  const [made, setLink] = useState<string>();
  const [asked, setAsked] = useState<{ what: 'remove' | 'block'; who: Person }>();
  const make = () =>
    act(async () => {
      const r = await ask<Site & { extra: { link: string } }>('links/new', {});
      setLink(r.extra.link);
      return r;
    });
  // once it is used, it is no good to anybody else
  const link = me.links > 0 ? made : undefined;
  return (
    <section aria-labelledby="friends">
      <header>
        <h2 id="friends">Friends</h2>
        <Button disabled={busy} onClick={() => void make()}>
          {link ? 'Make another link' : 'Add a friend'}
        </Button>
      </header>
      {link && (
        <div className="panel">
          <p>Send this to one friend. It works once, for a week.</p>
          <Given text={link} label="Copy link" />
          <p className="hint">When they have used it, you say whether it is them.</p>
        </div>
      )}
      {me.friends.length ? (
        <ul className="friends">
          {me.friends.map((f) => (
            <li key={f.id}>
              <div className="friend">
                <div>
                  <strong>{f.name}</strong>
                  {f.nowCalled && (
                    <span className="state">
                      Now goes by {f.nowCalled}.{' '}
                      <button
                        type="button"
                        className="link"
                        disabled={busy}
                        onClick={() => void act(() => ask('friends/accept-name', { id: f.id }))}
                      >
                        Use that name
                      </button>
                    </span>
                  )}
                </div>
                <Button look="quiet" disabled={busy} onClick={() => setAsked({ what: 'remove', who: f })}>
                  Remove
                </Button>
                <Button look="quiet" disabled={busy} onClick={() => setAsked({ what: 'block', who: f })}>
                  Block
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        !link && <p className="empty">Nobody yet. Add a friend to get a link you can send them.</p>
      )}
      {me.links > 0 && (
        <p className="hint">
          {plural(me.links, 'link')} not used yet.{' '}
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => {
              setLink(undefined);
              void act(() => ask('links/drop', {}));
            }}
          >
            Cancel {me.links === 1 ? 'it' : 'them'}
          </button>
        </p>
      )}
      {!!me.blocked.length && (
        <details>
          <summary>{me.blocked.length} blocked</summary>
          <ul className="friends">
            {me.blocked.map((b) => (
              <li key={b.id}>
                <div className="friend">
                  <div>
                    <strong>{b.name}</strong>
                  </div>
                  <Button
                    look="quiet"
                    disabled={busy}
                    onClick={() => void act(() => ask('friends/unblock', { id: b.id }))}
                  >
                    Unblock
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
      {asked && (
        <Sure
          title={asked.what === 'block' ? `Block ${asked.who.name}?` : `Remove ${asked.who.name}?`}
          yes={asked.what === 'block' ? 'Block them' : 'Remove them'}
          onNo={() => setAsked(undefined)}
          onYes={() => {
            void act(() => ask(`friends/${asked.what}`, { id: asked.who.id }));
            setAsked(undefined);
          }}
        >
          <p>Their characters are shown out of your worlds, and yours out of theirs.</p>
          {asked.what === 'block' && <p>They can’t use a link of yours again. They aren’t told.</p>}
        </Sure>
      )}
    </section>
  );
}
