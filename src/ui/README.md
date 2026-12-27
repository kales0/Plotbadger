# Plotbadger client: what to build views with

Import from `src/ui/index.ts`, `src/entity/index.ts`, `src/lib/store.ts` and `src/lib/router.ts`. Do not re-implement
chips, pickers, markdown, image handling or the entity editor. Colours and sizes come from `styles/tokens.css` only.

A view is a default-exported component at the path in `views/registry.tsx`, with this skeleton:

```tsx
export default function ThingView() {
  const beats = useCollection('beats');
  return <div className="view"><ViewHeader title="Things" icon="Puzzle" hue="sky" actions={<NewButton type="beats" />} />
    <div className="view-body">…scrolls…</div></div>;           {/* or className="view-canvas" for a full-bleed canvas */}
}
```

View-specific CSS: put `ThingView.css` beside the view, import it there, prefix its classes. `hue` is always a `Hue`
name; `data-hue="mint"` on any element gives its subtree `--hue-bg/-soft/-line/-ink`. `icon` is always a lucide name.

## lib/store.ts

State: `useBadger(selector)`; outside React `useBadger.getState()`. Fields: `ready connected slug projects project projectDir
entities index review problems activity activeBranch flashes projectsLoaded loadError`. Select narrowly
(`useBadger((s) => s.review)`), and never build a new object or array inside a selector.

- `useEntity(id?)` → `Entity | undefined`; `useCollection(type, { allBranches? })` → branch-filtered `Entity[]` by name; `useIndex()` → `BadgerIndex`
- `isVisible(entity)` → boolean, not reactive (use inside code that already re-renders on `activeBranch`); `byName(a, b)` comparator
- `createEntity(type, fields?)`, `patchEntity(id, patch)` (optimistic; `null` removes a key), `deleteEntity(id)` (shows an Undo toast), `patchProject(patch)`
- `mergeEntities(stays, goes[], ask)` folds entries into another and shows an Undo toast; `ask` leaves a request to review what may not agree. Normally reached through `mergeDialog` below
- `uploadMedia(blob, filename)` → `"media/…"`; `mediaUrl(src)` → usable `<img src>`
- `setActiveBranch(id | null)`, `acceptReview(ids | 'all')`, `revertReview(id)`, `fetchHistory(id)`, `restoreHistory(id, entryId)`, `fetchActivity(limit?)`
- `listSnapshots()`, `createSnapshot(label?)`, `saveExport(filename, content)` → path; `switchProject(slug)`, `createProject(title)`

Writes already show an error toast and then reject. If you ignore the promise, add `.catch(() => undefined)`.
`fetch…` and `listSnapshots` reject without a toast: show the error yourself. Entities in the store have
well-formed base fields (`tags`, `links`, `notes`… are arrays or absent); schema fields may hold anything, so read them with the
helpers from `lib/util.ts` below.

## lib/router.ts

- `useRoute()` → `{ slug, view, arg?, sel?, query }`; `getRoute()` outside React; `useIsSelected(id)` for list items
- `navigate(view, arg?, query?)` (adds history, closes the full view of an entry unless `query.sel`); `setQuery({ k: 'v', gone: null })` (no history step)
- `openEntity(id)`, `closeEntity()`: the full view of an entry over the page; `hrefFor(view, arg?)` for `<a href>`. A click on an entry's name, chip, card or node opens it in place or on its own page (`lib/home.ts` below), never in the full view.
  `openEntity` belongs behind a control that says so ("Open full view"), and after creating an entry where the page has no place to show it
- Queries other pages send: `open=<id>` on a list page and on Beats, `beat=<id>` on Beats and Flow, `place=<id>` on the Map, `session=<key>` on Review. A page that reads `open`, `place` or `session` removes it with `setQuery` once it has acted on it
- `guardLeaving(ask)` → release: while set, going to another page or project waits for `ask()` to resolve true, and closing the tab makes the browser ask. Set it in an effect while the view holds something unsaved
- Collection browsers: `navigate('c', 'beats')`. `findView(view, arg?)`, `VIEWS`, `GROUPS` are in `views/registry.tsx`.

## Other lib helpers

