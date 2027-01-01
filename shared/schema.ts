// Plotbadger — collection schema. THE single source of truth for what an entity of each
// collection contains. The generic editor, cards, export, checks and the reference graph are
// all driven from this file. To add a field: add it here; nothing else is required.
// Erasable TypeScript only.

import type { CollectionKey, Hue, Maturity } from './types.ts';

export type FieldType =
  | 'text'        // single line
  | 'longtext'    // markdown, multi-line, supports [[id]] mentions
  | 'select'      // one of options, or any text if the field is `open`
  | 'tags'        // free string[] shown as chips
  | 'list'        // string[] shown as an editable bullet list
  | 'ref'         // one entity id
  | 'refs'        // entity id[]
  | 'number'
  | 'bool'
  | 'objects';    // array of small records described by `fields` (sub-fields are never 'objects')

export interface FieldOption { value: string; label: string; hue?: Hue }

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  help?: string;                    // one-line hint shown under the label / as placeholder
  options?: FieldOption[];          // select
  open?: boolean;                   // select: the listed options are suggestions; any text is allowed
  to?: CollectionKey[] | 'any';     // ref / refs: allowed target collections
  rel?: string;                     // ref / refs: verb used for this edge in the graph ("located in")
  fields?: FieldDef[];              // objects: sub-fields
  group?: string;                   // editor section heading; fields with the same group render together
  card?: boolean;                   // show on cards / table columns
  arranges?: boolean;               // refs: only the order a view lists these entries in. Not a connection, and left out of the entry sheet
}

export type NavGroup = 'story' | 'world' | 'mystery' | 'logic' | 'workshop';

export interface CollectionDef {
  key: CollectionKey;
  prefix: string;        // id prefix; ids look like "<prefix>-<slug>"
  singular: string;
  plural: string;
  icon: string;          // lucide-react icon name
  hue: Hue;
  nav: NavGroup;
  description: string;   // what belongs in this collection. For agents (`badger schema`). Never shown in the UI.
  summaryLabel?: string; // label override for the base `summary` field
  bodyLabel?: string;    // label override for the base `body` field
  fields: FieldDef[];
  listDefaults?: ListDefaults;
}

/** How a collection's list page starts out before the author changes anything. */
export interface ListDefaults {
  layout?: 'list' | 'tree' | 'table' | 'cards';
  /** A select, ref or refs field key, or 'status' | 'branch' | 'tag' | 'act'. */
  groupBy?: string;
  /** A field key, or 'name' | 'status' | 'story' | 'connections' | 'updatedAt' | 'createdAt'. A leading "-" reverses it. */
  sort?: string;
  /** Fields read on each row, in this order. Default: the fields marked `card`. */
  facts?: string[];
}

export const MATURITY: { value: Maturity; label: string; hue: Hue; help: string }[] = [
  { value: 'seed', label: 'Seed', hue: 'butter', help: 'A raw idea. Not yet reasoned through.' },
  { value: 'developing', label: 'Developing', hue: 'sky', help: 'Being worked out. Expect change.' },
  { value: 'solid', label: 'Solid', hue: 'mint', help: 'Reasoned and consistent with the rest. Change with care.' },
  { value: 'locked', label: 'Locked', hue: 'lavender', help: 'Decided. Agents must not change without being asked.' },
  { value: 'cut', label: 'Cut', hue: 'slate', help: 'Removed from the story, kept for reference.' },
];

export const RATIONALE_KINDS: { value: string; label: string; hue: Hue; help: string }[] = [
  { value: 'because', label: 'Because', hue: 'sky', help: 'Works backwards: why is this so?' },
  { value: 'therefore', label: 'Therefore', hue: 'mint', help: 'Works forwards: what follows from it?' },
  { value: 'but', label: 'But', hue: 'coral', help: 'A complication, cost or counter-force.' },
  { value: 'assume', label: 'Assume', hue: 'butter', help: 'An unproven assumption this rests on.' },
  { value: 'question', label: 'Open question', hue: 'lilac', help: 'Something not yet answered.' },
];

/** Suggested verbs for free-form links (Entity.links[].rel). Free text is allowed. */
export const LINK_RELS = [
  'motivates', 'causes', 'enables', 'blocks', 'requires', 'supports', 'contradicts',
  'foreshadows', 'pays off', 'mirrors', 'contrasts', 'inspired by', 'related to',
];

const o = (value: string, label?: string, hue?: Hue): FieldOption =>
  ({ value, label: label ?? value.charAt(0).toUpperCase() + value.slice(1).replace(/-/g, ' '), hue });

const BUILD_NOTES_HELP = 'Lasting decisions about how it should be designed and built, the kind that shape what the player experiences. Leave out how far the build has got: that is soon out of date.';

