# 06: Move Study Session and milestone tooltip renderers into pure view module

**What to build:** Move **Study Session** and level-up/level-down milestone tooltip rendering into the pure view **module** with explicit inputs for preserved draft input and next **Grammar Pack** CTA, cut the browser entry **module** over, and retire the `node:vm` source-slicing helper for **Study Session** markup.

**Blocked by:** #03: Project wrong-answer mnemonics and Lesson first-review wait from Study Session; #05: Create pure view module with icons, pure glyph helper, and Practice in Context renderer

**Status:** done

- [x] `renderLevelUpTooltip` and `renderStudySession` live in the pure view **module** and delegate **Subject** lesson details and the quiz **Item Info** drawer to the **Subject** view **module**.
- [x] `renderStudySession` contains zero `document` reads, zero controller imports, and zero raw mnemonic or interval math: it receives `draftAnswer` (plain string), `nextGrammarPack` (for the post-**Review** action), and the projected wrong-answer mnemonic and `firstReviewIntervalMs` from `studySession.view()`.
- [x] The browser entry **module** extracts any matching `#answer` input draft prior to rendering, passes `draftAnswer` and `nextGrammarPack` into `renderStudySession`, and deletes its local `renderStudySession`, `renderLevelUpTooltip`, and `hoursText` helpers (if unused elsewhere).
- [x] The `node:vm` source-slicing helper for **Study Session** markup is deleted, and reading-prompt and review-flow tests import `renderStudySession` directly from the pure view **module**.
- [x] Direct pure-view tests cover `draftAnswer` preservation, **Lesson** first-**Review** interval formatting, post-**Review** **Grammar Pack** CTA, wrong-answer mnemonic rendering, and `renderLevelUpTooltip` (`up`/`down`), and the full test suite passes.