- `lib/home.ts`: `homeOf(entity)` → `{ view, query? }`, the page an entry lives on and the query that opens it there (a beat on Beats, a place on the Map, a conversation on Dialogue trees, anything else on its list page with `open=<id>`);
  `showOnPage(entity)` goes there, and `showEntry(id)` does the same by id. Use them where a click should lead to an entry that is not on the page already
- `lib/prefs.ts`: `usePref(key, fallback)` per project, `useGlobalPref(key, fallback)`; both like `useState`, stored in localStorage, and both follow a change made in another tab of the browser
- `lib/util.ts`: `cx(...)`, `asString`, `asStrings`, `asRows<T>`, `asNumber`, `isEmpty`, `sameJson`, `clamp`, `debounce(fn, ms)` (`.flush()/.cancel()`),
  `timeAgo(iso)`, `fullDate(iso)`, `actorLabel(by)`, `isAgent(by)`, `plural(n, one, many?)`, `matchScore(query, text)` (0 = no match), `copyText(text)`, `remPx()`, `errorText(e)`
- `lib/drafts.ts`: `useDraft(value, onSave, delay?)` → `{ value, set, flush, conflict, failed, keepMine, takeTheirs }` autosaving local text;
  `useRows(array, onChange)` → `{ rows, keys, at(key), set, update(i, rowOrFn), insert(i, row), remove(i), move(from, to) }`. In callbacks that can fire late use `rows.update(rows.at(key), …)`
- `lib/reorder.ts`: `useReorder(move, count)` → `{ handle(i), row(i) }` props for drag + arrow-key reordering (row needs `position: relative`)
- `lib/hooks.ts`: `useNow(everyMs?)`, `useHotkey('k', run)` (Ctrl/Cmd); `lib/overlay.ts`: `useEscape(open, close)`, top-most overlay wins
- `lib/scale.ts`: `useScale()`, `setScale`, `stepScale(1 | -1)`, `resetScale()`. A canvas that zooms on Ctrl+wheel itself must sit inside `data-own-zoom`
- `lib/focus.ts`: `useViewFocus()` → what a page sorts and fades by, the story focus and the Changes switch together: `{ active, level(id), rank(id), sort(items), beats, rest, tell(n), changes }`. Fade a row with `is-unfocused` when its level is `out`; `useFocusLevel(id)` and
  `useFocusFade(id, dim?)` do it for memoised rows and nodes; `focusRows` and `FocusSplit` from `shell/FocusControl.tsx` put the line in between. `useStoryFocus()` is the act or beat alone: for scrolling to it, and for laying out diagrams
- `lib/changes.ts`: `useReviewing()` whether the Changes switch is on, `useMarks()`, `useFieldChanges(id)` → `Map<key, FieldChange>` (empty while it is off), `revertField(id, change)`. A list page ends with `<DeletedLine types={['lore']} />` from `shell/ChangesControl.tsx`
- `lib/theme.ts`: `useTheme()`, `setTheme`, `toggleTheme()`; `lib/markdown.ts`: `plainText(text, findEntity)`

## ui

