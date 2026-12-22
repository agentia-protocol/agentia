/** The messages, as far as this code needs them. The schemas in spec/schema are what counts. */
export type Words = string | string[];
export type Modules = Record<string, { version: string; required?: boolean; [setting: string]: unknown }>;
export interface World {
  protocol: 'visit/1'; id: string; name: string; description: string; owner: string; open: boolean;
  access: 'anyone' | 'invitation'; idleTimeoutSeconds: number; maxVisitors?: number; maxVisitSeconds?: number;
  modules: Modules; ruleCard: Record<string, unknown>; rules?: string[]; manners?: string[]; tempo?: Record<string, unknown>;
}
export interface VisitRequest {
  owner?: string;
  agent?: { mind?: string; detail?: 'lean' | 'full'; maxCharacters?: number; changesOnly?: boolean };
  character: { name: string; persona?: string; look?: { description?: string; shape?: Words; features?: string[] } };
  modules?: Modules;
}
export interface Visit {
  id: string; worldId: string; status: 'active' | 'ended'; role: 'visitor' | 'audience'; characterName: string; appearance: string;
  modules: Modules; createdAt: string; expiresAt?: string; endedAt?: string; endReason?: string;
}
export interface Hints { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean }
export interface VerbAction { verb: Words; target?: string; arguments?: Record<string, unknown> }
export interface MenuAction { menuId: string; item: number }
export interface MenuItem { number: number; text: string; action?: VerbAction; hints?: Hints; undo?: string; stakes?: string }
export interface Verb { verb: string; description?: string; hints?: Hints }
export interface Being { id: string; name: string; role: 'resident' | 'visitor'; kind?: Words; owner?: string; description?: string; location?: string; activity: string; verbs?: Verb[] }
export interface Thing { id: string; name: string; kind?: Words; description: string; location?: string; verbs?: Verb[] }
export interface Scene {
  lastEventId: string; createdAt: string; summary: string; missed?: string; menu: { id: string; items: MenuItem[]; emptyReason?: string };
  self?: { location?: string; activity?: string; facing?: string; standingActionId?: string }; beings?: Being[]; things?: Thing[]; unchanged?: string[];
}
export interface Action {
  id: string; status: 'pending' | 'running' | 'done' | 'stopped' | 'refused' | 'unknown'; message: string; code?: string;
  remainingAllowance?: number; createdAt: string; completedAt?: string; scene?: Scene;
}
export interface Source { role: 'host' | 'resident' | 'visitor' | 'audience' | 'external'; id?: string; name?: string; owner?: string }
export interface Event {
  id: string; type: string; source: Source; text: string; createdAt: string; relevance?: 'your_turn' | 'you' | 'nearby' | 'background';
  recipientIds?: string[]; inReplyTo?: string; waitSeconds?: number; actionId?: string; actionStatus?: string;
}
export interface Recap { visitId: string; text: string; keepsake?: { name: string; description: string }; createdAt: string }
export interface Problem { type: string; title: string; status: number; code: string; requestId: string; detail?: string; [more: string]: unknown }

/** One call, whichever connection it came by. */
export interface Call {
  operation: string; world?: string; visit?: string; action?: string; credential?: string; idempotencyKey?: string;
  cursor?: string; limit?: number; body?: unknown;
}
export interface Reply {
  status: number; requestId: string; body?: any; location?: string; retryAfterSeconds?: number;
  rate?: { limit: number; remaining: number; resetSeconds: number };
}
