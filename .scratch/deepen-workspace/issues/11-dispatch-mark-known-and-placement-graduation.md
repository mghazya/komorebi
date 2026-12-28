# 11: Marking a Subject known and Placement graduation go through `dispatch`

**What to build:** The two commands with the most domain rules move behind the Workspace Shell's `dispatch`: marking a **Subject** as known, and graduating a **Placement** level. Each comes with its confirmation, guards, toasts and routing. Learners see no change. See the spec: `.scratch/deepen-workspace/spec.md` (section "Workspace Shell: the command interface").

**Blocked by:** 06 (Sessions receive one Curriculum), 09 (`dispatch` skeleton with ports)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] `mark-known` (payload: Subject id) moves into `dispatch`, with today's rules:
  1. A Subject already at Guru or beyond is refused with today's message, checked through the Curriculum's `statusOf`.
  2. Otherwise it asks today's confirmation through the `confirm` port, and does nothing if declined.
  3. It calls Study Session's mark-known.
  4. It applies the outcome:
     - stale → silent;
     - failure → toast the notice;
     - level unlock → toast;
     - `sessionEmptied` → close the modal and go to the dashboard;
     - otherwise → close the Subject modal and toast success.
- [x] `graduate-level` moves into `dispatch`:
  1. It asks today's confirmation through the `confirm` port.
  2. It calls Study Session's Placement graduation.
  3. It toasts a level unlock, and the outcome notice.
- [x] The Subject modal's mark-known button dispatches `mark-known`. The modal content itself stays in the entry module.
- [x] The old implementations of these two actions are removed from the entry module.
- [x] Workspace Shell tests use a real Study Session, a fixture Curriculum, the real Profile Store over memory storage, and recording fake ports. They cover:
  - mark-known on the last Lesson Subject routes to the dashboard and toasts;
  - the Guru guard refuses;
  - a declined confirmation changes nothing;
  - a level-unlock toast;
  - Placement graduation, both confirmed and declined.
- [x] `npm test` and `npm run verify` pass.

## Comments

- Implemented in commits `0ca1c21` and `eb98270` (code review follow-up). Both `npm test` (188 passing) and `npm run verify` pass.
