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
CLAUDE.md                     the author's own instructions for agents; written once, never rewritten
GUIDE.md, SCHEMA.md           how to work on the project, and every field; both generated and kept current
AGENTS.md                     one line that sends other agents to CLAUDE.md
.badger/                      activity.jsonl, history/<id>.jsonl, review.json, state.json,
                              reads.json, presence/, trash/, snapshots/
```

- Ids are `<prefix>-<code>` (`char-k7m2p`); the prefix identifies the collection and the id equals
  the file name. The code is five random characters and says nothing about the entry, so an agent has
  nothing to misread and an id cannot go out of date when the entry is edited. `badger recode` gives
  the entries of an older project such ids and moves every reference, in the entries and in
  `.badger/` (history, review marks, activity); `.badger/ids.json` keeps old id -> new id, and a
  command given an old id names the new one. `BADGER_IDS=names` makes ids from names, as earlier
  versions did; the self-test runs that way.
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
| `presence.ts` | The heartbeat a command leaves, and what it did in plain words ("Changed The forest") |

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
  gap over 30 minutes) or by story part, agent, collection or time (`src/views/review/groups.ts`). Inside a
  session the changes are in story order: the acts, the beats as the story tells them, then the other
  collections by name.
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

## What agents are told

The working instructions for an agent exist once, in `cli/agentGuide.ts`: what to read first, the commands, what
to add to every command, what the commands look after, how to record what is not known, the rules for the data,
and how to edit a file by hand. That text is used in two places and nowhere else:

- the root `CLAUDE.md`, between two marker lines. `badger guide --write` brings it up to date, and
  `server/selftest.ts` fails when it is not.
- `GUIDE.md` in every project folder, rewritten by `server/projectGuide.ts` whenever it would differ.

`badger help` is the full reference for every command and flag. A project's own `CLAUDE.md` belongs to the
author: it is written once, with a place for the author's instructions, and never rewritten. Change the wording
of an instruction in `cli/agentGuide.ts`, not in a copy.

## Agents at work

The sidebar shows a sign while an agent is working on the open project. The server works that out from two things.

- **Heartbeats.** Every `badger` command that opens a project, reading or writing, ends by leaving
  `.badger/presence/<agent>.json` (`server/heartbeat.ts`): the `--as` name, the task, the command, the entry it worked
  on and whether it went through, the time, and what the agent's shell says about it. Claude Code sets `CLAUDECODE`,
  `CLAUDE_CODE_SESSION_ID` (a subagent has its parent's) and `CLAUDE_PID`; Codex sets `CODEX_SESSION_ID` (shared by a
  session and its subagents) and `CODEX_THREAD_ID`. There is one file per session, replaced by each command with a
  rename and without the project lock. It is bookkeeping: no entry, no change to review, no history, and `.badger/`
  is not part of snapshots or exports. The store's watcher tells the server when one changes.
- **The agent's own session log**, so the sign stays on while the agent thinks between commands
  (`server/presence.ts`). Claude Code: `<home>/.claude/projects/<folder>/<session>.jsonl`, with subagents in
  `<session>/subagents/agent-<id>.jsonl` and an `agent-<id>.meta.json` (description, finished) beside each. Codex:
  `<home>/.codex/sessions/<yyyy>/<mm>/<dd>/rollout-<time>-<thread>.jsonl`, whose first line names the thread, its
  session, its working folder and, for a subagent, the thread that started it; a turn ends with a `task_complete`
  line. A heartbeat with a session id leads straight to the log. One without is given the newest log, written within
  `MATCH_MS` before the command, of a session whose working folder holds the project folder or the app, or lies in one.

These logs are the user's private files. Only these are taken from them: which session a log belongs to, when it was
last written, whether its turn has ended or is still open, and the short description of each subagent. That takes
modification times, the first and the last line of a Codex log, a Claude subagent's meta file, and from the end of a
Claude log the kind of its last message and why the model stopped (a message that calls a tool, or one from the user,
leaves the turn open, so a long command or a long thought still counts as work for up to `ENGAGED_MS`; a message the
model ended on its own closes it). What a message says is never looked at. No log is read whole, nothing from one is
written, printed or sent anywhere but to the browser on this machine, and nothing is looked at while no heartbeat is
recent.

The windows are constants in `server/presence.ts`. An agent is **working** while its heartbeat, its log or a
subagent's log is at most `WORKING_MS` old (90 seconds) and its log does not end with a closed turn; otherwise it is
idle. An agent that runs `badger done` is idle from that command on, until its next command. It leaves the list when nothing has been written for `IDLE_DROP_MS` (5 minutes), when its last command on this
project is older than `ENGAGED_MS` (10 minutes: a long session moves on to other work, and its log does not say what
that work is about), or as soon as its process is gone. While anyone is listed the server looks every `POLL_MS`
(3 seconds); otherwise it does nothing until the next heartbeat.

The list (`AgentPresence[]` in `shared/types.ts`) is part of `GET state` and is sent as a `presence` event only when
it changes. `src/shell/AgentPresence.tsx` draws the sign, and its `AgentSign` is the only part that decides how it looks: the busy
badger (`BusyBadger.tsx`, a canvas painted by `busyBadgerArt.ts`) with what the agents do coming up as its thoughts.
`thoughts.ts` shows them one at a time, cuts a long one at a word, and leaves out the oldest when they come in faster
than they can be read.

`agentFeed.ts` writes down what the agents do for as long as the project stays open: an agent starting, its task,
what each command did, each helper it starts, and its stopping. The badger thinks those lines, and a click on it opens
all of them in a full view over the page (`AgentFeedView.tsx`), newest first, beside the list of agents; a line
about an entry shows it as a chip that leads to it (`entry` on `AgentPresence`). The badger is
drawn once an agent has worked on the project since it was opened: writing while one is at work, lying asleep on its
journal when the last one has finished or gone quiet, with the name of the agent that worked last under it, awake
again when one starts. It stays, asleep, for as long as the page is open, also after the server has dropped the
agent from its list. Before an agent has worked nothing is drawn.

## Client

React, zustand, hash routing (`#/<slug>/<view>[/<arg>]?sel=<id>`), plain CSS.

