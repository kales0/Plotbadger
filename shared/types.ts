// Plotbadger — core data types. Shared by server, CLI and client.
// Erasable TypeScript only (no enums / namespaces / parameter properties): Node runs these files directly.

export type CollectionKey =
  | 'acts' | 'beats' | 'branches' | 'scripts' | 'cinematics'
  | 'characters' | 'factions' | 'locations' | 'items' | 'interactables' | 'puzzles' | 'dialogues'
  | 'cases' | 'secrets' | 'clues'
  | 'lore' | 'events' | 'themes' | 'terms'
  | 'inspirations' | 'questions' | 'ideas' | 'requests';

/** How developed an entry is. Every entity has one. */
export type Maturity = 'seed' | 'developing' | 'solid' | 'locked' | 'cut';

export type Hue =
  | 'lavender' | 'peach' | 'mint' | 'butter' | 'sky' | 'rose'
  | 'sage' | 'lilac' | 'coral' | 'teal' | 'sand' | 'slate';

/** One step in a reasoning chain. "because" works backwards from the seed, "therefore" forwards. */
export interface RationaleStep {
  kind: 'because' | 'therefore' | 'but' | 'assume' | 'question';
  text: string;
}

/** Seed + extrapolation. The reasoning that makes an entry plausible in this world. */
export interface Rationale {
  seed?: string;
  chain?: RationaleStep[];
}

/** Free-form typed relationship to any other entity. */
export interface Link {
  to: string;      // entity id
  rel: string;     // e.g. "motivates", "causes", "contradicts", "supports", "foreshadows", "mirrors"
  note?: string;
}

export interface ImageRef {
  src: string;     // "media/<file>" (served at /media/<file>) or an absolute http(s) URL
  caption?: string;
}

export interface WebRef {
  url: string;
  title?: string;
  note?: string;
}

/** Discussion attached to an entity. Agents leave suggestions/questions here instead of overwriting the user's text. */
export interface Note {
  id: string;
  author: string;  // "user" | "agent:<name>"
  at: string;      // ISO timestamp
  kind: 'comment' | 'suggestion' | 'question';
  text: string;
  resolved?: boolean;
}

/** Fields every entity has. Collection-specific fields are described in shared/schema.ts. */
export interface Entity {
  id: string;            // "<prefix>-<slug>", globally unique, equals the file name without .json
  type: CollectionKey;
  name: string;
  summary?: string;      // one or two sentences
  body?: string;         // long-form markdown; may contain [[entity-id]] or [[entity-id|label]] mentions
  status?: Maturity;
  tags?: string[];
  branches?: string[];   // branch ids this entry belongs to. Empty/absent = trunk (shared by every branch)
  rationale?: Rationale;
  links?: Link[];
  images?: ImageRef[];
  urls?: WebRef[];
  notes?: Note[];
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
  [field: string]: unknown;
}

// ---- Typed views of specific collections (cast from Entity where useful) ----

export interface BeatEdge {
  to: string;
  kind?: 'then' | 'causes' | 'option' | 'requires' | 'payoff';
  label?: string;
}

export interface Beat extends Entity {
  type: 'beats';
  act?: string;
  parent?: string;
  weight?: 'core' | 'major' | 'minor' | 'gap';
  order?: number;
  pos?: { x: number; y: number };
  next?: BeatEdge[];
  purpose?: string;
  playerGoal?: string;
  gameplay?: string;
  tone?: string;
  stateChange?: string;
  locations?: string[];
  characters?: string[];
  items?: string[];
  puzzles?: string[];
  reveals?: string[];
  clues?: string[];
  themes?: string[];
  requires?: string[];
  playerBelieves?: string;
  intensity?: number;
  minutes?: number;
}

export interface Branch extends Entity {
  type: 'branches';
  state?: 'exploring' | 'favored' | 'chosen' | 'parked' | 'rejected';
  parent?: string;
  forkBeat?: string;
  color?: Hue;
  premise?: string;
  pros?: string[];
  cons?: string[];
  ending?: string;
}