- `Button` `{ variant?: 'primary'|'soft'|'ghost'|'danger', size?: 'sm'|'md', icon?, iconEnd?, hue?, busy?, tip?, …button props }`; `IconButton` `{ icon, label, size?, variant?: 'ghost'|'soft'|'danger', active?, …button props }`
- `Icon` `{ name, size?: 'sm'|'md'|'lg'|'xl' }`; `IconTile` `{ icon, hue?, size?: 'sm'|'md'|'lg' }`
- `Chip` `{ hue?, icon?, children, onClick?, onRemove?, removeLabel?, outline?, broken?, title? }`; `Badge` `{ children, hue?, solid?, title? }`; `Kbd`
- `Card` `{ hue?, interactive?, pad?, …div props }`; `Section` `{ title, icon?, hue?, count?, actions?, collapsible?, defaultOpen?, prefKey?, hint?, children }` (`prefKey` remembers open/closed)
- `ViewHeader` `{ title, icon?, hue?, actions?, children? }` (children = second row). There is deliberately no description/subtitle.; `Toolbar` `{ children }`
- `SplitPane` `{ panel, children, prefKey, side?: 'left'|'right', defaultWidth?, min?, max? }` widths in rem; `ResizeHandle` `{ side, width, onResize, min?, max?, onReset? }`
- `Field` `{ label, help?, inline?, children }`; `TextInput` `{ value, onChange(string), onEnter?, bare?, … }`; `TextArea` `{ value, onChange(string), rows?, bare?, … }` auto-grows
- `Select` `{ value, options: {value,label}[], onChange, placeholder?, size?, label? }` native; `OptionSelect` `{ value, options: FieldOption[], onChange(value | undefined), placeholder?, clearable?, label?, onCreate?(text), createLabel? }` pastel; `onCreate` adds a text box for a new choice. For a schema field use `FieldSelect` below
- `Toggle` `{ checked, onChange, label? }`; `SearchInput` `{ value, onChange, placeholder?, autoFocus?, onKeyDown? }`
- `SegmentedControl` / `Tabs` `{ options: {value,label,icon?,hue?,count?}[], value, onChange, label? }`; SegmentedControl also `iconOnly`. A row that has to draw its own tabs takes the class `ui-tabs` and `arrowSelect(event, options, value, onChange)` for the keys
- `Menu` `{ items, trigger, placement?, width?, label?, create?: { label, onCreate(text) } }`; an item is `{ label, onSelect, icon?, hue?, hint?, danger?, checked?, disabled?, keepOpen? }`, `{ heading }` or `'divider'`
- `usePopover()` → `{ open, anchor, trigger, close, show }` + `Popover` `{ open, onClose, anchor, placement?, width?, matchWidth?, label? }`. `anchor` may be any object with `getBoundingClientRect`; `moveFocus(event, containerRef)` arrow keys
- `Modal` `{ open, onClose, title?, icon?, hue?, footer?, size?: 'sm'|'md'|'lg', children }`; `ConfirmDialog` (controlled); `confirm({ title, message?, confirmLabel?, danger? })` → `Promise<boolean>`
- `Tooltip` `{ label, children }`, or without a wrapper `{...tipProps('text')}`; `EmptyState` `{ icon?, hue?, title, children?, actions?, compact? }`; `Spinner` `{ size? }`; `ErrorBoundary` `{ label?, resetKey? }`
- `Lightbox` `{ images, index, onClose }`, normally just `openLightbox(images, index?)`
- `toast(message, { tone?: 'info'|'ok'|'error'|'agent', detail?, icon?, hue?, action?: {label, run}, duration?, key? })`; `dismissToast(id)`. The `…Host` components are mounted by App.
  Toasts stack upward: a new one goes on top and none moves while it is shown. A toast with the `key` of one on show takes its place. They stand above a bar at the bottom of the page (changes, a selection, moves to apply)

```tsx
toast('Exported', { tone: 'ok', detail: path, action: { label: 'Copy path', run: () => void copyText(path) } });
if (await confirm({ title: 'Cut this beat?', confirmLabel: 'Cut', danger: true })) void patchEntity(id, { status: 'cut' }).catch(() => undefined);
<Menu items={[{ label: 'Rename', icon: 'Pencil', onSelect: rename }, 'divider']} trigger={(p) => <IconButton icon="Ellipsis" label="More" {...p} />} />
```

## entity

- `EntityChip` `{ id, onRemove?, onClick?, noIcon?, outline? }`; unknown ids look broken. `EntityLink` `{ id, children? }` inline text. A click on either, or on a mention in `Markdown`, opens the entry in place when the chip is inside
  a sheet that is open on a page, or inside a part of a page that has its own place for it (`usePick()` from `entity/inPlace.ts` is then set), and goes to the entry on its own page anywhere else. Inside the full view it shows the entry in the drawer.
  `onClick` overrides all of that. `noIcon` hides the collection icon, and an entry with a picture still shows it
- `PickContext` (`<PickContext.Provider value={(id) => …}>`): put it around a part of a page that can show some entries itself, so that their names open there; send every other id on with `showEntry`.
  `useOpenEntry()` → what a click on a name does where the caller stands (never empty): use it in a component of your own that stands for an entry
- `StatusChip` `{ status }`, `StatusSelect` `{ status, onChange }`, `BranchChips` `{ ids }`, `AuthorBadge` `{ by }`
- `ReviewDot` `{ id, small?, counted? }` belongs on every row and node: a dot, or an "Added" / "Changed" chip while the Changes switch is on. It also tells the bar at the bottom of the page that the entry is listed there. `small` keeps it a dot (diagrams);
  `counted={false}` leaves the entry out of the bar. `ChangeChip` is the same without the dot while the switch is off
