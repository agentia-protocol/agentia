/** A world's door: who can find it, what it takes to get in, who is asking, and who came by. */
import { useId, useState, type ReactNode } from 'react';
import type { Act } from './app.tsx';
import { ask } from './ask.ts';
import { ago, Button, Given, lasting, plural, Switch } from './parts.tsx';
import type { LockShown, MyWorld, WayShown } from './snapshot.ts';

type Kind = LockShown['kind'];
type Of<K extends Kind> = Extract<LockShown, { kind: K }>;

/** Each kind of lock, in the words of whoever sets one. */
const KINDS: Record<Kind, { name: string; about: string; fresh: LockShown }> = {
  code: {
    name: 'A code',
    about: 'You give it to people. Their character may be told it.',
    fresh: { kind: 'code', code: '' },
  },
  password: {
    name: 'A name and password',
    about: 'One for each person, for this world alone.',
    fresh: { kind: 'password', accounts: [{ name: '', password: '' }] },
  },
  question: {
    name: 'A question',
    about: 'A character may answer it alone, so it keeps out nobody who can think.',
    fresh: { kind: 'question', question: '', answers: [] },
  },
  discord: {
    name: 'A Discord server',
    about: 'They sign in to Discord, and it says whether they are in your server.',
    fresh: { kind: 'discord', server: '', serverName: '', roles: [] },
  },
  sign_in: {
    name: 'Signing in somewhere',
    about: 'An account with anybody who offers OpenID Connect: Google, your work, your own.',
    fresh: { kind: 'sign_in', issuer: '', name: '', clientId: '', clientSecret: '', emails: [], domains: [] },
  },
  approval: { name: 'Your yes', about: 'You say yes or no here, each time.', fresh: { kind: 'approval' } },
  elsewhere: {
    name: 'Your own service',
    about: 'It is asked each time, and decides by any rule you like.',
    fresh: { kind: 'elsewhere', url: '', text: '', learns: [] },
  },
};
const inWords = (w: WayShown) => {
  const all = w.locks.map((l) => (l.kind === 'discord' ? `Being in ${l.serverName}` : KINDS[l.kind].name));
  return all.map((x, i) => (i ? x[0]!.toLowerCase() + x.slice(1) : x)).join(', then ') || 'Anybody may come in';
};

function Field({
  label,
  hint,
  value,
  onChange,
  type = 'text',
  optional = false,
  placeholder,
}: {
  label: string;
  hint?: ReactNode;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  optional?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type={type}
        value={value}
        required={!optional}
        placeholder={placeholder}
        autoComplete={type === 'password' ? 'new-password' : 'off'}
        spellCheck={false}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </div>
  );
}
/** Several things in one line, with commas between. It keeps what is being typed as it is. */
function Several({
  of,
  onChange,
  ...rest
}: {
  label: string;
  hint?: string;
  optional?: boolean;
  of: string[];
  onChange: (v: string[]) => void;
}) {
  const [text, write] = useState(of.join(', '));
  return (
    <Field
      {...rest}
      value={text}
      onChange={(v) => {
        write(v);
        onChange(
          v
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean),
        );
      }}
    />
  );
}

