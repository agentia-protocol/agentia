/** What people reported in the Corridor and the registry, for whoever looks after them. */
import { useState } from 'react';
import type { Act } from './app.tsx';
import { ask } from './ask.ts';
import { ago, Button, Line, plural } from './parts.tsx';
import type { Look } from './hall/seen.ts';
import { DoorPicture } from './picture.tsx';
import type { Keeping, Reported, Site } from './snapshot.ts';

const CHOICES: Record<Reported['kind'], { what: string; text: string }[]> = {
  door: [
    { what: 'fine', text: 'It’s fine' },
    { what: 'plain', text: 'Keep it plain' },
    { what: 'down', text: 'Take it down' },
  ],
  visitor: [
    { what: 'out', text: 'Show them out' },
    { what: 'fine', text: 'Done' },
  ],
  listing: [
    { what: 'fine', text: 'It’s fine' },
    { what: 'down', text: 'Take it out' },
  ],
};

export function Reports({ keeping, act, busy }: { keeping: Keeping; act: Act; busy: boolean }) {
  const { reports, waiting, set, unlisted } = keeping;
  const [seen, setSeen] = useState<Look>();
  const see = (url: string) =>
    void act(async () => {
      const r = await ask<Site & { extra?: { look: Look } }>('corridor/see', { url });
      setSeen(r.extra?.look);
      return r;
    });
  return (
    <section aria-labelledby="reports">
      <header>
        <h2 id="reports">Reports</h2>
      </header>
      {!reports.length && <p className="empty">Nothing to look at.</p>}
      <ul className="reports">
        {reports.map((r) => (
          <li key={r.about}>
            <h3>{r.name}</h3>
            <p className="state">
              {r.kind === 'door'
                ? `A door to ${r.about}`
                : r.kind === 'listing'
                  ? `In the registry: ${r.kept.url}`
                  : r.here
                    ? 'A visitor, still in the hall'
                    : 'A visitor, who has left'}
              . Reported {r.times === 1 ? 'once' : plural(r.times, 'time')}, {ago(r.at)}.
            </p>
            {r.kept.words.map((w, i) => (
              <p key={i}>Somebody wrote: “{w}”</p>
            ))}
            {r.kept.look && (
              <p>
                {r.kind === 'listing' ? 'It says of itself' : 'How they describe themselves'}: “{r.kept.look}”
              </p>
            )}
            {!!r.kept.lines?.length && <p>The last they said: {r.kept.lines.map((l) => `“${l}”`).join(' ')}</p>}
            {seen?.url === r.about && (
              <>
                <DoorPicture look={seen} />
                <p>
                  {seen.description ? `It says of its door: “${seen.description}”` : 'It says nothing about its door.'}
                </p>
              </>
            )}
            <div className="row">
              {r.kind === 'door' && seen?.url !== r.about && (
                <Button disabled={busy} aria-label={`See the door: ${r.name}`} onClick={() => see(r.about)}>
                  See the door
                </Button>
              )}
              {CHOICES[r.kind]
                .filter((c) => c.what !== 'out' || r.here)
                .map((c) => (
                  <Button
                    key={c.what}
                    disabled={busy}
                    aria-label={`${c.text}: ${r.name}`}
                    onClick={() => void act(() => ask('corridor/decide', { about: r.about, what: c.what }))}
                  >
                    {c.text}
                  </Button>
                ))}
            </div>
          </li>
        ))}
        {set.map((d) => (
          <li key={d.url}>
            <h3>{d.name}</h3>
            <p className="state">
              {d.how === 'down' ? 'Taken down' : 'A plain door'}. {d.url}
            </p>
            <div className="row">
              <Button
                disabled={busy}
                aria-label={`${d.how === 'down' ? 'Put it back up' : 'Show it as it was'}: ${d.name}`}
                onClick={() => void act(() => ask('corridor/undo', { url: d.url }))}
              >
                {d.how === 'down' ? 'Put it back up' : 'Show it as it was'}
              </Button>
            </div>
          </li>
        ))}
        {unlisted.map((url) => (
          <li key={`registry ${url}`}>
            <h3>{url}</h3>
            <p className="state">Taken out of the registry.</p>
            <div className="row">
              <Button
                disabled={busy}
                aria-label={`Let it back in: ${url}`}
                onClick={() => void act(() => ask('registry/allow', { url }))}
              >
                Let it back in
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Line
        label="Take a world out of the registry"
        button="Take it out"
        busy={busy}
        placeholder="https://"
        onDone={(url) => void act(() => ask('registry/remove', { url }))}
      />
      {waiting > reports.length && <p className="hint">{waiting - reports.length} more are waiting.</p>}
      <p className="hint">
        A reported door is plain, and a reported visitor is a plain figure, until you have looked. Visitors have no
        account, so somebody shown out can come in again. A reported world stays in the registry until you take it out.
        Reports are gone after 30 days.
      </p>
    </section>
  );
}