| Folder | What is in it |
|---|---|
| `src/lib` | API client, store (kept in sync over SSE), router, the page an entry lives on (`home.ts`), story focus, the Changes switch, scale, theme, preferences, toasts |
| `src/ui` | Design-system components |
| `src/entity` | Schema-driven entry UI: the read-first `EntitySheet`, field editors, pickers, images, reasoning, history |
| `src/canvas` | The canvas kit every node-and-line view is built on (React Flow, themed) |
| `src/story` | Story spine, cinematics helpers, entries in an act without a beat, the entries that are a beat's own, focus actions |
| `src/shell` | Sidebar sections, tab bar, top bar, command palette, the full view of an entry, the agents' feed |
| `src/views` | One folder per view; `registry.tsx` places each in a section. The Flow page is `outline/`, the Beats page is `walkthrough/` |

`src/ui/README.md` is the catalogue of components, hooks and CSS classes to build views with.

**An entry opens in place, or in a full view over the page. There are no side panels.** On a list page, the Beats page, the Places page, the dashboard and the Checks
a row or card slides open into the entry itself. It is drawn with `EntitySheet`, which shows everything written in the
entry and every entry it is connected to, each with its summary. The connections stand in two stacks where there is room for them side by side, and
a connected entry opens there into its own sheet, one level deep (`src/entity/Connections.tsx`). `src/entity/inPlace.ts`
holds the context that says where a click on another entry's name goes. A sheet that is open on a page and lists its own
connections sets it, so a chip, a mention in the text, a dot on the story line or a neighbour in the picture opens that
entry among the connections listed there. A part of a page that can show some entries itself sets it too (the Timeline, the
Lore page, a place on the Places page, the full views of the Mystery board, the Puzzles chart, the Flow canvas and Connections).
Where nothing sets the context, a name leads to the entry on its own page.

A diagram page has no row to open an entry under, so there a click on a card slides what the page has to say about it
up over the whole stage (`src/canvas/Dock.tsx`; the Flow canvas and Connections open it on Read or a double click,
because a plain click there picks a card). "Open full view" in an entry's menu does the same over any page with the
whole entry (`?sel=`, `src/shell/DetailDrawer.tsx`); a name read there opens there, with Back to the entry before.
Each full view has Back and Close, closes on Escape, and is one step in the browser's history, so the Back button
returns to the page under it and closing it leaves the history as it was (`holdOverlay` and `closeEntity` in
`src/lib/router.ts`). The sheet ends with a small picture of the entry among
its neighbours (`src/entity/Neighbourhood.tsx`, drawn by `src/views/graph/MiniGraph.tsx` only while it is on screen) and
a folded History. A host leaves these out with the `omit` keys `'picture'` and `'history'`, and a sheet opened under
another entry's connections has neither. The full view of an entry shows the same sheet under the entry's picture and
adds the form with every field. A view that leaves the connections out of a sheet has to list them itself.