function LockForm({ lock, onChange, back }: { lock: LockShown; onChange: (l: LockShown) => void; back: string }) {
  switch (lock.kind) {
    case 'code':
      return (
        <Field
          label="The code"
          hint="At least 6 characters. Longer is better."
          value={lock.code}
          onChange={(code) => onChange({ ...lock, code })}
        />
      );
    case 'approval':
      return <p className="hint">Whoever knocks waits until you answer, here, for up to three days.</p>;
    case 'question':
      return (
        <>
          <Field label="The question" value={lock.question} onChange={(question) => onChange({ ...lock, question })} />
          <Several
            label="Answers that will do"
            hint="With commas between. Capitals and punctuation don’t matter."
            of={lock.answers}
            onChange={(answers) => onChange({ ...lock, answers })}
          />
        </>
      );
    case 'password':
      return <Accounts lock={lock} onChange={onChange} />;
    case 'discord':
      return (
        <>
          <Field
            label="What the server is called"
            value={lock.serverName}
            onChange={(serverName) => onChange({ ...lock, serverName })}
          />
          <Field
            label="The server’s id"
            hint="In Discord, turn on Developer Mode under Advanced. Then right-click the server, and copy its id."
            value={lock.server}
            onChange={(server) => onChange({ ...lock, server: server.trim() })}
          />
          <Several
            label="Ids of roles, any one of which will do"
            hint="Leave it empty, and being in the server is enough."
            optional
            of={lock.roles}
            onChange={(roles) => onChange({ ...lock, roles })}
          />
        </>
      );
    case 'sign_in':
      return (
        <>
          <Field
            label="What people call it"
            placeholder="Google"
            value={lock.name}
            onChange={(name) => onChange({ ...lock, name })}
          />
          <Field
            label="Its issuer"
            placeholder="https://accounts.google.com"
            value={lock.issuer}
            onChange={(issuer) => onChange({ ...lock, issuer })}
          />
          <Field label="Client id" value={lock.clientId} onChange={(clientId) => onChange({ ...lock, clientId })} />
          <Field
            label="Client secret"
            type="password"
            optional={lock.clientSecret === undefined}
            {...(lock.clientSecret === undefined ? { placeholder: 'Kept as it was' } : {})}
            value={lock.clientSecret ?? ''}
            onChange={(clientSecret) => onChange({ ...lock, clientSecret })}
          />
          <p className="hint">
            You get those two where you register an app with them. Give them this address to send people back to:
          </p>
          <Given text={back} label="Copy" />
          <Several
            label="Email addresses that may come in"
            hint="Leave this and the next empty, and anybody with an account there may."
            optional
            of={lock.emails}
            onChange={(emails) => onChange({ ...lock, emails })}
          />
          <Several
            label="Domains whose addresses may come in"
            optional
            of={lock.domains}
            onChange={(domains) => onChange({ ...lock, domains })}
          />
        </>
      );
    case 'elsewhere':
      return (
        <>
          <Field
            label="Its address"
            placeholder="https://"
            value={lock.url}
            onChange={(url) => onChange({ ...lock, url })}
          />
          <Field
            label="What it takes, in your words"
            placeholder="A library card"
            value={lock.text}
            onChange={(text) => onChange({ ...lock, text })}
          />
          <Several
            label="What it learns about them"
            hint="With commas between. They see this before they knock."
            optional
            of={lock.learns}
            onChange={(learns) => onChange({ ...lock, learns })}
          />
          {lock.secret ? (
            <>
              <p className="hint">It checks that a question came from here with this secret:</p>
              <Given text={lock.secret} label="Copy secret" />
            </>
          ) : (
            <p className="hint">Save it, and there will be a secret here that it can check our questions with.</p>
          )}
        </>
      );
  }
}
function Accounts({ lock, onChange }: { lock: Of<'password'>; onChange: (l: LockShown) => void }) {
  const set = (accounts: Of<'password'>['accounts']) => onChange({ ...lock, accounts });
  return (
    <>
      {lock.accounts.map((a, i) => {
        const change = (more: object) => set(lock.accounts.map((x, n) => (n === i ? { ...x, ...more } : x)));
        const kept = a.password === undefined;
        return (
          <div className="account" key={i}>
            <Field label="Name" value={a.name} onChange={(name) => change({ name })} />
            <Field
              label="Password"
              type="password"
              optional={kept}
              {...(kept ? { placeholder: 'Kept as it was' } : {})}
              value={a.password ?? ''}
              onChange={(password) => change({ password })}
            />
            {lock.accounts.length > 1 && (
              <Button
                look="quiet"
                onClick={() => set(lock.accounts.filter((_, n) => n !== i))}
                aria-label={`Remove ${a.name || 'this name'}`}
              >
                Remove
              </Button>
            )}
          </div>
        );
      })}
      <div>
        <Button onClick={() => set([...lock.accounts, { name: '', password: '' }])}>Add a name</Button>
      </div>
    </>
  );
}

