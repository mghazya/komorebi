# 04: Review Wrap-up and paused-session persistence (`reviewStore`)

**What to build:** Move reversible **Wrap-up** and paused **Review** persistence (`komorebi.review-session.<profileId>`) inside `createStudySession` behind its `reviewStore` **adapter** and wire Browser UI resume/leave/`beforeunload` flows. Learners can pause unstarted **Subjects** with **Wrap-up**, reload or leave mid-**Review**, see accurate remaining counts on the dashboard, and resume from the exact queue and **Wrap-up** state—while existing saved browser **Review** records continue resuming cleanly.

**Blocked by:** 03: Review mode, active pool refilling, and milestones

**Status:** ready-for-agent

- [ ] `toggleWrapUp()` during an active **Review** `quiz` reversibly moves `unstarted` **Subjects** into `pausedIds` (updating `selected` and `wrapUp`), restores them when toggled off, checkpoints to `reviewStore`, and Browser UI preserves the active answer input value and cursor selection across **Wrap-up** redraws.
- [ ] `reviewStore` persistence inside the **Study Session** module uses `{ getItem, setItem, removeItem }` (defaulting to `localStorage`), preserves the `komorebi.review-session.<profileId>` key and JSON schema (`profileId`, `selectedIds`, `unstartedIds`, `activeIds`, `queue`, `mistakes`, `finished`, `answers`, `correct`, `startedAt`, `wrappingUp`, `totalQuestions`), and adds optional `pausedIds` round-tripping.
- [ ] Corrupt, empty, missing-**Subject**, or wrong-profile records in `reviewStore` are silently evicted on read without throwing; `view()` exposes `resumableReview` (`{ remainingCount, startedAt, wrappingUp } | null`) when idle.
- [ ] Starting **Review** auto-resumes an existing valid `reviewStore` record (unless explicitly disabled), `checkpoint()` flushes active **Review** state on `leave()` and `beforeunload`, and completing a **Review** clears `reviewStore` only after final saves succeed.
- [ ] Direct `node:test` tests with an in-memory `reviewStore` **adapter** verify backward-compatible hydration of legacy records without `pausedIds`, full `pausedIds` **Wrap-up** round-trip across leave/resume, corrupt-record eviction, and clearing on completion.
