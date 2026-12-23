/**
 * A person's visit to a world, from their own browser: the protocol's plain HTTP calls, and nothing else. The world may be anybody's, so what it says is cut
 * to size and taken apart here, and the page only ever gets words, numbers and ids.
 */
type Any = Record<string, unknown>;
const of = (v: unknown): Any => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Any) : {});
const text = (v: unknown, most: number): string => (typeof v === 'string' ? v.slice(0, most) : '');
const list = (v: unknown, most: number): Any[] => (Array.isArray(v) ? v.slice(0, most).map(of) : []);
const words = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [v])
    .slice(0, 5)
    .map((x) => text(x, 40))
    .filter(Boolean);

export interface Verb {
  verb: string;
  about: string;
  /** It needs to be told something first, such as what to write. */
  asks: boolean;
}
export interface Being {
  id: string;
  name: string;
  visitor: boolean;
  about: string;
  doing: string;
  verbs: Verb[];
  avatar?: Avatar;
}
/** What somebody looks like. The same `sha256` is the same drawing. */
export interface Avatar {
  sha256: string;
  height: number;
  eyes: number;
  about: string;
  /** Only of your own: what was changed about it. */
  note: string;
}
/** What somebody would like to look like. */
export interface Outfit {
  wear?: string;
  colors?: Record<string, string>;
  heightMeters?: number | undefined;
  own?: boolean;
  file?: File | undefined;
  description?: string;
}
export interface Thing {
  id: string;
  name: string;
  about: string;
  leads: boolean;
  verbs: Verb[];
}
export interface Scene {
  summary: string;
  where: string;
  doing: string;
  menu: { id: string; items: { number: number; text: string; stakes: string; outside: boolean }[] };
  verbs: Verb[];
  beings: Being[];
  things: Thing[];
}
const verbs = (v: unknown): Verb[] =>
  list(v, 20).map((x) => ({
    verb: text(x.verb, 80),
    about: text(x.description, 200),
    asks: Array.isArray(of(x.argumentsSchema).required) && (of(x.argumentsSchema).required as unknown[]).length > 0,
  }));
function avatarOf(raw: unknown): Avatar | undefined {
  const a = of(raw);
  const metres = (v: unknown) => (Number(v) > 0 && Number(v) < 10 ? Number(v) : 1.6);
  if (!/^[0-9a-f]{64}$/.test(text(a.sha256, 64))) return undefined;
  return {
    sha256: text(a.sha256, 64),
    height: metres(a.heightMeters),
    eyes: metres(a.eyeHeightMeters),
    about: text(a.description, 200),
    note: text(a.note, 400),
  };
}
export function sceneOf(raw: unknown): Scene {
  const s = of(raw);
  const menu = of(s.menu);
  const self = of(s.self);
  return {
    summary: text(s.summary, 1000),
    where: text(self.location, 120),
    doing: text(self.activity, 200),
    verbs: verbs(self.verbs),
    menu: {
      id: text(menu.id, 128),
      items: list(menu.items, 30).map((i) => ({
        number: Number(i.number),
        text: text(i.text, 200),
        stakes: text(i.stakes, 200),
        outside: of(i.hints).openWorldHint === true,
      })),
    },
    beings: list(s.beings, 60).map((b) => ({
      id: text(b.id, 128),
      name: text(b.name, 80),
      visitor: b.role === 'visitor',
      about: text(b.description, 300),
      doing: text(b.activity, 200),
      verbs: verbs(b.verbs),
      ...(b.avatar ? { avatar: avatarOf(b.avatar) } : {}),
    })),
    things: list(s.things, 60).map((t) => ({
      id: text(t.id, 128),
      name: text(t.name, 80),
      about: text(t.description, 300),
      leads: !!of(t.leadsTo).url,
      verbs: verbs(t.verbs),
    })),
  };
}

export interface World {
  url: string;
  name: string;
  about: string;
  owner: string;
  open: boolean;
  locked: boolean;
  speech: boolean;
  tries: boolean;
  rules: string[];
  /** What somebody should know before they go in, from its rule card. */
  notes: string[];
  people: boolean;
}
const NOTES: [(card: Any) => boolean, string][] = [
  [(c) => c.contentRating === 'mature', 'For adults.'],
  [(c) => of(c.audience).access === 'public', 'Anybody may be watching.'],
  [(c) => of(c.audience).access === 'owner', 'Its owner may be watching.'],
  [(c) => of(c.audience).recorded === true, 'What happens is recorded.'],
  [(c) => c.conflict === 'open', 'Others may attack you.'],
  [(c) => c.atStake !== 'nothing', 'You can lose something here.'],
  [(c) => c.appearanceChanges === 'always', 'It can change how you look.'],
  [(c) => c.externalEffects !== 'none', 'Some of what you do here acts outside the world.'],
  [(c) => c.retention === 'record', 'It keeps a record of your visit.'],
  [(c) => c.retention === 'creations', 'It keeps what you make.'],
];

