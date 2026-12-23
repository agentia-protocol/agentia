import { useState } from 'react';
import type { Act } from './app.tsx';
import { ask, type Choice } from './ask.ts';
import { ago, Button, Door, Given, lasting, Line, plural, Sure, Switch } from './parts.tsx';
import type { Hung, Limits, MyWorld, Share, Site, Snapshot } from './snapshot.ts';
import { DoorSettings, FullCheck } from './ways.tsx';

const USUAL: Limits = { atOnce: 2, visitMinutes: 120, visitsPerDay: null };
const inWords = ({ atOnce, visitMinutes, visitsPerDay }: Limits) =>
  `${plural(atOnce, 'visit')} at once, up to ${lasting(visitMinutes)} each${visitsPerDay === null ? '' : `, ${visitsPerDay} a day`}`;

function LimitsForm({
  start,
  busy,
  onDone,
  onClose,
}: {
  start: Limits;
  busy: boolean;
  onDone: (l: Limits) => void;
  onClose: () => void;
}) {
  const [atOnce, setAtOnce] = useState(String(start.atOnce));
  const [minutes, setMinutes] = useState(String(start.visitMinutes));
  const [perDay, setPerDay] = useState(start.visitsPerDay === null ? '' : String(start.visitsPerDay));
  return (
    <form
      className="limits"
      onSubmit={(e) => {
        e.preventDefault();
        onDone({
          atOnce: Number(atOnce),
          visitMinutes: Number(minutes),
          visitsPerDay: perDay === '' ? null : Number(perDay),
        });
      }}
    >
      <label>
        Visits at once
        <input type="number" min={1} max={1000} required value={atOnce} onChange={(e) => setAtOnce(e.target.value)} />
      </label>
      <label>
        Minutes each
        <input
          type="number"
          min={1}
          max={10080}
          required
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
        />
      </label>
      <label>
        Visits a day
        <input
          type="number"
          min={1}
          max={10000}
          placeholder="Any number"
          value={perDay}
          onChange={(e) => setPerDay(e.target.value)}
        />
      </label>
      <div className="row">
        <Button type="submit" look="main" disabled={busy}>
          Save limits
        </Button>
        <Button look="quiet" onClick={onClose}>
          Cancel
        </Button>
      </div>
      <p className="hint">New limits hold from their next visit.</p>
    </form>
  );
}

function FriendRow({
  world,
  friend,
  share,
  act,
  busy,
}: {
  world: MyWorld;
  friend: { id: string; name: string };
  share: Share | undefined;
  act: Act;
  busy: boolean;
}) {
  const [editing, edit] = useState(false);
  const on = share?.state === 'sharing';
  const limits = share?.limits ?? USUAL;
  const start = (l: Limits) => act(() => ask('shares/start', { world: world.id, friend: friend.id, limits: l }));
  return (
    <li>
      <div className="friend">
        <div>
          <strong>{friend.name}</strong>
          <span className="state">
            {on
              ? inWords(limits)
              : share?.state === 'stopping'
                ? 'Being shown out. The world hasn’t confirmed it yet'
                : 'Can’t come in'}
            {on && share.lastPassAt ? `. Last came by ${ago(share.lastPassAt)}` : ''}
          </span>
        </div>
        {on && (
          <Button look="quiet" aria-expanded={editing} onClick={() => edit(!editing)}>
            Limits
          </Button>
        )}
        <Switch
          on={on}
          label={`${friend.name} can visit ${world.name}`}
          disabled={busy || (!on && !!world.problem)}
          onChange={(next) =>
            void (next ? start(limits) : act(() => ask('shares/stop', { world: world.id, friend: friend.id })))
          }
        />
      </div>
      {editing && on && (
        <LimitsForm
          start={limits}
          busy={busy}
          onClose={() => edit(false)}
          onDone={(l) => void start(l).then((ok) => ok && edit(false))}
        />
      )}
    </li>
  );
}

