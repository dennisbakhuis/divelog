/**
 * The kinds of objects a map can hold: their names, the groups they are chosen from and the
 * words they are found by. The signs are in `signs.ts`; the marks of a dive in `marks.ts`.
 */

export const OBJECT_GROUPS = [
  'On wheels',
  'Boats and craft',
  'Parts of a wreck',
  'For divers',
  'Around the house',
  'Reef and material',
  'To look at',
  'Nature',
  'Animals',
  'Only a name',
  'Other',
] as const;

export type ObjectGroup = (typeof OBJECT_GROUPS)[number];

/** The kind without a sign: only a name on the map. */
export const TEXT_KIND = 'text';

/** The group of `TEXT_KIND`: pickers leave it out of their groups; editors offer it apart. */
export const TEXT_GROUP = 'Only a name' satisfies ObjectGroup;

/** Something a sign can be chosen for: an object of a map, or a mark of a dive. */
export type SignChoice<Kind extends string = string> = {
  kind: Kind;
  label: string;
  group: string;
  /** Other names, in English and Dutch and a few in German and French. */
  terms: readonly string[];
};

// The order is the one of the legend under a map: a new kind goes before "Other object".
const KINDS = [
  {
    kind: 'bus',
    label: 'Bus',
    group: 'On wheels',
    terms: ['autobus', 'touringcar', 'stadsbus', 'dubbeldekker', 'coach'],
  },
  {
    kind: 'car',
    label: 'Car',
    group: 'On wheels',
    terms: ['auto', 'personenauto', 'jeep', 'taxi', 'voiture', 'wagen', 'autowrak'],
  },
  {
    kind: 'plane',
    label: 'Aeroplane',
    group: 'Boats and craft',
    terms: ['plane', 'airplane', 'vliegtuig', 'flugzeug', 'avion', 'cessna', 'jet'],
  },
  {
    kind: 'boat',
    label: 'Boat',
    group: 'Boats and craft',
    terms: ['boot', 'schip', 'bootje', 'sloep', 'ship', 'bateau', 'vessel'],
  },
  {
    kind: 'wreck',
    label: 'Wreck',
    group: 'Boats and craft',
    terms: ['wrak', 'scheepswrak', 'shipwreck', 'wrack', 'épave'],
  },
  {
    kind: 'platform',
    label: 'Platform',
    group: 'For divers',
    terms: ['plateau', 'oefenplatform', 'training platform', 'ponton', 'plattform'],
  },
  { kind: 'wipkip', label: 'Wipkip', group: 'To look at', terms: ['spring rider', 'kip'] },
  {
    kind: 'statue',
    label: 'Statue',
    group: 'To look at',
    terms: ['beeld', 'standbeeld', 'buste', 'buddha', 'boeddha', 'sculpture', 'statuette', 'pop'],
  },
  {
    kind: 'container',
    label: 'Container',
    group: 'Reef and material',
    terms: ['zeecontainer', 'conteneur'],
  },
  {
    kind: 'pipe',
    label: 'Pipe / tube',
    group: 'Reef and material',
    terms: ['pipe', 'tube', 'buis', 'pijp', 'rioolbuis', 'tunnelbuis', 'rohr', 'leiding'],
  },
  { kind: 'tree', label: 'Tree', group: 'Nature', terms: ['boom', 'bomen', 'baum', 'arbre'] },
  {
    kind: 'ladder',
    label: 'Ladder / stairs',
    group: 'For divers',
    terms: ['stairs', 'steps', 'trap', 'leiter', 'treppe', 'escalier'],
  },
  { kind: 'cage', label: 'Cage', group: 'For divers', terms: ['kooi', 'haaienkooi', 'käfig'] },
  { kind: 'net', label: 'Net', group: 'Reef and material', terms: ['visnet', 'fishing net'] },
  {
    kind: 'anchor',
    label: 'Anchor',
    group: 'Parts of a wreck',
    terms: ['anker', 'ancre'],
  },
  {
    kind: 'pinnacle',
    label: 'Pinnacle / rock',
    group: 'Nature',
    terms: ['pinnacle', 'rock', 'rots', 'spire', 'seamount', 'felsen'],
  },
  {
    kind: 'house',
    label: 'House / hut',
    group: 'Around the house',
    terms: ['huis', 'huisje', 'hut', 'shed', 'schuur', 'haus', 'maison', 'cabin'],
  },
  {
    kind: 'caravan',
    label: 'Caravan',
    group: 'On wheels',
    terms: ['camper', 'sleurhut', 'wohnwagen', 'trailer'],
  },
  {
    kind: 'lighthouse',
    label: 'Lighthouse / tower',
    group: 'To look at',
    terms: ['tower', 'vuurtoren', 'toren', 'leuchtturm', 'turm', 'phare'],
  },
  {
    kind: 'machine',
    label: 'Machinery',
    group: 'Reef and material',
    terms: ['machine', 'pump', 'pomp', 'crane', 'kraan', 'winch', 'lier'],
  },
  {
    kind: 'ruin',
    label: 'Ruin / rubble',
    group: 'Reef and material',
    terms: ['rubble', 'puin', 'puinstort', 'ruïne', 'ruine', 'muurtje'],
  },
  { kind: 'gate', label: 'Gate', group: 'To look at', terms: ['poort', 'arch', 'tor', 'portaal'] },
  {
    kind: 'reel',
    label: 'Cable reel',
    group: 'Reef and material',
    terms: ['kabelhaspel', 'haspel', 'spool', 'cable drum'],
  },
  {
    kind: 'postbox',
    label: 'Postbox',
    group: 'Around the house',
    terms: ['brievenbus', 'mailbox', 'letterbox', 'briefkasten'],
  },
  { kind: 'bridge', label: 'Bridge', group: 'To look at', terms: ['brug', 'brücke', 'pont'] },
  { kind: 'shark', label: 'Shark', group: 'Animals', terms: ['haai', 'hai', 'requin'] },
  {
    kind: 'hopper',
    label: 'Hopper / silo',
    group: 'Reef and material',
    terms: ['silo', 'trechter'],
  },
  {
    kind: 'truck',
    label: 'Truck',
    group: 'On wheels',
    terms: ['lorry', 'vrachtwagen', 'vrachtauto', 'lkw', 'camion', 'brandweerauto'],
  },
  {
    kind: 'turtle',
    label: 'Turtle',
    group: 'Animals',
    terms: ['schildpad', 'zeeschildpad', 'schildkröte', 'tortue'],
  },
  {
    kind: 'bicycle',
    label: 'Bicycle',
    group: 'On wheels',
    terms: ['bike', 'cycle', 'fiets', 'fietsen', 'fahrrad', 'fahrräder', 'vélo'],
  },
  {
    kind: 'motorbike',
    label: 'Motorbike / moped',
    group: 'On wheels',
    terms: ['motorbike', 'motorcycle', 'moped', 'motor', 'brommer', 'motorfiets', 'vespa'],
  },
  { kind: 'tractor', label: 'Tractor', group: 'On wheels', terms: ['trekker', 'traktor'] },
  {
    kind: 'mobility',
    label: 'Mobility scooter',
    group: 'On wheels',
    terms: ['scootmobiel', 'scootmobile', 'invalidenwagen'],
  },
  {
    kind: 'train',
    label: 'Train / tram',
    group: 'On wheels',
    terms: ['train', 'tram', 'trein', 'locomotive', 'locomotief', 'wagon', 'lorenzug', 'zug'],
  },
  {
    kind: 'tank',
    label: 'Army tank',
    group: 'On wheels',
    terms: ['tank', 'pantserwagen', 'strijdkar', 'bren carrier', 'panzer', 'armoured'],
  },
  {
    kind: 'icecream',
    label: 'Ice cream cart',
    group: 'On wheels',
    terms: ['ijscokar', 'ijskar', 'ijs', 'ice cream', 'eiswagen'],
  },
  {
    kind: 'sailboat',
    label: 'Sailing boat',
    group: 'Boats and craft',
    terms: ['sailboat', 'zeilboot', 'zeilschip', 'yacht', 'jacht', 'segelboot', 'voilier'],
  },
  {
    kind: 'rowboat',
    label: 'Rowing boat / canoe',
    group: 'Boats and craft',
    terms: ['rowboat', 'canoe', 'kayak', 'roeiboot', 'kano', 'kajak', 'ruderboot'],
  },
  {
    kind: 'speedboat',
    label: 'Speedboat',
    group: 'Boats and craft',
    terms: ['motorboot', 'motorboat', 'powerboat', 'rubberboot', 'rib', 'jetski'],
  },
  {
    kind: 'submarine',
    label: 'Submarine',
    group: 'Boats and craft',
    terms: ['onderzeeër', 'onderzeeboot', 'duikboot', 'u-boot', 'u-boat', 'conning tower'],
  },
  {
    kind: 'helicopter',
    label: 'Helicopter',
    group: 'Boats and craft',
    terms: ['helikopter', 'heli', 'hubschrauber', 'chopper'],
  },
  {
    kind: 'raft',
    label: 'Raft / pontoon',
    group: 'Boats and craft',
    terms: ['raft', 'pontoon', 'vlot', 'floß'],
  },
  {
    kind: 'propeller',
    label: 'Propeller / rudder',
    group: 'Parts of a wreck',
    terms: ['propeller', 'propellers', 'rudder', 'screw', 'schroef', 'scheepsschroef', 'roer'],
  },
  {
    kind: 'mast',
    label: 'Mast',
    group: 'Parts of a wreck',
    terms: ['foremast', 'mainmast', 'masts', 'masten', 'davits'],
  },
  {
    kind: 'funnel',
    label: 'Funnel',
    group: 'Parts of a wreck',
    terms: ['chimney', 'smokestack', 'schoorsteen', 'scheepspijp', 'schornstein'],
  },
  {
    kind: 'engine',
    label: 'Boiler / engine',
    group: 'Parts of a wreck',
    terms: ['boiler', 'engine', 'ketel', 'stoomketel', 'motorblok', 'scheepsmotor', 'kessel'],
  },
  {
    kind: 'gun',
    label: 'Gun',
    group: 'Parts of a wreck',
    terms: ['cannon', 'kanon', 'geschut', 'flak', 'machine gun', 'guns', 'kanone', 'canon'],
  },
  {
    kind: 'hatch',
    label: 'Hatch / hold',
    group: 'Parts of a wreck',
    terms: ['hatch', 'hold', 'hatches', 'luik', 'ruim', 'laadruim', 'cargo hold', 'luke'],
  },
  {
    kind: 'buoy',
    label: 'Buoy with a line',
    group: 'For divers',
    terms: ['buoy', 'boei', 'boeilijn', 'boje', 'bouée', 'mooring', 'shot line', 'daallijn'],
  },
  {
    kind: 'rack',
    label: 'Training rack',
    group: 'For divers',
    terms: ['rack', 'rek', 'rekken', 'tech-rek', 'oefenrek', 'stang', 'trapeze', 'duikrek'],
  },
  {
    kind: 'ring',
    label: 'Ring to swim through',
    group: 'For divers',
    terms: ['ring', 'hoop', 'hoepel', 'ringen', 'tarierringe', 'trimring', 'hoops'],
  },
  {
    kind: 'bell',
    label: 'Bell',
    group: 'For divers',
    terms: ['bel', 'klok', 'duikklok', 'glocke', 'cloche', 'diving bell'],
  },
  {
    kind: 'helmet',
    label: 'Dive helmet',
    group: 'For divers',
    terms: ['helmet', 'helm', 'duikhelm', 'taucherhelm', 'casque'],
  },
  {
    kind: 'cylinder',
    label: 'Cylinder',
    group: 'For divers',
    terms: ['duikfles', 'fles', 'scuba tank', 'air tank', 'stage', 'flasche', 'bouteille'],
  },
  {
    kind: 'scooter',
    label: 'Dive scooter',
    group: 'For divers',
    terms: ['scooter', 'dpv', 'onderwaterscooter', 'duikscooter'],
  },
  {
    kind: 'bathtub',
    label: 'Bathtub',
    group: 'Around the house',
    terms: ['bath', 'badkuip', 'bad', 'ligbad', 'badewanne', 'baignoire'],
  },
  {
    kind: 'toilet',
    label: 'Toilet',
    group: 'Around the house',
    terms: ['wc', 'toiletten', 'toiletpot', 'loo', 'closet', 'toilette'],
  },
  {
    kind: 'chair',
    label: 'Chair / bench',
    group: 'Around the house',
    terms: ['chair', 'bench', 'stoel', 'ligstoel', 'bank', 'bankje', 'stuhl', 'sitzbank', 'chaise'],
  },
  {
    kind: 'table',
    label: 'Table',
    group: 'Around the house',
    terms: ['tafel', 'picknicktafel', 'werkbank', 'tisch', 'workbench'],
  },
  {
    kind: 'phonebox',
    label: 'Telephone box',
    group: 'Around the house',
    terms: ['phone box', 'phone booth', 'telefooncel', 'telefoon', 'telefonzelle'],
  },
  {
    kind: 'piano',
    label: 'Piano',
    group: 'Around the house',
    terms: ['vleugel', 'klavier', 'keyboard', 'orgel'],
  },
  {
    kind: 'computer',
    label: 'Computer',
    group: 'Around the house',
    terms: ['pc', 'laptop', 'monitor', 'beeldscherm', 'tv', 'televisie'],
  },
  {
    kind: 'tent',
    label: 'Tent',
    group: 'Around the house',
    terms: ['partytent', 'zelt', 'tente'],
  },
  {
    kind: 'barbecue',
    label: 'Barbecue',
    group: 'Around the house',
    terms: ['bbq', 'grill', 'kogelbarbecue'],
  },
  {
    kind: 'barrel',
    label: 'Barrel',
    group: 'Reef and material',
    terms: ['ton', 'tonnen', 'vat', 'vaten', 'drum', 'oil drum', 'fass', 'keg', 'olievat'],
  },
  {
    kind: 'tyres',
    label: 'Tyres',
    group: 'Reef and material',
    terms: [
      'tyre',
      'tire',
      'tires',
      'band',
      'banden',
      'autobanden',
      'bandenrif',
      'shovelband',
      'reifen',
    ],
  },
  {
    kind: 'reefball',
    label: 'Reef ball',
    group: 'Reef and material',
    terms: ['reefball', 'reefballs', 'rifbal', 'rifballen', 'reef balls'],
  },
  {
    kind: 'block',
    label: 'Concrete block / cube',
    group: 'Reef and material',
    terms: [
      'block',
      'cube',
      'concrete',
      'kubus',
      'blok',
      'betonblok',
      'betonplaten',
      'zinkblokken',
    ],
  },
  {
    kind: 'bricks',
    label: 'Bricks / building material',
    group: 'Reef and material',
    terms: ['brick', 'bricks', 'bakstenen', 'stenen', 'bouwmateriaal', 'tegelrif', 'tegels'],
  },
  {
    kind: 'beams',
    label: 'Beams',
    group: 'Reef and material',
    terms: ['beam', 'balk', 'balken', 'planken', 'planks', 'rails', 'railway lines', 'bielzen'],
  },
  {
    kind: 'poles',
    label: 'Poles',
    group: 'Reef and material',
    terms: ['pole', 'paal', 'palen', 'heipalen', 'heipalenbos', 'steiger', 'pfahl', 'posts'],
  },
  {
    kind: 'amphora',
    label: 'Amphora',
    group: 'Reef and material',
    terms: ['amfoor', 'amforen', 'amforenveld', 'amphore', 'amphorenfeld', 'kruik', 'vaas', 'urn'],
  },
  {
    kind: 'sticks',
    label: 'Cuttlefish sticks',
    group: 'Reef and material',
    terms: ['sepiastokken', 'sepiastellingen', 'sepia', 'inktvisstokken', 'takken'],
  },
  {
    kind: 'rocket',
    label: 'Rocket',
    group: 'To look at',
    terms: ['raket', 'missile', 'rakete', 'fusée'],
  },
  {
    kind: 'pyramid',
    label: 'Pyramid',
    group: 'To look at',
    terms: ['piramide', 'piramides', 'pyramide'],
  },
  {
    kind: 'pillar',
    label: 'Pillar',
    group: 'To look at',
    terms: ['column', 'zuil', 'kolom', 'pilaar', 'säule', 'colonne'],
  },
  {
    kind: 'roadsign',
    label: 'Road sign',
    group: 'To look at',
    terms: [
      'verkeersbord',
      'verkeersborden',
      'wegwijzer',
      'traffic sign',
      'verkehrszeichen',
      'umleitungsschild',
      'halteverbot',
    ],
  },
  {
    kind: 'sign',
    label: 'Sign / plaque',
    group: 'To look at',
    terms: ['sign', 'plaque', 'bord', 'plaquette', 'naambord', 'schild', 'plakat', 'gedenksteine'],
  },
  {
    kind: 'chest',
    label: 'Treasure chest',
    group: 'To look at',
    terms: ['chest', 'schatkist', 'schatkisten', 'kist', 'schatztruhe'],
  },
  {
    kind: 'skeleton',
    label: 'Skeleton',
    group: 'To look at',
    terms: ['skull', 'skelet', 'schedel', 'doodshoofd', 'squelette', 'skelett'],
  },
  {
    kind: 'gnome',
    label: 'Garden gnome',
    group: 'To look at',
    terms: ['gnome', 'kabouter', 'tuinkabouter', 'gartenzwerg', 'dwarf'],
  },
  {
    kind: 'boulder',
    label: 'Boulder',
    group: 'Nature',
    terms: ['boulders', 'kei', 'keien', 'zwerfkei', 'stone', 'steen', 'rotsblok'],
  },
  {
    kind: 'coral',
    label: 'Coral head',
    group: 'Nature',
    terms: ['coral', 'coral bommie', 'coral bommies', 'bommie', 'koraal', 'koralle', 'corail'],
  },
  {
    kind: 'trunk',
    label: 'Tree trunk / roots',
    group: 'Nature',
    terms: ['tree trunk', 'trunk', 'roots', 'log', 'boomstronk', 'stronk', 'boomstam', 'wortels'],
  },
  {
    kind: 'reeds',
    label: 'Reeds',
    group: 'Nature',
    terms: ['reed', 'riet', 'weed', 'waterplanten', 'planten', 'schilf', 'kelp'],
  },
  {
    kind: 'spring',
    label: 'Spring',
    group: 'Nature',
    terms: ['source', 'bron', 'wel', 'kwel', 'bubbels', 'bubbles', 'quelle'],
  },
  {
    kind: 'shells',
    label: 'Shell bank',
    group: 'Nature',
    terms: ['shell', 'mussels', 'oysters', 'schelp', 'schelpen', 'mosselen', 'oesters', 'muscheln'],
  },
  {
    kind: 'fish',
    label: 'Fish',
    group: 'Animals',
    terms: ['vis', 'vissen', 'baars', 'perch', 'karper', 'carp', 'snapper', 'fisch', 'poisson'],
  },
  { kind: 'pike', label: 'Pike', group: 'Animals', terms: ['snoek', 'hecht', 'brochet'] },
  {
    kind: 'eel',
    label: 'Eel',
    group: 'Animals',
    terms: ['paling', 'aal', 'moray', 'murene', 'congeraal'],
  },
  {
    kind: 'crab',
    label: 'Crab / lobster',
    group: 'Animals',
    terms: ['crab', 'lobster', 'krab', 'kreeft', 'rivierkreeft', 'crayfish', 'krabbe', 'hummer'],
  },
  { kind: 'seal', label: 'Seal', group: 'Animals', terms: ['zeehond', 'robbe', 'sea lion'] },
  {
    kind: 'ray',
    label: 'Ray',
    group: 'Animals',
    terms: ['rog', 'stingray', 'pijlstaartrog', 'manta', 'adelaarsrog', 'rochen'],
  },
  {
    kind: 'text',
    label: 'Only a name',
    group: TEXT_GROUP,
    terms: ['text', 'tekst', 'naam', 'name', 'label', 'opschrift', 'schrift', 'beschriftung'],
  },
  {
    kind: 'other',
    label: 'Other object',
    group: 'Other',
    terms: ['anders', 'overig', 'something else'],
  },
] as const satisfies readonly (SignChoice & { group: ObjectGroup })[];

