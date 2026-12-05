# 03: Review mode, active pool refilling, and milestones

**What to build:** Move **Review** execution behind `createStudySession` and wire the Browser UI to use it. Due **Subjects** are sorted and batched by `reviewBatchSize`, paced through an active pool of up to 10 **Subjects** refilled from `unstarted` as each **Subject** completes, saved atomically per **Subject** only when its final queued part is answered right (with safe rollback on save failure), and emit milestone notifications when crossing Guru I, Master, Enlightened, or Burned without disturbing the active answer input.

**Blocked by:** 01: Study Session controller seam, async-save guard, and Free Practice

**Status:** ready-for-agent

- [ ] Starting **Review** selects due **Subjects** up to `reviewBatchSize`, seeds the active pool (up to 10 **Subjects**) and `unstarted` queue, and refills from `unstarted` with staggered queue re-insertion as active **Subjects** finish.
- [ ] Submitting the final correct part for an active **Review** **Subject** saves `completeReview` + `recordLevelUnlock` through the shared async-save guard; **Retry** never increments answers/mistakes or triggers a save, and a failed save (`false`, `'blocked'`, or rejection) rolls back counters/mistakes/queue cleanly without marking the **Subject** finished or crashing on cleared session state.
- [ ] Stale async completions when the learner switches profiles or exits mid-save are discarded without mutating the new session or profile.
- [ ] Crossing stages `5`, `7`, `8`, or `9` (up or down) sets `milestone` on `view()` and `Outcome`, and `dismissMilestone()` clears it silently without triggering `onChange` so Browser UI focus and typed input drafts remain intact alongside the 3-second auto-dismiss timer.
- [ ] Direct `node:test` seam tests verify pool sizing/refilling, per-**Subject** atomic save + rollback on failure, stale-owner discard, **Retry** safety, milestone detection, and silent `dismissMilestone`.
