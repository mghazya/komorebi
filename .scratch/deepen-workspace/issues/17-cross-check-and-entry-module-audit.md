# 17: Cross-check every markup action against `dispatch`, and audit the entry module

**What to build:** A test guarantees that every action name in the rendered markup is handled by `dispatch`, so an orphan button can't ship. The Browser UI entry module is audited against the spec's final shape. Learners see no change. See the spec: `.scratch/deepen-workspace/spec.md` (sections "Browser UI entry module afterwards" and "Testing Decisions").

**Blocked by:** 10, 11, 12, 13, 14 (all `dispatch` command groups), 16 (Projection for every screen)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] A new test renders every screen through the pure view module, using the existing fixture input builders plus fixtures for the Study Session, Practice in Context, Settings, Guide, chrome and busy states. It collects every markup action name and asserts that `dispatch` returns `{handled:true}` for each (with fake sessions and ports).
- [x] The Cloud Account and Guest Profile modal renderers are explicitly excluded in the test, with a comment, because their flows stay in the entry module.
- [x] No test or script reads the entry module's source text. The Release Assets graph-walk tests are unaffected, because they use temp fixtures.
- [x] The entry module contains only:
  - the composition root;
  - the browser port adapters;
  - one delegated event handler calling `dispatch`, plus DOM-only input concerns such as kana conversion while typing;
  - render coalescing and the three-line render;
  - the 60-second dashboard refresh;
  - startup;
  - the account, Guest Profile and Subject modal flows.
- [x] Anything else found in the entry module is either moved behind an existing interface in this ticket, or listed under `## Comments` as a follow-up.
- [x] `npm test` and `npm run verify` pass.

## Comments

- Resolved in commits `e286045` and `64bfe35` (code-review fixes).
- Entry module (`app.mjs`) audit findings:
  - Moved `importProgress(file)` behind `shell.dispatch('import-backup', file)` (with unit test coverage in `tests/workspace-shell.test.mjs`).
  - Replaced per-render `bind()` re-attachment with delegated event listeners on `#app` (`click` driven by a single `CLICK_HANDLERS` table, plus `change`, `submit`, `input`), leaving only `bindAnswerInput()` for DOM-only kana conversion on `#answer` during reading prompts.
  - Confirmed no test or script reads `app.mjs` source text (only `tests/release-assets.test.mjs` uses temp fixtures and `scripts/release-assets.mjs` walks static imports).
  - Follow-ups (deferred/minor):
    - `window` `keydown` handler in `app.mjs` still inspects `activeContextView().activeWordHelp` and `activeStudyView()` feedback state synchronously so it only calls `event.preventDefault()` when a shortcut applies; moving shortcut eligibility into the shell would require a synchronous guard or shortcut-handling helper.
    - `profileStore.hooks.onOwnerChange` in `app.mjs` still calls `reviewNotifications.refresh()` directly alongside `shell.resetAllSessions()`.
    - The delegated `[data-page]` click handler still scrolls `.library-count` into view via `afterRender` in `app.mjs` rather than a scroll-into-view port on the shell.
- Revision 1 resolved in commit `3e62100` (plus domain docs/spec/tickets commit):
  - Narrowed `createWorkspaceShell`'s returned interface by removing legacy setters (`setFilter`, `setSearch`, `setDashboardLevel`, `setLibraryLevel`, `setLibraryPage`, `clampLibraryPage`; `stepLibraryPage` was already absent), deleted dead `clampLibraryPage`, and migrated the two remaining test callers in `tests/workspace-shell.test.mjs` to `dispatch` + `state()`/`snapshot()`. Zero production callers remained.
  - Updated `.scratch/deepen-workspace/spec.md` ("Further Notes → Behaviour changes to call out in review") with the three accepted learner-visible changes.
  - Re-ran the `app.mjs` audit after revisions 02–16: `onOwnerChange` now delegates to `shell.handleOwnerChange()`, `subjectDetails` uses `curriculum.statusOf().passed` (no `hasPassed` import), and `tests/app-view.test.mjs` now extracts and passes each rendered `data-*` dataset payload (including absolute `data-level` and `data-page` targets) to `shell.dispatch`.
  - Committed `GLOSSARY.md` (**Curriculum** entry) and `.scratch/deepen-workspace/` (spec and tickets).

## Revision 1: code review 2026-12-23

A two-axis code review (Standards and Spec) of the implementation found issues in this ticket's area. The items below must be fixed. Status has been reset to `ready-for-agent`.

**How to work this revision:**
- Do only the items listed here. Everything already ticked above stays as it is.
- Revisions on tickets 02–17 touch shared modules (Workspace Shell, Practice in Context, Study Session, the entry module), so work them one at a time in ticket-number order. Do the revision on ticket 17 last.
- Run `npm test` and `npm run verify` before and after.
- When done, tick the boxes below, set `Status: resolved`, and add an entry to `## Comments` naming the commit.

**Do this revision last, after the revisions on tickets 02–16.**

- [x] **Narrow the Workspace Shell's interface** to `dispatch`, `snapshot`, `busy`, `state`, and the lifecycle and navigation entry points production actually uses.
  - Remove the legacy setters that production no longer calls from the returned object: `setFilter`, `setSearch`, `setDashboardLevel`, `setLibraryLevel`, `setLibraryPage`, `stepLibraryPage`, `clampLibraryPage`.
  - Migrate their tests to `dispatch` plus `snapshot`/`state`.
  - Grep for production callers first. If one still needs a setter, keep it and note why in `## Comments`.
- [x] **Update the spec's "Further Notes → Behaviour changes to call out in review"** so it lists the accepted learner-visible changes:
  - every command except `search` is silently ignored while busy, including Progress Backup import and mark-known (which used to toast "Please wait…" or "A save is already in progress.");
  - Review Reminder shows a retry button after a connection failure;
  - Review Reminder status refreshes on entering Settings, and on owner change only while Settings is shown.
- [x] **Commit the uncommitted domain docs:** the **Curriculum** entry in the glossary, and the `.scratch/deepen-workspace/` spec and tickets.
- [x] Re-run the entry-module audit after the other revisions. The cross-check test must still pass with the new payload shapes and the absolute paging and level targets.

_Sources: Standards review (Middle Man / interface wider than the spec); Spec review #3, #4 and #7._