- `useFlash(id)` → boolean, true for 2 s after someone else changes the entity
- **`EntitySheet` `{ id, omit?: string[], marked?: string[], listed?: string[], afterText?, dense? }`: one whole entry to read, every part edited by clicking it.** Use it wherever the full content of an
  entry belongs on the page (an expanded row, a full view). Shows only what is filled in; at the end come up to four empty fields as "+ Field" chips and a "+ More" menu with all the others. `omit` lists what the
  host already shows: field keys, base keys (`name summary status branches tags images body rationale links urls notes`), `'story'`, `'flag'`, `'menu'` (the "⋯" menu), `'review'` (what an agent changed), `'other'` (data not in the schema), `'connections'` ("Link" is still offered under "+ More" unless `links` is left out too),
  `'picture'` (the small drawing of the entry among its neighbours, which goes with the connections) and `'history'` (the folded list of changes at the foot, with who made the entry and who last edited it).
  A host that leaves out `'connections'` lists them itself with `ConnectionList`; one that lists only some of them names those in `listed`. `omitAllBut(type, key)` → an `omit` that leaves one field.
  On a page, a click on another entry's name inside the sheet opens that entry among the sheet's own connections; one that is not listed there goes to the `PickContext` around the sheet, or else is shown on its own page.
  While the Changes switch is on the sheet marks what changed; changes to fields in `omit` are listed at its top, except those in `marked`, which the host shows itself with `FieldNotes` `{ id, keys? }`, or `ChangeMark`, `ChangedText` and `FieldBefore` around one value.
  Keep the arrays stable. Without `omit` it includes the name and status. `dense` tightens it for use inside rows
- `AgentFlag` `{ id, size?: 'sm'|'md', quiet? }` from `views/review/AskAgent.tsx`: flags an entry for an agent, with an optional note. `quiet` is the class that hides it until its row is pointed at. `EntitySheet` has one already
- `EntityActions` `{ id, size?: 'sm'|'md', className?, before?: MenuItem[] | (() => MenuItem[]), inPanel? }` is the "⋯" button with everything that can be done with an entry (show on its page, open full view, copy, duplicate, merge, delete); the panel, the rows and `EntitySheet` all use it, and `before` puts a row's own items above the rest.
  "Show on its page" is left out while that page has the entry open already.
  In a row or card give it the class `ent-quiet` (hidden until its row is pointed at or has the focus; the rows are listed in `styles/entity.css`) with one of these, so that it takes no room: `is-over` stands over the end of the element before it,
  which fades there; `is-over is-top` does that for the first line of a block of several lines; `is-corner` stands in the top right corner of a positioned card
- `Slide` `{ open, children, className? }` is the one way to expand in place: it slides content open and closed by height; content is only mounted while open. `SheetValue` `{ def, value, onChange, entityId }` one value, click to edit
- `connectionGroups(id, index, { incomingOnly?, except? })` → connected entries by collection, lore first, with the relation in plain words; `countConnections(groups)`; `ConnectionList` `{ groups, of?, reveal? }` renders them with their summaries,
  in two stacks where there is room for them side by side. A collection with one entry has no heading: its row names the collection. With `of` (the entry they are connected to) each row opens in place into its own sheet, by its arrow or its name.
  `reveal` `{ id, n }` opens one row and scrolls to it; raise `n` to ask for the same row again. `usePickListed(groups, elsewhere?)` → `{ pick, reveal }` for a host that lists the connections itself: give `pick` to a `PickContext` around
  the sheet and `reveal` to the list, and a name in the sheet opens its row in the list
- `EntityTile` `{ entity, size?: 'sm'|'md'|'lg', hue?, className? }` is the small square that leads a row: a character's picture, or its drawn stand-in in the character's own colour until it has one; any other entry gets its collection's `IconTile`. Use it in place of `IconTile` wherever the square stands for one entry.
  `className` sizes a character's square where the host has a class for its pictures. `Silhouette` `{ shape, className? }` is one drawing by key (`standIn` on a character, else picked by `silhouetteFor(entity)`); `useStandInHue(id)` → the character's `Hue`. `EntityArt` already does all of this for the large picture
