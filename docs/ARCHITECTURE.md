# Architecture

Plotbadger is a small local server plus a browser client over a folder of JSON files.

```
plotbadger/
  badger, badger.cmd        launchers -> cli/badger.ts
  shared/                   data contract and pure logic, used by server, CLI and client
  server/                   node:http server, file store, history, review marks, snapshots
  cli/                      the `badger` command
  src/                      React client
  examples/                 the demo project
  projects/                 your projects (ignored by git)
```

Node 22.18 or newer runs the `.ts` files directly by stripping types. That is why relative imports
carry their real extension (`./thing.ts`), type imports use `import type`, and there are no enums,
namespaces or parameter properties anywhere, client included.

## Data

A project is a folder: `projects/<slug>/`.

```
project.json                  title, logline, premise, setting, pillars, constraints
<collection>/<id>.json        one entry per file
media/                        images, referenced as "media/<file>"
CLAUDE.md, SCHEMA.md          guide for agents; SCHEMA.md is regenerated from the schema
.badger/                      activity.jsonl, history/<id>.jsonl, review.json, state.json,
                              reads.json, trash/, snapshots/
```

- Ids are `<prefix>-<slug>` (`char-anna`); the prefix identifies the collection and the id equals
  the file name. Ids do not change.
- `shared/types.ts` defines the base `Entity` (name, summary, body, status, tags, branches,
  rationale, links, images, urls, notes, timestamps). `shared/schema.ts` declares each collection's
  own fields. Unknown keys are preserved.
- **Open choices.** A select field marked `open` treats its options as suggestions: any text is stored
  as typed, and is offered on other entries for as long as an entry of the project uses it.
- **Connections are derived, never stored twice.** `buildIndex` in `shared/graph.ts` reads ref
  fields, free-form `links`, and `[[id]]` mentions in any text, and yields outgoing and incoming
  edges. Backlinks, diagrams, checks and export all use it.
- **Branches.** An entry whose `branches` lists a branch exists only in that version of the story;
  an entry with none is shared. `inBranch` decides visibility for the active branch.
- **Reasoning.** `rationale = { seed, chain: [{ kind, text }] }` with kinds because, therefore,
  but, assume, question.

Other pure modules in `shared/`:

| File | What it does |
|---|---|
| `validate.ts` | Shape checks for a file; a file that fails is reported and skipped, the last good version stays loaded |
| `checks.ts` | The consistency rules (`CHECK_RULES` lists them) |
| `access.ts` | Which locations the player can go to in each beat: the beat's own `locations` and everything inside them. A moment without any uses those of the beat it is part of |
| `playthrough.ts` | Simulates the game in telling order: what can be obtained, said and solved at each beat, which of the beat's places are still locked (a puzzle unlocks them, or an exchange gives them), and what blocks progress |
| `merge.ts` | Folds entries into another of the same collection: the merged entry, the changes to every entry that referred to them, and the parts that may disagree |
| `options.ts` | The choices of a select field, including custom values in use, and their labels |
| `export.ts` | Entries to Markdown or JSON, with optional connected entries and project context |

## Server

`server/index.ts` is plain `node:http`, bound to `127.0.0.1`. It serves `dist/` and a JSON API under
`/api/p/<slug>/…` (state, entities, project, media, history, review, snapshots, exports), plus a
server-sent-events stream per project.

`server/projectStore.ts` holds one project in memory and is shared by the server and the CLI:

- API writes are atomic (temp file, then rename), stamped, logged to history and activity, and
  broadcast.
- A recursive file watcher picks up edits made outside the app. Those count as external changes:
  logged, broadcast, and given a **review mark** whose baseline is the state before the first
  unreviewed change, so several edits add up to one diff. Accepting clears the mark; reverting
  writes the baseline back.
- An agent can say what it is doing: `--task` or `BADGER_TASK` in the CLI, the `x-badger-task` header over
  HTTP. The text is stored on the activity and history entries and, for the latest unreviewed change, on
  the review mark. Direct file edits have none, and the user's own changes neither set nor clear it. The
  Review page groups by session (one author and one task, or without a task one author's changes with no
  gap over 30 minutes) or by story part, agent, collection or time (`src/views/review/groups.ts`).
- `.badger/state.json` records a content hash per entry, and a lock file makes the server and CLI
  take turns, so one change is logged exactly once however it arrived. Edits made while nothing was
  running are picked up at the next start.
- Merging (`merge` and `undoMerge`, `POST merge` and `POST merge/undo`) writes the plan from `shared/merge.ts` in
  one transaction: the staying entry, every entry with a re-pointed reference, the project file and, when both
  entries contributed parts that may disagree, a request to review them. Everything is validated first, and if a
  file cannot be written the ones before it are put back. The folded entries go to the trash. What a merge changed
  is kept in memory for the newest 20 merges, so the app's Undo restores the earlier content and review marks. It
  is refused if a field the merge changed has been edited since.
- Deleting moves the file to `.badger/trash/`. A snapshot of the project is taken about once a day
  (newest 40 kept, images excluded).

`server/selftest.ts` starts a server on a temporary folder and exercises the API, the watcher,
review, history, media, snapshots and the CLI end to end.

## CLI