export const COLLECTIONS: CollectionDef[] = [
  // ───────────────────────────── STORY ─────────────────────────────
  {
    key: 'acts', prefix: 'act', singular: 'Act', plural: 'Acts', icon: 'Columns3', hue: 'slate', nav: 'story',
    description: 'Acts of the story. Each beat belongs to one act.',
    listDefaults: { sort: 'order', facts: ['question', 'opensWith', 'endsWith'] },
    fields: [
      { key: 'order', label: 'Order', type: 'number', card: true },
      { key: 'question', label: 'Dramatic question', type: 'text', help: 'The question this act makes the player want answered.', card: true },
      { key: 'opensWith', label: 'Opens with', type: 'longtext', help: 'State of the protagonist and world at the start of the act.' },
      { key: 'endsWith', label: 'Ends with', type: 'longtext', help: 'The turn that closes the act.' },
      { key: 'looseOrder', label: 'Order of loose entries', type: 'refs', to: 'any', arranges: true,
        help: 'The order in which the outline lists the entries that are in this act without a beat. Set by dragging them. Entries not listed come last, by name.' },
    ],
  },
  {
    key: 'beats', prefix: 'beat', singular: 'Beat', plural: 'Beats', icon: 'Workflow', hue: 'lavender', nav: 'story',
    description: 'Plot beats. Weight is core, major, minor or gap; a gap is a placeholder for something not yet worked out. Beats connect to each other through `next`. A beat\'s `locations` are the only places the player can go to during it.',
    bodyLabel: 'What happens',
    listDefaults: { groupBy: 'act', sort: 'story', facts: ['weight', 'locations', 'characters', 'playerGoal', 'purpose'] },
    fields: [
      { key: 'act', label: 'Act', type: 'ref', to: ['acts'], rel: 'in act', group: 'Placement', card: true },
      { key: 'weight', label: 'Weight', type: 'select', group: 'Placement', card: true, options: [
        o('core', 'Core beat', 'lavender'), o('major', 'Major', 'sky'), o('minor', 'Minor', 'slate'), o('gap', 'Gap to fill', 'butter') ],
        help: 'A gap is a placeholder for "something must happen here".' },
      { key: 'parent', label: 'Part of', type: 'ref', to: ['beats'], rel: 'part of', group: 'Placement', help: 'Drill-down: this beat is a moment inside a larger beat.' },
      { key: 'order', label: 'Order', type: 'number', group: 'Placement', help: 'Position in the outline within its act (or parent).' },
      { key: 'next', label: 'Leads to', type: 'objects', group: 'Flow', fields: [
        { key: 'to', label: 'Beat', type: 'ref', to: ['beats'], rel: 'leads to' },
        { key: 'kind', label: 'Kind', type: 'select', options: [
          o('then', 'Then'), o('causes', 'Causes'), o('option', 'Alternative'), o('requires', 'Requires'), o('payoff', 'Setup → payoff') ] },
        { key: 'label', label: 'Label', type: 'text' } ] },
      { key: 'purpose', label: 'Dramatic purpose', type: 'longtext', group: 'Design', help: 'Why this beat exists. What the story loses if it is cut.' },
      { key: 'playerGoal', label: 'Player goal', type: 'text', group: 'Design', help: 'What the player believes they are trying to do.' },
      { key: 'gameplay', label: 'Gameplay', type: 'longtext', group: 'Design', help: 'What the player actually does: explore, examine, puzzle, conversation.' },
      { key: 'tone', label: 'Tone', type: 'text', group: 'Design', help: 'The emotion this beat is going for.' },
      { key: 'music', label: 'Music & sound', type: 'longtext', group: 'Design', help: 'What it should sound and feel like. A description, not a specific track.' },
      { key: 'stateChange', label: 'What changes', type: 'longtext', group: 'Design', help: 'What is different afterwards: knowledge, relationships, access, the world.' },
      { key: 'playerBelieves', label: 'What the player believes', type: 'longtext', group: 'Design',
        help: 'The player\'s theory of what is going on at this point. In a mystery this is tracked separately from the truth.' },
      { key: 'intensity', label: 'Intensity (1–5)', type: 'number', group: 'Pacing', help: 'Tension at this beat.' },
      { key: 'minutes', label: 'Estimated minutes', type: 'number', group: 'Pacing', help: 'Rough play time.' },
      { key: 'requires', label: 'To get past this beat', type: 'refs', to: ['items', 'clues', 'puzzles', 'dialogues', 'secrets'], rel: 'requires', group: 'Progress',
        help: 'What the player must have found, solved, learned or talked through before the story moves on.' },
      { key: 'locations', label: 'Places', type: 'refs', to: ['locations'], rel: 'takes place at', group: 'Uses', card: true,
        help: 'The only places the player can go to during this beat, with everything inside them. A moment with none uses the places of the beat it is part of.' },
      { key: 'characters', label: 'Characters', type: 'refs', to: ['characters'], rel: 'features', group: 'Uses', card: true },
      { key: 'items', label: 'Items', type: 'refs', to: ['items'], rel: 'uses item', group: 'Uses' },
      { key: 'puzzles', label: 'Puzzles', type: 'refs', to: ['puzzles'], rel: 'contains puzzle', group: 'Uses' },
      { key: 'clues', label: 'Clues planted', type: 'refs', to: ['clues'], rel: 'plants clue', group: 'Uses' },
      { key: 'reveals', label: 'Secrets revealed', type: 'refs', to: ['secrets'], rel: 'reveals', group: 'Uses' },
      { key: 'themes', label: 'Themes', type: 'refs', to: ['themes'], rel: 'expresses', group: 'Uses' },
    ],
  },
  {
    key: 'branches', prefix: 'br', singular: 'Branch', plural: 'Branches', icon: 'GitBranch', hue: 'coral', nav: 'story',
    description: 'Alternative versions of the story. An entry whose `branches` lists a branch exists only in that version; an entry with no branches is in every version.',
    summaryLabel: 'One-line pitch',
    listDefaults: { groupBy: 'state', facts: ['parent', 'forkBeat', 'premise', 'ending'] },
    fields: [
      { key: 'state', label: 'State', type: 'select', card: true, options: [
        o('exploring', 'Exploring', 'sky'), o('favored', 'Favored', 'mint'), o('chosen', 'Chosen', 'lavender'), o('parked', 'Parked', 'slate'), o('rejected', 'Rejected', 'coral') ] },
      { key: 'parent', label: 'Forked from', type: 'ref', to: ['branches'], rel: 'forked from', help: 'A child branch inherits everything in its parent.' },
      { key: 'forkBeat', label: 'Diverges after', type: 'ref', to: ['beats'], rel: 'diverges after' },
      { key: 'color', label: 'Colour', type: 'select', options: [
        o('lavender'), o('peach'), o('mint'), o('butter'), o('sky'), o('rose'), o('sage'), o('lilac'), o('coral'), o('teal'), o('sand'), o('slate') ] },
      { key: 'premise', label: 'What if…', type: 'longtext', help: 'The idea this branch explores.' },
      { key: 'ending', label: 'Where it lands', type: 'longtext' },
      { key: 'pros', label: 'For', type: 'list' },
      { key: 'cons', label: 'Against', type: 'list' },
    ],
  },
  {
    key: 'scripts', prefix: 'script', singular: 'Script', plural: 'Scripts', icon: 'ScrollText', hue: 'sand', nav: 'story',
    description: 'Written lines for a beat or location: narration, protagonist commentary, dialogue, stage direction.',
    listDefaults: { groupBy: 'act', sort: 'story', facts: ['beat', 'location', 'lines'] },
    fields: [
      { key: 'beat', label: 'Beat', type: 'ref', to: ['beats'], rel: 'script for', card: true },
      { key: 'location', label: 'Place', type: 'ref', to: ['locations'], rel: 'set at', card: true },
      { key: 'lines', label: 'Lines', type: 'objects', fields: [
        { key: 'kind', label: 'Kind', type: 'select', options: [
          o('narration', 'Narration', 'slate'), o('commentary', 'Commentary', 'lavender'), o('dialogue', 'Dialogue', 'peach'), o('direction', 'Direction', 'sand'), o('camera', 'Camera', 'teal'), o('choice', 'Choice', 'sky') ] },
        { key: 'speaker', label: 'Speaker', type: 'ref', to: ['characters'], rel: 'spoken by' },
        { key: 'text', label: 'Text', type: 'longtext' },
        { key: 'note', label: 'Note', type: 'text', help: 'Trigger, condition or delivery note.' } ] },
    ],
  },

  {
    key: 'cinematics', prefix: 'cine', singular: 'Cinematic', plural: 'Cinematics', icon: 'Clapperboard', hue: 'teal', nav: 'story',
    description: 'Moments where the camera is authored rather than under the player\'s control: opening shots, cutscenes, a camera move the first time a place is entered. Each records when it plays, what we should see, the shots in order, and how it hands back to play.',
    summaryLabel: 'What this moment is',
    bodyLabel: 'Notes',
    listDefaults: { groupBy: 'trigger', sort: 'story', facts: ['kind', 'beat', 'location', 'visualGoal', 'mood'] },
    fields: [
      { key: 'kind', label: 'Kind', type: 'select', open: true, card: true, options: [
        o('cutscene', 'Cutscene (the player watches)', 'lavender'), o('camera-moment', 'Camera moment (then back to play)', 'sky'), o('establishing', 'Establishing shot', 'mint') ] },
      { key: 'trigger', label: 'When it plays', type: 'select', card: true, options: [
        o('beat-start', 'At the start of a beat'), o('during', 'During a beat'), o('beat-end', 'At the end of a beat'),
        o('first-enter', 'First time entering a place'), o('every-enter', 'Every time entering a place'), o('other', 'Other') ] },
      { key: 'beat', label: 'Beat', type: 'ref', to: ['beats'], rel: 'plays in', card: true },
      { key: 'location', label: 'Place', type: 'ref', to: ['locations'], rel: 'plays at', card: true },
      { key: 'characters', label: 'Who we see', type: 'refs', to: ['characters'], rel: 'shows' },
      { key: 'visualGoal', label: 'What we should see', type: 'longtext', help: 'The picture this moment is going for.' },
      { key: 'shots', label: 'Shots', type: 'objects', help: 'The shots in order.', fields: [
        { key: 'camera', label: 'Camera', type: 'text', help: 'Where it is and how it is framed.' },
        { key: 'movement', label: 'Movement', type: 'text', help: 'How it moves, if it does.' },
        { key: 'subject', label: 'What we see', type: 'longtext' },
        { key: 'note', label: 'Note', type: 'text' } ] },
      { key: 'handoff', label: 'How it returns to play', type: 'text', help: 'The cut or move back to the player\'s view.' },
      { key: 'mood', label: 'Emotion goal', type: 'text', help: 'What the player should feel.' },
      { key: 'music', label: 'Music & sound', type: 'longtext', help: 'What it should sound and feel like. A description, not a specific track.' },
      { key: 'seconds', label: 'Length (seconds)', type: 'number' },
      { key: 'designNotes', label: 'Design & build notes', type: 'longtext', help: BUILD_NOTES_HELP },
    ],
  },

  // ───────────────────────────── CAST & WORLD ─────────────────────────────
  {
    key: 'characters', prefix: 'char', singular: 'Character', plural: 'Characters', icon: 'UserRound', hue: 'peach', nav: 'world',
    description: 'Characters: the protagonist, allies, antagonists and anyone else with a part to play.',
    bodyLabel: 'Background',
    listDefaults: { groupBy: 'role', facts: ['nature', 'faction', 'home', 'want', 'presentation'] },
    fields: [
      { key: 'role', label: 'Story role', type: 'select', open: true, group: 'Identity', card: true, options: [
        o('protagonist', 'Protagonist', 'lavender'), o('ally', 'Ally', 'mint'), o('antagonist', 'Antagonist', 'coral'), o('suspect', 'Suspect', 'butter'),
        o('victim', 'Victim', 'rose'), o('witness', 'Witness', 'sky'), o('authority', 'Authority', 'slate'), o('handler', 'Handler', 'lilac'),
        o('bystander', 'Bystander', 'sand'), o('other', 'Other', 'slate') ] },
      { key: 'nature', label: 'Nature', type: 'select', open: true, group: 'Identity', card: true, options: [
        o('human', 'Human', 'peach'), o('ai', 'AI', 'sky'), o('cyborg', 'Cyborg', 'teal'), o('hybrid', 'Hybrid', 'lavender'), o('creature', 'Creature', 'lilac'), o('unknown', 'Unknown', 'slate') ] },
      { key: 'faction', label: 'Faction', type: 'ref', to: ['factions'], rel: 'belongs to', group: 'Identity', card: true },
      { key: 'home', label: 'Usually found at', type: 'ref', to: ['locations'], rel: 'found at', group: 'Identity' },
      { key: 'want', label: 'Wants', type: 'text', group: 'Drive', help: 'The conscious goal they pursue.' },
      { key: 'need', label: 'Needs', type: 'text', group: 'Drive', help: 'What they actually require, often unknown to them.' },
      { key: 'fear', label: 'Fears', type: 'text', group: 'Drive' },
      { key: 'secret', label: 'Hides', type: 'longtext', group: 'Drive' },
      { key: 'knows', label: 'Knows', type: 'list', group: 'Drive', help: 'Facts this character holds that matter to the plot.' },
      { key: 'arc', label: 'Arc', type: 'longtext', group: 'Drive', help: 'How they change (or pointedly do not).' },
      { key: 'relationships', label: 'Relationships', type: 'objects', group: 'Relations', fields: [
        { key: 'to', label: 'With', type: 'ref', to: ['characters', 'factions'], rel: 'relates to' },
        { key: 'rel', label: 'Relation', type: 'text' },
        { key: 'note', label: 'Note', type: 'text' } ] },
      { key: 'presentation', label: 'On-screen presentation', type: 'longtext', group: 'Design', card: true,
        help: 'How the player sees and hears them: fully shown, masked, voice only, a silhouette…' },
      { key: 'appearance', label: 'Appearance', type: 'longtext', group: 'Design' },
      { key: 'voice', label: 'Voice', type: 'longtext', group: 'Design', help: 'How they speak: rhythm, vocabulary, language mix.' },
      { key: 'designNotes', label: 'Design & build notes', type: 'longtext', help: BUILD_NOTES_HELP, group: 'Design' },
      { key: 'fate', label: 'Fate', type: 'text', group: 'Drive' },
      { key: 'standIn', label: 'Silhouette', type: 'select', group: 'Design',
        help: 'Shown until the character has a picture. Left empty, one is picked from the description.', options: [
        o('person', 'Person'), o('man', 'Man'), o('man-suit', 'Man in a suit'), o('man-curly', 'Man with curly hair'), o('bearded', 'Bearded man'), o('woman-long', 'Woman with long hair'),
        o('woman-bun', 'Woman with a bun'), o('woman-bob', 'Woman with short hair'), o('woman-ponytail', 'Woman with a ponytail'), o('child', 'Child'), o('girl', 'Girl'), o('elder', 'Elder'),
        o('elder-woman', 'Elder woman'), o('hooded', 'Hooded figure'), o('hat', 'Figure in a hat'), o('elf', 'Elf'), o('dwarf', 'Dwarf'), o('orc', 'Orc'),
        o('horned', 'Horned figure'), o('wizard', 'Wizard'), o('knight', 'Knight'), o('ghost', 'Ghost'), o('skeleton', 'Skeleton'), o('fairy', 'Fairy'),
        o('giant', 'Giant'), o('android', 'Android'), o('robot', 'Robot'), o('drone', 'Round robot'), o('ai', 'AI presence'), o('cyborg', 'Cyborg'),
        o('wolf', 'Wolf'), o('dog', 'Dog'), o('cat', 'Cat'), o('fox', 'Fox'), o('bear', 'Bear'), o('rabbit', 'Rabbit'),
        o('mouse', 'Mouse'), o('horse', 'Horse'), o('deer', 'Deer'), o('pig', 'Pig'), o('crow', 'Crow'), o('owl', 'Owl'),
        o('snake', 'Snake'), o('fish', 'Fish'), o('frog', 'Frog'), o('dragon', 'Dragon'), o('alien', 'Alien'), o('creature', 'Creature') ] },
    ],
  },
  {
    key: 'factions', prefix: 'fac', singular: 'Faction', plural: 'Factions', icon: 'Landmark', hue: 'lilac', nav: 'world',
    description: 'Groups: companies, governments, law enforcement, gangs, movements.',
    bodyLabel: 'Overview',
    listDefaults: { groupBy: 'kind', facts: ['horizon', 'goal', 'publicFace'] },
    fields: [
      { key: 'kind', label: 'Kind', type: 'select', open: true, card: true, options: [
        o('corporation', 'Corporation', 'sky'), o('secret', 'Secret society', 'lilac'), o('military', 'Military', 'teal'), o('law', 'Law enforcement', 'slate'), o('government', 'Government', 'sand'),
        o('criminal', 'Criminal', 'coral'), o('collective', 'Collective / movement', 'mint'), o('religious', 'Religious', 'butter'), o('other', 'Other', 'slate') ] },
      { key: 'publicFace', label: 'Public face', type: 'longtext', help: 'What the world believes they are.' },
      { key: 'truth', label: 'Truth', type: 'longtext', help: 'What they actually are and do.' },
      { key: 'goal', label: 'Goal', type: 'longtext', card: true },
      { key: 'horizon', label: 'Time horizon', type: 'text', help: 'Quarterly profit? A human lifetime? A thousand years?' },
      { key: 'methods', label: 'Methods', type: 'list' },
      { key: 'resources', label: 'Resources', type: 'list' },
      { key: 'territory', label: 'Territory', type: 'refs', to: ['locations'], rel: 'controls' },
      { key: 'relations', label: 'Relations', type: 'objects', fields: [
        { key: 'to', label: 'With', type: 'ref', to: ['factions', 'characters'], rel: 'relates to' },
        { key: 'stance', label: 'Stance', type: 'select', open: true, options: [
          o('allied', 'Allied', 'mint'), o('rival', 'Rival', 'butter'), o('hostile', 'Hostile', 'coral'), o('controls', 'Controls', 'lilac'),
          o('serves', 'Serves', 'sky'), o('infiltrates', 'Infiltrates', 'rose'), o('uneasy', 'Uneasy', 'sand'), o('unaware', 'Unaware of', 'slate') ] },
        { key: 'note', label: 'Note', type: 'text' } ] },
    ],
  },
  {
    key: 'locations', prefix: 'loc', singular: 'Place', plural: 'Places', icon: 'MapPin', hue: 'mint', nav: 'world',
    description: 'Places in the game, from districts to single rooms. `parent` puts a place inside another; `connections` lists where the player can go from it. The player can go to a place only in the beats that list it, or a place it is inside of, in their `locations`.',
    bodyLabel: 'Description',
    listDefaults: { layout: 'tree', facts: ['kind', 'tier', 'access', 'buildStatus', 'atmosphere'] },
    fields: [
      // 'interior' and 'exterior' keep their stored values so existing entries need no change; only the labels say more.
      { key: 'kind', label: 'Kind', type: 'select', open: true, group: 'Place', card: true,
        help: 'A building is the whole structure. Part of a building is a home, a shop or a floor inside one. A room is a single room.',
        options: [
        o('region', 'Region'), o('city', 'City'), o('district', 'District'), o('building', 'Building'), o('interior', 'Part of a building'), o('room', 'Room'),
        o('exterior', 'Outdoors'), o('transit', 'Transit'), o('virtual', 'Virtual space'), o('other', 'Other') ] },
      { key: 'parent', label: 'Inside', type: 'ref', to: ['locations'], rel: 'inside', group: 'Place', card: true },
      { key: 'tier', label: 'District / region', type: 'text', group: 'Place', help: 'Where it sits in the world.' },
      { key: 'access', label: 'Access', type: 'text', group: 'Place', help: 'When and how the player can get in.' },
      { key: 'atmosphere', label: 'Atmosphere', type: 'longtext', group: 'Feel', help: 'Light, sound, weather, smell, mood.' },
      { key: 'music', label: 'Music & sound', type: 'longtext', group: 'Feel', help: 'What this place should sound and feel like. A description, not a specific track.' },
      { key: 'hotspots', label: 'Small things here', type: 'objects', group: 'Play', help: 'Things to examine that need no entry of their own. Something the player uses, reads from or operates gets an entry under Interactables.', fields: [
        { key: 'name', label: 'Name', type: 'text' },
        { key: 'kind', label: 'Kind', type: 'select', open: true, options: [ o('examine'), o('pickup'), o('use'), o('container'), o('door'), o('terminal'), o('npc', 'NPC'), o('other') ] },
        { key: 'detail', label: 'What it is / does', type: 'longtext' },
        { key: 'commentary', label: 'Commentary note', type: 'longtext', help: 'What the protagonist notices or thinks.' } ] },
      { key: 'connections', label: 'Connects to', type: 'objects', group: 'Play', fields: [
        { key: 'to', label: 'Place', type: 'ref', to: ['locations'], rel: 'connects to' },
        { key: 'via', label: 'Via', type: 'text', help: 'Door, lift, flying car, data link…' },
        { key: 'note', label: 'Note', type: 'text' } ] },
      { key: 'residents', label: 'Who is here', type: 'refs', to: ['characters'], rel: 'hosts', group: 'Play' },
      { key: 'buildStatus', label: 'Game build status', type: 'select', group: 'Production', card: true, options: [
        o('not-started', 'Not started', 'slate'), o('blockout', 'Blockout', 'butter'), o('in-progress', 'In progress', 'sky'), o('playable', 'Playable', 'mint'), o('final', 'Final', 'lavender') ] },
      { key: 'designNotes', label: 'Design & build notes', type: 'longtext', help: BUILD_NOTES_HELP, group: 'Production' },
    ],
  },
  {
    key: 'items', prefix: 'item', singular: 'Item', plural: 'Items', icon: 'Package', hue: 'butter', nav: 'world',
    description: 'Objects the player can pick up, inspect or use. `role` records whether the story depends on the item (key) or it is optional or flavor.',
    bodyLabel: 'Description',
    listDefaults: { groupBy: 'location', facts: ['kind', 'role', 'holder', 'usedIn', 'function'] },
    fields: [
      { key: 'kind', label: 'Kind', type: 'select', open: true, card: true, options: [
        o('pickup'), o('document'), o('tool'), o('key'), o('weapon'), o('data'), o('device'), o('fixture', 'Fixture (stays in place)'), o('other') ] },
      { key: 'role', label: 'Story role', type: 'select', card: true, options: [
        o('key', 'Key: the story needs it', 'lavender'), o('optional', 'Optional', 'sky'), o('flavor', 'Flavor: inspect only', 'slate') ],
        help: 'Flavor items are there to look at and comment on; nothing depends on them.' },
      { key: 'location', label: 'Found at', type: 'ref', to: ['locations'], rel: 'found at', card: true,
        help: 'With no beat in "Obtained in", the player picks it up in the first beat that has this place.' },
      { key: 'holder', label: 'Held by', type: 'ref', to: ['characters'], rel: 'held by' },
      { key: 'obtainedIn', label: 'Obtained in', type: 'ref', to: ['beats'], rel: 'obtained in',
        help: 'With a place in "Found at" as well, the item is there during this beat only, and the place has to be one of the beat\'s places.' },
      { key: 'usedIn', label: 'Used in', type: 'refs', to: ['beats', 'puzzles'], rel: 'used in', card: true },
      { key: 'function', label: 'Function', type: 'longtext', help: 'What it does mechanically.' },
      { key: 'combinesWith', label: 'Combines with', type: 'refs', to: ['items'], rel: 'combines with' },
      { key: 'commentary', label: 'Protagonist commentary', type: 'objects', help: 'What the protagonist says or thinks about it.', fields: [
        { key: 'trigger', label: 'When', type: 'select', options: [ o('examine'), o('pickup'), o('use'), o('use-fail', 'Use fails'), o('combine'), o('other') ] },
        { key: 'note', label: 'Note', type: 'longtext' } ] },
      { key: 'designNotes', label: 'Design & build notes', type: 'longtext', help: BUILD_NOTES_HELP },
    ],
  },
  {
    key: 'interactables', prefix: 'obj', singular: 'Interactable', plural: 'Interactables', icon: 'MousePointerClick', hue: 'teal', nav: 'world',
    description: 'Things in a place that the player looks over or uses and that are not an item to pick up or a person: a computer, a tablet, a control panel, a machine, a body, anything to investigate. What the player finds in one is intel whose "Via" names it. What the player can examine, open, read or operate in one is a dialogue tree with it: an exchange looks closer at something, opens or reads something, or uses a control, and gives intel or unlocks a place.',
    bodyLabel: 'Description',
    listDefaults: { groupBy: 'location', facts: ['kind', 'location', 'access', 'function'] },
    fields: [
      { key: 'kind', label: 'Kind', type: 'select', open: true, card: true, options: [
        o('computer'), o('tablet'), o('terminal'), o('control-panel', 'Control panel'), o('machine'), o('container'),
        o('body'), o('scene', 'Scene to look over'), o('other') ] },
      { key: 'location', label: 'Found at', type: 'ref', to: ['locations'], rel: 'found at', card: true,
        help: 'The player can use it in every beat that has this place.' },
      { key: 'portable', label: 'Can be carried', type: 'bool', help: 'A tablet the player takes along. Anything else stays in its place.' },
      { key: 'access', label: 'Access', type: 'text', help: 'What the player needs to get into it: nothing, a password, a keycard.' },
      { key: 'function', label: 'What it does', type: 'longtext', help: 'What the player can do with it.' },
      { key: 'commentary', label: 'Protagonist commentary', type: 'objects', help: 'What the protagonist says or thinks about it.', fields: [
        { key: 'trigger', label: 'When', type: 'select', options: [ o('examine'), o('use'), o('use-fail', 'Use fails'), o('other') ] },
        { key: 'note', label: 'Note', type: 'longtext' } ] },
      { key: 'acts', label: 'In act', type: 'refs', to: ['acts'], rel: 'belongs to act', help: 'The act or acts it belongs to. No beat has to be chosen.' },
      { key: 'designNotes', label: 'Design & build notes', type: 'longtext', help: BUILD_NOTES_HELP },
    ],
  },
  {
    key: 'puzzles', prefix: 'puz', singular: 'Puzzle', plural: 'Puzzles', icon: 'Puzzle', hue: 'sky', nav: 'world',
    description: 'Obstacles the player works through in the environment: the steps, what is required, and what solving it unlocks.',
    bodyLabel: 'Setup',
    listDefaults: { groupBy: 'act', sort: 'story', facts: ['location', 'beat', 'difficulty', 'goal', 'unlocks'] },
    fields: [
      { key: 'location', label: 'Place', type: 'ref', to: ['locations'], rel: 'located at', card: true },
      { key: 'beat', label: 'Beat', type: 'ref', to: ['beats'], rel: 'part of beat', card: true,
        help: 'The puzzle can only be solved during this beat. With no beat it can be solved in any beat that has its location.' },
      { key: 'goal', label: 'Player goal', type: 'text', help: 'What the player is trying to make happen.' },
      { key: 'worldLogic', label: 'World logic', type: 'longtext', help: 'Why this obstacle exists here without a designer. Who built it, what broke, who locked it.' },
      { key: 'steps', label: 'Steps', type: 'objects', fields: [
        { key: 'action', label: 'Action', type: 'text' },
        { key: 'needs', label: 'Needs', type: 'text' },
        { key: 'result', label: 'Result', type: 'text' } ] },
      { key: 'requiresItems', label: 'Requires', type: 'refs', to: ['items', 'interactables'], rel: 'requires',
        help: 'Items the player must hold, and computers or other interactables the player must be able to use.' },
      { key: 'requiresPuzzles', label: 'Requires puzzles', type: 'refs', to: ['puzzles'], rel: 'requires', help: 'Puzzles that must be solved first.' },
      { key: 'unlocks', label: 'Unlocks', type: 'refs', to: ['beats', 'locations', 'items', 'puzzles', 'clues', 'secrets'], rel: 'unlocks', card: true,
        help: 'A location listed here is locked, in the beats that have it, until the puzzle is solved.' },
      { key: 'solution', label: 'Solution', type: 'longtext' },
      { key: 'hints', label: 'Hints', type: 'list', help: 'Diegetic nudges, in order of bluntness.' },
      { key: 'failState', label: 'If the player gets it wrong', type: 'text' },
      { key: 'difficulty', label: 'Difficulty', type: 'select', options: [ o('trivial'), o('easy'), o('medium'), o('hard') ] },
    ],
  },

  {
    key: 'dialogues', prefix: 'dlg', singular: 'Dialogue', plural: 'Dialogues', icon: 'MessagesSquare', hue: 'teal', nav: 'world',
    description: 'A conversation with an NPC, or what the player can do with a computer or other interactable, as a tree of exchanges. In each exchange the player asks, shows an item, recalls a fact, examines, opens or reads something, or uses a control; the response may give an item, a fact or a location.',
    summaryLabel: 'What this conversation is',
    bodyLabel: 'Notes',
    listDefaults: { groupBy: 'character', sort: 'story', facts: ['location', 'beat', 'nodes', 'purpose'] },
    fields: [
      { key: 'character', label: 'With', type: 'ref', to: ['characters', 'interactables'], rel: 'conversation with', card: true,
        help: 'The NPC, or the computer or other interactable.' },
      { key: 'location', label: 'Where', type: 'ref', to: ['locations'], rel: 'takes place at', card: true },
      { key: 'beat', label: 'Available from', type: 'ref', to: ['beats'], rel: 'available from', card: true,
        help: 'With no beat in "Available until", the conversation can be had during this beat only. With no beat here either, it can be had in every beat that has its place.' },
      { key: 'until', label: 'Available until', type: 'ref', to: ['beats'], rel: 'available until' },
      { key: 'purpose', label: 'What the player should come away with', type: 'longtext' },
      { key: 'nodes', label: 'Exchanges', type: 'objects',
        help: 'Each exchange is one thing the player does and how the NPC responds. Intent first; final lines come later.', fields: [
        { key: 'key', label: 'Key', type: 'text', help: 'Short local id (n1, n2…). Other exchanges refer to it in "Follows".' },
        { key: 'follows', label: 'Follows', type: 'text', help: 'Key of the exchange that must happen first. Empty = available at the top level.' },
        { key: 'kind', label: 'Kind', type: 'select', options: [
          o('ask', 'Ask', 'sky'), o('show', 'Show an item', 'butter'), o('recall', 'Recall a fact', 'coral'), o('npc', 'NPC speaks first', 'peach'),
          o('examine', 'Examine', 'lilac'), o('open', 'Open or read', 'teal'), o('use', 'Use a control', 'mint') ] },
        { key: 'prompt', label: 'Player', type: 'text', help: 'What the player asks, shows or brings up.' },
        { key: 'response', label: 'Response', type: 'longtext', help: 'What the NPC says or does in return. What the player learns.' },
        { key: 'requires', label: 'Requires', type: 'refs', to: ['items', 'clues', 'secrets', 'beats', 'puzzles'], rel: 'requires',
          help: 'Items held, facts known, story points passed or puzzles solved before this option appears.' },
        { key: 'gives', label: 'Gives', type: 'refs', to: ['items', 'clues', 'secrets', 'locations'], rel: 'gives',
          help: 'An item handed over, a fact learned, a secret revealed, a location unlocked. A location listed here is locked, in the beats that have it, until this exchange has happened.' },
        { key: 'once', label: 'Only once', type: 'bool' },
        { key: 'note', label: 'Note', type: 'text' } ] },
    ],
  },

  // ───────────────────────────── MYSTERY ─────────────────────────────
  {
    key: 'cases', prefix: 'case', singular: 'Case', plural: 'Cases', icon: 'FolderSearch', hue: 'lavender', nav: 'mystery',
    description: 'An investigation: what appears to have happened, what really happened, the suspects, the key evidence and how it is solved. `parent` puts a case inside a larger one, as one lead or thread of it.',
    summaryLabel: 'What it looks like',
    bodyLabel: 'Notes',
    listDefaults: { sort: 'story', facts: ['question', 'opensIn', 'resolvedIn', 'victims', 'truth'] },
    fields: [
      { key: 'question', label: 'The question', type: 'text', card: true, help: 'What the investigation is trying to answer.' },
      { key: 'parent', label: 'Part of', type: 'ref', to: ['cases'], rel: 'part of', card: true, help: 'A larger case that this one is a lead or thread of.' },
      { key: 'acts', label: 'In act', type: 'refs', to: ['acts'], rel: 'in act', card: true, help: 'The act or acts it belongs to. No beat has to be chosen.' },
      { key: 'opensIn', label: 'Opens in', type: 'ref', to: ['beats'], rel: 'opens in', card: true },
      { key: 'resolvedIn', label: 'Resolved in', type: 'ref', to: ['beats'], rel: 'resolved in', card: true },
      { key: 'victims', label: 'Victims', type: 'refs', to: ['characters'], rel: 'victim' },
      { key: 'client', label: 'Brought by', type: 'ref', to: ['characters', 'factions'], rel: 'brought by', help: 'Who assigns it or asks for it.' },
      { key: 'truth', label: 'What really happened', type: 'longtext', help: 'The true sequence of events, start to finish.' },
      { key: 'culprits', label: 'Responsible', type: 'refs', to: ['characters', 'factions'], rel: 'responsible' },
      { key: 'suspects', label: 'Suspects', type: 'objects', help: 'Everyone the player could reasonably suspect, guilty or not.', fields: [
        { key: 'who', label: 'Who', type: 'ref', to: ['characters', 'factions'], rel: 'suspect' },
        { key: 'motive', label: 'Motive', type: 'text' },
        { key: 'means', label: 'Means', type: 'text' },
        { key: 'opportunity', label: 'Opportunity', type: 'text' },
        { key: 'alibi', label: 'Alibi / their story', type: 'text' },
        { key: 'truth', label: 'The truth about them', type: 'longtext' } ] },
      { key: 'secrets', label: 'Secrets in this case', type: 'refs', to: ['secrets'], rel: 'hides' },
      { key: 'evidence', label: 'Key evidence', type: 'refs', to: ['clues', 'items'], rel: 'needs evidence', help: 'What the player must have to reach the solution.' },
      { key: 'resolution', label: 'How it is solved', type: 'longtext', help: 'The chain of reasoning the player follows, and what they have to do or present.' },
      { key: 'aftermath', label: 'Aftermath', type: 'longtext' },
    ],
  },
  {
    key: 'secrets', prefix: 'sec', singular: 'Secret', plural: 'Secrets', icon: 'KeyRound', hue: 'rose', nav: 'mystery',
    description: 'Hidden truths: what is true, what appears true, who knows, and the beat where the player learns it.',
    summaryLabel: 'The secret, in one line',
    bodyLabel: 'Notes',
    listDefaults: { groupBy: 'scope', sort: 'story', facts: ['revealBeat', 'keptBy', 'truth', 'coverStory'] },
    fields: [
      { key: 'scope', label: 'Scope', type: 'select', open: true, card: true, options: [ o('personal', 'Personal', 'peach'), o('case', 'Case', 'sky'), o('conspiracy', 'Conspiracy', 'lilac'), o('world', 'World', 'sage') ] },
      { key: 'truth', label: 'What is true', type: 'longtext' },
      { key: 'coverStory', label: 'What appears true', type: 'longtext', help: 'What the player and the world believe before the reveal.' },
      { key: 'keptBy', label: 'Kept by', type: 'refs', to: ['characters', 'factions'], rel: 'kept by' },
      { key: 'knownBy', label: 'Also known to', type: 'refs', to: ['characters', 'factions'], rel: 'known to' },
      { key: 'revealBeat', label: 'Revealed in', type: 'ref', to: ['beats'], rel: 'revealed in', card: true },
      { key: 'revealMethod', label: 'How it comes out', type: 'longtext' },
      { key: 'impact', label: 'Impact', type: 'longtext', help: 'What the reveal changes for the player and the story.' },
    ],
  },
  {
    key: 'clues', prefix: 'clue', singular: 'Clue', plural: 'Clues', icon: 'Search', hue: 'coral', nav: 'mystery',
    description: 'Evidence and facts the protagonist can acquire. A clue points to one or more secrets. Acquired clues can be recalled in dialogue.',
    bodyLabel: 'Notes',
    listDefaults: { groupBy: 'pointsTo', sort: 'story', facts: ['kind', 'subtlety', 'foundAt', 'firstReading', 'trueMeaning'] },
    fields: [
      { key: 'pointsTo', label: 'Points to', type: 'refs', to: ['secrets'], rel: 'points to', card: true },
      { key: 'kind', label: 'Kind', type: 'select', open: true, card: true, options: [
        o('physical'), o('document'), o('data'), o('testimony'), o('behaviour'), o('environmental'), o('absence', 'Absence (something missing)'), o('deduction', 'Deduction (reasoned from other facts)') ] },
      { key: 'subtlety', label: 'Subtlety', type: 'select', card: true, options: [ o('overt', 'Overt', 'coral'), o('noticeable', 'Noticeable', 'butter'), o('subtle', 'Subtle', 'sky'), o('buried', 'Buried', 'slate') ] },
      { key: 'beat', label: 'Available from', type: 'ref', to: ['beats'], rel: 'available from',
        help: 'With a place in "Found at" as well, the clue is there during this beat only, and the place has to be one of the beat\'s places.' },
      { key: 'foundAt', label: 'Found at', type: 'ref', to: ['locations'], rel: 'found at',
        help: 'With no beat in "Available from", the player finds it in the first beat that has this place.' },
      { key: 'via', label: 'Via', type: 'ref', to: ['items', 'interactables'], rel: 'carried by',
        help: 'The item that carries it, or the computer or other interactable it is found in. The player has it once they have the item, or in the first beat where the interactable can be used.' },
      { key: 'source', label: 'Source', type: 'ref', to: ['characters'], rel: 'comes from' },
      { key: 'firstReading', label: 'First reading', type: 'longtext', help: 'What the player takes it to mean when they find it.' },
      { key: 'trueMeaning', label: 'True meaning', type: 'longtext', help: 'What it means once the secret is known.' },
      { key: 'derivedFrom', label: 'Deduced from', type: 'refs', to: ['clues'], rel: 'deduced from', help: 'For a deduction: the facts the player combines to reach it.' },
      { key: 'contradicts', label: 'Contradicts', type: 'refs', to: ['clues'], rel: 'contradicts', help: 'A fact this one exposes as false or incomplete, e.g. evidence against testimony.' },
      { key: 'redHerring', label: 'Red herring', type: 'bool' },
    ],
  },

  // ───────────────────────────── WORLD LOGIC ─────────────────────────────
  {
    key: 'lore', prefix: 'lore', singular: 'Lore fact', plural: 'Lore', icon: 'BookOpen', hue: 'sage', nav: 'logic',
    description: 'Facts about the world: technology, AI, society, law, history. `dependsOn` and `contradicts` relate facts to each other.',
    summaryLabel: 'The fact',
    bodyLabel: 'Detail',
    listDefaults: { groupBy: 'category', facts: ['certainty', 'visibility', 'implications'] },
    fields: [
      { key: 'category', label: 'Category', type: 'select', open: true, card: true, options: [
        o('technology', 'Technology', 'sky'), o('ai', 'AI', 'lilac'), o('mind-body', 'Mind & body', 'rose'), o('society', 'Society', 'peach'), o('economy', 'Economy', 'butter'),
        o('corporate', 'Corporate power', 'coral'), o('law', 'Law & order', 'slate'), o('history', 'History', 'sand'), o('geography', 'City & geography', 'mint'),
        o('culture', 'Culture & language', 'teal'), o('daily-life', 'Daily life', 'sage'), o('other', 'Other', 'slate') ] },
      { key: 'certainty', label: 'Certainty', type: 'select', card: true, options: [
        o('established', 'Established', 'mint'), o('proposed', 'Proposed', 'butter'), o('open', 'Open question', 'lilac') ],
        help: 'Established = decided by the author. Proposed = suggested, awaiting a decision.' },
      { key: 'visibility', label: 'In-world visibility', type: 'select', open: true, options: [ o('common', 'Common knowledge'), o('specialist', 'Specialist knowledge'), o('hidden', 'Hidden') ] },
      { key: 'implications', label: 'Implications', type: 'list', help: 'If this is true, what else must be true?' },
      { key: 'dependsOn', label: 'Rests on', type: 'refs', to: ['lore'], rel: 'rests on', help: 'Facts that must hold for this one to hold.' },
      { key: 'contradicts', label: 'In tension with', type: 'refs', to: ['lore'], rel: 'contradicts', help: 'Facts this one conflicts with. Resolve before locking either.' },
      { key: 'evidence', label: 'Seen in', type: 'refs', to: 'any', rel: 'shown by', help: 'Where the player actually encounters this fact.' },
    ],
  },
  {
    key: 'events', prefix: 'evt', singular: 'Event', plural: 'World timeline', icon: 'CalendarClock', hue: 'teal', nav: 'logic',
    description: 'Dated events: world history, backstory before the game, and events during it.',
    bodyLabel: 'What happened',
    listDefaults: { groupBy: 'track', sort: 'year', facts: ['year', 'when', 'participants', 'location'] },
    fields: [
      { key: 'track', label: 'Track', type: 'select', card: true, options: [ o('world', 'World history', 'sage'), o('backstory', 'Backstory', 'peach'), o('story', 'During the game', 'lavender') ] },
      { key: 'year', label: 'Year', type: 'number', card: true },
      { key: 'when', label: 'When (label)', type: 'text', help: 'Finer or fuzzier than a year: "winter 1871", "night two".', card: true },
      { key: 'sort', label: 'Sort order', type: 'number', help: 'Orders events within the same year.' },
      { key: 'participants', label: 'Involves', type: 'refs', to: ['characters', 'factions'], rel: 'involves' },
      { key: 'location', label: 'Where', type: 'ref', to: ['locations'], rel: 'happened at' },
      { key: 'knownTo', label: 'Who knows', type: 'text' },
      { key: 'causes', label: 'Leads to', type: 'refs', to: ['events', 'beats'], rel: 'leads to' },
      { key: 'learnedIn', label: 'Player learns of it in', type: 'ref', to: ['beats'], rel: 'learned in', help: 'The order things happened and the order the player discovers them are different stories.' },
      { key: 'related', label: 'Related', type: 'refs', to: ['beats', 'secrets', 'lore', 'cases'], rel: 'related to' },
    ],
  },
  {
    key: 'themes', prefix: 'theme', singular: 'Theme', plural: 'Themes', icon: 'Sparkles', hue: 'sand', nav: 'logic',
    description: 'Themes of the story and where each one appears.',
    summaryLabel: 'Statement',
    bodyLabel: 'Notes',
    listDefaults: { facts: ['question', 'motifs'] },
    fields: [
      { key: 'question', label: 'The question it asks', type: 'text', card: true },
      { key: 'motifs', label: 'Motifs', type: 'list', help: 'Recurring images, objects or phrases that carry the theme.' },
      { key: 'expressedIn', label: 'Expressed in', type: 'refs', to: 'any', rel: 'expressed in' },
    ],
  },

  {
    key: 'terms', prefix: 'term', singular: 'Term', plural: 'Glossary', icon: 'Languages', hue: 'teal', nav: 'logic',
    description: 'In-world vocabulary: slang, names, brands, loanwords, jargon.',
    summaryLabel: 'Meaning',
    bodyLabel: 'Notes',
    listDefaults: { groupBy: 'kind', facts: ['language', 'reading', 'usage'] },
    fields: [
      { key: 'kind', label: 'Kind', type: 'select', open: true, card: true, options: [
        o('slang', 'Slang'), o('jargon', 'Jargon'), o('name', 'Name'), o('place', 'Place name'), o('brand', 'Brand'), o('loanword', 'Loanword'), o('title', 'Title / rank'), o('other', 'Other') ] },
      { key: 'language', label: 'Language', type: 'text', card: true },
      { key: 'reading', label: 'Reading / pronunciation', type: 'text' },
      { key: 'usage', label: 'Usage', type: 'longtext', help: 'Who says it, in what register, with an example of use.' },
      { key: 'refersTo', label: 'Refers to', type: 'refs', to: 'any', rel: 'names' },
    ],
  },

  // ───────────────────────────── WORKSHOP ─────────────────────────────
  {
    key: 'inspirations', prefix: 'insp', singular: 'Inspiration', plural: 'Inspiration', icon: 'Lightbulb', hue: 'butter', nav: 'workshop',
    description: 'Reference works, images, links and notes. `take` lists what to borrow; `avoid` lists what must stay distinct.',
    bodyLabel: 'Notes',
    listDefaults: { groupBy: 'kind', facts: ['creator', 'year', 'take', 'avoid'] },
    fields: [
      { key: 'kind', label: 'Kind', type: 'select', open: true, card: true, options: [
        o('film', 'Film', 'sky'), o('book', 'Book', 'sand'), o('anime', 'Anime / manga', 'rose'), o('game', 'Game', 'mint'), o('art', 'Art', 'lilac'),
        o('music', 'Music', 'teal'), o('image', 'Image', 'peach'), o('link', 'Link', 'slate'), o('note', 'Note', 'butter') ] },
      { key: 'creator', label: 'Creator', type: 'text', card: true },
      { key: 'year', label: 'Year', type: 'number' },
      { key: 'take', label: 'What we take', type: 'list', help: 'Themes, ideas, textures to borrow.' },
      { key: 'avoid', label: 'Keep distinct', type: 'list', help: 'Names and specifics not to copy.' },
      { key: 'appliesTo', label: 'Applies to', type: 'refs', to: 'any', rel: 'inspires' },
    ],
  },
  {
    key: 'questions', prefix: 'q', singular: 'Question', plural: 'Questions', icon: 'CircleHelp', hue: 'lilac', nav: 'workshop',
    description: 'Open questions and decisions, with the reasoning behind each decision.',
    summaryLabel: 'The question',
    bodyLabel: 'Context',
    listDefaults: { groupBy: 'state', sort: 'priority', facts: ['priority', 'decision', 'blocks'] },
    fields: [
      { key: 'state', label: 'State', type: 'select', card: true, options: [ o('open', 'Open', 'butter'), o('leaning', 'Leaning', 'sky'), o('decided', 'Decided', 'mint'), o('deferred', 'Deferred', 'slate') ] },
      { key: 'priority', label: 'Priority', type: 'select', card: true, options: [ o('high', 'High', 'coral'), o('medium', 'Medium', 'butter'), o('low', 'Low', 'slate') ] },
      { key: 'options', label: 'Options', type: 'objects', fields: [
        { key: 'label', label: 'Option', type: 'text' },
        { key: 'pros', label: 'For', type: 'longtext' },
        { key: 'cons', label: 'Against', type: 'longtext' },
        { key: 'branch', label: 'Explored in', type: 'ref', to: ['branches'], rel: 'explored in' } ] },
      { key: 'decision', label: 'Decision', type: 'longtext' },
      { key: 'because', label: 'Because', type: 'longtext' },
      { key: 'blocks', label: 'Blocks', type: 'refs', to: 'any', rel: 'blocks', help: 'Entries that cannot firm up until this is answered.' },
    ],
  },
  {
    key: 'ideas', prefix: 'idea', singular: 'Idea', plural: 'Ideas', icon: 'StickyNote', hue: 'peach', nav: 'workshop',
    description: 'Unsorted ideas. When an idea has been worked into the project, `promotedTo` lists the entries it became and `state` is used.',
    summaryLabel: 'The idea',
    bodyLabel: 'Details',
    listDefaults: { groupBy: 'state', sort: '-createdAt', facts: ['about', 'promotedTo'] },
    fields: [
      { key: 'state', label: 'State', type: 'select', card: true, options: [ o('new', 'New', 'butter'), o('exploring', 'Exploring', 'sky'), o('used', 'Used', 'mint'), o('discarded', 'Discarded', 'slate') ] },
      { key: 'about', label: 'About', type: 'refs', to: 'any', rel: 'about', card: true },
      { key: 'promotedTo', label: 'Became', type: 'refs', to: 'any', rel: 'became' },
    ],
  },
  {
    key: 'requests', prefix: 'req', singular: 'Request', plural: 'Requests', icon: 'MessageSquarePlus', hue: 'teal', nav: 'workshop',
    description: 'Tasks the author has left for an agent. When finished, set `state` to done and describe the work in `response`.',
    summaryLabel: 'The ask',
    bodyLabel: 'Details',
    listDefaults: { groupBy: 'state', sort: '-createdAt', facts: ['targets', 'response'] },
    fields: [
      { key: 'state', label: 'State', type: 'select', card: true, options: [ o('open', 'Open', 'butter'), o('in-progress', 'In progress', 'sky'), o('done', 'Done', 'mint'), o('dismissed', 'Dismissed', 'slate') ] },
      { key: 'targets', label: 'About', type: 'refs', to: 'any', rel: 'about', card: true },
      { key: 'response', label: 'Agent response', type: 'longtext', help: 'Written by the agent: what was done and where.' },
    ],
  },
];