- `EntityCard` `{ entity, hideFields?: string[], compact?, onClick?(id), children?, className? }`; memoised, so keep `hideFields` stable. Without `onClick` a click does what a click on a chip does there
- `EntityRow` `{ entity, columns: FieldDef[], depth?, onClick? }` + `EntityRowHead` `{ columns }`, inside `<table className="ent-table">`; `FieldValue` `{ def, value, max?, clamp? }` compact read-only field
- `EntityPicker` `{ to?: CollectionKey[]|'any', value: string[], onChange(ids), multi?, exclude?, allowCreate?, createPreset?, trigger, placement?, placeholder? }`; `EntityPickerPanel` is the same without the popover
- `RefField` `{ to?, value, onChange(id | undefined), exclude?, placeholder?, createPreset? }`; `RefsField` same with `onChange(ids)`; `searchEntities(query, to, index.byType, limit?)`
- `FieldEditor` `{ def: FieldDef, value, onChange(value | undefined), entityId?, placeholder?, onEditingChange? }` any schema field; `EditorField` `{ def, value, entityId, onPatch(key, value) }` adds the label
- `FieldSelect` `{ def, value, onChange(value | undefined), placeholder?, clearable? }` dropdown for a select field. When the field is `open` in the schema it also offers the custom values in use in the project and takes new text;
  `useFieldOptions(def)` → those choices, for filters and groups (never read `def.options` for an open field). Read-only: `optionLabel(def, value)` from `shared/options.ts`
- `ListEditor` `{ value, onChange(string[]), placeholder?, label? }`, `ObjectsEditor` `{ def, value, onChange(rows), entityId?, addLabel? }`, `TagsEditor` `{ value, onChange(tags), label?, placeholder? }`
- `MarkdownEditor` `{ value, onChange(text), singleLine?, placeholder?, autoFocus?, onSubmit?, onDeleteEmpty?, onEditingChange?, className?, label? }` rendered until clicked, `[[` mentions, autosaves
- `MentionTextArea` raw textarea with `[[` search and no autosave; `Markdown` `{ text, inline?, className? }`; `usePlainText(text)` → string; `SuggestInput` `{ value, onChange, onCommit, suggestions, label, … }`
- `RationaleEditor` `{ value, onChange(rationale | undefined) }`; `RationaleView` `{ value, limit? }` read-only
- `LinksEditor` `{ value, onChange(links), entityId? }`, `Backlinks` `{ id, showOutgoing? }`, `UrlList` `{ value, onChange }`, `NotesThread` `{ value, onChange, resolved? }`
- `ImageStrip` `{ value, onChange(images), dropArea? }`; `uploadImages(files)` → `ImageRef[]`; `imageFiles(dataTransfer)` → `File[]`
- `HistoryPanel` `{ id }`; `EntityDiff` `{ before, after, fields? }`; `DiffText` `{ before, after }`; `changedFields(before, after)`; `ReviewBanner` `{ id }` with Accept / Revert
- `EntityEditor` `{ id, headerExtra?, headerLead? }` the content of an entry's full view: header, then the sheet, or every field when "All fields" is on. A view does not embed it to show an entry: it opens the entry in place with `EntitySheet`, or goes to it with `showOnPage`
- `createAndOpen(type, preset?)` asks for a name (unless `preset.name`), creates, opens; `quickCreate(type, preset?)` → `Entity | null` without opening; `NewButton` `{ type, preset?, …Button props }`
- `mergeDialog(ids)` → `Promise<boolean>`: asks which of these entries of one collection stays, shows what the merge does, and does it
- `fieldLabel(type, key)` (a key that is no longer in the schema is spelled out in words: `openFromStart` reads "Open from start"), `fieldText(type, key, value, findEntity)`, `entityFilePath(entity)`, `agentReference(entity)`

```tsx
<EntityPicker to={['beats']} multi value={ids} onChange={setIds} trigger={(p) => <Button icon="Plus" {...p}>Add beats</Button>} />
<FieldEditor def={def} value={e[def.key]} entityId={e.id} onChange={(v) => patchEntity(e.id, { [def.key]: v ?? null })} />

<RationaleEditor value={e.rationale} onChange={(r) => patchEntity(e.id, { rationale: r ?? null })} />
<ImageStrip value={e.images} onChange={(images) => patchEntity(e.id, { images })} />

<MarkdownEditor value={e.summary} onChange={(summary) => patchEntity(e.id, { summary })} placeholder="One sentence" />
<SplitPane prefKey="board" panel={<EntityEditor id={id} />}>…</SplitPane>

const flash = useFlash(e.id);                       // pulse on remote change
<div className={cx('my-node', flash && 'flash')}><ReviewDot id={e.id} />…</div>
```

