/** The Corridor, for people: the hall in 3D, with everything in it also there as words and buttons. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ask } from '../ask.ts';
import { Button } from '../parts.tsx';
import { Beyond, type Home } from './beyond.tsx';
import { Cloakroom, keep, kept } from './cloakroom.tsx';
import type { Hall3D } from './hall3d.ts';
import { placeOf, type Bay, type Figure, type Place } from './place.ts';
import type { Hall, Look } from './seen.ts';
import { Stay, Trouble, type Heard, type Outfit } from './stay.ts';
import { Talk } from './talk.tsx';
import { Threshold } from './threshold.tsx';

const NAME = 'hall-name';
const HALL = `${location.origin}/v1/worlds/corridor`;
const FRONT: Place = {
  key: 'front',
  kind: 'crossing',
  where: 'the crossing',
  bays: [],
  figures: [],
  on: false,
  back: false,
};
const why = (e: unknown) => (e instanceof Trouble ? e.message : 'Something broke. Try again in a moment.');
const STATE = {
  open: 'Open to anyone',
  locked: 'Locked',
  closed: 'Closed now',
  dark: 'It didn’t answer when it was last asked',
};

export function HallApp() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawn = useRef<Hall3D | undefined>(undefined);
  const stay = useRef<Stay | undefined>(undefined);
  const busy = useRef(false);
  const known = useRef(new Map<string, Look>());
  const [looks, setLooks] = useState<ReadonlyMap<string, Look>>(new Map());
  const [flat, setFlat] = useState(false);
  const [place, setPlace] = useState<Place>(FRONT);
  const [inside, setInside] = useState(false);
  const [near, setNear] = useState<string>();
  const [heard, setHeard] = useState<Heard[]>([]);
  const [said, say] = useState('');
  const [name, setName] = useState(() => localStorage.getItem(NAME) ?? '');
  const [entering, setEntering] = useState(false);
  const [hall, setHall] = useState<Hall>();
  const [outfit, setOutfit] = useState<Outfit>(kept);
  const [mirror, setMirror] = useState(false);
  /** They came as something, so there is something to see. */
  const [dressed, setDressed] = useState(false);
  const [ready, setReady] = useState(false);
  const [at, setAt] = useState<Look>();
  const [world, setWorld] = useState<{ stay: Stay; look: Look; name: string }>();
  const [going, setGoing] = useState(false);
  const [home, setHome] = useState<Home>();

  /** Shows where they are now, and asks the site what its doors look like. */
  const show = useCallback((next: Place, from?: Parameters<Hall3D['show']>[1]) => {
    const withLooks = {
      ...next,
      bays: next.bays.map((b): Bay => ({
        ...b,
        ...(known.current.has(b.id) ? { look: known.current.get(b.id)! } : {}),
      })),
    };
    setPlace(withLooks);
    drawn.current?.show(withLooks, from);
    for (const b of next.bays)
      if (!b.wing)
        ask<Look>(`corridor/doors/${b.id}`).then(
          (look) => {
            known.current.set(b.id, look);
            drawn.current?.hang(b.id, look);
            setLooks(new Map(known.current));
          },
          () => {},
        );
  }, []);
  /** Does something in the hall, one thing at a time. */
  const act = useCallback(
    async (verb: string, target?: string, args?: object, from?: Parameters<Hall3D['show']>[1]) => {
      const s = stay.current;
      if (!s || busy.current) return drawn.current?.stay();
      busy.current = true;
      try {
        const r = await s.act(verb, target, args);
        // walking says what the hall already shows
        say(['walk_on', 'walk_back', 'go', 'return', 'look', 'say'].includes(verb) && r.ok ? '' : r.message);
        show(placeOf(s.scene), from);
        if (from && r.ok) setHome(undefined);
        if (!r.ok) drawn.current?.stay();
      } catch (e) {
        say(why(e));
        drawn.current?.stay();
      } finally {
        busy.current = false;
      }
    },
    [show],
  );

  useEffect(() => {
    let gone = false;
    let three: Hall3D | undefined;
    void import('./hall3d.ts')
      .then(async ({ Hall3D }) => {
        await document.fonts.load('600 48px "Bricolage Grotesque Variable"').catch(() => {});
        if (gone || !canvas.current) return;
        three = new Hall3D(canvas.current, {
          near: setNear,
          drawing: (id) => stay.current?.drawing(id) ?? Promise.reject(new Error('nobody is in the hall')),
          edge: (way) =>
            void act(way === 'on' ? 'walk_on' : 'walk_back', undefined, undefined, way === 'on' ? 'start' : 'end'),
        });
        drawn.current = three;
        three.show(FRONT);
        setReady(true);
        if (stay.current) show(placeOf(stay.current.scene));
      })
      // no 3D on this device: the words do the same
      .catch(() => setFlat(true));
    return () => {
      gone = true;
      three?.close();
      drawn.current = undefined;
    };
  }, [show, act]);

  useEffect(() => {
    ask<Hall>('corridor').then(setHall, () => {});
  }, []);
  // the front step, with the wings to see from it
  useEffect(() => {
    if (!ready || !hall || inside || world) return;
    drawn.current?.show({
      ...FRONT,
      key: 'front, with its wings',
      bays: hall.wings.map((w) => ({ ...w, wing: true })),
    });
  }, [ready, hall, inside, world]);
  // themselves: tried on at the front step, and as everybody sees them inside
  const { wear, colors, heightMeters } = outfit;
  useEffect(() => {
    const three = drawn.current;
    if (!ready || !three || (inside ? !mirror : !wear)) return;
    let gone = false;
    const tall = hall?.wardrobe.figures.find((f) => f.name === wear)?.heightMeters;
    const file = inside
      ? stay.current?.drawing()
      : fetch(`/api/corridor/wardrobe/${wear}`).then((r) => (r.ok ? r.arrayBuffer() : undefined));
    void Promise.all([file, import('./figure3d.ts')])
      .then(async ([bytes, { figureOf, paint }]) => {
        if (!bytes) return;
        const figure = await figureOf(bytes);
        if (gone) return;
        if (!inside) {
          paint(figure, colors ?? {});
          if (heightMeters && tall) figure.scale.setScalar(heightMeters / tall);
        }
        three.mirror(figure);
      })
      .catch(() => {});
    return () => {
      gone = true;
      three.mirror();
    };
  }, [ready, inside, mirror, wear, colors, heightMeters, hall]);

  const walkIn = async () => {
    const who = name.trim() || 'A passer-by';
    setEntering(true);
    say('');
    try {
      const s = await Stay.arrive(HALL, who, '', outfit);
      stay.current = s;
      keep(outfit);
      say(s.avatar?.note ?? '');
      localStorage.setItem(NAME, name.trim());
      setInside(true);
      setDressed(!!s.avatar);
      if (drawn.current) {
        drawn.current.held = false;
        drawn.current.eyes = s.avatar?.eyes ?? 1.6;
      }
      show(placeOf(s.scene));
      void s.follow(
        (e) => {
          if (e.type === 'speech') setHeard((h) => [...h.slice(-40), e]);
          // somebody came, went, or stopped at a door
          else if (!busy.current)
            void s.look().then(
              () => !busy.current && show(placeOf(s.scene)),
              () => {},
            );
        },
        (over) => {
          stay.current = undefined;
          out();
          say(over);
        },
      );
    } catch (e) {
      say(why(e));
    } finally {
      setEntering(false);
    }
  };
  const out = () => {
    if (drawn.current) {
      drawn.current.held = true;
      drawn.current.eyes = 1.6;
    }
    setMirror(false);
    setInside(false);
    setHeard([]);
  };
  /** Back to the front step, because nobody changes in the middle of the hall. */
  const change = () => {
    const s = stay.current;
    stay.current = undefined;
    void s?.leave();
    out();
    say('');
  };
  // the hall keeps their place for as long as they are somewhere else, and hears it when they close the page
  useEffect(() => {
    if (!inside) return;
    const t = setInterval(() => void stay.current?.look().catch(() => {}), 240_000);
    const bye = () => void stay.current?.leave();
    addEventListener('pagehide', bye);
    return () => {
      clearInterval(t);
      removeEventListener('pagehide', bye);
    };
  }, [inside]);

  const bay = place.bays.find((b) => b.id === near);
  const look = near ? looks.get(near) : undefined;
  const read = (id: string) => void act('look', id);
  const goIn = (b: Bay) => {
    if (b.wing) return void act('go', b.id, undefined, 'start');
    const l = looks.get(b.id);
    if (!l) return;
    // the hall is told only that they read the door, as anybody near would see
    read(b.id);
    if (drawn.current) drawn.current.held = true;
    setAt(l);
  };
  const stepBack = () => {
    setAt(undefined);
    if (drawn.current) drawn.current.held = false;
  };
  const enter = async (s: Stay, l: Look) => {
    setAt(undefined);
    setHome(undefined);
    setGoing(true);
    await drawn.current?.through(l.id);
    setGoing(false);
    setWorld({ stay: s, look: l, name: name.trim() || 'A passer-by' });
  };
  const comeBack = (h: Home) => {
    if (world) drawn.current?.backAt(world.look.id);
    if (drawn.current) drawn.current.held = false;
    setWorld(undefined);
    setHome(h);
  };

  const hide = async (f: Figure, yes: boolean) => {
    await act(yes ? 'mute' : 'unmute', f.id);
    // what they said goes too, and doesn't come back with them
    if (yes && stay.current?.scene.beings.some((b) => b.id === f.id && b.verbs.some((v) => v.verb === 'unmute')))
      setHeard((h) => h.filter((e) => e.who !== f.id));
  };
  const report = async (id: string, text: string): Promise<string> => {
    const s = stay.current;
    if (!s) return 'You aren’t in the hall any more.';
    try {
      const r = await s.act('report', id, text.trim() ? { text: text.trim() } : {});
      show(placeOf(s.scene));
      return r.message;
    } catch (e) {
      return why(e);
    }
  };

  const outside = !inside && !world;
  return (
    <div className={`hall${flat ? ' flat' : ''}`}>
      <canvas ref={canvas} aria-hidden="true" className={world ? 'away' : ''} />
      {outside && (
        <main className="step">
          <h1>Doorhop</h1>
          <p>
            Step into the Corridor, a long hall between worlds. Every door in it leads to a place that somebody else has
            made.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void walkIn();
            }}
          >
            <label htmlFor="name">What should people call you?</label>
            <div>
              <input
                id="name"
                value={name}
                maxLength={40}
                placeholder="A passer-by"
                autoComplete="off"
                onChange={(e) => setName(e.target.value)}
              />
              <Button type="submit" look="main" disabled={entering}>
                {entering && outfit.file ? 'Sending…' : 'Walk in'}
              </Button>
            </div>
            {hall && <Cloakroom has={hall.wardrobe} on={outfit} onChange={setOutfit} />}
          </form>
          <p className="error" role="alert">
            {said}
          </p>
          <p className="aside">
            No account needed. Have worlds or friends of your own? <a href="/home">Go home</a>
          </p>
        </main>
      )}
      {inside && !world && (
        <main className={going ? 'within going' : 'within'} inert={!!at || going}>
          <header>
            <h1>{place.where.replace(/^the /, 'The ').replace(/^a /, 'A ')}</h1>
            {place.kind === 'end' && <p>The floor stops here. The next world could go in that frame.</p>}
            {place.kind === 'bend' && <p>The lamps led you here.</p>}
            <div className="row">
              {dressed && !flat && (
                <Button look="quiet" aria-pressed={mirror} onClick={() => setMirror(!mirror)}>
                  {mirror ? 'Look away' : 'See yourself'}
                </Button>
              )}
              <Button look="quiet" onClick={change}>
                Change clothes
              </Button>
            </div>
          </header>
          <nav aria-label="What is here">
            <ul>
              {place.bays.map((b) => {
                const l = looks.get(b.id);
                return (
                  <li key={b.id}>
                    <button
                      type="button"
                      className={`${b.id === near ? 'here' : ''} ${l?.state ?? ''}`}
                      onClick={() => (flat ? goIn(b) : drawn.current?.walkTo(b.id))}
                    >
                      {b.name.replace(/^the /, 'The ')}
                      {l && <span>{l.state === 'open' ? l.host : `${STATE[l.state].split(' ')[0]} · ${l.host}`}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="row">
              {place.on && <Button onClick={() => void act('walk_on', undefined, undefined, 'start')}>Walk on</Button>}
              {place.back && (
                <Button onClick={() => void act('walk_back', undefined, undefined, 'end')}>Walk back</Button>
              )}
              {place.kind === 'crossing' && (
                <Button
                  onClick={() => {
                    drawn.current?.sit();
                    void act('sit', 'bench');
                  }}
                >
                  Sit down
                </Button>
              )}
            </div>
          </nav>
          {bay && !flat && (
            <section className="before" aria-label={bay.name}>
              <div>
                <h2>{bay.name.replace(/^the /, 'The ')}</h2>
                {look && <p>{look.description ?? 'A plain door.'}</p>}
              </div>
              <Button look="main" onClick={() => goIn(bay)} disabled={!bay.wing && !look}>
                {bay.wing ? 'Go this way' : 'Look closer'}
              </Button>
            </section>
          )}
          <Talk
            heard={heard}
            said={said}
            people={place.figures}
            onHide={(f, yes) => void hide(f, yes)}
            onReport={async (f, text) => {
              const message = await report(f.id, text);
              say(message);
              return message;
            }}
            onAsk={(text) => void act('find', undefined, { text })}
            onSay={async (text) => {
              const s = stay.current;
              if (!s) return;
              await act('say', undefined, { text });
              setHeard((h) => [
                ...h.slice(-40),
                { id: crypto.randomUUID(), type: 'speech', who: '', from: 'You', text },
              ]);
            }}
          />
        </main>
      )}
      {at && (
        <Threshold
          look={at}
          name={name.trim() || 'A passer-by'}
          onIn={(s) => void enter(s, at)}
          onBack={stepBack}
          onReport={place.bays.find((b) => b.id === at.id)?.reports ? (text) => report(at.id, text) : undefined}
        />
      )}
      {world && <Beyond {...world} onHome={comeBack} />}
      {home && !world && (
        <aside className="home" aria-label={`Back from ${home.from}`}>
          <h2>Back from {home.from}</h2>
          {home.text && <p>{home.text}</p>}
          {home.keepsake && (
            <p>
              <strong>You have {home.keepsake.name}.</strong> {home.keepsake.about}
            </p>
          )}
          <Button look="quiet" onClick={() => setHome(undefined)}>
            Close
          </Button>
        </aside>
      )}
    </div>
  );
}