// ───────────────────────────── helpers ─────────────────────────────

// Anything can simply be in an act, with no beat chosen for it. Acts are the acts themselves, a beat has its
// one `act`, and a branch is a version of the whole story, so those three are left out.
for (const c of COLLECTIONS) {
  if (c.key === 'acts' || c.key === 'beats' || c.key === 'branches' || c.fields.some((f) => f.key === 'acts')) continue;
  c.fields.push({ key: 'acts', label: 'In act', type: 'refs', to: ['acts'], rel: 'in act', help: 'The act or acts it belongs to. No beat has to be chosen.' });
}

export const COLLECTION_BY_KEY: Record<CollectionKey, CollectionDef> =
  Object.fromEntries(COLLECTIONS.map((c) => [c.key, c])) as Record<CollectionKey, CollectionDef>;

const BY_PREFIX: Record<string, CollectionDef> = Object.fromEntries(COLLECTIONS.map((c) => [c.prefix, c]));

export const COLLECTION_KEYS: CollectionKey[] = COLLECTIONS.map((c) => c.key);

/** Keys present on every entity, handled by the base editor rather than schema fields. */
export const BASE_KEYS = [
  'id', 'type', 'name', 'summary', 'body', 'status', 'tags', 'branches', 'rationale', 'links',
  'images', 'urls', 'notes', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy',
] as const;

