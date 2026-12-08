# 03: Project wrong-answer mnemonics and Lesson first-review wait from Study Session

**What to build:** Seal the revealability and interval leaks between the **Study Session** **module** and its UI caller so the UI renders projected fields directly without reading raw **Subject** mnemonic properties, inspecting `revealable` flags, or calculating **Review** intervals.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] The **Study Session** view projection includes the revealed wrong-answer explanation mnemonic on feedback (or view state) only when `canShowInfo` is true, `feedback.correct` is false, `feedback.retry` is falsy, and the asked part (`meaning` or `reading`) is revealable; otherwise it is `null` or `''`.
- [x] The **Study Session** completion projection for **Lesson** mode includes `firstReviewIntervalMs` representing the shortest initial **Review** wait across the batch’s **Subjects**.
- [x] The **Study Session** renderer in the browser entry **module** reads those projected fields directly and no longer inspects raw `item.meaningMnemonic`, `item.readingMnemonic`, `sv.revealable`, or `intervalFor(...)`.
- [x] Direct **Study Session** tests verify that wrong-answer mnemonic projection respects `canShowInfo`, `retry`, and `revealable` gating across meaning/reading orderings and that **Lesson** completion exposes `firstReviewIntervalMs`, while the full test suite passes.
