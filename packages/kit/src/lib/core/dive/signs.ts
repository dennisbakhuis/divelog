/**
 * The signs of the newer kinds of objects and of the marks of a dive, as paths around (0,0) of
 * about 20 units wide, in the style of the older ones in `MapGlyph.svelte`.
 */
import type { MarkKind } from './marks.js';
import type { ObjectKind } from './objects.js';

/**
 * How a part is drawn: `fill` solid, `ring` an outline over the ground of the map, `line` and
 * `thin` strokes, `cut` and `cutline` the ground showing through a solid part.
 */
export type SignStyle = 'fill' | 'ring' | 'line' | 'thin' | 'cut' | 'cutline';

export type SignPart = readonly [style: SignStyle, d: string, turn?: number];
export type Sign = readonly SignPart[];

/** The colour a sign gets on the map: vehicles, structures, nature, sights or gear. */
export type SignFamily = 'wreck' | 'night' | 'drift' | 'dpv' | 'gear';

const oval = (x: number, y: number, rx: number, ry: number) =>
  `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
const dot = (x: number, y: number, r: number) => oval(x, y, r, r);
const box = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}Z`;

const SCOOTER: Sign = [
  ['fill', 'M-7 -8.5H4Q10 -8 10 -5Q10 -2 4 -1.5H-7Z'],
  ['fill', box(-11, -10, 4, 10)],
];
const TANK: Sign = [
  ['fill', 'M-10 -5Q-10 -8 -7 -8H4Q8 -8 8 -5Q8 -2 4 -2H-7Q-10 -2 -10 -5Z'],
  ['line', 'M8 -5H11M11 -8V-2'],
];
const PUT_DOWN: Sign = [
  ['line', 'M0 1.5V7M-3.5 4.5L0 8L3.5 4.5'],
  ['line', 'M-8 11H8'],
];
const TAKEN_UP: Sign = [
  ['line', 'M0 9V3M-3.5 5.5L0 2L3.5 5.5'],
  ['line', 'M-8 11H-3.5M3.5 11H8'],
];

/** The flag a mark stands on, its tip at (0,0); `k` is map units per pixel. */
export const flagPath = (k = 1) =>
  `M0 0L${-6 * k} ${-7 * k}H${-13 * k}V${-31 * k}H${13 * k}V${-7 * k}H${6 * k}Z`;
/** The middle of the sign on that flag, in pixels. */
export const FLAG_SIGN_Y = -19;
/** The plate with the number of a mark, in pixels: on the corner of the flag, clear of its sign. */
export const flagPlate = (number: number) => ({
  x: 10.5,
  y: -43.5,
  w: 8 + 7 * String(number).length,
  h: 15,
});

export const MARK_SIGNS: Record<MarkKind, Sign> = {
  note: [
    ['fill', 'M-8 -9H8V5H1L-4 10V5H-8Z'],
    ['cutline', 'M-4.5 -4.5H4.5M-4.5 0.5H2'],
  ],
  seen: [
    ['ring', 'M-11 0Q0 -12 11 0Q0 12 -11 0Z'],
    ['fill', dot(0, 0, 3.5)],
  ],
  photo: [
    ['fill', 'M-10 -5H-5L-3 -8.5H3L5 -5H10V7H-10Z'],
    ['cut', dot(0, 1, 4)],
    ['fill', dot(0, 1, 1.8)],
  ],
  stop: [
    ['fill', 'M-4 -10H4L10 -4V4L4 10H-4L-10 4V-4Z'],
    ['cut', box(-4.5, -5, 3, 10)],
    ['cut', box(1.5, -5, 3, 10)],
  ],
  careful: [
    ['fill', 'M0 -10L10.5 8.5H-10.5Z'],
    ['cutline', 'M0 -3.5V2'],
    ['cut', dot(0, 5.5, 1.4)],
  ],
  scooter_left: [...SCOOTER, ...PUT_DOWN],
  scooter_picked_up: [...SCOOTER, ...TAKEN_UP],
  cylinder_left: [...TANK, ...PUT_DOWN],
  cylinder_picked_up: [...TANK, ...TAKEN_UP],
  jump: [
    ['line', 'M-8 -10V10M8 -10V10'],
    ['line', 'M-4 0H3M0.5 -3L3.5 0L0.5 3'],
  ],
  reel: [
    ['ring', dot(-3, 2, 6.5)],
    ['fill', dot(-3, 2, 2)],
    ['line', 'M-3 -4.5H9M9 -10V9'],
    ['fill', dot(9, -4.5, 2.5)],
  ],
  cookie: [
    ['line', 'M-12 0H12'],
    ['cut', box(-7, -3, 14, 6)],
    ['fill', 'M-8 -9L9 0L-8 9L-4 0Z'],
  ],
};

