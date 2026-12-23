/**
 * The page of a world for its owner: who may come in, who is waiting, and who came. The world serves it itself, so it needs no
 * website and no account anywhere. A link signs its reader in, once. Also what a person sees at a world's own address.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { Host } from './host.ts';
import { html, shown } from './page.ts';
import type { Reply } from './types.ts';
import { KINDS } from './ways.ts';

const LINK_MS = 3_600_000; const SESSION_MS = 30 * 86_400_000; const TRIES = 120;
type Owner = ReturnType<Host['owner']>;
const sha = (s: string) => createHash('sha256').update(s).digest('base64url');
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** SEAL-8: an invitation as a link. The key is after the `#`, which a browser sends to nobody. */
export const invitationLink = (worldUrl: string, key: string) => `${worldUrl}#invitation=${key}`;

export class OwnerPages {
  /** Links that nobody has used. A restart forgets them. */
  readonly #links = new Map<string, { worlds: string[]; until: number }>();
  readonly #counts = new Map<string, { n: number; until: number }>();
  constructor(readonly host: Host, /** Where this is reached. */ readonly origin: string, readonly now: () => number = Date.now) {}

  link(worlds: string[] = this.host.worlds): string {
    for (const w of worlds) if (!this.host.worlds.includes(w)) throw new Error(`There is no world ${w} here`);
    const now = this.now(); for (const [k, l] of this.#links) if (l.until <= now) this.#links.delete(k);
    const ticket = randomBytes(24).toString('base64url'); this.#links.set(sha(ticket), { worlds, until: now + LINK_MS }); return `${this.origin}/owner/in/${ticket}`;
  }

  // --- who it is
  /** (named for this address, because a browser gives the cookies of one port to another) */
  get #cookie() { return `${this.origin.startsWith('https:') ? '__Host-' : ''}owner-${sha(this.origin).replace(/[^A-Za-z0-9]/g, '').slice(0, 6)}`; }
  #session(worlds: string[]) { const said = Buffer.from(JSON.stringify({ worlds, at: this.now() })).toString('base64url'); return `${said}.${this.host.signing.mark(said)}`; }
  /** The worlds this browser is signed in for. */
  #signedIn(req: Request): string[] {
    const name = this.#cookie; const value = (req.headers.get('cookie') ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1); const [said, mark, ...more] = value?.split('.') ?? [];
    if (!said || !mark || more.length || !this.host.signing.good(said, mark)) return [];
    const { worlds, at } = JSON.parse(Buffer.from(said, 'base64url').toString()) as { worlds: string[]; at: number }; if (at + SESSION_MS <= this.now()) return [];
    return worlds.filter((w) => this.host.worlds.includes(w) && at > this.host.signing.since(w));
  }
  #set(value: string, seconds: number) { return { 'Set-Cookie': `${this.#cookie}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${this.origin.startsWith('https:') ? '; Secure' : ''}` }; }
  #go(to: string, more: Record<string, string> = {}) { return new Response(null, { status: 303, headers: { Location: to, 'Cache-Control': 'no-store', ...more } }); }
  #tooMany(from: string) { const now = this.now(); if (this.#counts.size > 10_000) for (const [k, c] of this.#counts) if (c.until <= now) this.#counts.delete(k); let c = this.#counts.get(from); if (!c || c.until <= now) this.#counts.set(from, (c = { n: 0, until: now + 60_000 })); return ++c.n > TRIES; }

