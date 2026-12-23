/** A visitor's side of a live session over WebSocket. When the connection breaks, it picks up where it was. */
import type { Connection } from './client.ts';
import { unpack, type Ending, type FromVisitor, type FromWorld, type LiveSession, type LiveSessionRequest, type Media } from './live.ts';
import type { Action, Event, Problem } from './types.ts';

export interface Visiting { world: string; visit: string; credential: string }
export interface LiveHandlers {
  event?(e: Event): void;
  media?(m: Media): void;
  /** Everything else: who is speaking, warnings, problems that belong to no action. */
  message?(m: FromWorld): void;
  /** Back after a break. */
  resumed?(session: LiveSession): void;
}
export class LiveProblem extends Error { constructor(readonly problem: Problem) { super(problem.detail ?? problem.title); } }

export class LiveVisit {
  session!: LiveSession;
  /** Settles when it is over for good: the world's reason, or `lost` if it couldn't be picked up again. */
  readonly done: Promise<Ending | 'lost'>;
  #finish!: (why: Ending | 'lost') => void; #over = false;
  #ws?: WebSocket; #last?: string;
  /** Acts with no answer yet. They are sent again after a break, with the same key, so none is done twice. */
  readonly #acts = new Map<string, { m: FromVisitor; ok: (a: Action) => void; no: (e: Error) => void }>();
  private constructor(readonly api: Connection, readonly me: Visiting, readonly request: LiveSessionRequest, readonly on: LiveHandlers) { this.done = new Promise((ok) => { this.#finish = ok; }); }

  /** `lastEventId`: start with what happened after it, such as a scene's. */
  static async start(api: Connection, me: Visiting, request: Omit<LiveSessionRequest, 'transport' | 'resumeToken'>, on: LiveHandlers = {}, lastEventId?: string): Promise<LiveVisit> {
    const v = new LiveVisit(api, me, { ...request, transport: 'websocket' }, on); if (lastEventId !== undefined) v.#last = lastEventId;
    await v.#open(); return v;
  }
  act(action: Record<string, unknown>, idempotencyKey: string = crypto.randomUUID()): Promise<Action> {
    if (this.#over) return Promise.reject(new Error('the live session is over'));
    return new Promise((ok, no) => { const m = { type: 'action', idempotencyKey, action } as const; this.#acts.set(idempotencyKey, { m, ok, no }); this.send(m); });
  }
  /** Sent if there's a connection. Only acts are sent again after a break. */
  send(m: FromVisitor) { if (this.#ws?.readyState === WebSocket.OPEN) this.#ws.send(JSON.stringify(m)); }
  /** Breaks the connection, as a bad network would. */
  cut() { this.#ws?.close(); }
  /** Ends the session. The visit goes on. */
  async end() { await this.api.call({ operation: 'endLiveSession', ...this.me, session: this.session.id }); await this.done; }

  async #open(resumeToken?: string): Promise<void> {
    const t = await this.api.call({ operation: 'createLiveTicket', ...this.me }); if (t.status !== 201) throw new LiveProblem(t.body);
    const { world, visit } = this.me; const r = await this.api.call({ operation: 'createLiveSession', world, visit, credential: t.body.ticket, body: { ...this.request, ...(resumeToken === undefined ? {} : { resumeToken }) } });
    if (r.status !== 201) throw new LiveProblem(r.body);
    const s = r.body as LiveSession; const at = new URL(s.webSocketUrl!);
    // the token goes to the host that made it, and nowhere else
    if (this.api.url && (at.host !== new URL(this.api.url).host || (at.protocol === 'ws:') !== this.api.url.startsWith('http:'))) throw new Error('the world wants the live connection to go to another address');
    this.session = s;
    await new Promise<void>((ok, no) => {
      const ws = new WebSocket(at, 'visit.live.1'); ws.binaryType = 'arraybuffer'; let there = false; const late = setTimeout(() => ws.close(), 10_000);
      ws.onopen = () => ws.send(JSON.stringify({ type: 'connect', connectToken: s.connectToken, ...(this.#last === undefined ? {} : { lastEventId: this.#last }) }));
      ws.onmessage = ({ data }) => {
        if (typeof data !== 'string') { const m = unpack(new Uint8Array(data as ArrayBuffer)); if (m && m.kind !== 'other') this.on.media?.(m); return; }
        const m = JSON.parse(data) as FromWorld;
        if (m.type === 'connected') { there = true; clearTimeout(late); this.#ws = ws; for (const { m } of this.#acts.values()) this.send(m); ok(); }
        this.#hear(m);
      };
      ws.onclose = () => { clearTimeout(late); if (this.#ws === ws) this.#ws = undefined; if (!there) no(new Error("the live connection didn't open")); else if (!this.#over) void this.#again(); };
    });
  }
  #hear(m: FromWorld) {
    switch (m.type) {
      case 'event': this.#last = m.event.id; this.on.event?.(m.event); return;
      case 'action': { const a = this.#acts.get(m.idempotencyKey ?? ''); if (a) { this.#acts.delete(m.idempotencyKey!); a.ok(m.action); } else this.on.message?.(m); return; }
      case 'problem': { const a = this.#acts.get(m.idempotencyKey ?? ''); if (a) { this.#acts.delete(m.idempotencyKey!); a.no(new LiveProblem(m.problem)); } else this.on.message?.(m); return; }
      case 'ended': this.on.message?.(m); this.#stop(m.reason); return;
      default: this.on.message?.(m);
    }
  }
  #stop(why: Ending | 'lost') { if (this.#over) return; this.#over = true; for (const a of this.#acts.values()) a.no(new Error(`the live session is over (${why})`)); this.#acts.clear(); this.#finish(why); }
  async #again() {
    const until = Date.now() + Math.max(5, this.session.limits.resumeSeconds) * 1000; let token: string | undefined = this.session.resumeToken;
    for (let wait = 50; Date.now() < until; wait = Math.min(wait * 2, 4000)) {
      await Bun.sleep(wait); if (this.#over) return;
      const had: LiveSession = this.session;
      try { await this.#open(token); this.on.resumed?.(this.session); return; } catch (e) {
        // the answer to an earlier try may have been lost, and the new token with it. Another session does as well
        if (this.session !== had) token = this.session.resumeToken; else if (e instanceof LiveProblem && e.problem.code === 'unauthorized') token = undefined;
        if (e instanceof LiveProblem && ['visit_ended', 'not_found', 'module_required', 'mind_not_allowed'].includes(e.problem.code)) break;
      }
    }
    this.#stop('lost');
  }
}
