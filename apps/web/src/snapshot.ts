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
  software?: { createdAt: number; usedAt?: number };
}
export interface SignIns {
  passkeys: { id: string; createdAt: number; usedAt?: number }[];
  discord?: { name: string };
}
export interface Site {
  /** Whether signing in with Discord is set up. */
  discord: boolean;
  me?: Snapshot & { signIns: SignIns };
}
