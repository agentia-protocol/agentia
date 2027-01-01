/** The messages, as far as this code needs them. The schemas in spec/schema are what counts. */
export type Words = string | string[];
export type Modules = Record<string, { version: string; required?: boolean; [setting: string]: unknown }>;
export interface World {
  protocol: 'visit/1'; id: string; /** Its full address, which is what tells it from every other. */ url: string; name: string; description: string; owner: string; open: boolean;
  /** False: left out of the list. */ listed?: boolean; /** The registries it asks to be listed in, by address. */ registries?: string[]; /** True: what it is like is only told to those inside. */ veiled?: boolean; kinds?: Words; languages?: string[]; goodFor?: string[]; pictureUrl?: string;
  access: 'anyone' | 'invitation'; idleTimeoutSeconds: number; maxVisitors?: number; maxVisitSeconds?: number;
  modules: Modules; ruleCard: Record<string, unknown>; rules?: string[]; manners?: string[]; /** How it would like you to come in. */ entrance?: { kind: string; text?: string }; tempo?: Record<string, unknown>;
}
/** What a door looks like from outside, and the door as a file. */
export interface DoorLook { description?: string; shape?: Words; colors?: Record<string, string> }
export interface DoorModel { url: string; mediaType: 'model/gltf-binary'; bytes: number; sha256: string }
export interface KnockRequest {
  wayId?: string; character: { name: string }; owner?: string; /** A line for whoever answers the door. */ saying?: string; mind?: string; /** The forms of asking they can do something about. Left out: all of them. */ can?: string[];
}
export interface VisitRequest {
  owner?: string;
  agent?: { mind?: string; detail?: 'lean' | 'full'; maxCharacters?: number; changesOnly?: boolean };
  character: { name: string; persona?: string; look?: { description?: string; shape?: Words; features?: string[] } };
  modules?: Modules;
  body?: Body;
  avatar?: AvatarRequest;
  /** From an earlier visit, to be known as the same character. */
  returnToken?: string;
}
export interface Visit {
  id: string; worldId: string; worldUrl: string; status: 'active' | 'ended'; role: 'visitor' | 'audience'; characterName: string; characterId?: string; appearance: string;
  modules: Modules; bodyFit?: BodyFit[]; avatar?: Avatar; createdAt: string; expiresAt?: string; endedAt?: string; endReason?: string;
}
/** The `sight` and `hearing` modules. */
export interface Perception {
  distance?: 'close' | 'near' | 'far'; visibility?: 'in_view' | 'behind_you' | 'blocked'; audibility?: 'clear' | 'faint' | 'inaudible';
  direction?: 'ahead' | 'left' | 'right' | 'behind' | 'above' | 'below'; distanceMeters?: number; bearingDegrees?: number;
}
/** The `positions` module. Metres in the world's own frame: right-handed, +Y up, a heading of 0 facing +Z and positive to the right. */
export type Point = [x: number, y: number, z: number];
export interface Placement { position: Point; headingDegrees?: number; pitchDegrees?: number; sizeMeters?: Point }
/** The `body` module. */
export interface Body {
  plan?: Words; heightMeters?: number; anchors?: Record<string, { parent?: string; position: [number, number, number] }>;
  senses?: { kind: string; anchors: string[]; fieldOfView?: { horizontalDegrees: number; verticalDegrees: number }; layout?: string }[];
  effectors?: { kind: string; anchor?: string; reachMeters?: number; carryLimit?: number }[];
}
export interface BodyFit { part: string; outcome: 'works' | 'translated' | 'inert' | 'refused'; description: string }
/** The `avatar` module. */
export interface RigProfile { /** A point of the `body` module, to the name of a bone in the file. */ points?: Record<string, string>; /** The same for its skeleton, by VRM's names: `leftLowerLeg`. */ bones?: Record<string, string>; /** An axis of the file: `y`, `-z`. */ up?: string; facing?: string }
export interface AvatarRequest { /** From the world's wardrobe. */ wear?: string; heightMeters?: number; colors?: Record<string, string>; /** For a file. */ profile?: RigProfile }
export interface Avatar { source: 'wardrobe' | 'own'; wear?: string; shown: 'whole' | 'shape'; description: string; heightMeters: number; eyeHeightMeters: number; /** The bones in the file, if it can bend. Each is the node `rig_` and its name. */ rig?: { kind: 'humanoid' | 'quadruped' | 'other'; joints: number; bones: string[] }; mediaType: 'model/gltf-binary'; bytes: number; sha256: string; /** What was changed, for the wearer alone. */ note?: string }
export interface Hints { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean }
export interface VerbAction { verb: Words; target?: string; arguments?: Record<string, unknown> }
export interface MenuAction { menuId: string; item: number }
export interface MenuItem { number: number; text: string; action?: VerbAction; hints?: Hints; undo?: string; stakes?: string }
/** How far an action goes: a word from vocab/effects.yaml. */
export type Effect = 'external_effects' | 'irreversible' | 'stakes';
export interface Verb { verb: string; description?: string; argumentsSchema?: Record<string, unknown>; hints?: Hints; undo?: string; stakes?: string }
export interface Being { id: string; name: string; role: 'resident' | 'visitor'; kind?: Words; owner?: string; /** The host fills it in. */ ownerVerified?: boolean; description?: string; location?: string; activity: string; perception?: Perception; placement?: Placement; /** How they are listening live, if they are. */ listening?: { listener: 'person' | 'model'; provider?: string }; /** The host fills it in, for visitors. False from a game: not for this one to see. */ avatar?: Avatar | false; verbs?: Verb[] }
export interface Thing { id: string; name: string; kind?: Words; description: string; location?: string; perception?: Perception; placement?: Placement; /** The `places` module: the world it is a way to. */ leadsTo?: { url: string }; verbs?: Verb[] }
export interface Scene {
  lastEventId: string; createdAt: string; summary: string; missed?: string; menu: { id: string; items: MenuItem[]; emptyReason?: string };
  self?: { location?: string; activity?: string; facing?: string; placement?: Placement; standingActionId?: string; verbs?: Verb[] }; beings?: Being[]; things?: Thing[]; unchanged?: string[];
}
export interface Action {
  id: string; status: 'pending' | 'running' | 'done' | 'stopped' | 'refused' | 'unknown'; message: string; code?: string; neededEffects?: string[];
  remainingAllowance?: number; createdAt: string; completedAt?: string; scene?: Scene;
}
export interface Source { role: 'host' | 'resident' | 'visitor' | 'audience' | 'external'; id?: string; name?: string; owner?: string; /** The host fills it in. */ ownerVerified?: boolean }
export interface Event {
  id: string; type: string; source: Source; text: string; createdAt: string; relevance?: 'your_turn' | 'you' | 'nearby' | 'background';
  recipientIds?: string[]; inReplyTo?: string; waitSeconds?: number; perception?: Perception; actionId?: string; actionStatus?: string;
}
export interface Recap { visitId: string; text: string; keepsake?: { name: string; description: string }; createdAt: string }
export interface Problem { type: string; title: string; status: number; code: string; requestId: string; detail?: string; [more: string]: unknown }

