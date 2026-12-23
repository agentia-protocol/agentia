import { useCallback, useEffect, useState } from 'react';
import { Account, Character } from './account.tsx';
import { ask, Problem, type Choice } from './ask.ts';
import { Button, Door } from './parts.tsx';
import { Friends, Waiting } from './people.tsx';
import type { Site } from './snapshot.ts';
import { Asking } from './ways.tsx';
import { Welcome } from './welcome.tsx';
import { Reports } from './reports.tsx';
import { Open, Worlds } from './worlds.tsx';

/** Does something, and shows what came of it. Says whether it worked. */
export type Act = (work: () => Promise<Site>, onChoices?: (c: Choice[]) => void) => Promise<boolean>;

const KEPT = 'friend-link';
/** What came after the `#`. It never reaches a server's logs, and it doesn't stay in the address. */
function arrived(): { friend?: string; problem?: string } {
  const q = new URLSearchParams(location.hash.slice(1));
  if (location.hash) history.replaceState(null, '', location.pathname);
  // it has to survive going to Discord and back
  const fresh = q.get('friend');
  if (fresh) sessionStorage.setItem(KEPT, fresh);
  const friend = sessionStorage.getItem(KEPT);
  const problem = q.get('problem');
  return { ...(friend ? { friend } : {}), ...(problem ? { problem: problem.slice(0, 200) } : {}) };
}
const start = arrived();

export function App() {
  const [site, setSite] = useState<Site>();
  const [secret, setSecret] = useState(start.friend);
  const [from, setFrom] = useState<string>();
  const [problem, setProblem] = useState(start.problem);
  const [busy, setBusy] = useState(false);

  const act = useCallback<Act>(async (work, onChoices) => {
    setBusy(true);
    setProblem(undefined);
    try {
      setSite(await work());
      return true;
    } catch (e) {
      if (e instanceof Problem && e.choices && onChoices) onChoices(e.choices);
      else setProblem(e instanceof Problem ? e.message : 'Something broke. Try again in a moment.');
      if (e instanceof Problem && e.status === 401) setSite(await ask('site').catch(() => undefined));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  const forget = () => {
    sessionStorage.removeItem(KEPT);
    setSecret(undefined);
    setFrom(undefined);
  };

  useEffect(() => {
    ask('site').then(setSite, (e: Error) => setProblem(e.message));
    // a link opened in a tab that is already here
    const again = () => {
      const { friend } = arrived();
      if (friend) setSecret(friend);
    };
    addEventListener('hashchange', again);
    return () => removeEventListener('hashchange', again);
  }, []);
  useEffect(() => {
    if (!secret) return;
    ask<{ name: string }>('links/look', { secret }).then(
      (r) => setFrom(r.name),
      (e: Error) => {
        setProblem(e.message);
        forget();
      },
    );
  }, [secret]);

  // while somebody is being shown out, or might be saying yes, look again now and then
  const me = site?.me;
  const signedIn = !!me;
  const restless =
    !!me && (me.links > 0 || me.worlds.some((w) => w.exam?.running || w.shares.some((s) => s.state === 'stopping')));
  useEffect(() => {
    if (!signedIn) return;
    const look = () => {
      if (document.visibilityState === 'visible') ask('site').then(setSite, () => {});
    };
    const t = setInterval(look, restless ? 3000 : 30_000);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', look);
    };
  }, [signedIn, restless]);

  const trouble = (
    <div aria-live="assertive" className="toast">
      {problem && (
        <p>
          {problem}
          <Button look="quiet" onClick={() => setProblem(undefined)}>
            Close
          </Button>
        </p>
      )}
    </div>
  );
  if (!site) return trouble;
  if (!me)
    return (
      <>
        {trouble}
        <Welcome key={from ?? ''} site={site} {...(from ? { from } : {})} busy={busy} run={(work) => void act(work)} />
      </>
    );
  return (
    <>
      {trouble}
      <header className="top">
        <Door lit />
        <h1>{me.name}’s home</h1>
      </header>
      <main>
        {secret && from && (
          <section className="notice" aria-label={`A link from ${from}`}>
            <div>
              <h2>{from} wants to be friends</h2>
              <p>They will see that you said yes, and confirm that it’s you.</p>
            </div>
            <div className="row">
              <Button
                look="main"
                disabled={busy}
                onClick={() => void act(() => ask('links/accept', { secret })).then(forget)}
              >
                Yes, be friends
              </Button>
              <Button disabled={busy} onClick={forget}>
                Not now
              </Button>
            </div>
          </section>
        )}
        <Waiting me={me} act={act} busy={busy} />
        <Asking worlds={me.worlds} act={act} busy={busy} />
        <Open me={me} act={act} busy={busy} />
        {me.keeping && <Reports keeping={me.keeping} act={act} busy={busy} />}
        <Worlds me={me} act={act} busy={busy} discord={site.discord} canHang={me.canHang} />
        <Friends me={me} act={act} busy={busy} />
        <Character me={me} act={act} busy={busy} />
        <Account me={me} act={act} busy={busy} discord={site.discord} />
      </main>
    </>
  );
}
