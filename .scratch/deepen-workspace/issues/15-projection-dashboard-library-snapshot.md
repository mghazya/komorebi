# 15: Workspace Projection for the dashboard and Study Library, with a shell snapshot

**What to build:** What the dashboard and the Study Library show is decided by a new pure module, the Workspace Projection, from a plain-data snapshot that the Workspace Shell assembles. Level and page bounds are clamped when read, and render never mutates shell state. The dashboard level commands move into `dispatch` and step from the clamped value. Learners see no change. See the spec: `.scratch/deepen-workspace/spec.md` (sections "Workspace Projection" and "Workspace Shell: the command interface").

**Blocked by:** 06 (Sessions receive one Curriculum), 09 (`dispatch` skeleton with ports)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] A new pure Workspace Projection module exports `projectWorkspace(snapshot)`.
- [x] In this ticket it handles the dashboard and Study Library screens. It returns `{screen, props}`, where `props` are exactly what the pure view module's dashboard and library renderers take today.
- [x] The projection imports the Learning Engine for aggregates, given `curriculum.subjects`. It has no DOM access and no module handles, and never mutates its input.
- [x] The Workspace Shell exposes `snapshot({now, draftAnswer})`, which returns plain data: the Curriculum, the Profile Store view, the shell's own state, the Study Session view, the Practice in Context view and catalog, and `now`.
  - The Curriculum is allowed because it is an immutable value.
  - Session and store objects are not allowed.
- [x] **Clamp on read.** The shell stores the requested dashboard level, library level and library page. The projection clamps:
  - the dashboard level into the range from the first available level to the learner's level (the Study Library level allows `'all'` and locked available levels, falling back to the learner's level only when the requested level is not available);
  - the page into the page count.
- [x] Render no longer calls the shell's set-dashboard-level, set-library-level or clamp-library-page.
- [x] Study Library filtering, search and paging move from the entry module into the projection.
- [x] `prev-dashboard-level`, `next-dashboard-level` and `dashboard-level` (payload: level) move into `dispatch`, computed from the clamped value with today's bounds.
- [x] Render uses the projection for these two screens. Other screens are unchanged in this ticket.
- [x] New Workspace Projection tests use plain snapshot objects (deep-frozen, to prove no mutation). They cover:
  - the selected dashboard level never exceeds the learner level;
  - library level and page clamping;
  - filter and search;
  - dashboard props agree with the Learning Engine on a fixture.
- [x] Workspace Shell tests cover bounded dashboard level stepping.
- [x] `npm test` and `npm run verify` pass.

## Comments

- Implemented in commits `3a07447` and `ca3c7cd` (review cleanups). All 205 tests and `npm run verify` pass.
- **Library level clamping decision:** Kept existing Study Library behaviour where learners can browse `'all'` or any locked level in `curriculum.availableLevels` (with the browse-only notice); the projection falls back to `learnerLevel` only when the requested level is not in `availableLevels`. The `learnerLevel` upper-bound clamp applies to the dashboard level only.
- **Revision 1** implemented in commit `65c3c48`. All 213 tests and `npm run verify` pass.

## Revision 1: code review 2026-12-23

A two-axis code review (Standards and Spec) of the implementation found issues in this ticket's area. The items below must be fixed. Status has been reset to `ready-for-agent`.

**How to work this revision:**
- Do only the items listed here. Everything already ticked above stays as it is.
- Revisions on tickets 02–17 touch shared modules (Workspace Shell, Practice in Context, Study Session, the entry module), so work them one at a time in ticket-number order. Do the revision on ticket 17 last.
- Run `npm test` and `npm run verify` before and after.
- When done, tick the boxes below, set `Status: resolved`, and add an entry to `## Comments` naming the commit.

- [x] **Bug: library paging steps from the stored page, not the visible page.**
  - Scenario: a learner is on library page index 3 and switches to a Guest Profile whose list has 3 pages. The projection shows index 2, but the shell still stores 3. The first click on "Previous" visibly does nothing.
  - The same happens when the learner level changes while the library level is the default.
  - **Fix:**
    - The projection's library props include the clamped `page` plus absolute `prevPage`/`nextPage` targets (`null` at the ends).
    - The pager buttons carry the absolute target.
    - `library-page` sets that absolute page, and the shell no longer adds a delta.
  - Test, across projection and shell: stored page 3, visible page index 2 of 3 → after dispatching Previous, the visible page is index 1.
- [x] **Treat the dashboard level the same way, which also removes the shell's dependency on the projection.**
  - The projection computes absolute `prevLevel`/`nextLevel` targets (`null` when the arrow is disabled), and the prev/next buttons carry them.
  - `prev-dashboard-level` and `next-dashboard-level` set the level they are given, and `dashboard-level` (the select) sets the selected level.
  - The shell stores requested values only. It no longer imports `clampDashboardLevel`, and no longer computes the learner level for this. Delete `stepDashboardLevel` and its bounds helper from the shell.
  - Move the "within learner bounds" assertions to projection tests. Shell tests assert that the given level is stored.
- [x] **Keep the library level behaviour as it is:** a learner may browse a locked level from the library selector, and the projection falls back only when the requested level is not available.
  - Correct the acceptance criterion above: the "learner's level" clamp applies to the dashboard level only.
  - Add a `## Comments` entry explaining the decision.
- [x] **Give the Workspace Projection module a header** stating its contract: pure, no DOM, never mutates the snapshot, holds no module handles, and is fed by the Workspace Shell's `snapshot`.
- [x] **Normalise the dashboard filter (`'all'` → `'radical'`) in one place:** the projection, on read. Remove it from the shell's view change.
- [x] **Give the library page size one source:** the Workspace Shell's default (48), passed through `snapshot`. Remove the entry module's constant and the projection's own default; tests pass the page size in the snapshot.
- [x] **Rename `contextCatalog` / `EMPTY_CONTEXT_CATALOG`** in the snapshot and the projection to `grammarPackCatalog` / `EMPTY_GRAMMAR_PACK_CATALOG` (glossary: **Grammar Pack**). The pure view module's prop names stay as they are.

_Sources: Spec review #1 and #9; Standards review (an incidental bug on library paging; Feature Envy on `clampDashboardLevel`; a missing purity header; Duplicated Code on filter normalisation and page size; glossary naming)._