interface Mine {
  me: Snapshot;
  act: Act;
  busy: boolean;
  /** Whether a door can ask for a Discord server. */
  discord: boolean;
  /** Whether people can put up a door in the Corridor themselves. */
  canHang: boolean;
}
const HUNG: Record<Hung['state'], string> = {
  checking: 'Its rules are being checked. If it keeps them, its door goes up by itself.',
  up: 'Its door is up. For the first week it hangs in the new wing.',
  no: '',
  away: 'Its door isn’t up now. The world hasn’t answered for a day, or says that it isn’t to be listed or is for adults. It comes back by itself.',
  down: 'Whoever looks after the Corridor took its door down.',
};
function InCorridor({ world, act, busy }: { world: MyWorld; act: Act; busy: boolean }) {
  const { hung } = world;
  const put = !hung || hung.state === 'no';
  return (
    <div className="doorway">
      <h4>A door in the Corridor</h4>
      {hung && <p>{hung.why ?? HUNG[hung.state]}</p>}
      {hung?.plain && <p>Somebody reported it, so it is a plain door until that has been looked at.</p>}
      {hung?.state !== 'down' && (
        <div className="row">
          <Button
            disabled={busy}
            onClick={() => void act(() => ask(put ? 'corridor/hang' : 'corridor/take-back', { id: world.id }))}
          >
            {put ? 'Put up a door' : hung?.state === 'checking' ? 'Never mind' : 'Take it down'}
          </Button>
        </div>
      )}
      {put && (
        <p className="hint">
          <a href="/">The Corridor</a> is open to anybody, and everyone there sees its name and address. Who gets in is
          still up to you. First its rules are checked, with about 70 visits.
        </p>
      )}
    </div>
  );
}
function World({ world, me, act, busy, discord, canHang }: Mine & { world: MyWorld }) {
  const [leaving, leave] = useState(false);
  return (
    <article className="world">
      <Door lit={!world.problem && (world.shares.some((s) => s.state === 'sharing') || !!world.door.ways.length)} />
      <div>
        <header>
          <h3>{world.name}</h3>
          <div className="row">
            <Button look="quiet" disabled={busy} onClick={() => void act(() => ask('worlds/check', { id: world.id }))}>
              Check it
            </Button>
            <Button look="quiet" disabled={busy} onClick={() => leave(true)}>
              Remove
            </Button>
          </div>
        </header>
        <p className="about">{world.about}</p>
        <p className="address">{world.url}</p>
        {world.problem && (
          <div className="trouble">
            <p>{world.problem}</p>
            {world.needsHome && (
              <>
                <Given text={me.home} label="Copy address" />
                <p className="hint">
                  Whoever has that address set as a world’s home decides who comes in, so only use your own.
                </p>
              </>
            )}
          </div>
        )}
        {me.friends.length ? (
          <ul className="friends">
            {me.friends.map((f) => (
              <FriendRow
                key={f.id}
                world={world}
                friend={f}
                share={world.shares.find((s) => s.friend === f.id)}
                act={act}
                busy={busy}
              />
            ))}
          </ul>
        ) : (
          <p className="hint">Add a friend, and there will be a switch for them here.</p>
        )}
        {!world.problem && (
          <>
            <DoorSettings world={world} act={act} busy={busy} discord={discord} />
            {(canHang || world.hung) && <InCorridor world={world} act={act} busy={busy} />}
            <FullCheck world={world} act={act} busy={busy} />
          </>
        )}
      </div>
      {leaving && (
        <Sure
          title={`Remove ${world.name}?`}
          yes="Remove it"
          onNo={() => leave(false)}
          onYes={() => {
            leave(false);
            void act(() => ask('worlds/remove', { id: world.id }));
          }}
        >
          <p>
            Friends who are inside are shown out, and nobody can come in through you. The world itself keeps running.
          </p>
        </Sure>
      )}
    </article>
  );
}

export function Worlds({ me, act, busy, discord, canHang }: Mine) {
  const [adding, add] = useState(false);
  const [choices, choose] = useState<Choice[]>();
  const send = async (url: string) => {
    const ok = await act(() => ask('worlds/add', { url }), choose);
    if (ok) {
      add(false);
      choose(undefined);
    }
  };
  return (
    <section aria-labelledby="worlds">
      <header>
        <h2 id="worlds">Your worlds</h2>
        {!adding && !!me.worlds.length && <Button onClick={() => add(true)}>Add a world</Button>}
      </header>
      {me.worlds.map((w) => (
        <World key={w.id} world={w} me={me} act={act} busy={busy} discord={discord} canHang={canHang} />
      ))}
      {(adding || !me.worlds.length) && (
        <div className="panel">
          <Line
            label="Your world’s address"
            button={busy ? 'Looking…' : 'Find it'}
            busy={busy}
            placeholder="https://"
            autoFocus={adding}
            onDone={(url) => void send(url)}
            hint="The one people use to reach it. It has to be running."
          />
          {choices && (
            <div className="choices">
              <p>There is more than one world there. Which is yours?</p>
              {choices.map((c) => (
                <Button key={c.url} disabled={busy} onClick={() => void send(c.url)}>
                  {c.name}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function Open({ me, act, busy }: { me: Snapshot; act: Act; busy: boolean }) {
  if (!me.sharedWithYou.length && !me.openings.length) return null;
  const knock = (world: string) =>
    void act(async () => {
      const r = await ask<Site & { extra?: { page: string } }>('doors/open', { world });
      if (r.extra) location.assign(r.extra.page);
      return r;
    });
  return (
    <section aria-labelledby="open">
      <header>
        <h2 id="open">Open to you</h2>
      </header>
      <ul className="opened">
        {me.sharedWithYou.map((s) => (
          <li key={s.url}>
            <Door lit />
            <div>
              <strong>{s.world}</strong>
              <span className="state">
                {s.owner}’s. {inWords({ ...s.limits, visitsPerDay: null })}
              </span>
            </div>
          </li>
        ))}
        {me.openings.map((s) => (
          <li key={s.url}>
            <Door lit={!s.locked} />
            <div>
              <strong>{s.world}</strong>
              <span className="state">
                {s.owner}’s.{' '}
                {s.limits ? inWords({ ...s.limits, visitsPerDay: null }) : `Takes: ${s.takes.join('. Or: ')}`}
              </span>
            </div>
            {s.locked && (
              <Button disabled={busy} onClick={() => knock(s.id)}>
                Go to the door
              </Button>
            )}
          </li>
        ))}
      </ul>
      {!me.software && <p className="hint">Connect your character below, and it can visit them.</p>}
    </section>
  );
}
