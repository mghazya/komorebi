# 12: Practice in Context commands go through `dispatch`

**What to build:** Every command a learner issues inside **Practice in Context** goes through the Workspace Shell's `dispatch`: answering, **Follow-up**, the reading toggle, **Word Help** and advancing. Effects run through ports. Learners see no change. See the spec: `.scratch/deepen-workspace/spec.md` (section "Workspace Shell: the command interface").

**Blocked by:** 09 (`dispatch` skeleton with ports)

**Status:** resolved

**Before you start:** Read the spec and the glossary. Keep learner-visible behaviour identical unless this ticket says otherwise. Run `npm test` and `npm run verify` before and after. When done, tick the boxes, set `Status: resolved`, and add a `## Comments` entry naming the commit.

- [x] These commands move into `dispatch`, with behaviour unchanged:
  - `context-choice` (payload: choice), with focus as today;
  - `start-context-followup` (scroll to top on success);
  - `toggle-context-reading`;
  - `context-word-help` (payload: word index);
  - `close-context-word-help`;
  - `next-context-question`: stale → silent; toast any notice; scroll to top when advanced or completed.
- [x] The Escape shortcut dispatches `close-context-word-help` under exactly today's conditions: not while typing in an input, and only while Word Help is open.
- [x] The moved actions are removed from the entry module's old action chain and old choice binding.
- [x] Workspace Shell tests wire a real Practice in Context (with a fixture Grammar Pack loader) and recording fake ports. They cover:
  - choose → Follow-up → **Worked Example**;
  - Word Help open and close;
  - advancing scrolls to the top;
  - a stale completion save is silent.
- [x] `npm test` and `npm run verify` pass.

## Comments

- Implemented in commit `164b529`. Both `npm test` (192 passing) and `npm run verify` pass.
