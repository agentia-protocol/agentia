/** What the site tells the page about the hall. The rest the page learns as any visitor does. */
import type { Shape } from 'visit-examples/corridor/shape';

export interface Hall {
  wings: { id: string; name: string }[];
  wardrobe: Wardrobe;
}
/** What there is to wear in the hall, and what a file of one's own may be. */
export interface Wardrobe {
  figures: { name: string; description: string; heightMeters: number; parts: { name: string; color: string }[] }[];
  heightMeters: { min: number; max: number };
  maxBytes: number;
}
export interface Look {
  id: string;
  name: string;
  /** Where it really leads. */
  host: string;
  url: string;
  state: 'open' | 'locked' | 'closed' | 'dark';
  /** Words for its shape, the most specific first. */
  shape: string[];
  colors: Record<string, string>;
  description?: string;
  /** Its own, as the server has copied it: corners and triangles, and nothing else. */
  model?: Shape;
}