/** What it takes, one after the other. */
function WayForm({
  way,
  discord,
  back,
  busy,
  onDone,
  onClose,
}: {
  way: WayShown;
  discord: boolean;
  back: string;
  busy: boolean;
  onDone: (w: WayShown) => void;
  onClose: () => void;
}) {
  // (a number for each lock, so that taking one away leaves the others as they are)
  const [locks, setLocks] = useState(() => way.locks.map((lock, key) => ({ key, lock })));
  const [next, count] = useState(way.locks.length);
  const [atOnce, setAtOnce] = useState(String(way.atOnce));
  const [minutes, setMinutes] = useState(String(way.visitMinutes));
  const add = (kind: Kind) => {
    setLocks([...locks, { key: next, lock: KINDS[kind].fresh }]);
    count(next + 1);
  };
  const kinds = (Object.keys(KINDS) as Kind[]).filter(
    (k) => (k !== 'discord' || discord) && !locks.some((l) => l.lock.kind === k),
  );
  return (
    <form
      className="panel way"
      onSubmit={(e) => {
        e.preventDefault();
        onDone({
          ...(way.id ? { id: way.id } : {}),
          locks: locks.map((l) => l.lock),
          atOnce: Number(atOnce),
          visitMinutes: Number(minutes),
        });
      }}
    >
      {locks.map(({ key, lock }, i) => (
        <fieldset key={key}>
          <legend>
            {i ? 'And then: ' : ''}
            {KINDS[lock.kind].name}
          </legend>
          <LockForm
            lock={lock}
            back={back}
            onChange={(l) => setLocks(locks.map((x) => (x.key === key ? { key, lock: l } : x)))}
          />
          <div className="row last">
            <Button look="quiet" onClick={() => setLocks(locks.filter((x) => x.key !== key))}>
              Take this away
            </Button>
          </div>
        </fieldset>
      ))}
      {locks.length < 5 && (
        <div className="kinds">
          <p>{locks.length ? 'Also ask for:' : 'What does it take to get in?'}</p>
          <ul>
            {kinds.map((k) => (
              <li key={k}>
                <button type="button" className="kind" onClick={() => add(k)}>
                  <strong>{KINDS[k].name}</strong>
                  <span>{KINDS[k].about}</span>
                </button>
              </li>
            ))}
          </ul>
          {!locks.length && <p className="hint">Save it with nothing, and anybody at all may come in this way.</p>}
        </div>
      )}
      <div className="pair">
        <Field label="Visits at once, each" type="number" value={atOnce} onChange={setAtOnce} />
        <Field label="Minutes a visit" type="number" value={minutes} onChange={setMinutes} />
      </div>
      <div className="row">
        <Button type="submit" look="main" disabled={busy}>
          Save this way in
        </Button>
        <Button look="quiet" onClick={onClose}>
          Cancel
        </Button>
      </div>
      {way.id && (
        <p className="hint">If what it takes changes, whoever came by it is shown out, and has to get past it again.</p>
      )}
    </form>
  );
}