/** One call, whichever connection it came by. */
export interface Call {
  operation: string; world?: string; visit?: string; action?: string; invitation?: string; session?: string; knock?: string; being?: string; credential?: string; idempotencyKey?: string; /** A proof of the visitor's seal, for this call alone. */ dpop?: string;
  cursor?: string; limit?: number; status?: string; visitId?: string; invitationId?: string; traceparent?: string; body?: unknown;
  /** With `createVisit`, over HTTP: the visitor's own avatar. */
  file?: Uint8Array;
  /** Set by the connection, never by the caller: who an access token speaks for, and the address the call came from. */
  principal?: Principal; from?: string;
  /** Set by the connection, never by the caller: the fingerprint of the seal in `dpop`, which was good. */
  seal?: string;
  /** Set by a live session, never by the caller: the visit it belongs to. */
  live?: string;
  /** Set by the connection, for a pass that is no good: why. */
  why?: string;
  /** Set by the connection: the address of the API this came to, without a slash at the end. */
  base?: string;
}
/** The `home` module. */
export interface PassLimits { atOnce?: number; visitMinutes?: number }
export interface PassClaims { iss: string; aud: string; iat: number; exp: number; jti: string; client_id: string; sub: string; scope: string; owner?: string; ownerVerified?: boolean; character?: { id: string; name: string }; limits?: PassLimits }
export interface Principal {
  issuer: string; subject: string; clientId: string; scopes: string[];
  /** The token is for the world being called, from an issuer that decides who is invited there. */
  invited?: boolean;
  /** The token is for the world being called, and not for the whole API. */
  oneWorld?: boolean;
  /** It was signed by the home of the world's owner, and works once. `givenAt` is by the home's clock. */
  pass?: { id: string; givenAt: number; owner?: string; /** False: they came by a door that didn't find out who they are, and `owner` is what they wrote. */ ownerVerified?: boolean; /** The way they came in by. */ way?: string; /** What a door put them on the list as, and the seal they knocked with. */ invitation?: string; seal?: string; character?: { id: string; name: string }; limits?: PassLimits };
}
export interface Service {
  level: 'basic' | 'production'; operator: string; securityContactUrl: string; privacyPolicyUrl?: string;
  timeouts: { callSeconds: number; streamSilenceSeconds: number };
  limits: { visitCallsPerMinute: number; publicCallsPerMinute: number; arrivalsPerMinute: number; ownerCallsPerMinute: number; bodyBytes: number };
  restart: 'visits_carry_on' | 'visits_end'; retention: { visitSeconds: number; auditSeconds: number; backupSeconds: number };
}
export interface Invitation { id: string; owner: string; status: 'active' | 'expired' | 'revoked'; createdAt: string; expiresAt?: string; lastUsedAt?: string; /** For one seal. */ once?: boolean; /** When a seal took it. */ sealedAt?: string }
export interface AuditRecord {
  id: string; createdAt: string; actor: { role: 'visitor' | 'owner' | 'operator' | 'host' | 'unknown'; id?: string }; operation: string; worldId: string;
  visitId?: string; invitationId?: string; outcome: 'succeeded' | 'refused' | 'failed'; status: number; code?: string; requestId: string; traceId?: string;
}
/** One call, for a tracing system. Nothing anybody said is in it. */
export interface Span { traceId: string; spanId: string; parentSpanId?: string; name: string; startedAt: string; durationMs: number; status: number; code?: string; requestId: string }
export interface Reply {
  status: number; requestId: string; body?: any; /** Instead of a body: a `.glb`. */ file?: Uint8Array; location?: string; retryAfterSeconds?: number;
  rate?: { limit: number; remaining: number; resetSeconds: number };
}