type NewKind = Exclude<
  ObjectKind,
  | 'bus'
  | 'car'
  | 'plane'
  | 'boat'
  | 'wreck'
  | 'platform'
  | 'wipkip'
  | 'statue'
  | 'container'
  | 'pipe'
  | 'tree'
  | 'ladder'
  | 'cage'
  | 'net'
  | 'anchor'
  | 'pinnacle'
  | 'house'
  | 'caravan'
  | 'lighthouse'
  | 'machine'
  | 'ruin'
  | 'gate'
  | 'reel'
  | 'postbox'
  | 'bridge'
  | 'shark'
  | 'hopper'
  | 'truck'
  | 'turtle'
  | 'other'
>;

const BLADE = 'M0 -1C-6.5 -3 -5.5 -10.5 0 -10.5C4 -10.5 4 -4 0 -1Z';

export const OBJECT_SIGNS: Record<NewKind, { family: SignFamily; parts: Sign }> = {
  bicycle: {
    family: 'wreck',
    parts: [
      ['line', dot(-6.5, 3.5, 4.5)],
      ['line', dot(6.5, 3.5, 4.5)],
      ['thin', 'M-6.5 3.5L-3 -4H4L0 3.5H-6.5M0 3.5L-3.5 -6M6.5 3.5L3.5 -7'],
      ['line', 'M-6 -6.5H-1.5M3.5 -7.5H7'],
    ],
  },
  motorbike: {
    family: 'wreck',
    parts: [
      ['line', dot(-7, 4.5, 3.8)],
      ['line', dot(7, 4.5, 3.8)],
      ['fill', 'M-11 -4H-3L-1 -1.5L4 -5L6 -2L2.5 4.5H-4.5L-6 -1H-11Z'],
      ['line', 'M7 4.5L3.5 -8H0.5'],
    ],
  },
  tractor: {
    family: 'wreck',
    parts: [
      ['fill', 'M-9 -10H1V-3H10V4H-9Z'],
      ['cut', box(-6, -7.5, 4.5, 4)],
      ['line', 'M7 -3V-8'],
      ['ring', dot(-5, 4, 5)],
      ['fill', dot(-5, 4, 1.6)],
      ['fill', dot(7.5, 6.5, 2.8)],
    ],
  },
  mobility: {
    family: 'wreck',
    parts: [
      ['line', 'M-9 -9L-7 -1H0M-4 -1V4'],
      ['fill', 'M-10 3.5H8L9.5 6.5H-10Z'],
      ['line', 'M8 4L4.5 -7H1'],
      ['fill', dot(-6.5, 8, 2.5)],
      ['fill', dot(7, 8, 2.5)],
    ],
  },
  train: {
    family: 'wreck',
    parts: [
      ['fill', 'M-10 -9H-2V-4H9V4H-10Z'],
      ['fill', 'M4 -9H8.5L7.5 -4H5Z'],
      ['cut', box(-7.5, -6.5, 3.5, 4)],
      ['fill', dot(-6.5, 6.5, 2.8)],
      ['fill', dot(0, 6.5, 2.8)],
      ['fill', dot(6.5, 6.5, 2.8)],
    ],
  },
  tank: {
    family: 'wreck',
    parts: [
      ['fill', 'M-7 1H7Q11 1 11 4.5Q11 8 7 8H-7Q-11 8 -11 4.5Q-11 1 -7 1Z'],
      ['cut', dot(-6, 4.5, 1.5)],
      ['cut', dot(0, 4.5, 1.5)],
      ['cut', dot(6, 4.5, 1.5)],
      ['fill', 'M-6 -6H3L5 -0.5H-8Z'],
      ['line', 'M3 -4L12 -6'],
    ],
  },
  icecream: {
    family: 'wreck',
    parts: [
      ['fill', 'M-5.5 -1.5H5.5L0 11Z'],
      ['fill', 'M-6.5 -3Q-6.5 -10.5 0 -10.5Q6.5 -10.5 6.5 -3Z'],
      ['cutline', 'M-6 -2.2H6'],
    ],
  },
  sailboat: {
    family: 'wreck',
    parts: [
      ['fill', 'M-0.5 -11V3H-9.5Z'],
      ['fill', 'M2 -8V3H8Z'],
      ['fill', 'M-10 5H10L6.5 9.5H-7Z'],
    ],
  },
  rowboat: {
    family: 'wreck',
    parts: [
      ['fill', 'M-12 -2Q0 4 12 -2Q8 7 0 7Q-8 7 -12 -2Z'],
      ['line', 'M-6 -10L3.5 7'],
      ['fill', oval(0, 9, 2.2, 3.5), -28],
    ],
  },
  speedboat: {
    family: 'wreck',
    parts: [
      ['fill', 'M-10 -1L11 -4Q8 4 2 5H-9Z'],
      ['line', 'M2 -3L-1.5 -8H-4'],
      ['thin', 'M-12 9q3 -3 6 0t6 0t6 0t6 0'],
    ],
  },
  submarine: {
    family: 'wreck',
    parts: [
      ['fill', oval(0.5, 3, 10, 4.5)],
      ['fill', 'M-3 0V-5H3.5V0Z'],
      ['line', 'M1 -5V-10H4.5'],
      ['line', 'M-11 -0.5V6.5'],
      ['cut', dot(-3.5, 3, 1.3)],
      ['cut', dot(1, 3, 1.3)],
      ['cut', dot(5.5, 3, 1.3)],
    ],
  },
  helicopter: {
    family: 'wreck',
    parts: [
      ['line', 'M-6 -8.5H11M2.5 -8.5V-4'],
      ['fill', oval(2.5, 0.5, 6.5, 4.8)],
      ['fill', 'M-2 -2L-11 -2.5V0L-2 3Z'],
      ['line', 'M-11 -6V2.5'],
      ['cut', 'M4 -2.2Q7 -2 7.3 1H4Z'],
      ['line', 'M-3 8.5H8.5'],
      ['thin', 'M0 5V8M5 5V8'],
    ],
  },
  raft: {
    family: 'wreck',
    parts: [
      ['fill', box(-11, -3.5, 22, 3)],
      ['fill', `${box(-9.5, 1, 7, 4.5)}${box(2.5, 1, 7, 4.5)}`],
      ['line', 'M0 -4V-11'],
      ['fill', 'M0 -11L6 -8.7L0 -6.4Z'],
      ['thin', 'M-12 9q3 -3 6 0t6 0t6 0t6 0'],
    ],
  },
  propeller: {
    family: 'gear',
    parts: [
      ['fill', BLADE],
      ['fill', BLADE, 120],
      ['fill', BLADE, 240],
      ['fill', dot(0, 0, 3)],
      ['cut', dot(0, 0, 1.2)],
    ],
  },
  mast: {
    family: 'gear',
    parts: [
      ['line', 'M0 -11V9M-6 -6H6'],
      ['thin', 'M0 -10L-9 9M0 -10L9 9'],
      ['line', 'M-10 9H10'],
    ],
  },
  funnel: {
    family: 'gear',
    parts: [
      ['fill', 'M-7 10L-4.5 -4H5L7 10Z'],
      ['cut', 'M-5.6 1L-5.1 -1.6H5.4L5.8 1Z'],
      ['line', 'M0 -7Q-1 -10 3 -9.5Q7 -9 9 -11'],
    ],
  },
  engine: {
    family: 'gear',
    parts: [
      ['fill', 'M-7 -5H7Q11 -5 11 1Q11 7 7 7H-7Q-11 7 -11 1Q-11 -5 -7 -5Z'],
      ['cutline', 'M-5 -5V7M5 -5V7'],
      ['fill', box(-2, -10, 4, 5)],
      ['line', 'M-7 10H7'],
    ],
  },
  gun: {
    family: 'gear',
    parts: [
      ['fill', 'M-10 -1.5L9 -9L11 -4.5L-8 4Z'],
      ['ring', dot(-1, 4.5, 4.5)],
      ['fill', dot(-1, 4.5, 1.5)],
      ['line', 'M-4 5L-11 9'],
    ],
  },
  hatch: {
    family: 'gear',
    parts: [
      ['ring', 'M-8 -10H8L10.5 0H-10.5Z'],
      ['fill', 'M-10.5 2H10.5V9H-10.5Z'],
      ['cut', 'M-7 4H7V6.8H-7Z'],
    ],
  },
  buoy: {
    family: 'gear',
    parts: [
      ['fill', dot(0, -5, 6)],
      ['cut', box(-7, -6.4, 14, 2.8)],
      ['line', 'M-12 -1H-7.5M7.5 -1H12M0 1V7'],
      ['fill', 'M-3 6H3L5 10.5H-5Z'],
    ],
  },
  rack: {
    family: 'gear',
    parts: [
      ['line', 'M-9 9V-3H5V9M-9 -3L-4 -8H10L5 -3M10 -8V4'],
      ['line', 'M-9 3H5'],
    ],
  },
  ring: {
    family: 'gear',
    parts: [
      ['line', dot(0, -3.5, 6.8)],
      ['line', 'M0 3.5V9.5M-5 9.5H5'],
    ],
  },
  bell: {
    family: 'gear',
    parts: [
      [
        'fill',
        'M0 -10Q1.8 -10 1.8 -8Q6 -7 6 -1Q6 3 9 6H-9Q-6 3 -6 -1Q-6 -7 -1.8 -8Q-1.8 -10 0 -10Z',
      ],
      ['fill', dot(0, 8.3, 2.2)],
    ],
  },
  helmet: {
    family: 'gear',
    parts: [
      ['fill', dot(0, -2.5, 7.8)],
      ['fill', 'M-10 9Q-9 3 -5 3H5Q9 3 10 9Z'],
      ['cut', dot(0, -2.5, 4)],
      ['thin', 'M0 -6.5V1.5M-4 -2.5H4'],
      ['fill', dot(-8.5, -2.5, 1.8)],
      ['fill', dot(8.5, -2.5, 1.8)],
    ],
  },
  cylinder: {
    family: 'gear',
    parts: [
      ['fill', 'M-4.5 10V-1Q-4.5 -5 0 -5Q4.5 -5 4.5 -1V10Z'],
      ['line', 'M0 -5V-9M-4 -9H4'],
      ['cutline', 'M-4.5 2H4.5'],
    ],
  },
  scooter: {
    family: 'gear',
    parts: [
      ['fill', 'M-7 -2.5H4Q11 -2 11 2Q11 6 4 6.5H-7Z'],
      ['fill', box(-11, -4.5, 4, 13)],
      ['line', 'M-3 -2.5V-7.5H4'],
    ],
  },
  bathtub: {
    family: 'night',
    parts: [
      ['fill', 'M-9 1H9Q9 7 5 7H-5Q-9 7 -9 1Z'],
      ['line', 'M-11 0H11M-5.5 7L-7 10M5.5 7L7 10M7.5 0V-8H3V-6'],
    ],
  },
  toilet: {
    family: 'night',
    parts: [
      ['fill', box(3.5, -10, 6, 9)],
      ['fill', 'M-9 0H9.5V3.5Q5 4 5.5 10H-3V5.5Q-8.5 5 -9 0Z'],
    ],
  },
  chair: {
    family: 'night',
    parts: [['line', 'M-5 -10V10M-5 1H6V10M-5 5.5H6']],
  },
  table: {
    family: 'night',
    parts: [
      ['fill', box(-11, -5, 22, 3.8)],
      ['line', 'M-7.5 -2V8M7.5 -2V8'],
    ],
  },
  phonebox: {
    family: 'night',
    parts: [
      ['fill', 'M-6.5 -8.5Q0 -13 6.5 -8.5V10H-6.5Z'],
      ['cut', box(-4, -5.5, 3.2, 3.6)],
      ['cut', box(0.8, -5.5, 3.2, 3.6)],
      ['cut', box(-4, -0.4, 3.2, 3.6)],
      ['cut', box(0.8, -0.4, 3.2, 3.6)],
      ['cut', box(-4, 4.7, 3.2, 3.2)],
      ['cut', box(0.8, 4.7, 3.2, 3.2)],
    ],
  },
  piano: {
    family: 'night',
    parts: [
      ['fill', box(-10, -9, 20, 8)],
      ['ring', box(-10, 0.5, 20, 4.5)],
      ['thin', 'M-5 0.5V5M0 0.5V5M5 0.5V5'],
      ['line', 'M-8.5 5V10M8.5 5V10'],
    ],
  },
  computer: {
    family: 'night',
    parts: [
      ['fill', box(-10, -9, 20, 14)],
      ['cut', box(-7.3, -6.3, 14.6, 8.6)],
      ['line', 'M0 5V9M-6 9H6'],
    ],
  },
  tent: {
    family: 'night',
    parts: [
      ['fill', 'M-5 -7H5L11 7H1Z'],
      ['line', 'M-5 -7L-11 7H11M-5 -7L1 7'],
    ],
  },
  barbecue: {
    family: 'night',
    parts: [
      ['fill', 'M-8.5 -2H8.5Q8.5 5 0 5Q-8.5 5 -8.5 -2Z'],
      ['line', 'M-3.5 4L-6.5 10.5M3.5 4L6.5 10.5'],
      ['thin', 'M-4 -5q-2 -2.5 0 -5M0.5 -5q-2 -2.5 0 -5M5 -5q-2 -2.5 0 -5'],
    ],
  },
  barrel: {
    family: 'night',
    parts: [
      ['fill', 'M-5.5 -9.5H5.5Q9 0 5.5 9.5H-5.5Q-9 0 -5.5 -9.5Z'],
      ['cutline', 'M-8 -4H8M-8 4H8'],
    ],
  },
  tyres: {
    family: 'night',
    parts: [
      ['fill', dot(4.5, -4, 6.3)],
      ['cut', dot(4.5, -4, 2.4)],
      ['cut', dot(-3.5, 3, 8)],
      ['fill', dot(-3.5, 3, 6.6)],
      ['cut', dot(-3.5, 3, 2.7)],
    ],
  },
  reefball: {
    family: 'drift',
    parts: [
      ['fill', 'M-10 8Q-10 -9 0 -9Q10 -9 10 8Z'],
      ['cut', dot(-4.2, -0.5, 2.1)],
      ['cut', dot(3.5, -2.5, 2.4)],
      ['cut', dot(-0.5, 5, 2.1)],
      ['cut', dot(6, 4.5, 1.6)],
    ],
  },
  block: {
    family: 'night',
    parts: [
      ['fill', 'M0 -10L9 -5V5L0 10L-9 5V-5Z'],
      ['cutline', 'M0 0V10M0 0L-9 -5M0 0L9 -5'],
    ],
  },
  bricks: {
    family: 'night',
    parts: [
      ['fill', `${box(-10, 4, 9, 4.6)}${box(1, 4, 9, 4.6)}`],
      ['fill', `${box(-5, -2.3, 9.8, 4.6)}${box(-10, -2.3, 3.4, 4.6)}${box(6.4, -2.3, 3.6, 4.6)}`],
      ['fill', `${box(-10, -8.6, 9, 4.6)}${box(1, -8.6, 9, 4.6)}`],
    ],
  },
  beams: {
    family: 'night',
    parts: [['fill', 'M-9 -9H9V-4.5H2.2V4.5H9V9H-9V4.5H-2.2V-4.5H-9Z']],
  },
  poles: {
    family: 'night',
    parts: [
      ['line', 'M-8 9V-5M-3 9V-10M2.5 9L4 -7M8 9V-3'],
      ['thin', 'M-12 9q3 -3 6 0t6 0t6 0t6 0'],
    ],
  },
  amphora: {
    family: 'dpv',
    parts: [
      ['fill', 'M-3 -10H3V-6Q7 -3 6 1.5Q5 6 1.5 10H-1.5Q-5 6 -6 1.5Q-7 -3 -3 -6Z'],
      ['line', 'M-3 -9H-7.5V-3M3 -9H7.5V-3'],
    ],
  },
  sticks: {
    family: 'drift',
    parts: [
      ['line', 'M-1 9L-9 -7M-0.5 9L-3.5 -10M0.5 9L3.5 -10M1 9L9 -7'],
      ['fill', box(-5, 2, 10, 3)],
    ],
  },
  rocket: {
    family: 'dpv',
    parts: [
      ['fill', 'M0 -11Q5 -6 5 0V6H-5V0Q-5 -6 0 -11Z'],
      ['fill', 'M-5 0L-9.5 8H-5ZM5 0L9.5 8H5Z'],
      ['cut', dot(0, -3, 2)],
      ['line', 'M0 7V10.5'],
    ],
  },
  pyramid: {
    family: 'dpv',
    parts: [
      ['fill', 'M0 -8L12 8H-12Z'],
      ['cutline', 'M0 -8L4 8'],
    ],
  },
  pillar: {
    family: 'dpv',
    parts: [
      ['fill', box(-8, -10, 16, 3.6)],
      ['fill', box(-5.5, -6.4, 11, 13)],
      ['fill', box(-8, 6.4, 16, 3.6)],
      ['cutline', 'M-1.9 -4.5V4.5M1.9 -4.5V4.5'],
    ],
  },
  roadsign: {
    family: 'night',
    parts: [
      ['line', 'M0 3V10.5'],
      ['fill', dot(0, -3.5, 7.2)],
      ['cut', box(-4.5, -5, 9, 3)],
    ],
  },
  sign: {
    family: 'night',
    parts: [
      ['line', 'M-6 2V10M6 2V10'],
      ['fill', box(-11, -8, 22, 11)],
      ['cutline', 'M-7 -4.5H7M-7 -0.5H3'],
    ],
  },
  chest: {
    family: 'dpv',
    parts: [
      ['fill', 'M-10 -1Q-10 -8 -5 -8H5Q10 -8 10 -1Z'],
      ['fill', box(-10, 0.8, 20, 7.7)],
      ['cut', box(-2.6, -2.2, 5.2, 6)],
      ['fill', box(-1.2, -0.8, 2.4, 3.2)],
    ],
  },
  skeleton: {
    family: 'dpv',
    parts: [
      ['fill', 'M0 -10Q9 -10 9 -2Q9 3 5 4.5V9.5H-5V4.5Q-9 3 -9 -2Q-9 -10 0 -10Z'],
      ['cut', dot(-3.7, -2, 2.4)],
      ['cut', dot(3.7, -2, 2.4)],
      ['cut', 'M0 1.2L1.4 3.8H-1.4Z'],
      ['cutline', 'M-1.7 7.5V10M1.7 7.5V10'],
    ],
  },
  gnome: {
    family: 'dpv',
    parts: [
      ['fill', 'M1 -12L6 -2.5H-6Z'],
      ['ring', 'M-4 -1.5H4V1Q4 3 0 3Q-4 3 -4 1Z'],
      ['fill', 'M-5.5 2Q0 6 5.5 2Q8 6 7 10.5H-7Q-8 6 -5.5 2Z'],
    ],
  },
  boulder: {
    family: 'drift',
    parts: [
      ['fill', 'M-11 7L-9 -1L-4 -6L3 -7L9 -2L11 7Z'],
      ['cutline', 'M-4 -2.5L0 0L-1.5 3.5'],
    ],
  },
  coral: {
    family: 'drift',
    parts: [
      ['line', 'M0 10V-8M0 5Q-7 4 -7 -5M0 1Q6.5 0 6.5 -7M-7 0L-10.5 -2M6.5 -2L10 -3.5'],
      ['fill', `${dot(0, -8.5, 2.4)}${dot(-7, -5.5, 2.4)}${dot(6.5, -7.5, 2.4)}`],
      ['fill', `${dot(-10.7, -2, 2)}${dot(10.5, -3.5, 2)}`],
    ],
  },
  trunk: {
    family: 'drift',
    parts: [
      ['fill', 'M-11 -2H7V7H-11L-8.5 4.5L-11 2.5Z'],
      ['line', 'M-2 -2L-5.5 -8.5M-4 -5.5L-9 -7'],
      ['ring', oval(7, 2.5, 3.2, 4.5)],
      ['fill', oval(7, 2.5, 0.9, 1.4)],
    ],
  },
  reeds: {
    family: 'drift',
    parts: [
      ['line', 'M-6 10V-2M0.5 10V-4M7 10V0'],
      ['fill', oval(-6, -4.5, 2.2, 4)],
      ['fill', oval(0.5, -7, 2.2, 4)],
      ['fill', oval(7, -2.5, 2.2, 4)],
    ],
  },
  spring: {
    family: 'drift',
    parts: [
      ['line', 'M0 5V-6M0 -3Q-1 -9 -7 -8Q-9.5 -7 -9.5 -3M0 -3Q1 -9 7 -8Q9.5 -7 9.5 -3'],
      ['line', 'M-10 8q2.5 -3 5 0t5 0t5 0t5 0'],
    ],
  },
  shells: {
    family: 'drift',
    parts: [
      ['fill', 'M-3.5 9L-2.5 6Q-11 1 -10 -4Q-6 -10 0 -10Q6 -10 10 -4Q11 1 2.5 6L3.5 9Z'],
      ['cutline', 'M0 4V-6M-2 3.5L-5.5 -4M2 3.5L5.5 -4'],
    ],
  },
  fish: {
    family: 'drift',
    parts: [
      ['fill', 'M-11 0Q-4 -8 4 -2.5L10.5 -7V7L4 2.5Q-4 8 -11 0Z'],
      ['cut', dot(-6, -1, 1.2)],
    ],
  },
  pike: {
    family: 'drift',
    parts: [
      ['fill', 'M-13 1L-7 -1.5Q0 -3.5 7 -1.5L12 -5V5L7 1.8Q0 4 -7 2.8L-13 2Z'],
      ['fill', 'M2 -2L5 -6.5L7.5 -1.5ZM2.5 2.5L5 6.5L7 1.5Z'],
      ['cut', dot(-7, 0.3, 0.9)],
    ],
  },
  eel: {
    family: 'drift',
    parts: [
      ['line', 'M-8 -5Q-2 -10 0 -3T5 5Q9 8 11 1'],
      ['line', 'M-8 -4Q-2 -8 -0.5 -2T4.5 5'],
      ['fill', oval(-8.5, -4, 3.2, 2.4)],
    ],
  },
  crab: {
    family: 'drift',
    parts: [
      ['fill', oval(0, 2, 7, 4.6)],
      ['line', 'M-5 -1L-9 -5M5 -1L9 -5M-6 4L-11 5M6 4L11 5M-5 6L-8 9.5M5 6L8 9.5'],
      ['fill', 'M-9 -4Q-12.5 -7 -9 -11L-8 -7.5L-5 -9Q-5 -5 -9 -4Z'],
      ['fill', 'M9 -4Q12.5 -7 9 -11L8 -7.5L5 -9Q5 -5 9 -4Z'],
    ],
  },
  seal: {
    family: 'drift',
    parts: [
      ['fill', 'M-10 -7Q-6 -11 -3 -7Q-1 -1 5 2L11 0L9.5 4L11 8L3 7H-6Q-8 2 -6.5 -3L-10 -4.5Z'],
      ['fill', 'M-6 5L-10.5 9H-4Z'],
      ['cut', dot(-6, -6.2, 1)],
    ],
  },
  ray: {
    family: 'drift',
    parts: [
      ['fill', 'M0 -9Q3 -5 11 -1Q5 1 0 6Q-5 1 -11 -1Q-3 -5 0 -9Z'],
      ['line', 'M0 5Q0 9 3.5 11'],
      ['cut', dot(-2, -4, 0.9)],
      ['cut', dot(2, -4, 0.9)],
    ],
  },
  text: {
    family: 'gear',
    parts: [['line', 'M-10 6L-5 -7L0 6M-8 1.5H-2M3 0Q9 -3 9 1.5V6M9 2Q3 1.5 3 4.5Q4 7.5 9 4.5']],
  },
};