export class Trouble extends Error {
  constructor(
    message: string,
    readonly code = '',
    readonly status = 0,
  ) {
    super(message);
  }
}
const MOST = 1_000_000;
async function ask(
  url: string,
  method: string,
  body?: object | FormData,
  key?: string,
  more: RequestInit = {},
): Promise<Any> {
  const r = await fetch(url, {
    method,
    redirect: 'error',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(20_000),
    ...more,
    headers: {
      Accept: 'application/json',
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
      ...(body ? { 'Idempotency-Key': crypto.randomUUID() } : {}),
      ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}),
  }).catch(() => {
    throw new Trouble('It doesn’t answer.');
  });
  const said = await r.text();
  let read: unknown;
  try {
    read = said && said.length < MOST ? JSON.parse(said) : undefined;
  } catch {
    // whatever it was, it wasn't an answer
  }
  const answer = of(read);
  if (!r.ok)
    throw new Trouble(
      text(answer.detail, 300) || text(answer.title, 300) || 'It said no.',
      text(answer.code, 60),
      r.status,
    );
  return answer;
}

export async function lookAt(url: string): Promise<World> {
  const w = await ask(url, 'GET');
  if (w.url !== url) throw new Trouble('Another world answers there now.');
  const modules = of(w.modules);
  const card = of(w.ruleCard);
  return {
    url,
    name: text(w.name, 80),
    about: text(w.description, 400),
    owner: text(w.owner, 80),
    open: w.open === true,
    locked: w.access !== 'anyone',
    speech: 'speech' in modules,
    tries: words(of(modules.intents).kinds).includes('try'),
    rules: (Array.isArray(w.rules) ? w.rules : [])
      .slice(0, 8)
      .map((r) => text(r, 400))
      .filter(Boolean),
    notes: NOTES.filter(([is]) => is(card)).map(([, say]) => say),
    people: !Array.isArray(card.allowedMinds) || card.allowedMinds.includes('person'),
  };
}

