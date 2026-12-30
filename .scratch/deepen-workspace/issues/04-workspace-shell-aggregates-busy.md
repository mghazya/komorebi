# 04: Workspace Shell decides "busy" and "can a session start" in one place

**What to build:** One module decides whether the workspace is busy, which busy message to show, and whether a **Study Session** or **Practice in Context** may start. The Workspace Shell aggregates busy from the Profile Store and both sessions. It uses the Profile Store's `capabilities.canSave` and `capabilities.saveBlockedNotice` to refuse starting a session while cloud sync is unresolved. Learners see the same busy cover and the same refusal message as today. See the spec: `.scratch/deepen-workspace/spec.md` (sections "Workspace Shell: the command interface" and "Profile Store: one save outcome").

**Blocked by:** 01 (Profile Store reports every save with one outcome)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] The Workspace Shell exposes `busy()`, returning `{message}` or `null`. It is busy when any of these is busy: the Profile Store view, the active Study Session view, or the active Practice in Context view.
- [x] The message uses today's precedence: the Profile Store's busy message, then Practice in Context's busy message, then "Saving your progress…".
- [x] The shell's constructor receives the Profile Store (it needs only `view()`). The `isBusy` and `canStartSession` options are removed.
- [x] Starting a Study Session or Practice in Context through the shell is refused:
  - silently while `busy()` is non-null, as today;
  - otherwise when `capabilities.canSave` is false, with a toast of `capabilities.saveBlockedNotice`.
- [x] The entry module's own busy helpers (the busy check, the busy message and the can-start check) are deleted. The busy cover and the action guard use `shell.busy()`.
- [x] Practice in Context's separate busy hook is removed. Every busy transition (pack loading start and end, a stale clear, forced leave, reset) notifies the change hook instead.
- [x] In the entry module, Practice in Context's change hook refreshes the busy cover and renders.
- [x] Workspace Shell tests cover:
  - busy aggregation and message precedence;
  - a start refused with the store's notice when cloud sync is unresolved;
  - the existing session-exclusion and busy-block tests, adapted to the new constructor.
- [x] Practice in Context tests that observed the busy hook now observe the change hook and the view's `busy`/`busyMessage`.
- [x] `npm test` and `npm run verify` pass.

## Comments

- Implemented in commit `1e19458` (code review cleanup in `5567791`). All 162 tests and `npm run verify` pass.
- Revision 1 fixed in commit `47af966`: `busy()` now uses `activeStudyView()` and `activeContextView()` so inactive sessions (such as Grammar Pack loading from the dashboard) do not make the workspace busy or block commands. All 210 tests and `npm run verify` pass.

## Revision 1: code review 2026-12-23

A two-axis code review (Standards and Spec) of the implementation found issues in this ticket's area. The items below must be fixed. Status has been reset to `ready-for-agent`.

**How to work this revision:**
- Do only the items listed here. Everything already ticked above stays as it is.
- Revisions on tickets 02–17 touch shared modules (Workspace Shell, Practice in Context, Study Session, the entry module), so work them one at a time in ticket-number order. Do the revision on ticket 17 last.
- Run `npm test` and `npm run verify` before and after.
- When done, tick the boxes below, set `Status: resolved`, and add an entry to `## Comments` naming the commit.

- [x] **Bug: `busy()` counts inactive sessions.** This ticket asked for busy from "the **active** Study Session view, or the **active** Practice in Context view". Today `busy()` reads both session views whether or not they are active.
  - Use the shell's existing active-view helpers.
  - The Profile Store's busy flag always counts.
- [x] Message precedence is unchanged, but Practice in Context's busy message only counts while that session is active.
- [x] **Restore the previous learner-visible behaviour:**
  - While a Grammar Pack loads after being opened from the dashboard, there is no busy cover and other commands are not rejected.
  - Practice in Context's own guard still refuses a second open while one is loading.
- [x] Workspace Shell tests cover:
  - an inactive Practice in Context whose view reports busy (pack loading) → `busy()` is `null`, and another command dispatches normally;
  - an active, busy Practice in Context → `busy()` returns its message.

_Source: Spec review #2 (an unallowed learner-visible change: a busy cover and blocked clicks while a Grammar Pack opens)._
