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

## Working on a story

Each project folder has its own `CLAUDE.md` (how the files work, plus any instructions the author
has added) and a generated `SCHEMA.md` (every collection and field). Read those first.

Run from this folder. Bash: `./badger <command>`. PowerShell/cmd: `.\badger.cmd <command>`.

```
./badger status                     what exists, unreviewed changes, the author's latest changes, open requests
./badger activity --by author       what the author changed recently (--since 2h, --limit 20)
./badger schema [collection]        the data model: every collection and field
./badger list <collection>           add key=value to filter, e.g. list ideas state=new
./badger get <id>                   one entry as markdown (--json for raw)
./badger refs <id>                  what it links to and what links to it
./badger search "<text>"
./badger requests                   what the author flagged or asked an agent to do
./badger new <collection> --name "…" --stdin      (JSON object on stdin) or --file entry.json
./badger set <id> key=value …       or --file patch.json / --stdin for long text
./badger rm <id>                    a copy is kept in the project's trash
./badger merge <stays> <goes>       fold the second entry into the first and move every reference to it (--dry-run)
./badger note <id> "…" --kind suggestion|question|comment
./badger unknown "<what is not known yet>" <id> …   an open question that holds up those entries
./badger link <from> <rel> <to>
./badger check                      consistency report
./badger export <ids…|collection|all> --depth 1 --out file.md
… --task "<what you are doing>"      on any write (or BADGER_TASK): saved with the change, groups it in Review.
                                     The author reads it under each group of changes: write a plain sentence
                                     that says what you did and why, not a label of two or three words.
./badger help                       full usage with examples
```

Pass `--as <name>` (or set `BADGER_ACTOR`) so the author can see who made a change. While you run commands on a
project, the app shows the author that you are at work on it, under that name and with your latest `--task`.

Make changes with these commands. `set` and `rm` check that you are not replacing something the
author changed after you last read it with `get` or `export`. If you would be, nothing is saved, the
command exits with code 1, and it prints the author's current text. Running the same command again
then goes through; `--force` skips the check. What you have read is recorded per `--as` name.
`merge` makes the same check for both entries.

A merge lists the parts that came from both entries and may disagree, and leaves an open request to
review them. `--no-request` leaves none.

The files are `projects/<slug>/<collection>/<id>.json`. The app also picks up files edited directly,
but those edits skip the check, so edit a file directly only when no command can make the change. The
file name is the id, `type` is the collection, unknown keys are kept, and it must stay valid JSON.

## Working on the app

Read `docs/ARCHITECTURE.md` and `src/ui/README.md`. Needs Node 22.18 or newer, which runs the
`.ts` files directly: relative imports carry their `.ts`/`.tsx` extension and types use `import type`.
All colours and font sizes come from `src/styles/tokens.css`. `shared/schema.ts` is the single source
of truth for fields: adding a field is a one-line change there. After changing client code run
`./badger build`; an open browser tab reloads itself. `./badger typecheck` must be clean, and
`node server/selftest.ts` exercises the server and CLI end to end.
