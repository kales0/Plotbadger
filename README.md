<p align="center"><img src="docs/social-preview.jpg" alt="Plotbadger: a story planning board for games" width="900"></p>

Plotbadger is a planning tool for game stories. It runs on your own computer and keeps each project
as a folder of plain files.

- An AI agent such as Claude Code can work on the story with you. Its changes appear in the app
  about a second after it makes them, and are marked so you can see what changed and undo any of it.
- The plot, characters, places, items, puzzles, dialogue, clues and lore of a game are kept in one
  project and linked to each other, and are shown as flow diagrams, outlines, timelines and trees.
- It steps through the story beat by beat as a player would and reports problems, such as an item
  the player cannot reach yet or a secret that no clue points to.

<p align="center">
  <img src="docs/screenshots/story-flow.jpg" alt="The Flow page: a pacing strip, then each act with its beats as cards joined by lines" width="900">
</p>

## Working with AI agents

Plotbadger is designed to be used alongside a coding agent such as Claude Code, or any other tool
that can run commands on your computer. You describe what you want in conversation, the agent writes
the entries, and you read and review them in the app.

- Agents make changes with the `badger` command line, which has commands for listing, reading,
  creating, editing, checking and exporting entries.
- Before a command replaces or deletes something, it checks whether you changed it after the agent
  last read it. If you did, the command saves nothing and shows the agent your current text.
- An agent can list what you changed recently with `./badger activity --by author`.
- Each entry is stored as its own JSON file. The app watches the project folder and shows a change
  about a second after the file is saved, including when a file is edited directly. Direct edits
  skip the check described above, so they are meant for changes that a command cannot make.
- Changes made by an agent take effect straight away and are marked as unreviewed. Reviewing is
  optional: an unreviewed change is a marker, and nothing is held back until you approve it.
- The Review page describes each change in plain language and groups the changes by working
  session or by act. An agent can name the task it is working on, and that name becomes the
  heading of its group. Inside a session the changes are listed in story order, so a session that
  wrote a whole act is read from its first beat to its last. You can accept or revert a whole
  group, or a single change.
- Every project folder contains a `CLAUDE.md` file, where you write your own instructions for agents
  (it is yours and is never rewritten), a generated `GUIDE.md` that tells an agent how the files and
  the commands work, and a generated `SCHEMA.md` that lists every kind of entry and field. The
  working instructions exist once in the code and are copied from there, so an agent reads the same
  thing wherever it starts.
- You can flag an entry for an agent while you read, with a note if you want one, and an agent can
  list what you flagged with `./badger requests`.

You can also review changes while you read any page. When you turn on the Changes switch in the top
bar, new and changed entries come first in the lists, a closed row names the fields that changed,
and an opened entry shows each changed text against what it replaced, with a way to put back a
single field. A beat that did not change itself says how many of the entries on it did. A bar at the
bottom of the page accepts the changes listed there. The dashboard lists what is waiting on you: open
requests and questions with the entries they are about, gaps in the story, pieces that have no place
in it yet, and the sessions of work you have not reviewed. A click on a session opens the Review page
at that session.

