# 13: Settings changes, Progress Backup export and reload go through `dispatch`

**What to build:** Changing Settings, exporting a **Progress Backup** and reloading after a failed level all go through the Workspace Shell's `dispatch`. Batch size, daily lesson target and review batch size accept only the values the Learner Profile allows. One intended behaviour change: while the busy cover shows, a settings change is now silently ignored instead of toasting "Please wait for the current sync to finish." See the spec: `.scratch/deepen-workspace/spec.md` (sections "Workspace Shell: the command interface" and "Solution").

**Blocked by:** 09 (`dispatch` skeleton with ports)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] Commands `set-batch-size`, `set-daily-target` and `set-review-batch-size` (payload: value) move into `dispatch`. Each accepts only a value in the Profile module's exported allowed lists (batch sizes, daily lesson targets, review batch sizes). Any other value is rejected without saving.
- [x] `rename` (payload: name) saves a trimmed, non-empty name. `set-days-studied` (payload: value) saves a non-negative integer. Both keep today's success toasts.
- [x] All settings saves apply the save outcome the same way:
  - stale → silent;
  - success → toast the notice or the success message;
  - failure → toast the notice when present.
- [x] Settings commands go through the busy rejection like every other command.
- [x] `export` serialises the Progress Backup inside `dispatch`, calls the `download` port with today's filename, and toasts as today.
- [x] `reload-page` leaves the current session through the shell, then calls the `reloadPage` port.
- [x] The entry module's settings buttons and the rename and days-studied forms dispatch these commands. Its old handlers and its settings-save helper are removed.
- [x] Workspace Shell tests use the real Profile Store over memory storage and recording fake ports. They cover:
  - allowed and disallowed values for each setting;
  - the rename and days-studied rules;
  - silent rejection while busy;
  - export calls `download` with a parseable Progress Backup;
  - reload leaves the session, then calls `reloadPage`.
- [x] `npm test` and `npm run verify` pass.

## Comments

- Implemented in commit `87b8ba1` (review fixes in `438d1e7`). `npm test` (197/197) and `npm run verify` pass.
- Revision 1 implemented in commit `98c6aea`. `npm test` (213/213) and `npm run verify` pass.

## Revision 1: code review 2026-12-23

A two-axis code review (Standards and Spec) of the implementation found issues in this ticket's area. The items below must be fixed. Status has been reset to `ready-for-agent`.

**How to work this revision:**
- Do only the items listed here. Everything already ticked above stays as it is.
- Revisions on tickets 02–17 touch shared modules (Workspace Shell, Practice in Context, Study Session, the entry module), so work them one at a time in ticket-number order. Do the revision on ticket 17 last.
- Run `npm test` and `npm run verify` before and after.
- When done, tick the boxes below, set `Status: resolved`, and add an entry to `## Comments` naming the commit.

- [x] **`set-days-studied` parses the way it did before this work:** integer-parse the input text and take the leading integer, as `parseInt(text, 10)` does. Reject `NaN` and negative values. Do not use `Number()` here.
- [x] Tests cover:
  - `"1e2"` saves 1;
  - `"12"` saves 12;
  - `"-3"` is rejected;
  - `""` is rejected.

_Source: Spec review #5 (an unallowed behaviour change: `"1e2"` saved 100)._