/** Somebody at a locked door, and what it wants of them now. */
export interface Knock {
  status: 'waiting' | 'open' | 'refused';
  message: string;
  ask?: { id: string; text: string; problem: string; fields: { name: string; label: string; secret: boolean }[] };
  /** Somewhere to go and do it, with a code to compare. */
  page?: { url: string; code: string };
  again: number;
}
export class AtDoor {
  #entry = '';
  private constructor(
    readonly url: string,
    readonly id: string,
    readonly token: string,
    public now: Knock,
  ) {}
  static async knock(url: string, name: string): Promise<AtDoor> {
    const r = await ask(`${url}/knocks`, 'POST', {
      character: { name },
      mind: 'person',
      can: ['fields', 'page', 'wait'],
    });
    const k = of(r.knock);
    const at = new AtDoor(url, text(k.id, 128), text(r.knockToken, 4096), AtDoor.#read(k));
    at.#entry = text(k.entry, 4096);
    return at;
  }
  static #read(k: Any): Knock {
    const a = of(k.ask);
    const page = text(k.pageUrl, 500);
    return {
      status: k.status === 'open' ? 'open' : k.status === 'refused' ? 'refused' : 'waiting',
      message: text(k.message, 400),
      again: Math.min(60, Math.max(2, Number(k.lookAfterSeconds) || 3)),
      ...(k.ask
        ? {
            ask: {
              id: text(a.id, 128),
              text: text(a.text, 400),
              problem: text(a.problem, 200),
              fields: list(a.fields, 10).map((f) => ({
                name: text(f.name, 100),
                label: text(f.label, 200),
                secret: f.secret === true,
              })),
            },
          }
        : {}),
      ...(/^https?:\/\//.test(page) ? { page: { url: page, code: text(k.pageCode, 12) } } : {}),
    };
  }
  #took(r: Any): Knock {
    const k = of(r.knock ?? r);
    this.#entry = text(k.entry, 4096) || this.#entry;
    return (this.now = AtDoor.#read(k));
  }
  async look(): Promise<Knock> {
    return this.#took(await ask(`${this.url}/knocks/${encodeURIComponent(this.id)}`, 'GET', undefined, this.token));
  }
  async answer(fields: Record<string, string>): Promise<Knock> {
    const body = { askId: this.now.ask?.id ?? '', fields };
    return this.#took(await ask(`${this.url}/knocks/${encodeURIComponent(this.id)}/answers`, 'POST', body, this.token));
  }
  async goAway(): Promise<void> {
    if (this.id)
      await ask(`${this.url}/knocks/${encodeURIComponent(this.id)}`, 'DELETE', undefined, this.token).catch(() => {});
  }
  get entry(): string {
    return this.#entry;
  }
}

export interface Heard {
  id: string;
  type: string;
  who: string;
  from: string;
  text: string;
}
export class Stay {
  over = false;
  scene: Scene;
  /** What became of what they came as. */
  readonly avatar: Avatar | undefined;
  #last: string;
  readonly #stop = new AbortController();
  private constructor(
    readonly url: string,
    readonly here: string,
    readonly key: string,
    raw: unknown,
    avatar?: unknown,
  ) {
    this.avatar = avatarOf(avatar);
    this.scene = sceneOf(raw);
    this.#last = text(of(raw).lastEventId, 128);
  }
  static async arrive(url: string, name: string, entry = '', on: Outfit = {}): Promise<Stay> {
    const modules = { core: '1.0', speech: '0.1', intents: '0.2', places: '0.1', avatar: '0.1' };
    const { wear, colors, heightMeters, file, description } = on;
    const visit = {
      agent: { mind: 'person', detail: 'full' },
      character: { name, ...(file && description ? { look: { description } } : {}) },
      modules: Object.fromEntries(Object.entries(modules).map(([m, version]) => [m, { version }])),
      ...(wear || file ? { avatar: { ...(wear ? { wear, colors } : {}), heightMeters } } : {}),
    };
    let form: FormData | undefined;
    if (file) {
      form = new FormData();
      form.set('visit', JSON.stringify(visit));
      form.set('avatar', file);
    }
    const r = await ask(
      `${url}/visits`,
      'POST',
      form ?? visit,
      entry,
      file ? { signal: AbortSignal.timeout(120_000) } : {},
    );
    return new Stay(
      url,
      `${url}/visits/${encodeURIComponent(text(of(r.visit).id, 128))}`,
      text(r.accessToken, 4096),
      r.scene,
      of(r.visit).avatar,
    );
  }
  async look(): Promise<Scene> {
    return (this.scene = sceneOf(await ask(`${this.here}/scene`, 'GET', undefined, this.key)));
  }
  /** The drawing of somebody in sight, or of themselves. */
  async drawing(being?: string): Promise<ArrayBuffer> {
    const who = being === undefined ? this.here.slice(this.here.lastIndexOf('/') + 1) : encodeURIComponent(being);
    const r = await fetch(`${this.here}/avatars/${who}`, {
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(20_000),
      headers: { Authorization: `Bearer ${this.key}` },
    });
    if (!r.ok) throw new Trouble('They have gone.', '', r.status);
    return r.arrayBuffer();
  }
  /** What came of it, in the world's words. */
  async #act(body: object): Promise<{ ok: boolean; message: string }> {
    const a = await ask(`${this.here}/actions`, 'POST', body, this.key);
    await this.look();
    return {
      ok: a.status === 'done' || a.status === 'pending' || a.status === 'running',
      message: text(a.message, 1000),
    };
  }
  pick(item: number) {
    return this.#act({ menuId: this.scene.menu.id, item });
  }
  act(verb: string, target?: string, args?: object) {
    return this.#act({ verb, ...(target ? { target } : {}), ...(args ? { arguments: args } : {}) });
  }
  /** Tells what happens, as it happens, until the visit is over. */
  async follow(on: (e: Heard) => void, onOver: (why: string) => void): Promise<void> {
    for (let wait = 1000; !this.over; wait = Math.min(30_000, wait * 2)) {
      try {
        const r = await fetch(`${this.here}/events`, {
          redirect: 'error',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          signal: this.#stop.signal,
          headers: { Accept: 'text/event-stream', Authorization: `Bearer ${this.key}`, 'Last-Event-ID': this.#last },
        });
        if ([401, 404, 410].includes(r.status)) return this.#ended(onOver, 'Your visit has ended.');
        if (r.ok && r.body) {
          wait = 1000;
          let rest = '';
          const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
          for (let part = await reader.read(); !part.done; part = await reader.read()) {
            rest = (rest + part.value).slice(-MOST);
            const parts = rest.split('\n\n');
            rest = parts.pop() ?? '';
            for (const p of parts) {
              const data = p
                .split('\n')
                .filter((l) => l.startsWith('data:'))
                .map((l) => l.slice(5).trimStart())
                .join('\n');
              if (data) this.#hear(JSON.parse(data), on);
            }
          }
        }
      } catch {
        // a break in the line, or nonsense on it: ask again from the last thing heard
      }
      if (!this.over) await new Promise((ok) => setTimeout(ok, wait));
    }
  }
  #hear(raw: unknown, on: (e: Heard) => void) {
    const e = of(raw);
    const s = of(e.source);
    this.#last = text(e.id, 128) || this.#last;
    on({
      id: text(e.id, 128),
      type: text(e.type, 100),
      who: text(s.id, 128),
      from: text(s.name, 80),
      text: text(e.text, 1000),
    });
  }
  #ended(onOver: (why: string) => void, why: string) {
    if (this.over) return;
    this.over = true;
    onOver(why);
  }
  /** Goes home. It works while the page is closing, too. */
  async leave(): Promise<{ text: string; keepsake?: { name: string; about: string } }> {
    this.over = true;
    this.#stop.abort();
    const r = await ask(this.here, 'DELETE', undefined, this.key, { keepalive: true }).catch((): Any => ({}));
    const k = of(r.keepsake);
    const name = text(k.name, 80);
    return { text: text(r.text, 1000), ...(name ? { keepsake: { name, about: text(k.description, 300) } } : {}) };
  }
}
