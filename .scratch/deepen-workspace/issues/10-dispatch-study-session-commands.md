# 10: Study Session commands go through `dispatch`

**What to build:** Every command a learner issues during a **Lesson**, **Review**, **Placement** or **Free Practice** goes through the Workspace Shell's `dispatch`, with browser effects through ports. The level-up milestone's three-second auto-dismiss runs on the clock port. Learners see no change. See the spec: `.scratch/deepen-workspace/spec.md` (section "Workspace Shell: the command interface").

**Blocked by:** 09 (`dispatch` skeleton with ports)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] These commands move into `dispatch`, with behaviour unchanged:
  - `toggle-wrapup`, which keeps the draft answer;
  - `next-lesson`, `previous-lesson` (scroll to top on success);
  - `lesson-jump` (payload: index);
  - `toggle-info`;
  - `submit-answer` (payload: answer);
  - `dont-know`;
  - `continue-answer`;
  - `dismiss-levelup`.
- [x] After an answer, the outcome is applied as today:
  - a **Retry** shows its prompt;
  - a failure toasts;
  - a level unlock toasts;
  - focus moves to the continue control.
- [x] A shown milestone auto-dismisses after three seconds through the clock port. The timer is cleared when the session ends or the milestone is dismissed manually.
- [x] The F shortcut dispatches `toggle-info` under exactly today's conditions. Kana conversion while typing stays in the entry module.
- [x] The moved actions are removed from the entry module's old action chain.
- [x] Workspace Shell tests wire a real Study Session, built however Study Session is constructed at the time, with recording fake ports and a fake clock. They cover:
  - Wrap-up toggle;
  - lesson stepping;
  - Retry vs. a wrong answer;
  - a level-unlock toast;
  - milestone auto-dismiss after three seconds;
  - manual dismissal cancels the timer.
- [x] `npm test` and `npm run verify` pass.

## Comments

- Implemented in commits `c3a2056` (routed Study Session commands, post-answer outcomes, `showRetry`/`dismissRetry` ports, clock-port 3s milestone auto-dismiss and timer cancellation, and real-Study-Session tests through `dispatch`) and `b9b447b` (review cleanup: extracted shared `stepLesson` helper in `workspace-shell.mjs`). Verified with `npm test` (183/183 passing) and `npm run verify`.
- Revision 1 implemented in commit `4938f86` (added Workspace Shell integration test wiring the real Profile Store over a memory cloud and real Study Session to verify mid-save owner changes end stale, silent, without rolling back the new owner's state, and tear down the session). Verified with `npm test` (213/213 passing) and `npm run verify`.

## Revision 1: code review 2026-12-23

A two-axis code review (Standards and Spec) of the implementation found issues in this ticket's area. The items below must be fixed. Status has been reset to `ready-for-agent`.

**How to work this revision:**
- Do only the items listed here. Everything already ticked above stays as it is.
- Revisions on tickets 02–17 touch shared modules (Workspace Shell, Practice in Context, Study Session, the entry module), so work them one at a time in ticket-number order. Do the revision on ticket 17 last.
- Run `npm test` and `npm run verify` before and after.
- When done, tick the boxes below, set `Status: resolved`, and add an entry to `## Comments` naming the commit.

- [x] **Add a Workspace Shell test with the real Profile Store** over the memory cloud (the same helpers the Profile Store tests use) and a real Study Session. Scenario:
  1. A save starts from a Study Session command, for example `continue-answer` completing a **Review** Subject.
  2. While the save is in flight, the owner changes: the memory cloud signs in another user, or the store's epoch moves.

  Expected result:
  - the save ends stale;
  - no toast;
  - the new owner's state is not rolled back;
  - the session has been torn down by the owner-change hook.

  This replaces or supplements the existing test that fakes `{stale:true}`.

_Source: Spec review #10. The spec's testing decision asks for "an owner change mid-save is stale, silent and not rolled back" at the shell seam, with the real Profile Store._