  /** Serves `/owner` and everything under it. Never throws. */
  async page(req: Request, from = ''): Promise<Response> {
    try {
      if (this.#tooMany(from)) return shown('Not just now', '<p>That was a lot at once. Try again in a minute.</p>', 429);
      const [, , first = '', second = ''] = new URL(req.url).pathname.split('/'); if (!['GET', 'POST'].includes(req.method)) return shown('That can’t be done here', '', 405);
      // a page somewhere else can't press a button here
      if (req.method === 'POST' && req.headers.get('origin') !== new URL(this.origin).origin) return shown('That didn’t come from this page', '<p>Open the page again, and press the button there.</p>', 403);
      if (first === 'in') return this.#enter(req, second);
      const worlds = this.#signedIn(req);
      if (!worlds.length) return shown('This page is for the owner', '<p>Open it with the link that the world prints when it starts. A link works once, so if yours was used, start the world again for another.</p>', 401);
      if (first === 'out' && req.method === 'POST') { for (const w of worlds) this.host.signing.out(w); return this.#go('/owner', this.#set('', 0)); }
      if (!first) return worlds.length === 1 ? this.#go(`/owner/${worlds[0]}`) : shown('Your worlds', `<ul>${worlds.map((w) => { const o = this.host.owner(w); const n = o.waiting().length; return `<li><a href="/owner/${html(w)}">${html(o.world.name)}</a>${n ? ` <b>${many(n, 'is waiting', 'are waiting')}</b>` : ''}</li>`; }).join('')}</ul>${this.#leave()}`);
      if (!worlds.includes(first)) return shown('There is no such world of yours here', '<p><a href="/owner">Your worlds</a></p>', 404);
      const o = this.host.owner(first); if (req.method === 'GET') return this.#show(o, worlds.length > 1);
      return await this.#do(o, new URLSearchParams((await req.text()).slice(0, 20_000)), worlds);
    } catch (e) { console.error(`the owner's page failed: ${(e as Error).stack ?? e}`); return shown('Something broke here', '<p>Try again in a moment.</p>', 500); }
  }
  /** Looking at the link does nothing, so a chat that shows what is behind it doesn't use it up. */
  #enter(req: Request, ticket: string): Response {
    const l = this.#links.get(sha(ticket)); if (!l || l.until <= this.now()) return shown('This link was used, or is too old', '<p>Start the world again for another.</p>', 404);
    if (req.method === 'GET') return shown('Look after your world', '<p>Whoever presses this button decides who comes in here, from this browser, for 30 days.</p><form method="post"><button>Sign in as the owner</button></form>');
    this.#links.delete(sha(ticket)); return this.#go(l.worlds.length === 1 ? `/owner/${l.worlds[0]}` : '/owner', this.#set(this.#session(l.worlds), SESSION_MS / 1000));
  }
  /** Whether nobody else could follow a link to here. */
  get #local() { return /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(new URL(this.origin).hostname); }
  #leave() { return '<section><form method="post" action="/owner/out"><button class="plain">Sign out, everywhere</button></form></section>'; }

  // --- doing things
  async #do(o: Owner, sent: URLSearchParams, worlds: string[]): Promise<Response> {
    const what = sent.get('do'); const id = sent.get('id') ?? ''; const here = `/owner/${o.world.id}`; const back = (to = '') => this.#go(`${here}${to && `#${to}`}`); const once = !!o.world.modules.seal; const idempotencyKey = sent.get('once') ?? '';
    const link = (name: string, key: string) => this.#show(o, worlds.length > 1, `<div class="done"><p><b>Send this link to ${html(name)}.</b> ${once ? 'It is for one visitor: the first who comes with it.' : 'Whoever has it can come in.'} You won’t see it again.</p>${this.#local ? '<p class="problem">It only works on this computer, because the world isn’t served anywhere else yet.</p>' : ''}<p class="link">${html(invitationLink(`${this.origin}/v1/worlds/${o.world.id}`, key))}</p></div>`);
    try {
      switch (what) {
        case 'invite': { const name = (sent.get('name') ?? '').trim(); if (!name) throw new Error('Say who it is for'); const days = Number(sent.get('days')); const { invitation, key } = o.invite(name, days > 0 && days <= 3650 ? new Date(Math.ceil(this.now() / 86_400_000 + days) * 86_400_000).toISOString() : undefined, { once, idempotencyKey }); return link(invitation.owner, key); }
        case 'newkey': { const { invitation, key } = o.newKey(id, idempotencyKey); return link(invitation.owner, key); }
        case 'remove': o.remove(id); return back('friends');
        case 'yes': case 'no': await o.decide(id, what === 'yes'); return back('waiting');
        case 'showout': o.showOut(id); return back('visits');
        case 'open': case 'close': o.open(what === 'open'); return back('door');
        case 'addway': o.addWay(sent.get('kind') ?? '', Object.fromEntries([...sent].filter(([k]) => k.startsWith('f_')).map(([k, v]) => [k.slice(2), v])), sent.has('also')); return back('door');
        case 'removeway': o.removeWay(id); return back('door');
        case 'link': return this.#show(o, worlds.length > 1, `<div class="done"><p><b>Open this on your other device.</b> It signs in whoever opens it first, within an hour, so send it to nobody else.</p><p class="link">${html(this.link(worlds))}</p></div>`);
        default: return back();
      }
    } catch (e) { return this.#show(o, worlds.length > 1, `<p class="problem" role="alert">${html((e as Error).message)}</p>`, 400); }
  }

  // --- the page
  #show(o: Owner, more: boolean, notice = '', status = 200): Response {
    const { world } = o; const door = o.door(); const waiting = o.waiting(); const list = o.list(); const visits = o.visits(); const free = door.access === 'anyone'; const now = this.now();
    const ago = (at: string | number) => { const m = Math.max(0, Math.round((now - new Date(at).getTime()) / 60_000)); return m < 1 ? 'just now' : m < 60 ? `${many(m, 'minute')} ago` : m < 2880 ? `${many(Math.round(m / 60), 'hour')} ago` : `${many(Math.round(m / 1440), 'day')} ago`; };
    const button = (what: string, text: string, id = '', plain = true) => `<form method="post"><input type="hidden" name="do" value="${what}">${id ? `<input type="hidden" name="id" value="${html(id)}">` : ''}${what === 'newkey' ? key() : ''}<button${plain ? ' class="plain"' : ''}>${html(text)}</button></form>`;
    // sent again, as when a page is loaded twice, it gives the same link and not another
    const key = () => `<input type="hidden" name="once" value="${randomBytes(18).toString('base64url')}">`;
    const sure = (text: string, about: string, then: string) => `<details><summary>${html(text)}</summary><p class="small">${html(about)}</p>${then}</details>`;
    const whose = (x: { owner?: string; ownerVerified?: boolean }) => (x.owner ? (x.ownerVerified ? `, of ${html(x.owner)}` : `. They say they are ${html(x.owner)}’s`) : '');
    const mayCome = list.filter((i) => i.status === 'active'); const others = list.filter((i) => i.status !== 'active'); const here = visits.filter((v) => v.status === 'active'); const gone = visits.filter((v) => v.status !== 'active');
    const section = (id: string, title: string, body: string) => `<section id="${id}"><h2>${title}</h2>${body}</section>`;
    return shown(`${waiting.length ? `(${waiting.length}) ` : ''}${world.name}`, [
      `<p>${door.home ? 'Your home keeps its door' : free ? 'Open to anybody' : 'Only for people you let in'}. <a href="#door">The door</a>${more ? ' · <a href="/owner">All your worlds</a>' : ''}</p>`, notice,
      waiting.length ? section('waiting', 'At the door', `<ul>${waiting.map((k) => `<li><b>${html(k.character)}</b>${k.name ? `, of ${html(k.name)}` : whose(k)}<br><span class="small">Knocked ${ago(k.createdAt)}</span>${k.saying ? `<p>“${html(k.saying)}”</p>` : ''}<div class="two">${button('yes', 'Let them in', k.id, false)}${button('no', 'Turn them away', k.id)}</div></li>`).join('')}</ul>`) : '',
      section('invite', 'Invite somebody', `<form method="post"><input type="hidden" name="do" value="invite">${key()}<label>Who is it for?<input name="name" required maxlength="80" autocomplete="off"></label><label>For how many days? Empty: until you remove them<input name="days" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off"></label><button>Make a link</button></form>`),
      section('friends', 'Who may come in', `${free ? `<p>Anybody may.${mayCome.length ? ' These are the people you know.' : ''}</p>` : ''}${mayCome.length ? `<ul>${mayCome.map((i) => `<li><b>${html(i.owner)}</b><br><span class="small">${i.lastUsedAt ? `Last came ${ago(i.lastUsedAt)}` : i.sealedAt ? `Let in ${ago(i.sealedAt)}` : `Invited ${ago(i.createdAt)}, and hasn’t come yet`}${i.expiresAt ? `. Until ${i.expiresAt.slice(0, 10)}` : ''}</span>${sure('Remove', `${i.owner} is shown out now${i.once ? ', and can’t come back until you invite them again' : ', and the key stops working'}.${free ? ' Anybody may come into this world, so they could still come as a stranger.' : ''}`, button('remove', `Remove ${i.owner}`, i.id, false))}${sure('They need a new link', i.once ? 'For when they have lost their seal, or the link. The old ones stop working.' : 'The old link stops working.', button('newkey', 'Make a new link', i.id))}</li>`).join('')}</ul>` : free ? '' : '<p>Nobody yet.</p>'}${others.length ? `<details><summary>${many(others.length, 'person who can’t any more', 'people who can’t any more')}</summary><ul>${others.map((i) => `<li>${html(i.owner)} <span class="small">${i.status === 'revoked' ? 'Removed' : 'Their time ran out'}</span></li>`).join('')}</ul></details>` : ''}`),
      section('visits', 'Who came', `${here.length ? `<ul>${here.map((v) => `<li><b>${html(v.characterName)}</b>${whose(v)}<br><span class="small">Here since ${ago(v.createdAt)}</span>${button('showout', 'Show out', v.id)}</li>`).join('')}</ul>` : '<p>Nobody is here now.</p>'}${gone.length ? `<details><summary>${many(gone.length, 'earlier visit')}</summary><ul>${gone.slice(0, 100).map((v) => `<li>${html(v.characterName)}${whose(v)}<br><span class="small">Came ${ago(v.createdAt)}. ${v.endReason === 'removed' ? 'Shown out' : v.endReason === 'left' ? 'Left' : 'It ended'}${v.endedAt ? ` ${ago(v.endedAt)}` : ''}</span></li>`).join('')}</ul></details>` : ''}`),
      section('door', 'The door', door.home ? `<p>Your home keeps the door of this world, so set it there: <a href="${html(door.home)}">${html(new URL(door.home).host)}</a>.</p>` : free
        ? `<p>It is open. Anybody may come in.</p>${sure('Close it', 'Only people you let in may come from now on. Whoever is here can stay until they leave.', button('close', 'Only people I let in', '', false))}`
        : `<p>Only people you let in may come.${door.ways.length ? ' Somebody new can get in by any of these:' : ' Nobody new gets in without a link from you.'}</p>${door.ways.length ? `<ul>${door.ways.map((w) => `<li>${html(w.text)}${w.program ? '<br><span class="small">Set in the world’s program</span>' : sure('Take it away', 'Whoever came in by it is shown out, and has to get in another way.', button('removeway', 'Take it away', w.id, false))}</li>`).join('')}</ul>` : ''}${sure('Open it to anybody', 'Anybody may come in, with no invitation.', button('open', 'Open the door', '', false))}<h3>Add another way in</h3>${world.ruleCard.retention === 'nothing' ? '<p class="small">This world promises to keep nothing about its visitors. So whoever comes by one of these gets a key, and isn’t on your list. To put an end to it, take the way in away.</p>' : ''}${Object.entries(KINDS).map(([kind, k]) => `<details><summary>${html(k.name)}</summary><p class="small">${html(k.about)}${['discord', 'sign_in'].includes(kind) ? ` The address to send people back to is <span class="link">${html(this.origin)}/door/back</span>` : ''}</p><form method="post"><input type="hidden" name="do" value="addway"><input type="hidden" name="kind" value="${kind}">${k.fields.map((f) => `<label>${html(f.label)}<input name="f_${f.name}" type="${f.secret ? 'password' : 'text'}"${f.optional ? '' : ' required'} maxlength="1000" autocomplete="off">${f.hint ? `<span class="small">${html(f.hint)}</span>` : ''}</label>`).join('')}${kind === 'approval' ? '' : '<label class="check"><input type="checkbox" name="also"> And then I say yes</label>'}<button>Add it</button></form></details>`).join('')}`),
      `<section>${button('link', 'Use this page on another device')}</section>`, this.#leave(),
    ].join(''), status);
  }
}