To use an agent, install Plotbadger as described under [Quick start](#quick-start), open the agent
in the Plotbadger folder or in a single project folder, and describe what you want. For example:

> Add a character for each of the three suspects in my notes below, and link them to the case.

## Features

### Flow

The Flow page shows the shape of the story. Each act lists its beats as cards joined by lines, in
the order they are told. The cards fill the width of the page and continue on further rows, and the
line curves round from the end of one row to the start of the next. A card shows the beat's picture,
or the picture of the place it happens in, with its name, its summary, and the places, characters
and other entries it involves. A line carries a word such as "causes" or "alternative" when two
beats are tied by more than their order. You can rename a beat and edit its summary on the card,
unfold its moments, drag it to another place or another act, and add a beat or a gap, which is a
placeholder for a part you have not worked out yet.

A beat is read and worked on in full on the Beats page. A click on a card's picture opens the beat
there, and a click on one of the entries named on the card opens the beat with that entry's row
already open. While the Changes switch is on, a card says how many of the entries on its beat have
changed.

A pacing strip across the top charts the intensity and estimated length of each beat. When the story
is too long to fit the strip, a small map of the whole story sits above it and frames the part the
strip shows. Read shows the whole story as plain text. A row of tabs lets you show the whole story,
a single act, or only the unassigned entries, which are in no act and on no beat. The All and
Unassigned tabs stay at the two ends of the row while the acts between them scroll. On the All tab,
Collapse all folds every act down to its heading.

An entry such as a case or an item can be placed in an act without belonging to a beat; it is then
listed beside that act's beats, and cases, puzzles, conversations, cinematics, scripts and ideas that
are in no act and on no beat are listed at the end as unassigned. You can drag these entries between
acts and onto beats, and changes made by dragging are saved when you press Apply.

The Flow canvas, under More, lays the same beats out freely inside act bands. There you can drag
from one beat to another to connect them and choose what kind of line joins them.

<p align="center"><img src="docs/screenshots/outline.jpg" alt="The Flow page on one act's tab, with a word on the line between two beats" width="820"></p>

### Beats

The Beats page steps through the story one beat at a time. Each beat opens with a board of pictures:
the places it happens in, the characters in it, and the items and clues the player can get there.
An entry without an image gets a drawn stand-in until you drop an image on it. Under the board the
page lists, in two columns where there is room, the beat's places, its cinematics, the characters
the player can talk to, the items and clues they can pick up, its puzzles, what it reveals, and
anything that prevents them from moving on. A last section, "Also on this beat", lists every other
entry that is connected to the beat. A row opens in place into the whole entry. Each beat has its
own places, and the player can only go to those. A place stays locked until the puzzle or
conversation that unlocks it is done, and an item collected in an earlier beat is still in hand.

The list of beats beside it is grouped by act. The acts carry the same numbers as on the Flow page,
and each can be folded down to its heading. A beat in the list says how many of the entries on it
have a change you have not reviewed. The whole list folds down to a thin strip when you want the room
for the beat you are reading. When an agent has changed the beat itself, its header says so, with
buttons to accept or revert the change, and a button there shows the beat on the Flow page.

<p align="center"><img src="docs/screenshots/playthrough.jpg" alt="The Beats page: the list of beats by act, and one beat with its place as a band and its people, items and intel as pictures" width="820"></p>

### Mystery board

The mystery board connects each clue to the secret it points at and to the beat where that secret
is revealed. The lines go around the cards that stand between their two ends, and each kind of
line has its word once beside the card it runs into. A clue card shows a picture: its own, or that
of the item, person or place it comes from. The board flags
secrets that have too few clues and clues that only become available after the reveal. A second tab
shows what the player knows at each beat, and a third holds case files with suspects, motives and
evidence.

<p align="center"><img src="docs/screenshots/mystery-board.jpg" alt="The mystery board" width="820"></p>

### Dialogue trees

A conversation is built from exchanges in which the player asks a question, shows an item or
brings up a fact they have learned. Each exchange records what it requires and what it gives in
return, such as an item, a new fact or a new place to visit. The header of a conversation says who
it is with, where and when it happens, and what it gives as a whole. A note on an exchange is shown
on its card in the diagram, and while the Changes switch is on, each new or changed exchange is
marked. A test mode lets you click through the conversation to check that it works.

<p align="center"><img src="docs/screenshots/dialogue-tree.jpg" alt="A dialogue tree" width="820"></p>

### Places

The Places page shows places as a nested tree with their pictures and descriptions, the characters
and items found there, and the beats they are part of. On a wide screen a diagram of the connected
places stands beside the tree. The same data is also available as a diagram on its own tab and as a
grid of places against beats. In the grid a click puts a place in a beat or takes it out again and
leaves a message with an Undo, and a beat that has no place says "No place". On all three tabs a
click on a place opens everything about it where you are: under its row in the tree and in the grid,
and in a full view over the diagram.

<p align="center"><img src="docs/screenshots/places.jpg" alt="The Places page: places as a nested tree with their pictures" width="820"></p>

### Everything else

- Every kind of entry has a list page, which can be shown as a list, a table or cards and can be
  grouped, sorted and filtered. A click on a row or a card opens the entry under it.
- An opened entry shows everything written about it, together with the entries it is connected to, a
  small picture of the entry among them, and its change history. A click on the name of a connected
  entry opens that entry in the same place, where it can be read and edited.
- "Open full view" in an entry's menu, and a click on a card of a diagram page, slide the entry up
  over the whole page, laid out for the width of the screen. Back returns to where you were, and so
  do Close, Escape and the browser's Back button.
- Search in the top bar (Ctrl K) finds entries and pages. Choosing an entry goes to its own page with
  the entry opened there: a beat on the Beats page, a place on the Places page, a conversation on Dialogue
  trees, and anything else on its list page. "Show on its page" in an entry's menu does the same.
- The dashboard shows the story along one line. Under it the To do list stands beside the sessions
  of work that wait for review and the problems the checks found. The acts follow, one line each,
  and open into text to read and edit. The cast and the places are rows of pictures that lead to
  each entry, and a folded section shows how far each kind of entry has been developed.
- While an agent is working on the open project, a badger at the foot of the sidebar writes in its
  journal, and what the agent is doing comes up as its thoughts: its task, what each command read or
  changed, and each helper it starts. When the agent says it has finished (`badger done`), ends its
  turn or goes quiet, the badger lies down and sleeps, and the line under it names the agent as
  idle; it wakes when one starts again. A click on it opens the feed of everything the agents have
  done since the project was opened, beside the list of agents and their helpers. An entry named in
  the feed is a link to that entry. This works
  with Claude Code and Codex, and with any agent that uses the `badger` commands.
- A character without a picture shows a drawn figure picked from its description (people, fantasy
  races, machines and animals), each character in a colour of its own. The Silhouette field chooses
  one by hand.
- Interactables are the things in a place that the player looks over or uses and does not carry: a
  computer, a tablet, a control panel, a machine, a body to examine. Intel can be found in one, a
  puzzle can need one, and what the player can do with one is a dialogue tree with it, whose
  exchanges examine, open or read something or use a control. An interactable can be used in every
  beat that has its place, and the Beats page and the Places page show it there.
- Characters, factions, items and puzzles can each carry a reasoning chain that records why
  something is the way it is.
- Cinematics have a shot list, an emotion goal and music notes, and can be attached to a beat or to
  the first time a place is entered. One that plays on first entering a place is shown on the first
  beat that is set at that place.
- Lore entries can depend on or conflict with one another, and the world timeline (the history of
  the world, including what happened before the game starts) can be viewed in the
  order events happened or the order the player learns about them.
- Branches let you develop alternative versions of the story side by side.
- A story focus limits attention to one act or beat: related entries move to the top of every page
  and the rest are faded.
- Two entries that turn out to be the same thing can be merged. References to either one then point to
  the merged entry, and a request lists the parts that came from both and may not agree.
- A consistency check reports problems such as broken links, items the player can never obtain and
  puzzles that depend on each other in a circle. Errors are listed first, and the sidebar shows how
  many there are.
- Any part of a project can be exported as Markdown or JSON.
- The interface has light and dark themes and can be scaled with Ctrl + and Ctrl -.

<p align="center"><img src="docs/screenshots/dashboard.jpg" alt="The dashboard: the story as a line of beats, the to-do list, then the acts, with the badger at work at the foot of the sidebar" width="820"></p>

## Quick start

Plotbadger needs [Node.js](https://nodejs.org) 22.18 or newer.

```bash
git clone https://github.com/kales0/plotbadger.git
cd plotbadger
npm install
npm run demo     # copies the example project (Little Red Riding Hood) into projects/
npm start        # builds the interface on first run, then opens http://localhost:4747
```

On Windows you can also start it by double-clicking `Start Plotbadger.cmd`.

To create your own project, click the project name in the top left corner and choose
**New project**, or run `./badger new-project "My game"`.

### Where projects are stored

Each project is a folder under `projects/`, with one file per entry. You can back a project up by
copying its folder, and you can put it under version control by running `git init` inside it.

The `projects/` folder is listed in this repository's `.gitignore`, so updating Plotbadger with
`git pull` does not affect your projects. Each project also keeps a history of every change and a
daily snapshot in its `.badger/` folder.

An entry's id, which is also its file name, is a short code such as `loc-k7m2p`. It says nothing
about the entry on purpose: an agent that sees a name in an id tends to take it for a fact, and a
name in an id stays behind when the entry changes. A project made with an earlier version has ids
made from names; `./badger recode -p <project>` gives its entries codes and moves every reference.

## How it is built

The server and the command line are written in plain Node with no framework and no dependencies.
The server serves the app, watches the project folders, records history and pushes changes to the
browser. The client is written in React, uses [React Flow](https://reactflow.dev) for the diagrams
and is built with Vite.

Every kind of entry and every field is declared once, in `shared/schema.ts`. The editor, the list
pages, the filters, the export, the consistency checks and the schema reference for agents are all
generated from that file, so adding a field takes one line.

[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) describes the code in more detail.

## Notes

- Plotbadger is a local tool for one person. The server only accepts connections from your own
  computer and has no user accounts, so it should not be exposed to the internet.
- It was developed and tested on Windows with Chrome. It should work wherever Node runs, but other
  systems have been tested less.
- This is a personal project and is not accepting pull requests. You are welcome to fork it.

## Made with AI

Plotbadger was generated with Claude Fable 5.2 from Anthropic, under the direction of a human
author. This includes the code, the example project and this README.

## License

Plotbadger is released under the [MIT license](LICENSE).