export interface Act extends Entity {
  type: 'acts';
  order?: number;
  question?: string;
  opensWith?: string;
  endsWith?: string;
}

// ---- Project singleton (<projectsDir>/<slug>/project.json) ----

export interface NamedText { name: string; text: string }

export interface Project {
  title: string;
  icon?: string;           // an image in the project's media folder, shown beside the title
  tagline?: string;
  logline?: string;
  premise?: string;        // markdown
  setting?: string;        // markdown
  tone?: string;
  audience?: string;
  year?: string;
  pillars?: NamedText[];       // creative pillars
  constraints?: NamedText[];   // production / art / design constraints
  guidance?: string[];         // standing rules for agents working on this story
  updatedAt?: string;
  updatedBy?: string;
}

// ---- Server ↔ client ----

/** An agent (or any out-of-app) change the user has not looked at yet. */
export interface ReviewMark {
  id: string;
  kind: 'created' | 'updated' | 'deleted';
  by: string;
  at: string;              // time of the latest unreviewed change
  fields: string[];        // top-level keys that differ from baseline
  baseline: Entity | null; // state before the first unreviewed change (null when created)
  task?: string;           // what the agent said it was doing when it made the latest unreviewed change
}

export interface ActivityEntry {
  entryId: string;
  at: string;
  by: string;
  op: 'create' | 'update' | 'delete' | 'restore' | 'project';
  id: string;
  type?: CollectionKey;
  name?: string;
  fields?: string[];
  task?: string;    // what the agent said it was doing; never set on the user's own changes
}

export interface HistoryEntry extends ActivityEntry {
  before: Entity | null;
  after: Entity | null;
}

export interface LoadProblem {
  file: string;     // path relative to the project dir
  message: string;
}

/** One planning project = one folder under the projects dir. */
export interface ProjectInfo {
  slug: string;        // folder name, used in URLs and CLI (-p <slug>)
  title: string;
  icon?: string;
  tagline?: string;
  dir: string;         // absolute path of the project folder
  entityCount: number;
  updatedAt?: string;
}

export interface BadgerState {
  slug: string;
  project: Project;
  entities: Entity[];
  review: Record<string, ReviewMark>;
  problems: LoadProblem[];
  projectDir: string;  // absolute path, shown in the UI so the user can point agents at it
  presence?: AgentPresence[]; // added by the server; agents at work on the project (shared/presence.ts)
}

export type AgentKind = 'claude' | 'codex' | 'other';

/** A subagent of an agent that is at work on the project. */
export interface AgentHelper {
  description: string;     // the short description it was started with
  working: boolean;        // its own log was written a moment ago
}

/** An agent that is working on the project now, or was a few minutes ago. */
export interface AgentPresence {
  key: string;             // stable for as long as the agent is listed
  name: string;            // the --as name, or the kind of agent when it gave none
  kind: AgentKind;
  state: 'working' | 'idle';
  task?: string;           // what it said it is doing (--task)
  last: string;            // what its latest command did, in plain words
  entry?: string;          // the id of the entry that command worked on, when it worked on one
  at: string;              // when that command ran
  idleSince?: string;      // only when idle: its last sign of life
  subagents: AgentHelper[];
}

export type ServerEvent =
  | { type: 'entity'; op: 'upsert'; entity: Entity; by: string; at: string }
  | { type: 'entity'; op: 'delete'; id: string; by: string; at: string }
  | { type: 'project'; project: Project; by: string; at: string }
  | { type: 'review'; review: Record<string, ReviewMark> }
  | { type: 'activity'; entry: ActivityEntry }
  | { type: 'problems'; problems: LoadProblem[] }
  | { type: 'presence'; agents: AgentPresence[] }
  | { type: 'reload' }
  | { type: 'hello' };

export interface SnapshotInfo { name: string; at: string; label?: string; files: number }

// ---- Checks (shared/checks.ts) ----

export interface CheckIssue {
  severity: 'error' | 'warn' | 'info';
  code: string;          // stable machine id, e.g. "broken-ref"
  title: string;         // short human label for the rule
  message: string;       // specific to this instance
  ids: string[];         // entities involved (first one is the primary)
}
