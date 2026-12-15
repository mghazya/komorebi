# 02: Absorb quiz queue, revealability, feedback, and hints privately into Study Session

**What to build:** The **Study Session** module privately owns active **Review** pool sizing, per-**Subject** question generation, post-answer revealability rules, feedback summaries, and post-answer hint banners (consuming `nearMiss` from the Learning Engine), disconnecting all production code from the shallow quiz module while keeping `createStudySession` as the sole interface.

**Blocked by:** 01: Return near-miss meaning matches from Learning Engine grading

**Status:** done

- [x] Active **Review** pool sizing (10 active **Subjects**), per-**Subject** question generation, post-answer revealability gating, feedback summary formatting, and hint banner generation live privately inside the **Study Session** module, with internal helper and parameter bindings aligned to `subject` per the domain glossary.
- [x] No new exports are added to the **Study Session** module's interface; `createStudySession` remains the sole seam.
- [x] Post-answer hint banners consume `nearMiss` from the Learning Engine's grading result (showing `"Almost! Did you mean “<nearMiss>”?"` with original **Subject** display casing) instead of running a separate Levenshtein or meaning-normalization pass.
- [x] Existing learner-facing hint copy (such as the multi-meaning hint wording, **Reading Category** hints, and wrong-answer mnemonic prompts) remains unchanged aside from `nearMiss` using original display casing.
- [x] Production code no longer imports from the shallow quiz module, and the full test suite passes (including **Study Session** tests verifying near-miss hints and revealability through `createStudySession`).
