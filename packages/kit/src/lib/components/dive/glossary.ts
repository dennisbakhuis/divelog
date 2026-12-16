export type GlossaryEntry = {
  id: string;
  term: string;
  short: string;
  long: string;
  aliases?: string[];
};

/** Dive terms the log uses without explaining; `short` is the hover and tap text, `long` the glossary entry. */
export const GLOSSARY: readonly GlossaryEntry[] = [
  {
    id: 'oc',
    term: 'Open circuit',
    short: 'Open circuit (OC): every breath is exhaled into the water',
    long: 'Open circuit (OC) is ordinary scuba: the diver breathes from a tank and every breath leaves as bubbles.',
    aliases: ['OC'],
  },
  {
    id: 'ccr',
    term: 'Rebreather',
    short: 'Closed-circuit rebreather (CCR): recycles the breathing gas',
    long: 'A closed-circuit rebreather (CCR) scrubs the carbon dioxide from the exhaled gas and adds oxygen, so one small tank lasts for hours and makes almost no bubbles.',
    aliases: ['CCR'],
  },
  {
    id: 'sidemount',
    term: 'Sidemount',
    short: 'Sidemount: tanks clipped to the sides of the body',
    long: 'Sidemount means the tanks hang along the diver’s sides instead of on the back, which fits through the low, narrow passages of caves.',
  },
  {
    id: 'dpv',
    term: 'DPV',
    short: 'DPV: diver propulsion vehicle, an underwater scooter',
    long: 'A diver propulsion vehicle (DPV), also called a scooter, pulls the diver through the water so a cave can be explored much further.',
    aliases: ['scooter'],
  },
  {
    id: 'deco',
    term: 'Deco',
    short: 'Deco: decompression, a stop required on the way up',
    long: 'Decompression (deco) is the waiting time on the way up that lets the body release the nitrogen it took up at depth. A dive that needs it is a deco dive; one that does not stays within the no-stop limit.',
    aliases: ['decompression'],
  },
  {
    id: 'ndl',
    term: 'NDL',
    short: 'NDL: no-decompression limit, minutes left before a stop is needed',
    long: 'The no-decompression limit (NDL) is how many more minutes the diver can stay at the current depth and still go straight up.',
  },
  {
    id: 'tts',
    term: 'TTS',
    short: 'TTS: time to surface, including all stops',
    long: 'Time to surface (TTS) is how long the ascent takes at this moment, with every decompression stop included.',
  },
  {
    id: 'gf',
    term: 'GF',
    short: 'GF: gradient factors, how conservative the deco is',
    long: 'Gradient factors (GF low/high) set how much margin the dive computer keeps inside its decompression model. Lower numbers mean longer, safer stops.',
  },
  {
    id: 'stage',
    term: 'Stage',
    short: 'Stage: an extra tank carried in front of the diver',
    long: 'A stage is an extra tank carried alongside the main tanks and used early in a long dive, so the main gas is kept for the way out.',
  },
  {
    id: 'nitrox',
    term: 'Nitrox',
    short: 'Nitrox (EANx): air with extra oxygen, so less nitrogen',
    long: 'Nitrox (EANx) is air with more oxygen than the usual 21 %, for example Nitrox 32. Less nitrogen means longer no-stop times at moderate depth.',
    aliases: ['EANx'],
  },
  {
    id: 'trimix',
    term: 'Trimix',
    short: 'Trimix: oxygen, helium and nitrogen for deep dives',
    long: 'Trimix is a mix of oxygen, helium and nitrogen. Trimix 21/35 is 21 % oxygen and 35 % helium. The helium keeps the diver clear-headed and the gas thin at depth.',
  },
  {
    id: 'halocline',
    term: 'Halocline',
    short: 'Halocline: the blurry layer where fresh water meets salt water',
    long: 'A halocline is the layer where fresh water on top meets salt water below. In the Yucatan cenotes it looks like a shimmering blur and often sits around 10 to 15 m.',
  },
  {
    id: 'thermocline',
    term: 'Thermocline',
    short: 'Thermocline: the layer where the water suddenly gets colder',
    long: 'A thermocline is the depth where the water temperature drops quickly from the warm top layer to the colder water below.',
  },
  {
    id: 'sac',
    term: 'SAC',
    short: 'SAC: surface air consumption, litres of gas per minute',
    long: 'Surface air consumption (SAC) is how much gas a diver breathes per minute, converted to surface pressure so dives at different depths can be compared.',
  },
  {
    id: 'cavern',
    term: 'Cavern',
    short: 'Cavern: the part of a cave still lit by daylight',
    long: 'A cavern is the entrance zone of a cave where daylight still reaches. Beyond it, in the dark, is cave diving proper.',
  },
];

const BY_ID = new Map(GLOSSARY.map((e) => [e.id, e]));

export function glossaryEntry(id: string): GlossaryEntry | null {
  return BY_ID.get(id) ?? null;
}

const MATCHERS: { id: string; re: string }[] = [
  { id: 'ccr', re: 'Rebreather|CCR' },
  { id: 'oc', re: 'Open circuit|OC' },
  { id: 'sidemount', re: 'Sidemount' },
  { id: 'dpv', re: 'DPV|Scooter' },
  { id: 'deco', re: 'Deco(?:mpression)?' },
  { id: 'stage', re: 'Stage' },
  { id: 'nitrox', re: 'Nitrox|EANx' },
  { id: 'trimix', re: 'Trimix' },
  { id: 'halocline', re: 'Halocline' },
  { id: 'thermocline', re: 'Thermocline' },
  { id: 'ndl', re: 'NDL' },
  { id: 'tts', re: 'TTS' },
  { id: 'gf', re: 'GF' },
  { id: 'sac', re: 'SAC' },
];

const JARGON = new RegExp(`\\b(${MATCHERS.map((m) => `(${m.re})`).join('|')})\\b`, 'gi');

export type JargonPart = { text: string; id: string | null };

/** Split `text` into plain runs and the glossary terms found in it (case-insensitive, whole words). */
export function splitJargon(text: string): JargonPart[] {
  const parts: JargonPart[] = [];
  let last = 0;
  for (const match of text.matchAll(JARGON)) {
    const index = match.index ?? 0;
    const group = match.slice(2).findIndex((g) => g !== undefined);
    if (index > last) parts.push({ text: text.slice(last, index), id: null });
    parts.push({ text: match[0], id: MATCHERS[group].id });
    last = index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), id: null });
  return parts;
}