/** Which collection an id belongs to, from its prefix. Undefined if the prefix is unknown. */
export function collectionOfId(id: string): CollectionDef | undefined {
  const i = id.indexOf('-');
  return i > 0 ? BY_PREFIX[id.slice(0, i)] : undefined;
}

export function slugify(text: string): string {
  return text
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 48).replace(/-+$/g, '') || 'untitled';
}

/** A new unique id for a collection, derived from a name. */
export function makeId(type: CollectionKey, name: string, taken: (id: string) => boolean): string {
  const base = `${COLLECTION_BY_KEY[type].prefix}-${slugify(name)}`;
  if (!taken(base)) return base;
  for (let n = 2; ; n++) if (!taken(`${base}-${n}`)) return `${base}-${n}`;
}

const CODE_LETTERS = 'bcdfghjkmnpqrstvwxz23456789'; // no vowels, so a code never spells a word
const CODE_LENGTH = 5;
const CODE_ID = new RegExp(`^[a-z]+-[${CODE_LETTERS}]{${CODE_LENGTH}}$`);

/**
 * A new unique id that says nothing about the entry: the prefix of its collection and a short code.
 * An id made from a name states something, and goes on stating it after the entry has changed.
 */
export function makeCodeId(type: CollectionKey, taken: (id: string) => boolean): string {
  for (;;) {
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i++) code += CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)];
    const id = `${COLLECTION_BY_KEY[type].prefix}-${code}`;
    if (!taken(id)) return id;
  }
}

/** True for an id that makeCodeId could have given out. */
export const isCodeId = (id: string): boolean => CODE_ID.test(id);

export const ID_PATTERN =/^[a-z]+-[a-z0-9]+(?:-[a-z0-9]+)*$/;