/** The part everybody wants to see at once: who is waiting for a yes. */
export function Asking({ worlds, act, busy }: { worlds: MyWorld[]; act: Act; busy: boolean }) {
  const all = worlds.flatMap((w) => w.door.asking.map((a) => ({ ...a, world: w })));
  if (!all.length) return null;
  return (
    <section className="notice" aria-labelledby="asking">
      <h2 id="asking">At your door</h2>
      <ul className="friends">
        {all.map((a) => {
          const say = (yes: boolean) => void act(() => ask('doors/decide', { world: a.world.id, id: a.id, yes }));
          return (
            <li key={a.id} className="friend">
              <div>
                <strong>{a.character}</strong>
                <span className="state">
                  {a.name
                    ? `${a.name}’s. `
                    : a.owner
                      ? `Says they are ${a.owner}’s. Nobody checked. `
                      : 'Doesn’t say whose. '}
                  Knocked at {a.world.name} {ago(a.at)}
                </span>
                {a.saying && <span className="state">“{a.saying}”</span>}
              </div>
              <Button look="main" disabled={busy} onClick={() => say(true)}>
                Let them in
              </Button>
              <Button disabled={busy} onClick={() => say(false)}>
                No
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function DoorSettings({
  world,
  act,
  busy,
  discord,
}: {
  world: MyWorld;
  act: Act;
  busy: boolean;
  discord: boolean;
}) {
  const { door } = world;
  const [editing, edit] = useState<number | 'new'>();
  const save = (ways: WayShown[], shown = door.shown) => act(() => ask('doors/save', { world: world.id, shown, ways }));
  const done = (w: WayShown) =>
    void save(editing === 'new' ? [...door.ways, w] : door.ways.map((x, i) => (i === editing ? w : x))).then(
      (ok) => ok && edit(undefined),
    );
  const form = (w: WayShown) => (
    <WayForm
      way={w}
      discord={discord}
      back={`${location.origin}/door/back`}
      busy={busy}
      onDone={done}
      onClose={() => edit(undefined)}
    />
  );
  return (
    <div className="doorway">
      <h4>Ways in for everybody else</h4>
      {!door.ways.length && editing === undefined && (
        <p className="hint">None. Only friends you switch on can come in.</p>
      )}
      <ul className="friends">
        {door.ways.map((w, i) => (
          <li key={w.id}>
            {editing === i ? (
              form(w)
            ) : (
              <div className="friend">
                <div>
                  <strong>{inWords(w)}</strong>
                  <span className="state">
                    {plural(w.atOnce, 'visit')} at once, up to {lasting(w.visitMinutes)} each
                  </span>
                </div>
                <Button look="quiet" disabled={busy} onClick={() => edit(i)}>
                  Change
                </Button>
                <Button look="quiet" disabled={busy} onClick={() => void save(door.ways.filter((_, n) => n !== i))}>
                  Close it
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing === 'new' ? (
        form({ locks: [], atOnce: 1, visitMinutes: 60 })
      ) : (
        <div>
          <Button disabled={busy || editing !== undefined || door.ways.length >= 10} onClick={() => edit('new')}>
            Add a way in
          </Button>
        </div>
      )}
      {!!door.ways.length && !door.has && (
        <p className="trouble">
          Only your friends can knock so far. For anybody else, the world has to have the door module. Update it, and
          check it again.
        </p>
      )}
      {!!door.ways.length && (
        <div className="friend">
          <div>
            <strong>Friends can see it</strong>
            <span className="state">
              {door.shown
                ? 'It is on every friend’s page, with what it takes to get in'
                : 'Only friends who may come in know it is there'}
            </span>
          </div>
          <Switch
            on={door.shown}
            label={`Friends can see ${world.name}`}
            disabled={busy}
            onChange={(on) => void save(door.ways, on)}
          />
        </div>
      )}
      {!!door.guests.length && (
        <details>
          <summary>Came by the door: {door.guests.length === 100 ? '100 or more' : door.guests.length}</summary>
          <ul className="friends">
            {door.guests.map((g) => (
              <li key={g.id} className="friend">
                <div>
                  <strong>{g.character}</strong>
                  <span className="state">
                    {g.name ? (g.verified ? `${g.name}’s. ` : `Says they are ${g.name}’s. Nobody checked. `) : ''}
                    {g.way}, {ago(g.at)}
                    {g.blocked ? '. Removed' : ''}
                  </span>
                </div>
                <Button
                  look="quiet"
                  disabled={busy}
                  onClick={() =>
                    void act(() =>
                      ask(g.blocked ? 'doors/allow-guest' : 'doors/remove-guest', { world: world.id, id: g.id }),
                    )
                  }
                >
                  {g.blocked ? 'Allow again' : 'Remove'}
                </Button>
              </li>
            ))}
          </ul>
          <p className="hint">
            Somebody who came with only a code or an answer can come back as somebody new. Change the code to keep them
            out.
          </p>
        </details>
      )}
    </div>
  );
}

const GOT = {
  outside: 'It never got in, so it saw nothing of what happens inside.',
  visited: 'It was let in, and couldn’t see everything.',
  whole: 'It tried everything there is to try here.',
};
export function FullCheck({ world, act, busy }: { world: MyWorld; act: Act; busy: boolean }) {
  const { exam } = world;
  if (world.problem) return null;
  const found = exam?.found;
  const list = (title: string, items: { rule: string; text: string; note: string }[]) =>
    !!items.length && (
      <details>
        <summary>
          {title}: {items.length}
        </summary>
        <ul className="findings">
          {items.map((f) => (
            <li key={f.rule}>
              <strong>{f.rule}</strong> {f.note}
              <span className="state">{f.text}</span>
            </li>
          ))}
        </ul>
      </details>
    );
  return (
    <div className="doorway">
      <h4>Does it keep the rules?</h4>
      {found &&
        ('problem' in found ? (
          <p>{found.problem}</p>
        ) : (
          <>
            <p>
              {found.failed.length
                ? `It breaks ${plural(found.failed.length, 'rule')}.`
                : `It keeps all ${found.passed} that could be checked from here.`}{' '}
              {found.reach && `${GOT[found.reach]} `}
              <span className="hint">{ago(exam.at!)}</span>
            </p>
            {list('Broken', found.failed)}
            {list('Not checked', found.notChecked)}
          </>
        ))}
      <div className="row">
        <Button disabled={busy || exam?.running} onClick={() => void act(() => ask('worlds/exam', { id: world.id }))}>
          {exam?.running ? 'Checking…' : found ? 'Check the rules again' : 'Check the rules'}
        </Button>
      </div>
      <p className="hint">It visits about 70 times as “Checker”, and doesn’t speak. It takes a minute or so.</p>
    </div>
  );
}
