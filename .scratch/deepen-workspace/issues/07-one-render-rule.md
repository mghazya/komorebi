# 07: One render rule: every state change notifies, renders are coalesced

**What to build:** The screen re-renders exactly once after any change, and nobody decides by hand when to render.
- Study Session notifies its change hook on every state transition, as Practice in Context already does.
- The entry module coalesces all change notifications into at most one render per microtask.
- Command handlers never call render.
- Dismissing the level-up milestone becomes a state change instead of removing a DOM element.

Learners see the same screens without double renders, with draft answers and cursor positions preserved. See the spec: `.scratch/deepen-workspace/spec.md` (section "One render rule").

**Blocked by:** 02 (Study Session trusts the save outcome), 04 (Workspace Shell decides busy)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] Study Session notifies its change hook on every state transition:
  - starting and leaving;
  - Lesson step and jump;
  - the info toggle;
  - the **Wrap-up** toggle;
  - answer submission, including a **Retry**;
  - continue;
  - milestone dismissal;
  - mark-known;
  - **Placement** graduation;
  - the existing saving, failure and success phases.
- [x] The Workspace Shell module exports a DOM-free render scheduler:
  - any number of notifications in one tick produce exactly one render call;
  - an `afterRender(fn)` helper runs callbacks after that render.
- [x] Workspace Shell tests cover the scheduler.
- [x] Every change hook wired in the entry module (Profile Store, Study Session, Practice in Context, the shell's render callback) goes through the scheduler.
- [x] Every manual render call that follows a command in the entry module is removed.
- [x] Focus, scroll and cursor restoration that used to follow a manual render now runs in `afterRender`, so they still apply to the new DOM. Ticket 09 turns them into ports.
- [x] Dismissing the level-up milestone is a Study Session state change followed by the normal re-render. There is no direct DOM removal of the tooltip.
- [x] The shell's "render preserving answer" helper and its tests are deleted. Render keeps preserving the draft answer and cursor position, as it already does.
- [x] Study Session tests assert that the change hook fires for each transition listed above.
- [x] `npm test` and `npm run verify` pass.

**Notes for the implementer:**
- Practice in Context already notifies on every transition; do not change that.
- The three-second milestone auto-dismiss timer stays where it is in this ticket. Ticket 10 moves it behind a clock port.

## Comments

- Implemented in `d729c51` and cleaned up after code review in `e5fab0b`. `npm test` (166/166) and `npm run verify` pass.