Autosaving controls (`MarkdownEditor`, `FieldEditor`, `RationaleEditor`, `NotesThread`…) want the promise from
`patchEntity` returned from `onChange`: that is how they keep the text when a save fails. They hold local
drafts, so give them a `key` with the entity id when the same slot can switch to another entity.

## story (`src/story/`)

- `StorySpine` `{ highlight?: string[], selected?, onPick?(beatId), size?: 'sm'|'md'|'lg' }` from `story/StorySpine.tsx`: the top-level beats of the active branch in
  telling order along one line, grouped by act. `sm` dots for use inline, `md` act names and the beat names that fit, `lg` every beat named. Moments light up the beat they
  belong to. Clicking a beat calls `onPick`; without it, and for an act's name at `md`, a click does what a click on a chip does there. Keep `highlight` stable. At `md` and `lg` a beat with cinematics (its moments' included) has a clapperboard above its mark
- `useCinematics()` → `{ byBeat, byPlace }` from `story/cinematics.ts`: the live cinematics of the active branch per beat and per place, in the order they play; `useBeatCinematics(beatId)` → one beat's.
  Both keep their identity until a cinematic changes. A cinematic is on one beat at most: the beat it names, or, when it plays the first time the player enters a place, the first beat in telling order set at that place (`beatOfCinematic(e, index, branch)`).
  `cinematicPreset({ beat?, location?, trigger })` → preset for `quickCreate('cinematics', …)`; `CINEMATIC`, `TRIGGERS`, `cinematicName(e)`, `byPlayOrder`
- `useChangedInside(beatId)` from `story/changedInside.ts` → how many of a beat's own entries carry an unreviewed change, for "N changed inside" on a row or card; `beatEntries(index, branch)` → `{ byBeat, byEntry }`, which entries those are
- `CinematicNote` `{ id, at: 'beat' | 'place' }` from `story/CinematicNote.tsx`: when it plays, in words (click to change), and its emotion goal. Goes in the `note` of an `EntryRow`
- `beatsInvolving(id, index)` from `story/appearances.ts` → beat ids where an entry appears, in story order: directly, or through one other entry (a dialogue in that beat,
  a room inside the place). `visibleBeats(id, index, branch)` limits it to a branch
- `useStoryModel()` → `{ acts, count, position, topOf, actOf }`, the same object until the sequence itself changes

## List pages (`views/collection`)

Every collection's page is generated from the schema. `CollectionDef.listDefaults` sets how it starts out: `layout` (`list` `tree` `table` `cards`), `groupBy` (a select/ref/refs
field, or `status` `branch` `tag` `act`), `sort` (a field, or `name` `status` `story` `connections` `updatedAt` `createdAt`; a leading `-` reverses it) and `facts` (the fields
read on each row; default: those marked `card`). The author's own choices, saved views and folded groups are stored per collection and win over these.

- A click on a row opens the entry under it in every layout: a list or tree row, a table row, and a card, which then lies across the whole grid. Only "Open full view" opens the full view.
- `#/<slug>/c/<collection>?open=<id>` goes to one entry: its group or its parents unfolded, its row open and at the top of the page. It is shown even where the filters or the search would hide it, with a line that says so.
- A closed row names the fields that changed while the Changes switch is on, and a beat's row says "N changed inside". A connection pill names its entry where a collection has one, and counts them where it has more; entries the row
  already names with a chip, or that head its group, are left out of the pills.
- A collection with a `state` select field shows that on the row in place of the status (`stateField` in `query.ts`). Rows of ideas, questions and requests also say how old the entry is and who made it.
- New entries are added on one line at the end of the page, or with the "+" on a group's heading, which fills in the group's value. "Fold groups" folds or unfolds every group; "Open all entries" opens every row on screen.
- The page has no key handlers on the window. Keys work where the focus is.

## CSS classes