`homeOf(entity)` in `src/lib/home.ts` gives the page an entry lives on and the query that opens it there: a beat on the
Beats page, a place on the Places page, a conversation on Dialogue trees (which takes it from the path, `dialogue/<id>`),
anything else on its list page. A beat or place that
is cut or belongs to another branch only goes to its list page, which has those too. `showOnPage(entity)` goes there.
Search and "Show on its page" in an entry's menu use it. The queries a page reads from the address:

| Query | Page | What it does |
|---|---|---|
| `sel=<id>` | any | Opens the full view of the entry over the page |
| `open=<id>` | a list page (`c/<collection>`) | Unfolds the entry's group, opens its row and scrolls to it, even where a filter or the search would hide it |
| `open=<id>` | Beats (`walkthrough`) | Opens the row or picture of one of the selected beat's entries and scrolls to it |
| `beat=<id>` | Beats, Flow (`outline`) | Selects the beat on Beats; scrolls to its card on Flow and highlights it |
| `place=<id>` | Map (`map`) | Opens the place's row on the Places tab |
| `session=<key>` | Review (`review`) | Shows the list by session with that session unfolded, for this visit only; the saved grouping and filter stay as they were |

`open`, `place` and `session` are taken out of the address once the page has acted on them, so the same link works a
second time.

An entry can be in an act through its `acts` field without being on a beat. `src/story/loose.ts` works out which entries
each act holds that way, and which story entries are in no act and no beat; the Flow page and the dashboard list them. An
act's `looseOrder` keeps the order they were dragged into. It is marked `arranges` in the schema, which means it is not
a connection and is left out of the entry sheet. A cinematic is on one beat at most, and `beatOfCinematic` in
`src/story/cinematics.ts` says which: the beat it names, or, for one that plays the first time the player enters a place,
the first beat in telling order that is set at that place (`enteringBeat` in `src/story/loose.ts`). Every page that puts
cinematics on beats reads `useCinematics().byBeat`, so they agree, and such a cinematic is not listed as unassigned.

Dragging on the Flow page, beats included, only adds to a list of moves in the page (`src/views/outline/staging.ts`).
The moves are played over the current data to draw the page and to work out what Apply writes, so edits made elsewhere
in the meantime are kept. Dropping an entry on a beat fills the field that `attachmentOf` finds in the schema. The tabs
only choose which part of the story is drawn, and dropping something on a tab (`src/views/outline/tabs.ts`) adds a move
to the same list. `guardLeaving` in `src/lib/router.ts` lets a page with something unsaved ask before the address
changes to another page or project.

The Changes switch in the top bar shows unreviewed changes on every page. `src/views/review/changed.ts` reads the review
marks: which entries are new or changed, how many were deleted, and which fields of an entry differ from the mark's
baseline. The results are cached per mark, so rows only look them up. `useViewFocus` in `src/lib/focus.ts` combines the
switch with the story focus, and pages sort and fade by that; where the order means something (beats on the Flow page,
the layout of a diagram) the switch only fades. `EntitySheet` marks each changed field with the parts in `src/entity/Changes.tsx`.
Putting back one field is an ordinary change by the author that writes the baseline's value; the server drops the mark
once nothing differs any more. "Accept these" covers the entries whose `ReviewDot` is on the page at that moment
(`src/lib/changes.ts`), so it follows filters, tabs and folded groups without the pages having to report anything.

`src/story/changedInside.ts` holds one rule for which entries are a beat's own: the ones the Beats page has a picture or
a row for, without what is only carried along from an earlier beat. `useChangedInside(beatId)` counts those with an
unreviewed change. The Flow cards, the list of beats on the Beats page and the beats list page show that number as
"N changed inside", and `viewFocus` uses the same rule to keep such a beat from fading while the switch is on.

The sidebar's problem count is the number of errors the Checks page lists. `AlertsProvider` in `src/shell/sections.ts`
works it out once for the whole frame, and `useAlertCounts` only reads it.

`src/views/mystery/routing.ts` is pure geometry for lines that pass through columns of cards without running behind a
card: `passColumns` finds the way of each line, over or under what stands in it, and `through` and `bow` turn that into
curves. The mystery board, the lore map and the timeline share it.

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
npm test            # server + CLI end to end, merging, the playthrough simulation, review grouping, changes shown in place, and moves on the Flow page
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
