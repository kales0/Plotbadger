// Text printed by `badger help` and `badger schema`.

import { COLLECTIONS, LINK_RELS, MATURITY, RATIONALE_KINDS } from '../shared/schema.ts';
import type { CollectionDef, FieldDef } from '../shared/schema.ts';

export const HELP = `Plotbadger: a narrative-planning tool. All planning data is JSON files, one per entry.

USAGE  badger <command> [-p <project>] [--as <your-name>] [--task "<what you are doing>"]
       (bash: ./badger   PowerShell/cmd: badger.cmd)

RUN THE TOOL
  start [--port N] [--open] [--projects-dir D]   build the UI if needed and run the server
  dev                                            server on 4747 + Vite on 5173 (for developing the tool)
  build | typecheck

PROJECTS
  projects                                       list projects
  new-project "<title>" [--slug s]
  demo                                           copy the example project (Red Riding Hood) into your projects
  status                                         counts, unreviewed changes, the author's latest changes,
                                                 open requests, problems
  activity [--by <who>] [--since <when>] [--limit N] [--json]
                                                 recent changes, newest first (50 unless --limit is given)
                                                 --by author: made in the app by the author; --by <name>: by that agent
                                                 --since: 30m, 2h, 3d or an ISO time
  snapshot [label]                               dated copy of the project's data
  requests [--all]                               what the author flagged or asked an agent to do
  done                                           say that you have finished working on the project: the app
                                                 shows the author that you are idle from then on

READ
  guide                                          the short working instructions for agents (the same text as in
                                                 CLAUDE.md and in each project's GUIDE.md)
  schema [collection]                            the data model: collections, fields, allowed values
  list <collection> [key=value …] [--branch b] [--json]   id · name · status · summary; filters such as state=new
  get <id> [--json | --md]                       one entry (readable markdown by default)
  search <text>                                  id · field · snippet
  refs <id>                                      what it refers to and what refers to it
  check [--json]                                 consistency report; exit code 1 if there are errors
  export <id…|collection|all> [--depth N] [--format md|json] [--out file] [--context] [--notes]
                                                 --context adds the project premise ("all" always does)

WRITE  (changes appear live in the tool and are marked for the author's review)
  new <collection> --name "X" [key=value …] [--file data.json] [--stdin]
  set <id> key=value … [--file patch.json] [--stdin] [--force]
  link <from-id> <rel> <to-id> [--note "…"] [--force]
  note <id> "<text>" [--kind suggestion|question|comment]
  picture <id> <image file> [--caption "…"] [--main]
                                                 copies the file into the project's media folder and adds it to
                                                 the entry; --main makes it the picture the lists show
  unknown "<what is not known yet>" [<id> …] [--note "<what is known so far>"]
                                                 an open question, marked as holding up the entries named
  recode [<id> …] [--dry-run]                    gives entries a new id that is a plain code, and moves every
                                                 reference to them; with no id: every entry whose id was made
                                                 from a name. Nothing is marked for review
  rm <id> [--force]                              (a copy is kept in .badger/trash/)
  merge <stays-id> <goes-id> [--dry-run] [--force] [--no-request]
                                                 folds the second entry into the first (same collection): empty fields
                                                 are filled, texts and lists joined, every reference to the second
                                                 entry moved to the first, and the second moved to the trash
                                                 --dry-run prints what would happen and changes nothing
  A merge lists the parts that came from both entries and may disagree, under TO REVIEW, and leaves an open request
  to review them. --no-request leaves none.
  --task "<text>" on any of these is saved with the change (up to 120 characters). Changes by the same agent
  with the same task are listed together on the Review page. BADGER_TASK sets it for every command; --task wins.
  The author reads it under each group of changes: write a plain sentence that says what you did and why.

  set and rm check that you are not replacing something the author changed after you last read the entry with
  get or export (kept per --as name). If you would be, nothing is saved, the exit code is 1 and the author's
  current text is printed. The same command then succeeds when run again. --force skips the check. link makes the
  same check when that link already exists, because it replaces the note on it. merge makes it for both entries.

VALUES
  key=value     JSON if it parses, else text. Fields that hold text always stay text.
                Lists take a JSON array, or ids/tags separated by commas.
  key=null      removes the field
  key+=value    appends to a list            key-=value   removes from a list
  Several can be given at once. --file / --stdin take one JSON object of fields; key=value is applied after it.

EXAMPLES
  badger new characters --name "Mara Voss" role=witness "want=To be left alone" tags=night-shift,docks
  badger set char-k7m2p "summary=Night clerk who saw too much." status=developing
  badger set char-k7m2p "fear=Being recognised" --as writer --task "Give the witnesses motives"
  badger set beat-f4tzn characters+=char-k7m2p next+=beat-h8bkc
  badger set beat-f4tzn next-=beat-h8bkc
  badger link char-k7m2p "is afraid of" char-d9xwq --note "since the fire"
  badger merge char-k7m2p char-p3vgs --dry-run
  badger note char-k7m2p "Why does she stay in the city?" --kind question
  badger picture loc-m6rjd C:/captures/harbour.png --caption "From the pier" --main

LONG TEXT AND NESTED DATA
  Quoting JSON on a command line is fragile (PowerShell strips the double quotes). Write a UTF-8 JSON file instead:
    patch.json:  { "body": "Long **markdown** text with [[char-k7m2p]] mentions.",
                   "rationale": { "seed": "She never reported it.",
                                  "chain": [ { "kind": "because", "text": "Reporting it would expose her." } ] } }
    badger set char-k7m2p --file patch.json
  In bash a quoted heredoc works too:
    ./badger set char-k7m2p --stdin <<'JSON'
    { "want": "To be left alone" }
    JSON

Settings: badger.config.json { "projectsDir", "port", "defaultProject" }, or BADGER_PROJECTS_DIR, BADGER_PORT, BADGER_ACTOR, BADGER_TASK.
Make changes with these commands. The tool also picks up JSON files edited directly, but such edits skip the check
described under WRITE, so they are for changes a command cannot make. "badger schema" lists the fields.`;