export type ObjectKind = (typeof KINDS)[number]['kind'];

/** A kind that a newer version of the log wrote: kept as it is, and shown as "Other". */
export type UnknownKind = string & {};

export const OBJECT_KINDS: readonly SignChoice<ObjectKind>[] = KINDS;

const BY_KIND = new Map<string, SignChoice<ObjectKind>>(KINDS.map((k) => [k.kind, k]));
const WRITTEN = /^[a-z0-9][a-z0-9_-]{0,39}$/;

/** The kind as this version can draw and name it. */
export function knownKind(kind: string | null | undefined): ObjectKind {
  return BY_KIND.get(kind ?? '')?.kind ?? 'other';
}

/** A stored kind, also one this version does not know; null when it is no kind at all. */
export function storedKind(value: unknown): ObjectKind | UnknownKind | null {
  return typeof value === 'string' && WRITTEN.test(value) ? value : null;
}

export function objectLabel(kind: string | null | undefined): string {
  return BY_KIND.get(knownKind(kind))!.label;
}

/** The choices of each group, in the order they are offered; groups without any are left out. */
export function inGroups<T extends SignChoice>(
  choices: readonly T[],
  groups: readonly string[],
): { group: string; choices: T[] }[] {
  return groups
    .map((group) => ({ group, choices: choices.filter((c) => c.group === group) }))
    .filter((g) => g.choices.length);
}

