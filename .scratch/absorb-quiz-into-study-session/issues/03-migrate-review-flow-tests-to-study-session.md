# 03: Migrate review-flow revealability and hint tests to the Study Session interface

**What to build:** The review-flow test suite verifies post-answer **Subject** info revealability, feedback summaries, multi-meaning hints, **Reading Category** hints, and near-miss hints by driving a real **Study Session** through `createStudySession`, removing the last test dependency on the shallow quiz module.

**Blocked by:** 02: Absorb quiz queue, revealability, feedback, and hints privately into Study Session

**Status:** done

- [x] All direct imports and calls to the shallow quiz module's feedback and hint helpers are removed from the review-flow test suite.
- [x] Post-answer revealability assertions (meaning-only while reading is queued, reading-only while meaning is queued, full **Subject** info once no parts remain, and no reveal on **Retry**) drive `createStudySession` (`start` → `submit` → `view()`) and render the resulting view through the pure **Study Session** renderer.
- [x] Hint banner assertions (multi-meaning hint button, single vs. multiple on’yomi / kun’yomi / nanori kanji **Reading Categories**, multi-reading vocabulary, and 3-character near-miss meaning hint with original **Subject** display casing) drive `createStudySession` and assert on observable `view().hints`.
- [x] No remaining production or test file imports from the shallow quiz module, and the full test suite passes.
