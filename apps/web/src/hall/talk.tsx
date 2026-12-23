/** Asking the hall the way, and talking to whoever is near. */
import { useEffect, useRef, useState } from 'react';
import { Button } from '../parts.tsx';
import type { Figure } from './place.ts';
import { ReportForm } from './report.tsx';
import type { Heard } from './stay.ts';

export function Talk(p: {
  heard: Heard[];
  said: string;
  people: Figure[];
  onHide: (who: Figure, yes: boolean) => void;
  /** Gives back what the hall says to it. */
  onReport: (who: Figure, text: string) => Promise<string>;
  onAsk: (text: string) => void;
  onSay: (text: string) => Promise<void>;
}) {
  const [text, write] = useState('');
  const [aloud, setAloud] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [p.heard.length]);
  const [about, setAbout] = useState<string>();
  const names = p.people.filter((f) => !f.hidden).map((f) => f.name);
  const hidden = p.people.length - names.length;
  const company = p.people.length > 0;
  // nobody to talk to: the box only asks the way
  const saying = aloud && company;
  return (
    <section className="talk" aria-label="Asking and talking">
      {p.heard.length > 0 && (
        <div className="log" role="log" ref={log} tabIndex={0} aria-label="What was said">
          {p.heard.map((h) => (
            <p key={h.id}>
              <strong>{h.from}</strong> {h.text}
            </p>
          ))}
        </div>
      )}
      <p className="came" aria-live="polite">
        {p.said}
      </p>
      {/* below what comes and goes, so that no button moves away from under a pointer */}
      {company && (
        <details className="company">
          <summary>
            <span>
              {names.length > 3
                ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more are here.`
                : names.length
                  ? `${new Intl.ListFormat('en').format(names)} ${names.length === 1 ? 'is' : 'are'} here.`
                  : ''}
              {hidden > 0 && ` ${hidden}\u00a0hidden.`}
            </span>
            <span className="open">Hide someone</span>
          </summary>
          <ul>
            {p.people.map((f) => (
              <li key={f.id}>
                <span className={f.hidden ? 'gone' : ''}>{f.name}</span>
                <Button
                  look="quiet"
                  aria-label={f.hidden ? `Show ${f.name} again` : `Hide ${f.name}`}
                  onClick={() => p.onHide(f, !f.hidden)}
                >
                  {f.hidden ? 'Show again' : 'Hide'}
                </Button>
                {f.reports && (
                  <Button
                    look="quiet"
                    aria-label={`Report ${f.name}`}
                    aria-expanded={about === f.id}
                    onClick={() => setAbout(about === f.id ? undefined : f.id)}
                  >
                    Report
                  </Button>
                )}
                {f.reports && about === f.id && (
                  <ReportForm
                    onSend={async (text) => {
                      await p.onReport(f, text);
                      setAbout(undefined);
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const t = text.trim();
          if (!t) return;
          write('');
          if (saying) void p.onSay(t);
          else p.onAsk(t);
        }}
      >
        {company && (
          <fieldset className="which" aria-label="Who it is for">
            <button type="button" aria-pressed={!saying} onClick={() => setAloud(false)}>
              Ask the way
            </button>
            <button type="button" aria-pressed={saying} onClick={() => setAloud(true)}>
              Say aloud
            </button>
          </fieldset>
        )}
        <div className="line">
          <input
            value={text}
            maxLength={saying ? 400 : 200}
            onChange={(e) => write(e.target.value)}
            aria-label={saying ? 'Say something' : 'Ask for a door'}
            placeholder={saying ? 'Say something' : 'Somewhere quiet to talk'}
            autoComplete="off"
          />
          <Button type="submit" disabled={!text.trim()}>
            {saying ? 'Say' : 'Find'}
          </Button>
        </div>
      </form>
    </section>
  );
}