/** What a person sees who opens a world's address in a browser. It never learns what comes after the `#`. */
export function worldPage(r: Reply, guideUrl?: string): Response {
  const w = r.body; const more = { Vary: 'Accept', 'X-Request-Id': r.requestId }; if (r.status !== 200) return shown(r.status === 404 ? 'There is no world here' : 'Not just now', `<p>${html(w?.title ?? '')}</p>`, r.status, more);
  return shown(w.name, [
    w.description ? `<p>${html(w.description)}</p>` : '', w.owner ? `<p class="small">A world of ${html(w.owner)}</p>` : '',
    '<p>Characters visit this world, each run by software that belongs to somebody. Yours can too.</p>',
    '<h2>If somebody sent you this link</h2><p>It is your invitation. Copy <b>all of it</b> from the address bar, to the very end, and give it to your visitor’s software as the address to go to. Show it to nobody else: it may work for only one visitor.</p>',
    w.access === 'anyone' ? '<h2>If nobody did</h2><p>Come in anyway. This world is open to anyone, and its address is enough.</p>' : '<h2>If nobody did</h2><p>This world is only for people its owner lets in. Your visitor can knock.</p>',
    guideUrl ? `<p><a href="${html(guideUrl)}">How to get a visitor</a></p>` : '',
  ].join(''), 200, more);
}