`cli/badger.ts`. `badger help` lists everything. It works on the files through `ProjectStore`, so
it needs no running server; if one is running, its watcher picks the change up. CLI writes are
always attributed to an agent (`--as <name>`), so they always go to review.

`.badger/reads.json` records when each agent last read an entry in full (`get`, `export`) or was shown
single fields of it (`requests`, a refused command). `set`, `rm` and `merge` pass `guard` to the store, which
compares that with the author's latest change to each affected field in the entry's history and throws
`UnreadChangeError` instead of saving when the author's change is newer; `--force` leaves the guard off.
`link` is guarded only when it replaces an existing link. Changes over HTTP and direct file edits are not
checked.

## Client

React, zustand, hash routing (`#/<slug>/<view>[/<arg>]?sel=<id>`), plain CSS.

| Folder | What is in it |
|---|---|
| `src/lib` | API client, store (kept in sync over SSE), router, story focus, the Changes switch, scale, theme, preferences |
| `src/ui` | Design-system components |
| `src/entity` | Schema-driven entry UI: the read-first `EntitySheet`, field editors, pickers, images, reasoning, history |
| `src/canvas` | The canvas kit every node-and-line view is built on (React Flow, themed) |
| `src/story` | Story spine, cinematics helpers, focus actions |
| `src/shell` | Sidebar sections, tab bar, top bar, command palette, drawer |
| `src/views` | One folder per view; `registry.tsx` places each in a section |

`src/ui/README.md` is the catalogue of components, hooks and CSS classes to build views with.

An entry expanded in place (`EntitySheet`) shows everything written in it and every entry it is connected to, each
with its summary. A connected entry opens there into its own sheet, one level deep (`src/entity/Connections.tsx`).
The side panel is optional: it adds the change history, the form with every field, and actions such as duplicating
and deleting. A view that leaves the connections out of a sheet has to list them itself.

An entry can be in an act through its `acts` field without being on a beat. `src/story/loose.ts` works out which entries
each act holds that way, and which story entries are in no act and no beat; the outline and the dashboard list them. An
act's `looseOrder` keeps the order they were dragged into. It is marked `arranges` in the schema, which means it is not
a connection and is left out of the entry sheet. Dragging on the outline, beats included, only adds to a list of moves
in the page (`src/views/outline/staging.ts`). The moves are played over the current data to draw the outline and to
work out what Apply writes, so edits made elsewhere in the meantime are kept. Dropping an entry on a beat fills the
field that `attachmentOf` finds in the schema. The outline's tabs only choose which part of it is drawn, and dropping
something on a tab (`src/views/outline/tabs.ts`) adds a move to the same list. `guardLeaving` in `src/lib/router.ts`
lets a page with something unsaved ask before the address changes to another page or project.

The Changes switch in the top bar shows unreviewed changes on every page. `src/views/review/changed.ts` reads the review
marks: which entries are new or changed, how many were deleted, and which fields of an entry differ from the mark's
baseline. The results are cached per mark, so rows only look them up. `useViewFocus` in `src/lib/focus.ts` combines the
switch with the story focus, and pages sort and fade by that; where the order means something (beats in the outline, the
layout of a diagram) the switch only fades. `EntitySheet` marks each changed field with the parts in `src/entity/Changes.tsx`.
Putting back one field is an ordinary change by the author that writes the baseline's value; the server drops the mark
once nothing differs any more. "Accept these" covers the entries whose `ReviewDot` is on the page at that moment
(`src/lib/changes.ts`), so it follows filters, tabs and folded groups without the pages having to report anything.

Conventions in the client:

- Every colour and size comes from `src/styles/tokens.css`; both themes are defined there.
  Everything is in rem, so the interface scales.
- Four font sizes, plus one for the dashboard title.
- Entry fields may be missing or the wrong type (files can be edited by hand); views read them
  defensively and never crash on bad data.

## Adding things

- **A field:** add it to the collection in `shared/schema.ts`. The editor, lists, filters, export
  and `SCHEMA.md` follow.
- **A collection:** add its key to `CollectionKey` in `shared/types.ts` and a definition in
  `shared/schema.ts`. It gets a list page and appears in its section's "More" menu; give it a tab in
  `src/views/registry.tsx` if it deserves one.
- **A consistency rule:** add it to `CHECK_RULES` and the relevant function in `shared/checks.ts`,
  and a case to the fixture in `server/selftest.ts` (the test asserts every rule fires).
- **A view:** a default-exported component in `src/views/<name>/`, registered in `registry.tsx`.

## Developing

```bash
npm install
npm run demo        # example project
npm run dev         # server on 4747, Vite with hot reload on 5173
npm run typecheck
npm test            # server + CLI end to end, merging, the playthrough simulation, review grouping, changes shown in place, and moves on the outline
npm run build
```

Open http://localhost:5173 while developing; `npm start` serves the built app on 4747 instead.

- Relative imports carry their extension, type imports use `import type`, and there are no enums
  or namespaces: Node has to be able to strip the types.
- No runtime dependencies in `server/`, `cli/` or `shared/`.
- Fields belong in `shared/schema.ts`; do not special-case a collection in a view when the schema
  can express it.
- Data safety comes first: writes are atomic, unknown keys are kept, and nothing is deleted without
  a copy in the project's trash.
- Example content goes in `examples/`.
