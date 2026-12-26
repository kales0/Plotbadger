<!-- Logo goes here once there is one: add docs/logo.png and uncomment the next line.
<p align="center"><img src="docs/logo.png" alt="Plotbadger" width="180"></p>
-->

<h1 align="center">Plotbadger</h1>

<p align="center">
  <b>Dig up every thread of your game's story, and see how they tie together.</b><br>
  A planning board for game narratives that you and your AI agents work on at the same time.
</p>

<p align="center">
  <img src="docs/screenshots/story-flow.jpg" alt="The story flow: beats in act bands, joined by labelled lines, with a reading panel for the selected beat" width="900">
</p>

---

Big stories fall apart in the gaps: the clue that turns up after its secret is already out, the key
item sitting in a room the player can't reach yet, the character who does things for no reason.
Plotbadger keeps the whole story in one place, draws the connections, and tells you where it doesn't
hold together.

It runs on your own machine. Your story is plain files in a folder you own. And because it's plain
files, an AI agent can read and edit it while you watch the changes land.

## What you get

**See the story move.** Beats sit in act bands and are joined by lines that say what they are:
then, causes, alternative, pays off. Add a beat by clicking a line. Leave a gap where you know
something has to happen but not what yet.

**Read it like a page, edit it in place.** Every entry opens into a readable sheet right where it
is. Click any part to change it. No hunting through forms.

<p align="center"><img src="docs/screenshots/outline.jpg" alt="The outline, with a pacing strip across the top" width="820"></p>

**Know if it can actually be played.** The playthrough walks your story beat by beat: where the
player can go, who they can talk to, what they can pick up, and what stops them moving on. It
understands "go and fetch it, then come back".

<p align="center"><img src="docs/screenshots/playthrough.jpg" alt="The playthrough view" width="820"></p>

**Plant your clues on purpose.** The mystery board lines up clues, the deductions they add up to,
the secrets they point at, and the beat where each secret comes out. It warns you when a secret has
too little pointing at it, or a clue arrives too late to matter.

<p align="center"><img src="docs/screenshots/mystery-board.jpg" alt="The mystery board" width="820"></p>

**Build conversations as trees.** Ask, show an item, bring up something you've learned. Each
exchange says what it needs and what it gives: an item, a fact, a new place to go. A built-in
"try it" mode lets you play the conversation before a line of dialogue is written.

<p align="center"><img src="docs/screenshots/dialogue-tree.jpg" alt="A dialogue tree" width="820"></p>

**Places you can read at a glance.** Locations nest, connect, and show when they open and close
over the course of the story.

<p align="center"><img src="docs/screenshots/places.jpg" alt="Places as an indented tree" width="820"></p>

**And the rest of a story bible, connected:**

- Characters, factions, items and puzzles, each with a *reasoning chain*: a seed, then because /
  therefore / but, so motives are argued rather than asserted
- Cinematics with shot lists, emotion goals and music notes, tied to a beat or to entering a place
- Lore with dependencies and tensions, a timeline in both "as it happened" and "as the player
  learns it" order, themes, a glossary
- Branches for trying alternative versions of the story side by side before choosing one
- A story focus: pick an act or a beat and every page puts what belongs to it first and fades the rest
- A consistency check with around thirty rules, from broken links to circular puzzle dependencies
- Export any slice as Markdown or JSON, ready to paste into another AI
- Light and dark themes, and the whole interface scales with Ctrl + and Ctrl -

<p align="center"><img src="docs/screenshots/dashboard.jpg" alt="The dashboard: the story as a spine, then as readable text" width="820"></p>

## Built for working with agents

This is the part that's different. Plotbadger is designed so a coding agent (Claude Code, or
anything else that can edit files) is a first-class collaborator:

- **Every entry is one small JSON file.** No database, no API key, nothing to export first.
- **Changes show up live.** The app watches the folder and updates within about a second.
- **Nothing an agent does is silent.** Each agent change is marked until you've looked at it, with a
  readable account of what changed and one click to accept or put it back.
- **Each project explains itself.** A project folder carries a `CLAUDE.md` with your standing
  instructions and a generated `SCHEMA.md`, so an agent pointed at just that folder knows the rules.
- **A command line for agents.** `badger status`, `list`, `get`, `new`, `set`, `check`, `export`
  and more, with output written to be read by a model.
- **Leave work for later.** "Ask an agent" on any entry drops a request the next agent session
  picks up.

## Quick start

You need [Node.js](https://nodejs.org) 22.18 or newer.

```bash
git clone https://github.com/kales0/plotbadger.git
cd plotbadger
npm install
npm run demo     # copies the example project (Little Red Riding Hood) into projects/
npm start        # builds the interface the first time, then opens http://localhost:4747
```

On Windows you can also double-click `Start Plotbadger.cmd`.

To start your own story, click the project name in the top left and choose **New project**, or run
`./badger new-project "My game"`.

### Where your story lives

In `projects/<name>/`, one folder per project, one file per entry. That folder is ignored by git
here on purpose: your story is yours. Put it in its own private repository if you want history
(`git init` inside the project folder), or just copy the folder to back it up.

Plotbadger also keeps a full change history and a daily snapshot inside each project, under
`.badger/`.

### Working with an agent

Open your agent in this folder (or in a single project folder) and ask for what you want. For
example:

> Read the project guide, then add the three suspects I described as characters and link them to
> the case. Don't invent anything I didn't say.

Then watch the Review page.

## How it's made

- **Server and CLI:** plain Node, no framework, no dependencies. It serves the app, watches the
  project folders, keeps history, and pushes changes to the browser.
- **Client:** React, [React Flow](https://reactflow.dev) for the diagrams, built with Vite.
- **Schema-driven:** every collection and field is declared once in `shared/schema.ts`. The editor,
  lists, filters, export, consistency checks and the agent-facing schema reference all come from it,
  so adding a field is a one-line change.

More in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Want to change something? See
[`CONTRIBUTING.md`](CONTRIBUTING.md).

## Good to know

- It's a local, single-user tool. The server only listens on your own machine and has no accounts
  or permissions. Don't put it on the open internet.
- It was built and tested on Windows with Chrome. It should run anywhere Node does, but other
  setups have had less attention.
- It's young. Expect rough edges, and keep backups of anything you care about.

## AI-generated

Plotbadger was written almost entirely by an AI model, **Claude Fable 5.2** from Anthropic, working
from the direction and feedback of a human author over a few long sessions. That includes the code,
the tests, the example project and this README. It has been run and click-tested, but it has not
had a line-by-line human review. Read it before you rely on it.

## License

No license has been chosen yet. Until one is added, all rights are reserved.
