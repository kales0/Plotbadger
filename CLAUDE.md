# Plotbadger

A local narrative-planning tool for game stories. The author keeps the app open while agents work;
anything written to a project's data files appears in the UI within about a second, marked as an
unreviewed change that the author can accept or revert.

Two separate things live in this folder:

| | Where | What |
|---|---|---|
| **Story data** | `projects/<slug>/` | Plain JSON, one file per entry. The author's creative work. Not part of this repository. |
| **The app** | `shared/ server/ cli/ src/` | The tool's code. See `docs/ARCHITECTURE.md`. |

Never put code in `projects/`. Never put story content in the app's code.

# Working on a story

<!-- agent guide: generated from cli/agentGuide.ts. Do not edit between these lines. -->

## Before you start

Each project folder has a `CLAUDE.md` with the author's own instructions for that story and a generated `SCHEMA.md` with every collection and field. Read both before you change anything, then run `status` and `requests`.

## Commands

Run the commands from this folder. Bash: `./badger <command>`. PowerShell or cmd: `.\badger.cmd <command>`.

```
./badger status                     what exists, unreviewed changes, the author's latest changes, open requests
./badger requests                   what the author flagged or asked an agent to do
./badger activity --by author       what the author changed recently (--since 2h, --limit 20)
./badger schema [collection]        the data model: every collection and field
./badger list <collection>          add key=value to filter, e.g. list ideas state=new
./badger get <id>                   one entry as markdown (--json for the raw file)
./badger refs <id>                  what it links to and what links to it
./badger search "<text>"
./badger export <ids…|collection|all> --depth 1 --out file.md

./badger new <collection> --name "…"            more fields as key=value, or a JSON object with --file / --stdin
./badger set <id> key=value …                   or --file patch.json / --stdin for long text
./badger link <from> <rel> <to>
./badger note <id> "…" --kind suggestion|question|comment
./badger picture <id> <image file>              a screen capture or other picture for the entry (--caption "…", --main)
./badger unknown "<what is not known yet>" <id> …    an open question that holds up those entries
./badger merge <stays> <goes>                   fold the second entry into the first (--dry-run shows what would happen)
./badger rm <id>                                a copy is kept in the project's trash

./badger check                      consistency report
./badger done                       say that you have finished: the app then shows the author that you are idle
./badger help                       every command and flag, with examples
```

Add these to every command:

- `-p <project>` chooses the project (the name of its folder). Without it the command uses the default project of `badger.config.json`, or the only project when there is just one.
- `--as <your name>` says who you are. The author sees each change under that name, and while you run commands
  the app shows the author that you are at work on the project.
- `--task "<sentence>"` on a command that changes something. It is saved with the change, and changes with the
  same task are listed together for review. The author reads it as the heading of that group, so write a plain
  sentence that says what you did and why ("Gave each witness a motive, because the case had no suspects yet"),
  not a label of two or three words. `BADGER_ACTOR` and `BADGER_TASK` set the two for every command.

When you have finished what you were asked to do on the project, run `./badger done` (with `-p` and `--as`)
as your last command. Until then the app shows the author that you are still working.

## What the commands look after

- **Every change waits for the author.** It shows in the app within a second, marked as unreviewed, and the
  author accepts or reverts it. Nothing you do is final.
- **You cannot overwrite what you have not read.** `set` and `rm` check that the author has not changed the
  entry since you last read it with `get` or `export`. If they have, nothing is saved, the command exits with
  code 1 and prints the author's current text. Read it, then run the command again if it still applies; `--force` skips the
  check. `merge` makes the same check for both entries.
- **A merge asks for review.** It lists the parts that came from both entries and may disagree, and leaves an
  open request to look at them (`--no-request` leaves none).
- **Removing keeps a copy.** `rm` moves the entry to the project's trash, and the author can bring it back.

## What is not known yet

What has not been decided is part of the project. `unknown` records it as an open question that holds up the
entries named after it: `./badger unknown "Who sent the letter?" case-t5nqz clue-w2hdb`. Someone or
something that exists but has not been identified gets an entry of its own, named as unidentified, so that other
entries can link to it.

## Rules for the data

- Entries refer to each other by id: in reference fields, in `links`, or as `[[entry-id]]` inside any text.
  Use real ids, so that the app can draw its diagrams and run its checks. Store each connection once; the other
  direction is worked out.
- Only `id`, `type` and `name` are required. Leave out fields that have nothing to say.
- An id is a code such as `loc-k7m2p`: the prefix of its collection and five characters that mean nothing. It is
  only a handle. Never read a fact from an id or from a file name, whatever it seems to say: some older ids were
  made from a name that has since changed. Read the entry. `list` and `search` find the id of an entry by what it says.
- Let `new` give the id. An id does not change when the entry is edited.
- Write what will stay true. How far something has got ("this is a prototype", "already in the game") is out of
  date soon, so leave it out. A field's help text in `SCHEMA.md` says what belongs in it.

## Editing a file directly

The app also picks up files edited by hand, but such an edit skips the check for newer text. Edit a file directly
only when no command can make the change, or when the commands are not available. Then:

- The file is `<collection>/<id>.json`. Its name is the id, `"id"` equals the name without `.json`, and
  `"type"` equals the folder name. For a new file make up an id like the others: the collection's prefix, a dash
  and five random lowercase letters and digits. Do not put the entry's name in it.
- Keep it valid JSON (UTF-8, two-space indent), and keep keys you do not recognise.
- Set `"updatedBy": "agent:<your name>"` and `"updatedAt"` to the current ISO time on what you change.
- To remove an entry, delete its file. The app keeps a copy.
- A picture lives in the project's `media/` folder and the entry names it as `"images": [{ "src": "media/<file>" }]`.
  Never point an entry at a file outside the project: it would be missing on another computer.

<!-- end of agent guide -->

# Working on the app

Read `docs/ARCHITECTURE.md` and `src/ui/README.md`. Needs Node 22.18 or newer, which runs the
`.ts` files directly: relative imports carry their `.ts`/`.tsx` extension and types use `import type`.
All colours and font sizes come from `src/styles/tokens.css`. `shared/schema.ts` is the single source
of truth for fields: adding a field is a one-line change there. After changing client code run
`./badger build`; an open browser tab reloads itself. `./badger typecheck` must be clean, and
`node server/selftest.ts` exercises the server and CLI end to end.
