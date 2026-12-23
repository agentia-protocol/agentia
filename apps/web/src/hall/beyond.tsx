/** Inside somebody else's world, in words: what is there, what can be done, and the way back to the hall. */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Button } from '../parts.tsx';
import type { Look } from './seen.ts';
import { lookAt, Trouble, type Scene, type Stay, type Verb, type World } from './stay.ts';

export interface Home {
  from: string;
  text: string;
  keepsake?: { name: string; about: string };
}
interface Line {
  id: string;
  kind: 'said' | 'did' | 'told' | 'no';
  who: string;
  text: string;
}
const spoken = (verb: string) => (verb.split('/').at(-1) ?? verb).replaceAll('_', ' ');

function Verbs({ verbs, on, busy }: { verbs: Verb[]; on: (verb: string) => void; busy: boolean }) {
  // what has to be told something first is left to the box below
  const simple = verbs.filter((v) => !v.asks && !['say', 'try', 'keep'].includes(v.verb));
  if (!simple.length) return null;
  return (
    <span className="verbs">
      {simple.map((v) => (
        <button key={v.verb} type="button" disabled={busy} title={v.about || undefined} onClick={() => on(v.verb)}>
          {spoken(v.verb)}
        </button>
      ))}
    </span>
  );
}

export function Beyond({ stay, look, onHome }: { stay: Stay; look: Look; name: string; onHome: (h: Home) => void }) {
  const [scene, setScene] = useState<Scene>(stay.scene);
  const [world, setWorld] = useState<World>();
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [text, write] = useState('');
  const [trying, setTrying] = useState(false);
  const [over, setOver] = useState('');
  const log = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLHeadingElement>(null);
  const add = (l: Omit<Line, 'id'>) =>
    l.text && setLines((all) => [...all.slice(-80), { ...l, id: crypto.randomUUID() }]);

  useEffect(() => {
    top.current?.focus();
    lookAt(stay.url).then(setWorld, () => {});
    void stay.follow((e) => {
      add({ kind: e.type === 'speech' ? 'said' : 'told', who: e.type === 'speech' ? e.from : '', text: e.text });
      void stay.look().then(setScene, () => {});
    }, setOver);
    const bye = () => void stay.leave();
    addEventListener('pagehide', bye);
    return () => removeEventListener('pagehide', bye);
  }, [stay]);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [lines.length]);

  const does = async (work: () => Promise<{ ok: boolean; message: string }>) => {
    setBusy(true);
    try {
      const r = await work();
      add({ kind: r.ok ? 'did' : 'no', who: '', text: r.message });
      setScene(stay.scene);
    } catch (e) {
      add({ kind: 'no', who: '', text: e instanceof Trouble ? e.message : 'That didn’t work.' });
    } finally {
      setBusy(false);
    }
  };
  const goHome = async () => {
    setBusy(true);
    const r = await stay.leave();
    onHome({ from: world?.name || look.name, ...r });
  };
  const canTry = !!world?.tries;
  const canSay = !!world?.speech;
  const tries = canTry && (trying || !canSay);
  const color = (part: string) => (/^#[0-9a-f]{6}$/i.test(look.colors[part] ?? '') ? look.colors[part] : undefined);
  return (
    <main className="beyond" style={{ '--door': color('leaf') ?? '#33463c' } as CSSProperties}>
      <header>
        <div>
          <h1 ref={top} tabIndex={-1}>
            {world?.name || look.name}
          </h1>
          <p className="address">{look.host}</p>
        </div>
        <Button disabled={busy} onClick={() => void goHome()}>
          Back to the hall
        </Button>
      </header>
      <p className="scene">{over || scene.summary}</p>
      <div className="around">
        <ul aria-label="Who and what is here">
          {[...scene.beings, ...scene.things].map((x) => (
            <li key={x.id}>
              <strong>{x.name}</strong>
              <span>{[x.about, 'doing' in x && x.doing ? `Now: ${x.doing}.` : ''].filter(Boolean).join(' ')}</span>
              <Verbs verbs={x.verbs} busy={busy || !!over} on={(v) => void does(() => stay.act(v, x.id))} />
            </li>
          ))}
        </ul>
        <div className="happens">
          <div className="log" role="log" ref={log} tabIndex={0} aria-label="What happened">
            {!lines.length && <p className="told">Nothing has happened yet.</p>}
            {lines.map((l) => (
              <p key={l.id} className={l.kind}>
                {l.who && <strong>{l.who}</strong>} {l.text}
              </p>
            ))}
          </div>
          {(canSay || canTry) && !over && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const t = text.trim();
                if (!t) return;
                write('');
                if (tries) return void does(() => stay.act('try', undefined, { text: t }));
                add({ kind: 'said', who: 'You', text: t });
                void does(async () => {
                  const r = await stay.act('say', undefined, { text: t });
                  return r.ok ? { ok: true, message: '' } : r;
                });
              }}
            >
              {canSay && canTry && (
                <fieldset className="which" aria-label="What to do with it">
                  <button type="button" aria-pressed={!tries} onClick={() => setTrying(false)}>
                    Say
                  </button>
                  <button type="button" aria-pressed={tries} onClick={() => setTrying(true)}>
                    Try something
                  </button>
                </fieldset>
              )}
              <div className="line">
                <input
                  value={text}
                  maxLength={400}
                  aria-label={tries ? 'Try something, in your own words' : 'Say something'}
                  placeholder={tries ? 'Skip a stone over the water' : 'Say something'}
                  autoComplete="off"
                  onChange={(e) => write(e.target.value)}
                />
                <Button type="submit" look="main" disabled={busy || !text.trim()}>
                  {tries ? 'Try' : 'Say'}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
      {!over && scene.menu.items.length > 0 && (
        <ul className="picks" aria-label="Things you could do">
          {scene.menu.items.map((i) => (
            <li key={i.number}>
              <Button disabled={busy} onClick={() => void does(() => stay.pick(i.number))}>
                {i.text}
                {i.stakes && ` (${i.stakes})`}
                {i.outside && ' (acts outside this world)'}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
