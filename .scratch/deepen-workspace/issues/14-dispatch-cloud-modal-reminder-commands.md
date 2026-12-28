# 14: Cloud, modal and Review Reminder commands go through `dispatch`

**What to build:** The remaining markup actions go through the Workspace Shell's `dispatch`:
- the **Cloud Account** recovery actions;
- opening the account, Guest Profile and Subject modals;
- the **Review Reminder** toggle and retry.

Modal *content* and its flows stay in the entry module behind the `openModal` port, because they belong to a later candidate. Learners see no change. See the spec: `.scratch/deepen-workspace/spec.md` (sections "Workspace Shell: the command interface" and "Out of Scope").

**Blocked by:** 08 (Review Reminder module), 09 (`dispatch` skeleton with ports)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] These commands move into `dispatch`, with behaviour unchanged:
  - `retry-cloud`: if the outcome needs auth, open the account modal; otherwise toast the notice;
  - `reload-cloud`: today's confirmation through the `confirm` port when there are pending changes, then reload and toast the notice;
  - `upload-guest`: toast the notice.
- [x] Modal commands call the `openModal` port:
  - `account` → `openModal('account')`;
  - `change-password` → `openModal('account', {mode:'new-password'})`;
  - `profiles` → `openModal('profiles')`;
  - `view-subject` (payload: Subject id) → `openModal('subject', {id})`.
- [x] The entry module's `openModal` adapter calls its existing account, Guest Profile and Subject modal functions.
- [x] `toggle-reminders` and `refresh-reminders` call the Review Reminder module's `toggle()` and `refresh()`.
- [x] After this ticket, the entry module's old action chain handles no markup actions. Delete it, so every click on a markup action goes through the single delegated `dispatch` handler. If the chain still handles any action, move that action into `dispatch` and note it under `## Comments`.
- [x] Workspace Shell tests, with recording fake ports and a fake Review Reminder, cover:
  - each moved command;
  - `reload-cloud` with and without pending changes, including a declined confirmation.
- [x] `npm test` and `npm run verify` pass.

**Notes for the implementer:** Ticket 14 assumes tickets 10–13 are done before it closes the old chain. If one is not, leave the chain in place for that ticket's actions and say so under `## Comments`.

## Comments

- Implemented in commit `2e4e0ef` (review fixes in `f580d3b`). Also moved `prev-dashboard-level` and `next-dashboard-level` from the old action chain into `dispatch` so `handleLegacyAction` (and `confirmAndReloadCloud`) could be deleted completely (ticket 15 will later compute them from the projection's clamped level). `npm test` (201/201) and `npm run verify` pass.