/** The sign of a kind drawn from this list; null for the older ones, drawn in `MapGlyph`. */
export function objectSign(kind: ObjectKind): { family: SignFamily; parts: Sign } | null {
  return kind in OBJECT_SIGNS ? OBJECT_SIGNS[kind as NewKind] : null;
}

/** An arrow on a route, pointing right, for `k` map units in a pixel. */
export const arrowPath = (k: number): string =>
  `M${-5 * k} ${-4.5 * k}L${5 * k} 0L${-5 * k} ${4.5 * k}Z`;

/** The pixels between two arrows on a drawn route. */
const ARROW_EVERY = 90;

/**
 * Where the arrows on a drawn route stand, for `k` map units in a pixel: evenly spread, however
 * many points bend it, and clear of the arrow at its end. A route too short for that has none.
 */
export function arrowsAlong(
  points: { x: number; y: number }[],
  k: number,
): { x: number; y: number; angle: number }[] {
  const legs = points.slice(1).map((b, i) => {
    const a = points[i];
    return { a, dx: b.x - a.x, dy: b.y - a.y, length: Math.hypot(b.x - a.x, b.y - a.y) };
  });
  const whole = legs.reduce((sum, leg) => sum + leg.length, 0);
  const count = Math.min(200, Math.floor(whole / (ARROW_EVERY * k)));
  const step = whole / (count + 1);
  let [leg, before] = [0, 0];
  return Array.from({ length: count }, (_, i) => {
    const at = step * (i + 1);
    while (leg < legs.length - 1 && before + legs[leg].length < at) before += legs[leg++].length;
    const { a, dx, dy, length } = legs[leg];
    const part = length ? (at - before) / length : 0;
    return {
      x: a.x + dx * part,
      y: a.y + dy * part,
      angle: (Math.atan2(dy, dx) * 180) / Math.PI,
    };
  });
}

/** How far before the middle of a leg its arrow stands when a length is written there, in pixels. */
export const arrowShift = (leg: number): number => Math.max(0, Math.min(32, leg / 2 - 12));

/** The pixels a leg needs to carry its arrows and its length. */
export const LEG_WITH_LENGTH = 88;
