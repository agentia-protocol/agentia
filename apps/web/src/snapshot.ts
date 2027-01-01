/** What the server says and the page shows. */
export interface Limits {
  atOnce: number;
  visitMinutes: number;
  /** `null`: as many as they like. */
  visitsPerDay: number | null;
}
export interface Share {
  friend: string;
  /** `stopping`: no more passes, and the world hasn't confirmed that they are out. */
  state: 'sharing' | 'stopping' | 'stopped';
  limits: Limits;
  lastPassAt?: number;
}
/** One thing to get past. What is secret and somebody else's is left out: sent without it, it stays as it was. */
export type LockShown =
  | { kind: 'code'; code: string }
  | { kind: 'password'; accounts: { name: string; password?: string }[] }
  | { kind: 'question'; question: string; answers: string[] }
  | { kind: 'discord'; server: string; serverName: string; roles: string[] }
  | {
      kind: 'sign_in';
      issuer: string;
      name: string;
      clientId: string;
      clientSecret?: string;
      emails: string[];
      domains: string[];
    }
  | { kind: 'approval' }
  | { kind: 'elsewhere'; url: string; text: string; learns: string[]; secret?: string };
/** One way in. Every lock on it has to open. With none, anybody may come. */
export interface WayShown {
  id?: string;
  locks: LockShown[];
  atOnce: number;
  visitMinutes: number;
}
export interface Guest {
  id: string;
  character: string;
  name?: string;
  /** A lock found out that it is them. */
  verified?: boolean;
  way: string;
  at: number;
  blocked: boolean;
}
export interface DoorShown {
  /** The world passes knocks on to its home. */
  has: boolean;
  /** Friends see it on their page, before it is open to them. */
  shown: boolean;
  ways: WayShown[];
  asking: { id: string; character: string; owner?: string; saying?: string; name?: string; at: number }[];
  guests: Guest[];
}
interface Finding {
  rule: string;
  text: string;
  note: string;
}
export interface Exam {
  running: boolean;
  at?: number;
  found?:
    | { problem: string }
    | {
        /** How far it got. One from before it said so has none. */
        reach?: 'outside' | 'visited' | 'whole';
        passed: number;
        failed: Finding[];
        /** Those that leave something unknown. */
        notChecked: Finding[];
        /** How many are about something that the world doesn't have. */
        notThere?: number;
        forAPerson: number;
      };
}
/** A world's door in the Corridor, for its owner. `away`: it doesn't answer, or says it isn't to be listed now. `down`: somebody took it down. */
export interface Hung {
  state: 'checking' | 'up' | 'no' | 'away' | 'down';
  why?: string;
  /** It was reported, so it is a plain door. */
  plain?: boolean;
}
export interface Reported {
  /** A world's address, a visit, or a place in the registry. */
  about: string;
  kind: 'door' | 'visitor' | 'listing';
  name: string;
  times: number;
  at: number;
  /** `words`: from whoever reported it. `lines`: the last things a visitor said. `look`: what it says of itself. `url`: of a world in the registry. */
  kept: { words: string[]; lines?: string[]; look?: string; url?: string };
  /** A visitor who is still in the hall. */
  here?: boolean;
}
/** For whoever looks after the Corridor and the registry. */
export interface Keeping {
  reports: Reported[];
  waiting: number;
  /** Doors that are plain or down because of a report. */
  set: { url: string; name: string; how: 'plain' | 'down' }[];
  /** Worlds that were taken out of the registry, by address. */
  unlisted: string[];
}
/** A friend's world that they can see, with a door. */
export interface Opening {
  id: string;
  url: string;
  world: string;
  owner: string;
  locked: boolean;
  /** What each way in takes. */
  takes: string[];
  limits?: Omit<Limits, 'visitsPerDay'>;
}
export interface MyWorld {
  id: string;
  url: string;
  name: string;
  about: string;
  /** Why it can't be shared yet. */
  problem?: string;
  /** It has to be given this owner's home. */
  needsHome?: boolean;
  checkedAt: number;
  shares: Share[];
  door: DoorShown;
  exam?: Exam;
  hung?: Hung;
}
export interface Person {
  id: string;
  name: string;
}
export interface Snapshot extends Person {
  /** The address to give a world, and one's own software. */
  home: string;
  links: number;
  waiting: Person[];
  friends: (Person & { nowCalled?: string })[];
  blocked: Person[];
  worlds: MyWorld[];
  sharedWithYou: { url: string; world: string; owner: string; limits: Omit<Limits, 'visitsPerDay'> }[];
  openings: Opening[];
  software?: { createdAt: number; usedAt?: number };
}
export interface SignIns {
  passkeys: { id: string; createdAt: number; usedAt?: number }[];
  discord?: { name: string };
}
export interface Site {
  /** Whether signing in with Discord is set up. */
  discord: boolean;
  me?: Snapshot & {
    signIns: SignIns;
    /** Whether people can put up a door in the Corridor themselves. */
    canHang: boolean;
    keeping?: Keeping;
  };
}
