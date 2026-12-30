# 03: Practice in Context trusts the Profile Store's save outcome

**What to build:** **Practice in Context** stops interpreting save results itself. It reads the Profile Store's single outcome `{ok, blocked, stale, notice}` directly, treats `stale` as "discard silently", and decides staleness only from its own async token. Learners see no change. See the spec: `.scratch/deepen-workspace/spec.md` (section "Study Session and Practice in Context").

**Blocked by:** 01 (Profile Store reports every save with one outcome)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] Practice in Context no longer contains its own save-result normalisation function or "blocked" notice constant. Its default completion-failure text stays, and is used when a failed outcome has no notice.
- [x] Its default save adapter returns `{ok:true, blocked:false, stale:false, notice:null}`.
- [x] The async guard no longer compares profile owner ids. Staleness comes from:
  - the async token, which is bumped by leave, reset and every new capture;
  - a `stale:true` save outcome.

  Pack loading in `open` follows the same rule.
- [x] A stale completion save is discarded silently: no failure state, no notice.
- [x] A non-stale failure keeps today's failure behaviour.
- [x] Test fakes that return `'blocked'` or other legacy shapes return object outcomes.
- [x] Owner-change-mid-save tests are rewritten. They now use either a fake save resolving `{stale:true}` or a reset during the save.
- [x] `npm test` and `npm run verify` pass.

**Notes for the implementer:**
- When the owner changes, the entry module's owner-change hook resets Practice in Context. That bumps the async token, so the token alone catches it.
- The busy hook (`onBusy`) is NOT touched here. Ticket 04 folds it into the change hook.

## Comments

- Implemented in commit `cd8fff3` (`Read single save outcome in Practice in Context and use token-only staleness`).
- Revision 1 implemented in commit `8cce6fd` (`Trust Profile Store outcome directly, remove reset(), and notify on idle leave in Practice in Context`).

## Revision 1: code review 2026-12-23

A two-axis code review (Standards and Spec) of the implementation found issues in this ticket's area. The items below must be fixed. Status has been reset to `ready-for-agent`.

**How to work this revision:**
- Do only the items listed here. Everything already ticked above stays as it is.
- Revisions on tickets 02–17 touch shared modules (Workspace Shell, Practice in Context, Study Session, the entry module), so work them one at a time in ticket-number order. Do the revision on ticket 17 last.
- Run `npm test` and `npm run verify` before and after.
- When done, tick the boxes below, set `Status: resolved`, and add an entry to `## Comments` naming the commit.

- [x] **Remove the save-outcome normalisation that crept back in**, as in ticket 02's revision.
  - Read the four fields directly from the save adapter's result.
  - Keep one success constant for the default adapter, and one thrown-save → failure path.
  - Remove the repeated outcome literals.
  - The default completion-failure text stays.
- [x] **Delete Practice in Context's `reset()`.** It is now only an alias of `leave({force:true})`.
  - The Workspace Shell's teardown calls `leave({force:true})` directly; remove its "reset if present, else leave" branch.
  - Update the tests that call `reset()`.
- [x] **Leaving an idle session notifies.** Leaving a Practice in Context session that is not busy, while a session existed, calls the change hook. The spec says "notifies one change hook on every transition". Add a test.

_Sources: Standards review (Duplicated Code; Middle Man on `reset`); Spec review #11._