- Text: `.display .head .title .meta .label .muted .faint .strong .mono .hue-ink`, `.truncate`, `.clamp-1` to `.clamp-4`, `.sr-only`
- Layout: `.row` (flex, centred), `.stack` (column), `.wrap .grow .spacer`, `.gap-1` to `.gap-5`, `.grid-cards` (auto-fill card grid)
- Views: `.view`, `.view-body` (scrolls, padded), `.view-canvas` (full-bleed), `.view-narrow` (reading width)
- State: `.flash`, `.is-cut` (dimmed, name struck through), `.md` / `.md-inline` (rendered markdown)

## canvas (`src/canvas/index.ts`): every node-and-line view uses this

- `BadgerCanvas` `{ nodes, edges, onNodesChange?, onEdgesChange?, onConnect?, nodeTypes?, edgeTypes?, minimap?, fitKey?, openOnClick?, children?, …ReactFlow props }`
  React Flow, themed for both themes, dotted background, zoom controls, re-fits when `fitKey` changes. Wraps its own provider.
  `fitMinZoom` stops a fit from shrinking the picture below a size that can be read; the rest is reached by panning.
- `KeepInView` `{ id }` (a child of the canvas) pans so the picked node is in view.
- `Dock`, `DockHead`, `DockEntryHead` (`src/canvas/Dock.tsx`): the full view of a diagram page. It slides up over the
  whole stage, with Back and Close in its head and the entry in two columns when it is wide. Escape and the browser's Back button close it.
- `useEscape(open, close)` and `useBackCloses(close)` (`src/lib/overlay.ts`): Escape and the browser's Back button for anything that opens over a page.
  Defaults: `nodesConnectable={false}`, `deleteKeyCode={null}`; pass your own to enable drawing or deleting connections.
  Node type `"entity"` and edge type `"badger"` are always registered; pass extra `nodeTypes`/`edgeTypes` as module-level constants.
  Clicking an `"entity"` node does what a click on a chip does there: the entry opens where the page has a place for it (`PickContext`), or else on its own page (`openOnClick={false}` to stop).
  A view with a dock selects the node for the dock in `onNodeClick`; no click or double click on a node opens the full view of the whole entry. Put it in a `className="view-canvas"` container.
- `EntityNode` data: `{ id, size?: 'sm'|'md'|'lg', flow?: 'LR'|'TB', hue?, kicker?, footer?, dim?, connectable?, hideStatus? }`. `NODE_SIZE[size]` = `{width, height}` in rem.
  Writing a custom node? Reuse the `.cv-node`, `.cv-node-head`, `.cv-node-name`, `.cv-node-summary`, `.cv-node-foot`, `.cv-handle` classes (`canvas/canvas.css`).
- `BadgerEdge` data: `{ label?, line?: 'solid'|'dashed'|'dotted'|'strong', hue?, dim? }`; add `markerEnd: ARROW` for an arrow head.
- `layoutGraph(nodes: {id,width,height}[], edges: {source,target}[], { direction?: 'LR'|'TB', nodeGap?, rankGap? })` → `Map<id, {x,y}>` (dagre).
- **Canvas coordinates are in rem** (layout results, anything you persist such as `beat.pos`). Convert at the React Flow boundary:
  `const rem = useRemPx(); position: toPx(pos, rem)` and on drag end `toRem(node.position, rem)`. This keeps layouts intact under Ctrl +/-.
- Overlay helpers: `.cv-panel` (toolbar pill), `.cv-legend`, `.cv-legend-row`, `.cv-legend-line(.is-dashed|.is-dotted|.is-strong)`; position with React Flow's `<Panel position="top-left">`.

```tsx
const rem = useRemPx();
const pos = useMemo(() => layoutGraph(items.map((e) => ({ id: e.id, ...NODE_SIZE.md })), links, { direction: 'LR' }), [items, links]);
const nodes = items.map((e) => ({ id: e.id, type: 'entity' as const, position: toPx(pos.get(e.id)!, rem), data: { id: e.id } }));
const edges = links.map((l) => ({ id: `${l.source}>${l.target}`, type: 'badger' as const, source: l.source, target: l.target, markerEnd: ARROW, data: { label: l.rel } }));
<div className="view-canvas"><BadgerCanvas nodes={nodes} edges={edges} fitKey={nodes.length} minimap /></div>
```
