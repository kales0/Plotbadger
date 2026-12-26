# Contributing

Thanks for looking. Plotbadger is young and was mostly written by an AI model, so careful human
eyes are welcome.

## Setting up

```bash
npm install
npm run demo        # example project
npm run dev         # server on 4747, Vite with hot reload on 5173
```

Open http://localhost:5173 while developing. `npm start` serves the built app on 4747 instead.

Node 22.18 or newer is required: the server, CLI and shared code are TypeScript files that Node
runs directly.

## Before you open a pull request

```bash
npm run typecheck
npm test            # server + CLI end to end, and the playthrough simulation
npm run build
```

## House rules

- Read `docs/ARCHITECTURE.md` and `src/ui/README.md` first.
- Relative imports carry their extension (`./thing.ts`), type imports use `import type`, and no
  enums or namespaces: Node has to be able to strip the types.
- No new runtime dependencies in `server/`, `cli/` or `shared/`.
- Colours and sizes come from `src/styles/tokens.css`. No hard-coded hex values or pixel font sizes.
- Fields belong in `shared/schema.ts`; do not special-case a collection in a view when the schema
  can express it.
- Never commit anything under `projects/`. Example content goes in `examples/` and must be
  something anyone is free to use.
- Data safety comes first: writes are atomic, unknown keys are kept, and nothing is deleted without
  a copy in the project's trash.

## Reporting a problem

Say what you clicked, what you expected and what happened, and which browser and operating system
you were on. If an entry file is involved, include it (with anything private removed).
