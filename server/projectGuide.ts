// Makes a project folder understandable on its own: an agent that is given only this folder (no
// Plotbadger code, no `badger` command) can read CLAUDE.md and SCHEMA.md and edit the data correctly.
// Where the command is available the guide says to use it, because direct edits skip its check for newer text.
//   SCHEMA.md  generated from shared/schema.ts; rewritten whenever its content would differ
//   CLAUDE.md  written once if missing, then left alone so the author can add her own instructions

import fs from 'node:fs';
import path from 'node:path';
import { describeSchema } from '../cli/help.ts';
import { COLLECTIONS } from '../shared/schema.ts';

const GUIDE = `# How to work on this project

This folder is one Plotbadger project: the planning data for a story. Every entry is a small JSON
file. The Plotbadger app shows these files and updates on screen within a second when one changes,
so the author sees your edits as you make them and can accept or revert each one.

## Instructions from the author

None yet. Add standing instructions for agents working on this project here.

## Layout

\`\`\`
project.json                 title, logline, premise, setting, pillars, constraints
<collection>/<id>.json       one file per entry, e.g. characters/char-anna.json
media/                       images, referenced from entries as "media/<file>"
SCHEMA.md                    every collection and field (generated; do not edit)
.badger/                       history, snapshots, trash: managed by the app, do not edit
\`\`\`

Collections: ${COLLECTIONS.map((c) => c.key).join(', ')}.

## Making changes

Make changes with the \`badger\` commands, run from the Plotbadger folder (two levels up from here):

\`\`\`
./badger status                          what exists, unreviewed changes, the author's latest changes
./badger activity --by author            what the author changed recently
./badger list <collection>               add key=value to filter, e.g. list ideas state=new
./badger get <id>
./badger new <collection> --name "…"
./badger set <id> key=value …            or --file patch.json / --stdin for long text
./badger rm <id>
./badger merge <stays> <goes>            fold the second entry into the first (--dry-run shows what would happen)
./badger unknown "<what is not known yet>" <id> …
./badger check                           consistency report
./badger export <ids…|collection|all>
./badger help                            everything else, with examples
\`\`\`

Add \`-p <name of this folder>\` to choose this project, and \`--as <your name>\` to record who made a
change. In PowerShell the command is \`.\\badger.cmd\`.

\`set\` and \`rm\` check that you are not replacing something the author changed after you last read the
entry with \`get\` or \`export\`. If you would be, nothing is saved and the command prints the author's
current text. Running the same command again then goes through; \`--force\` skips the check.
\`merge\` makes the same check for both entries.

A merge lists the parts that came from both entries and may disagree, and leaves an open request to
review them. \`--no-request\` leaves none.

What is not known yet is part of the project. \`unknown\` records it as an open question (Workshop →
Questions in the app) that holds up the entries named after it, for example
\`./badger unknown "Who sent the letter?" case-the-letter clue-the-envelope\`. Someone or something that
exists but has not been identified has an entry of its own, named as unidentified, so that other
entries can link to it.

\`--task "<what you are doing>"\` (or the \`BADGER_TASK\` environment variable) saves a short label with each
change made through \`./badger\`. Changes made with the same task are listed together on the Review page.
The author reads the task under each group of changes, so write it as a plain sentence that says what you did
and why ("Gave each witness a motive, because the case had no suspects yet"), not as a label of two or
three words.

The app also picks up files edited directly, but those edits skip the check. Edit a file directly only
when a command cannot make the change, or when the Plotbadger tool is not available.

## Rules for the data

- Read \`SCHEMA.md\` before writing. It lists each collection's fields, allowed values, and which
  fields hold references to other entries.
- Entries refer to each other by id: in reference fields, in \`links\`, or as \`[[entry-id]]\` inside
  any text. Use real ids so the app can draw its diagrams and run its checks.
- Only \`id\`, \`type\` and \`name\` are required. Leave out fields that have nothing to say.

When a file is edited directly:

- A file's name is its id: \`<prefix>-<slug>.json\`, lowercase, e.g. \`beat-opening.json\`. Inside,
  \`"id"\` must equal the file name without \`.json\` and \`"type"\` must equal the folder name. An
  id never changes once created.
- Keep files valid JSON (UTF-8, two-space indent). Keep keys you do not recognise.
- Set \`"updatedBy": "agent:<your name>"\` on what you change, and \`"updatedAt"\` to the current
  ISO time.
- To remove an entry, delete its file. The app keeps a copy and the author can bring it back.

## A minimal entry

\`\`\`json
{
  "id": "loc-example",
  "type": "locations",
  "name": "Example place",
  "summary": "One or two sentences.",
  "status": "seed",
  "updatedBy": "agent:claude"
}
\`\`\`
`;

const SCHEMA_HEADER = `# Data schema

Generated by Plotbadger from its schema. Do not edit: it is rewritten when the schema changes.
Read \`CLAUDE.md\` in this folder first.

\`\`\`
`;

/** Writes the two guide files into a project folder. Never throws: a guide is a convenience. */
export function writeProjectGuide(dir: string): void {
  try {
    const schema = `${SCHEMA_HEADER}${describeSchema()}\n\`\`\`\n`;
    const schemaFile = path.join(dir, 'SCHEMA.md');
    const current = fs.existsSync(schemaFile) ? fs.readFileSync(schemaFile, 'utf8') : '';
    if (current !== schema) fs.writeFileSync(schemaFile, schema);
    const guideFile = path.join(dir, 'CLAUDE.md');
    if (!fs.existsSync(guideFile)) fs.writeFileSync(guideFile, GUIDE);
  } catch {
    // read-only folder or similar: the project still works without the guide
  }
}
