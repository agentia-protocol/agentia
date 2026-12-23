/** Asking the hall the way, and talking to whoever is near. */
import { useEffect, useRef, useState } from 'react';
import { Button } from '../parts.tsx';
import type { Heard } from './stay.ts';

export function Talk(p: {
  heard: Heard[];
  said: string;
  people: string[];
  onAsk: (text: string) => void;
  onSay: (text: string) => Promise<void>;
}) {
  const [text, write] = useState('');
  const [aloud, setAloud] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [p.heard.length]);
  const company = p.people.length > 0;
  // nobody to talk to: the box only asks the way
  const saying = aloud && company;
  return (
    <section className="talk" aria-label="Asking and talking">
      {company && (
        <p className="company">
          {p.people.length > 3
            ? `${p.people.slice(0, 3).join(', ')} and ${p.people.length - 3} more are`
            : `${new Intl.ListFormat('en').format(p.people)} ${p.people.length === 1 ? 'is' : 'are'}`}{' '}
          here.
        </p>
      )}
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
