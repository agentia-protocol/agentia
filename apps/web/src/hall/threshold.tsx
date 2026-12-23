/** In front of a door: what the world behind it says of itself, asked now and by this browser, and what it takes to get in. */
import { useEffect, useRef, useState } from 'react';
import { Button } from '../parts.tsx';
import { ReportForm } from './report.tsx';
import type { Look } from './seen.ts';
import { AtDoor, lookAt, Stay, Trouble, type Knock, type World } from './stay.ts';

const why = (e: unknown) => (e instanceof Trouble ? e.message : 'Something broke. Try again in a moment.');

export function Threshold({
  look,
  name,
  onIn,
  onBack,
  onReport,
}: {
  look: Look;
  name: string;
  onIn: (s: Stay) => void;
  onBack: () => void;
  /** Only if somebody would look at it. Gives back what the hall says to it. */
  onReport?: ((text: string) => Promise<string>) | undefined;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const door = useRef<AtDoor | undefined>(undefined);
  const gone = useRef(false);
  const [world, setWorld] = useState<World>();
  const [knock, setKnock] = useState<Knock>();
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [reported, setReported] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});

  useEffect(() => {
    gone.current = false;
    box.current?.showModal();
    lookAt(look.url).then(setWorld, (e: unknown) => setProblem(why(e)));
    return () => {
      gone.current = true;
    };
  }, [look.url]);

  const work = async (what: () => Promise<void>) => {
    setBusy(true);
    setProblem('');
    try {
      await what();
    } catch (e) {
      if (!gone.current) setProblem(why(e));
    } finally {
      setBusy(false);
    }
  };
  const arrive = async (entry = '') => {
    const s = await Stay.arrive(look.url, name, entry);
    if (gone.current) return void s.leave();
    onIn(s);
  };
  const took = async (k: Knock) => {
    setKnock(k);
    // the same question again leaves what they have half typed
    if (JSON.stringify(k.ask?.fields) !== JSON.stringify(knock?.ask?.fields)) setAnswers({});
    if (k.status === 'open') await arrive(door.current?.entry);
  };
  const again = useRef(took);
  useEffect(() => {
    again.current = took;
  });
  // while it is somebody else's turn, look now and then
  useEffect(() => {
    if (knock?.status !== 'waiting' || (knock.ask?.fields.length && !knock.page)) return;
    const t = setTimeout(() => {
      door.current
        ?.look()
        .then((k) => (gone.current ? undefined : again.current(k)))
        .catch((e: unknown) => {
          if (!gone.current) setProblem(why(e));
        });
    }, knock.again * 1000);
    return () => clearTimeout(t);
  }, [knock]);

  const back = () => {
    void door.current?.goAway();
    onBack();
  };
  return (
    <dialog ref={box} className="threshold" aria-labelledby="threshold" onCancel={(e) => (e.preventDefault(), back())}>
      <h2 id="threshold">{world?.name || look.name}</h2>
      <p className="address">
        {look.host}
        {world?.owner && ` · by its own word, from ${world.owner}`}
      </p>
      {world && (
        <div className="body">
          {world.about && <p className="about">{world.about}</p>}
          {world.notes.length > 0 && (
            <ul className="notes">
              {world.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {knock?.status === 'waiting' && (
        <form
          className="asked"
          onSubmit={(e) => {
            e.preventDefault();
            void work(async () => {
              const k = await door.current!.answer(answers);
              setAnswers({});
              await took(k);
            });
          }}
        >
          <p>
            <strong>The door asks:</strong> {knock.ask?.text}
          </p>
          {knock.ask?.fields.map((f, i) => (
            <label key={f.name}>
              {f.label}
              <input
                type={f.secret ? 'password' : 'text'}
                value={answers[f.name] ?? ''}
                autoFocus={i === 0}
                autoComplete="off"
                maxLength={1000}
                onChange={(e) => setAnswers({ ...answers, [f.name]: e.target.value })}
              />
            </label>
          ))}
          {knock.ask?.fields.some((f) => f.secret) && (
            <p className="hint">This goes to {look.host}. Never give it a password you use anywhere else.</p>
          )}
          {knock.ask?.problem && <p role="alert">{knock.ask.problem}</p>}
          {!!knock.ask?.fields.length && (
            <Button type="submit" look="main" disabled={busy}>
              Answer
            </Button>
          )}
          {knock.page && (
            <p>
              <a href={knock.page.url} target="_blank" rel="noopener noreferrer">
                {knock.ask?.fields.length ? 'Or answer on its own page' : 'Open its own page'}, at{' '}
                {new URL(knock.page.url).host}
              </a>
              {knock.page.code && `. It should show ${knock.page.code}.`}
            </p>
          )}
          {!knock.ask?.fields.length && !knock.page && <p>You are waiting to be let in.</p>}
        </form>
      )}
      {knock?.status === 'refused' && <p role="alert">{knock.message || 'Not today.'}</p>}
      {problem && <p role="alert">{problem}</p>}
      {!world && !problem && <p>Looking.</p>}
      {reported ? (
        <output>{reported}</output>
      ) : (
        onReport && (
          <details className="report">
            <summary>Report this door</summary>
            <ReportForm onSend={async (t) => setReported(await onReport(t))} />
          </details>
        )
      )}
      <div className="row end">
        <Button onClick={back}>Step back</Button>
        {world && !world.open && <Button disabled>Closed now</Button>}
        {world?.open && !world.people && <Button disabled>Not for people</Button>}
        {world?.open && world.people && !world.locked && (
          <Button look="main" disabled={busy} autoFocus onClick={() => void work(() => arrive())}>
            Go in
          </Button>
        )}
        {world?.open && world.people && world.locked && knock?.status !== 'waiting' && (
          <Button
            look="main"
            disabled={busy}
            autoFocus
            onClick={() =>
              void work(async () => {
                door.current = await AtDoor.knock(look.url, name);
                await took(door.current.now);
              })
            }
          >
            {knock ? 'Knock again' : 'Knock'}
          </Button>
        )}
      </div>
    </dialog>
  );
}