function fieldType(f: FieldDef): string {
  const target = f.to ? ` → ${f.to === 'any' ? 'any collection' : f.to.join(' | ')}` : '';
  const shape: Record<FieldDef['type'], string> = {
    text: 'text', longtext: 'long text, markdown', select: f.open ? 'text' : 'one of', tags: 'list of tags', list: 'list of text',
    ref: 'id', refs: 'list of ids', number: 'number', bool: 'true/false', objects: 'list of objects',
  };
  return `${shape[f.type]}${target}`;
}

function fieldLines(f: FieldDef, indent: string): string[] {
  const lines = [`${indent}${f.key} (${fieldType(f)}) — ${f.label}${f.help ? `: ${f.help}` : ''}`];
  if (f.options) lines.push(`${indent}    ${f.open ? 'suggested values (any text is allowed)' : 'values'}: ${f.options.map((o) => (o.label.toLowerCase() === o.value.replace(/-/g, ' ') ? o.value : `${o.value} (${o.label})`)).join(', ')}`);
  for (const sub of f.fields ?? []) lines.push(...fieldLines(sub, `${indent}    `));
  return lines;
}

export function describeCollection(c: CollectionDef): string {
  const lines = [`${c.key}   ids: ${c.prefix}-<code>   files: ${c.key}/${c.prefix}-<code>.json`, `  ${c.description}`];
  if (c.summaryLabel) lines.push(`  summary holds: ${c.summaryLabel}`);
  if (c.bodyLabel) lines.push(`  body holds: ${c.bodyLabel}`);
  for (const f of c.fields) lines.push(...fieldLines(f, '  - '));
  if (c.key === 'beats') lines.push('  - pos ({ "x": number, "y": number }) — Position on the flow canvas, set by dragging. Leave it alone.');
  return lines.join('\n').replace(/^( +)- ( +)/gm, '$1  $2');
}

export const BASE_FIELDS = `EVERY ENTRY has these fields (only id, type and name are required):
  - id (text) — "<prefix>-<code>", given by the tool; a handle that says nothing about the entry; equals the file name without .json
  - type (text) — the collection key; equals the folder name
  - name (text) — display name
  - summary (long text) — one or two sentences
  - body (long text, markdown) — the long version
  - status (one of) — how settled it is; "seed" if absent
${MATURITY.map((m) => `      ${m.value}: ${m.help}`).join('\n')}
  - tags (list of tags)
  - branches (list of ids → branches) — versions of the story it belongs to; absent = in every version
  - rationale (object) — why this is plausible: { "seed": text, "chain": [{ "kind": …, "text": … }] }
${RATIONALE_KINDS.map((k) => `      ${k.value}: ${k.help}`).join('\n')}
  - links (list of objects) — free-form connections: { "to": id, "rel": verb, "note": text }
      common verbs: ${LINK_RELS.join(', ')}
  - images (list of objects) — { "src": "media/<file>" or URL, "caption": text }
  - urls (list of objects) — { "url": text, "title": text, "note": text }
  - notes (list of objects) — discussion: { "id", "author", "at", "kind": comment | suggestion | question, "text", "resolved" }; add with "badger note"
  - createdAt, createdBy, updatedAt, updatedBy — set by the tool

CONNECTIONS come from id fields, links, and [[id]] or [[id|label]] mentions in any text. Store each one once;
the reverse direction is derived ("badger refs <id>" shows both). Extra fields you add are kept.`;

export function describeSchema(): string {
  return [
    `COLLECTIONS: ${COLLECTIONS.map((c) => c.key).join(', ')}`,
    BASE_FIELDS,
    ...COLLECTIONS.map(describeCollection),
  ].join('\n\n');
}
