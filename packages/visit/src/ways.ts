/** Ways into a world that its owner sets on its page, as they are kept, and the locks they become. */
import { approval, code, discord, question, safePage, signIn, type Lock, type Way } from './door.ts';

/** One lock, with what its form had in it. `also`: and then the owner says yes. */
export interface StoredWay { id: string; kind: string; fields: Record<string, string>; also?: boolean }
interface Kind {
  name: string; about: string;
  fields: { name: string; label: string; hint?: string; secret?: boolean; optional?: boolean }[];
  /** Throws with why, for the owner to read. */
  lock(f: Record<string, string>): Lock;
  /** What the owner sees of it later. */
  shown(f: Record<string, string>): string;
}
const list = (s = '') => s.split(',').map((x) => x.trim()).filter(Boolean);
const number = (s = '', what: string) => { if (!/^\d{5,25}$/.test(s)) throw new Error(`${what} is a long number. In Discord, turn on Developer Mode, right-click, and copy the id.`); return s; };

/** The rest of the locks need a person at a keyboard: a password for each person is an invitation for each, and a service takes a program. */
export const KINDS: Record<string, Kind> = {
  code: {
    name: 'A code', about: 'You give it to people. Whoever has it can pass it on.',
    fields: [{ name: 'code', label: 'The code', hint: 'At least 6 characters' }],
    lock: (f) => code({ code: f.code ?? '' }), shown: (f) => `The code: ${f.code}`,
  },
  approval: { name: 'Your yes', about: 'You are asked each time somebody new knocks, on this page.', fields: [], lock: () => approval(), shown: () => 'You say yes' },
  question: {
    name: 'A question', about: 'A character may answer it alone, so it keeps out nobody who can think.',
    fields: [{ name: 'question', label: 'The question' }, { name: 'answers', label: 'Answers that will do', hint: 'With commas between them. Capitals and marks don’t count' }],
    lock: (f) => { if ((f.question ?? '').length > 400) throw new Error('A question has up to 400 letters'); return question({ question: f.question ?? '', answers: list(f.answers) }); }, shown: (f) => `The question: ${f.question}`,
  },
  discord: {
    name: 'A Discord server', about: 'They sign in to Discord, and it says whether they are in your server. It takes an application of yours at discord.com/developers.',
    fields: [{ name: 'serverName', label: 'What your server is called' }, { name: 'server', label: 'Its id' }, { name: 'roles', label: 'Ids of roles, any of which will do', hint: 'With commas between them. Empty: being there is enough', optional: true }, { name: 'clientId', label: 'Your application’s client id' }, { name: 'clientSecret', label: 'Its client secret', secret: true }],
    lock: (f) => { if ((f.serverName ?? '').length > 80) throw new Error('The name of a server has up to 80 letters'); return discord({ server: number(f.server, 'The id of a server'), serverName: f.serverName!, roles: list(f.roles).map((r) => number(r, 'The id of a role')), clientId: number(f.clientId, 'A client id'), clientSecret: f.clientSecret! }); }, shown: (f) => `Being in the Discord server ${f.serverName}`,
  },
  sign_in: {
    name: 'Signing in somewhere', about: 'An account with anybody who offers OpenID Connect, such as Google. It takes an application of yours there.',
    fields: [{ name: 'issuer', label: 'Its address', hint: 'Such as https://accounts.google.com' }, { name: 'emails', label: 'Email addresses that may come in', hint: 'With commas between them. Empty: anybody with an account there', optional: true }, { name: 'clientId', label: 'Your client id there' }, { name: 'clientSecret', label: 'Its client secret', secret: true, optional: true }],
    lock: (f) => { if (!safePage(f.issuer ?? '')) throw new Error('Its address begins with https://'); const emails = list(f.emails); return signIn({ issuer: f.issuer!, clientId: f.clientId!, ...(f.clientSecret ? { clientSecret: f.clientSecret } : {}), ...(emails.length ? { allow: { emails } } : {}) }); }, shown: (f) => `Signing in at ${new URL(f.issuer!).host}${f.emails ? `, as ${f.emails}` : ''}`,
  },
};

/** What a form had in it, checked by making the lock. Throws with why. */
export function readWay(id: string, kind: string, sent: Record<string, string>, also: boolean): StoredWay {
  const k = Object.hasOwn(KINDS, kind) ? KINDS[kind]! : undefined; if (!k) throw new Error('There is no such lock');
  const fields = Object.fromEntries(k.fields.map((f) => [f.name, (sent[f.name] ?? '').normalize('NFC').trim()]));
  for (const f of k.fields) { const v = fields[f.name]!; if (!v && !f.optional) throw new Error(`${f.label}: this is needed`); if (v.length > 1000 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(v)) throw new Error(`${f.label}: one line, and not so long`); }
  k.lock(fields); return { id, kind, fields, ...(also && kind !== 'approval' ? { also } : {}) };
}
export const asLocks = (w: StoredWay): Way => ({ id: w.id, locks: [KINDS[w.kind]!.lock(w.fields), ...(w.also ? [approval()] : [])] });
export const inWords = (w: StoredWay) => `${KINDS[w.kind]!.shown(w.fields)}${w.also ? ', and then you say yes' : ''}`;
