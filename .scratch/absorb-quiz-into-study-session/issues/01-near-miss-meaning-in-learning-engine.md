# 01: Return near-miss meaning matches from Learning Engine grading

**What to build:** When a learner submits an incorrect meaning answer in a **Study Session** that is close to an accepted **Subject** meaning, the Learning Engine's answer-grading seam identifies and returns the closest near-miss meaning in the **Subject**'s original display casing so callers no longer need a separate edit-distance implementation.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] When a meaning answer is graded incorrect (and is not a **Retry**) and its normalized text has at least 3 characters, the Learning Engine checks accepted **Subject** meanings using its existing meaning normalizer and Damerau-Levenshtein edit distance, returning the closest match within distance 1–2 as a `nearMiss` field on the grading result.
- [x] `nearMiss` preserves the **Subject**'s original display casing (matching how accepted typo results format `matchedMeaning`), including catching adjacent character transpositions within distance 1–2.
- [x] `nearMiss` is omitted when the normalized answer is shorter than 3 characters, when no accepted meaning is within edit distance 2, when the answer is accepted (exact or allowed typo), or when the result is a **Retry**.
- [x] Direct tests at the Learning Engine answer-grading seam cover exact misses with near-miss matches (including 3-character words where accepted typo tolerance is 0 and adjacent transpositions), short-input suppression, distant-input suppression, and original display casing.
- [x] All existing tests remain green without modifying the shallow quiz module yet.
