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

Each project folder has its own `CLAUDE.md` (how the files work, plus the author's standing
instructions) and a generated `SCHEMA.md` (every collection and field). Read those first.

Record what the author states. Do not write inferences or embellishments into entries as if they
were the author's decisions; if something is implied but not said, leave it out or ask.

Run from this folder. Bash: `./badger <command>`. PowerShell/cmd: `.\badger.cmd <command>`.

```
./badger status                     what exists, unreviewed changes, open requests from the author
./badger schema [collection]        the data model: every collection and field
./badger list <collection>
./badger get <id>                   one entry as markdown (--json for raw)
./badger refs <id>                  what it links to and what links to it
./badger search "<text>"
./badger requests                   things the author asked an agent to do from inside the tool
./badger new <collection> --name "…" --stdin      (JSON object on stdin) or --file entry.json
./badger set <id> key=value …       or --file patch.json / --stdin for long text
./badger note <id> "…" --kind suggestion|question|comment
./badger link <from> <rel> <to>
./badger check                      consistency report
./badger export <ids…|collection|all> --depth 1 --out file.md
./badger help                       full usage with examples
```

Pass `--as <name>` (or set `BADGER_ACTOR`) so the author can see who made a change.

Files can also be edited directly: `projects/<slug>/<collection>/<id>.json`. The file name is the id,
`type` is the collection, unknown keys are kept, and it must stay valid JSON. The running server
notices direct edits.

## Working on the app

Read `docs/ARCHITECTURE.md` and `src/ui/README.md`. Needs Node 22.18 or newer, which runs the
`.ts` files directly: relative imports carry their `.ts`/`.tsx` extension and types use `import type`.
All colours and font sizes come from `src/styles/tokens.css`. `shared/schema.ts` is the single source
of truth for fields: adding a field is a one-line change there. After changing client code run
`./badger build`; an open browser tab reloads itself. `./badger typecheck` must be clean, and
`node server/selftest.ts` exercises the server and CLI end to end.

UI conventions: no taglines or text that explains the tool; label things where they are rather than
in legends; stacked lists, trees, timelines and node-and-line diagrams rather than card grids;
entries are read and edited in place; a small fixed set of font sizes; everything in rem so the UI
scales; no feature that depends on an app-specific keyboard shortcut.