/** Text to compare names by: no capitals, no accents. */
function plain(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** How well a choice fits what was typed: 0 is best, null is not at all. */
function fit(choice: SignChoice, wanted: string): number | null {
  const label = plain(choice.label);
  const terms = choice.terms.map(plain);
  if (label === wanted) return 0;
  if (terms.includes(wanted)) return 1;
  if (label.startsWith(wanted)) return 2;
  if (terms.some((t) => t.startsWith(wanted))) return 3;
  const inside = (text: string) => text.split(' ').some((word) => word.startsWith(wanted));
  if (inside(label) || terms.some(inside)) return 4;
  return wanted.length > 2 && [label, ...terms].some((t) => t.includes(wanted)) ? 5 : null;
}

/** The choices that fit what was typed, in English, Dutch or by another name; the best first. */
export function findChoices<T extends SignChoice>(choices: readonly T[], text: string): T[] {
  const wanted = plain(text);
  if (!wanted) return [];
  return choices
    .map((choice) => ({ choice, rank: fit(choice, wanted) }))
    .filter((found): found is { choice: T; rank: number } => found.rank !== null)
    .sort((a, b) => a.rank - b.rank)
    .map((found) => found.choice);
}

/** Words that say something in a sentence but name another thing when an object is called so. */
const TOO_LOOSE = new Set([
  'bad',
  'band',
  'bank',
  'log',
  'pop',
  'stage',
  'tor',
  'wip',
  'vis',
  'tv',
]);

/**
 * The kind a typed name speaks of, for "Make it a bicycle?"; null when none does. The longest
 * word wins, so "Duikhelm" is a helmet; the last part of a compound counts ("Klapstoel").
 */
export function guessKind(name: string): ObjectKind | null {
  const text = plain(name);
  if (!text) return null;
  const words = text.split(' ');
  let best: { kind: ObjectKind; score: number } | null = null;
  for (const choice of OBJECT_KINDS) {
    if (choice.kind === 'other' || choice.kind === TEXT_KIND) continue;
    const names = [...choice.label.split(' / '), ...choice.terms].map(plain);
    for (const term of names) {
      const whole = text === term || (!TOO_LOOSE.has(term) && ` ${text} `.includes(` ${term} `));
      const tail =
        term.length > 3 &&
        !TOO_LOOSE.has(term) &&
        words.some((word) => word.endsWith(term) && word.length - term.length > 2);
      const score = whole ? term.length + 0.5 : tail ? term.length : 0;
      if (score > (best?.score ?? 0)) best = { kind: choice.kind, score };
    }
  }
  return best?.kind ?? null;
}

const SEVERAL = new Set<ObjectKind>(['tyres', 'bricks', 'beams', 'poles', 'sticks', 'reeds']);
const UNCOUNTED = new Set<ObjectKind>(['machine']);

/** `a bicycle`, `an anchor`, `tyres`: the kind in a sentence. */
export function kindInWords(kind: ObjectKind): string {
  const name = objectLabel(kind).split(' / ')[0];
  const word = name.charAt(0).toLowerCase() + name.slice(1);
  if (SEVERAL.has(kind) || UNCOUNTED.has(kind)) return word;
  return `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`;
}

/**
 * What to offer for an object without a kind of its own whose name says what it is; null when
 * there is nothing to offer.
 */
export function kindOffer(node: {
  type: string;
  object_kind: string | null;
  label: string;
}): { kind: ObjectKind; text: string } | null {
  if (node.type !== 'object' || (node.object_kind !== null && node.object_kind !== 'other'))
    return null;
  const kind = guessKind(node.label);
  return kind && { kind, text: `Make it ${kindInWords(kind)}?` };
}

export const RECENT_MAX = 6;

/** The last used, newest first, each once. */
export function withRecent(recent: readonly string[], kind: string): string[] {
  return [kind, ...recent.filter((k) => k !== kind)].slice(0, RECENT_MAX);
}

/** What was used last in this browser, under a name of its own for objects and for marks. */
export function readRecent(name: string): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(`dl-recent:${name}`) ?? '[]');
    return Array.isArray(stored)
      ? stored.filter((k): k is string => typeof k === 'string').slice(0, RECENT_MAX)
      : [];
  } catch {
    return [];
  }
}

export function rememberRecent(name: string, kind: string): string[] {
  const recent = withRecent(readRecent(name), kind);
  try {
    localStorage.setItem(`dl-recent:${name}`, JSON.stringify(recent));
  } catch {
    // Without storage the groups are still there.
  }
  return recent;
}
