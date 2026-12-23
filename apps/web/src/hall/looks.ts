/** Each wing's own floor, walls and light. */
export interface Feel {
  wall: string;
  low: string;
  ceiling: string;
  floor: [string, string];
  pattern: 'carpet' | 'boards' | 'squares' | 'bare';
  light: string;
  bright: number;
  /** Metres between lamps. */
  lamps: number;
  far: string;
}
const CROSSING: Feel = {
  wall: '#5d7565',
  low: '#33463c',
  ceiling: '#8c9488',
  floor: ['#6f3027', '#7e3b30'],
  pattern: 'carpet',
  light: '#ffe3b8',
  bright: 1,
  lamps: 3.6,
  far: '#18211c',
};
export const FEELS: Record<string, Feel> = {
  'the crossing': CROSSING,
  'a bend in the hall': { ...CROSSING, wall: '#59626e', low: '#343b46', floor: ['#3f4c5e', '#516178'], far: '#171b22' },
  'the new wing': {
    wall: '#c9cfc6',
    low: '#aeb8ae',
    ceiling: '#d5d8d0',
    floor: ['#8d9488', '#9ba297'],
    pattern: 'bare',
    light: '#f3f6ff',
    bright: 1.1,
    lamps: 3.6,
    far: '#7f8984',
  },
  'the waterside wing': {
    wall: '#5b7a80',
    low: '#3b5358',
    ceiling: '#73868a',
    floor: ['#6a5743', '#7c6851'],
    pattern: 'boards',
    light: '#d5ecff',
    bright: 0.95,
    lamps: 3.6,
    far: '#17262a',
  },
  'the tavern wing': {
    wall: '#7b4a34',
    low: '#4a2a1f',
    ceiling: '#54382b',
    floor: ['#5b3b26', '#6d4a31'],
    pattern: 'boards',
    light: '#ffb765',
    bright: 0.85,
    lamps: 3.6,
    far: '#1c0f0a',
  },
  'the reading wing': {
    wall: '#7f7358',
    low: '#4c4130',
    ceiling: '#8e866f',
    floor: ['#23452f', '#2f5a3f'],
    pattern: 'carpet',
    light: '#ffe0a6',
    bright: 0.95,
    lamps: 3.6,
    far: '#191a10',
  },
  'the games wing': {
    wall: '#6c4d74',
    low: '#3f2b47',
    ceiling: '#7d6d82',
    floor: ['#1d1b20', '#d8d3c8'],
    pattern: 'squares',
    light: '#fff0e0',
    bright: 1,
    lamps: 3.6,
    far: '#150f18',
  },
  'the workshop wing': {
    wall: '#8f9498',
    low: '#5f666b',
    ceiling: '#a4a8ab',
    floor: ['#777b7d', '#838789'],
    pattern: 'bare',
    light: '#f2f8ff',
    bright: 1.25,
    lamps: 2.4,
    far: '#2a2f33',
  },
  'the house wing': {
    wall: '#a98f74',
    low: '#7c6450',
    ceiling: '#bcae9a',
    floor: ['#8a6a4c', '#9b7959'],
    pattern: 'boards',
    light: '#ffdcae',
    bright: 1,
    lamps: 3.6,
    far: '#231a12',
  },
  'the long wing': {
    wall: '#676a55',
    low: '#3d4032',
    ceiling: '#7c7e6c',
    floor: ['#2f5a43', '#7a3327'],
    pattern: 'carpet',
    light: '#ffe6b0',
    bright: 0.8,
    lamps: 7.2,
    far: '#10110b',
  },
};
export const feelOf = (where: string): Feel => FEELS[where] ?? CROSSING;
