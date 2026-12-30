# 09: Workspace Shell `dispatch` with browser ports, starting with navigation and session starts

**What to build:** The Workspace Shell becomes the workspace's command interface: `dispatch(command, payload)`, with every browser effect behind an injected port. This ticket builds the skeleton and moves the first group of commands: navigation, the Study Library controls, and starting a **Study Session** or **Practice in Context**. The other commands stay in the entry module's existing action chain until tickets 10–14. Learners see no change. See the spec: `.scratch/deepen-workspace/spec.md` (section "Workspace Shell: the command interface").

**Blocked by:** 04 (Workspace Shell decides busy), 07 (One render rule)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] The Workspace Shell exposes `dispatch(command, payload)`, which returns a promise of:
  - `{handled:false}` for an unknown command;
  - `{handled:true, busy:true}`, with nothing happening, while `busy()` is non-null;
  - `{handled:true}` otherwise.
- [x] The shell's constructor takes a `ports` object: `toast(text)`, `confirm(text) → boolean`, `focus(selector)`, `scrollTop()`, `openModal(name, payload)`, `closeModal()`, `download(filename, text)`, `reloadPage()`, and `clock` (`now`, `setTimeout`, `clearTimeout`).
- [x] The shell's existing toast, confirm and close-modal callbacks are replaced by these ports.
- [x] `focus` and `scrollTop` requests made during a command run after the next render, using ticket 07's scheduler.
- [x] The entry module implements the browser adapters for every port.
- [x] Command names are the existing markup action names. These commands move into `dispatch`, with behaviour unchanged:
  - `lessons`, `reviews`, `resume-reviews`, `placement`;
  - `practice`: **Free Practice** over the current library filter and search, limit 10;
  - `context-practice`: the pack id comes from the payload;
  - `finish`, `exit-session`.
- [x] For bindings that are not markup actions today, use these command names: `nav` (payload: view), `set-filter`, `search`, `library-page`, `library-level`.
- [x] The entry module has one delegated handler that turns a clicked element's action name and data attributes into a `dispatch` call. The moved actions are removed from the old action chain.
- [x] Unmoved actions keep working through the old chain.
- [x] Workspace Shell tests use recording fake ports and cover:
  - an unknown command;
  - silent rejection while busy;
  - each moved command;
  - focus and scroll running after render.
- [x] `npm test` and `npm run verify` pass.

**Notes for the implementer:**
- Dashboard level commands are NOT in this ticket. They move in ticket 15, together with clamp-on-read.
- Study Library level and page clamping stays as it is today until ticket 15.

## Comments

- Implemented in commits `8de9012` (Workspace Shell `dispatch`, injected browser ports, delegated `#app` action handler, and recording fake-port tests) and `31f60e9` (review fixes: glossary-compliant `librarySubjects` naming, strict `library-level` validation, and `handleLegacyAction` naming). Verified with `npm test` (178/178 passing) and `npm run verify`.
- Revision 1 implemented in commits `1356afb` (updated Workspace Shell header, single canonical payload shape per command with table comment, removed alias fallbacks and dead `openModal` branches, unified numeric parsing through `parseNumberPayload`, shared `finish`/`exit-session` and `reviews`/`resume-reviews` handlers, exempted `search` from busy rejection, updated all tests) and `4cf41ad` (code-review tidy-ups: `dispatchDataset` helper in `app.mjs`, removed unused `parseNumberPayload` default, deduplicated `library-level` focus). Verified with `npm test` (212/212 passing) and `npm run verify`.

## Revision 1: code review 2026-12-23

A two-axis code review (Standards and Spec) of the implementation found issues in this ticket's area. The items below must be fixed. Status has been reset to `ready-for-agent`.

**How to work this revision:**
- Do only the items listed here. Everything already ticked above stays as it is.
- Revisions on tickets 02–17 touch shared modules (Workspace Shell, Practice in Context, Study Session, the entry module), so work them one at a time in ticket-number order. Do the revision on ticket 17 last.
- Run `npm test` and `npm run verify` before and after.
- When done, tick the boxes below, set `Status: resolved`, and add an entry to `## Comments` naming the commit.

- [x] **Update the Workspace Shell's module header** to list what the shell owns now:
  - routing and view state;
  - the leave guard;
  - the viewport;
  - render scheduling;
  - busy aggregation;
  - the `dispatch` command table: Study Session, Practice in Context, settings, Progress Backup export and import, Cloud Account recovery, modal requests, Review Reminder;
  - the ports;
  - `snapshot`.
- [x] **One payload shape per command.** One rule applies to every command in the table, including those added by tickets 10–15:
  - markup actions receive the element's `dataset` object, exactly as the delegated handler builds it;
  - form and input bindings receive `{ value }`;
  - the file import receives `{ file }`.

  Write the command → payload table as a short comment above the command table. Make the entry module send exactly those shapes.
- [x] **Delete the alias fallbacks and dead branches.**
  - Alias fallbacks in the command handlers: `filter ?? value`, `pack ?? packId`, `index ?? lessonJump ?? value`, `wordIndex ?? index ?? value`, `'file' in payload ? … : payload`, and string-or-object `item ?? id`.
  - Dead branches in the entry module's `openModal` adapter: the string payload and `payload.item`.
- [x] **Parse numbers through the existing `parseNumberPayload` helper everywhere**: library level, lesson jump, Word Help index, and any other numeric payload. No hand-written copies.
- [x] **Share implementations between identical handlers**: `finish`/`exit-session`, and `reviews`/`resume-reviews`. If a pair is not truly identical, leave it and say so in `## Comments`.
- [x] **Exempt `search` from the busy rejection.**
  - Search only changes view state. Rejecting it loses the learner's typed text, because the next render rebuilds the search box from the old state while the busy cover shows.
  - Every other command stays rejected while busy.
  - Add a test: `search` while busy updates the shell state.
- [x] Update the tests to the single payload shapes.

_Sources: Standards review (stale header; Speculative Generality / Primitive Obsession on payload aliases; Duplicated Code); Spec review #4 (lost search text)._
