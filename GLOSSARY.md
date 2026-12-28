# Komorebi

A spaced-repetition Japanese learning app built around **Subjects**, **Study Sessions**, and optional **Practice in Context** grammar packs.

## Language

**Subject**:
A single curriculum item—a radical, kanji, or vocabulary word—tracked in a learner’s progress map.
_Avoid_: Item, card, entry

**Curriculum**:
The full set of **Subjects** the app ships, grouped by level, from which a learner's level, **Lessons**, and **Reviews** are derived.
_Avoid_: Catalog, dataset, deck

**Study Session**:
A learner’s active run through **Subjects** in one of four modes: **Lesson**, **Review**, **Placement**, or **Free Practice**.
_Avoid_: Quiz run, session wrapper

**Lesson**:
A **Study Session** that introduces newly unlocked **Subjects** and verifies recall with a quiz before entering stage 1.
_Avoid_: Tutorial, onboarding

**Review**:
A **Study Session** for due **Subjects** drawn from an active pool, advancing or demoting SRS stages as each **Subject** is completed.
_Avoid_: Drill, test

**Placement**:
A **Study Session** that samples not-yet-Guru **Subjects** up to the learner’s current level and marks passed **Subjects** at Guru I.
_Avoid_: Assessment, level skip

**Free Practice**:
An unscored **Study Session** over visible library **Subjects** that leaves SRS progress and review dates unchanged.
_Avoid_: Sandbox, practice mode

**Wrap-up**:
A reversible pause during a **Review** that stops pulling new **Subjects** from the unstarted queue so only active **Subjects** finish.
_Avoid_: Early exit, pause mode

**Retry**:
A non-penalized second chance on a **Study Session** prompt when the learner enters a valid alternative reading or wrong script rather than an actual mistake.
_Avoid_: Hint, soft fail

**Reading Category**:
One of the three Japanese kanji reading classes—on’yomi, kun’yomi, or nanori—used to group a kanji **Subject**’s readings and identify which class a **Study Session** prompt expects.
_Avoid_: Reading type, pronunciation kind

**Taught Reading**:
The reading or readings assigned to a **Subject** in its lesson and accepted as correct in a **Study Session**, distinct from other valid readings of that kanji that trigger a **Retry**.
_Avoid_: Lesson reading, answer reading

**Practice in Context**:
An on-demand **Grammar Pack** exercise kept strictly separate from **Study Sessions** and SRS progress.
_Avoid_: Grammar quiz, context drill

**Grammar Pack**:
A self-contained, on-demand bundle of **Patterns** and comprehension or cloze questions loaded only when opened by the learner.
_Avoid_: Context pack, deck, lesson unit

**Pattern**:
A single beginner grammar point within a **Grammar Pack**, paired with examples, optional linked **Subjects**, and questions.
_Avoid_: Rule, grammar item

**Follow-up**:
A fresh unseen question on the same **Pattern** shown immediately after a learner misses a primary question in **Practice in Context**.
_Avoid_: Retry question, second chance

**Worked Example**:
A step-by-step sentence breakdown shown when a learner also misses a **Follow-up** in **Practice in Context**.
_Avoid_: Answer explanation, solution card

**Word Help**:
An optional, unscored tap-to-read gloss (kana, romaji, and English meaning) for individual words inside **Practice in Context**, never revealing cloze blanks.
_Avoid_: Furigana tooltip, dictionary popup

**Learner Profile**:
A single learner’s study record, holding their name, preferences, **Subject** progress, and **Practice in Context** completions.
_Avoid_: User data, save slot

**Guest Profile**:
A **Learner Profile** stored locally on one browser so multiple learners can study on the same device without signing in.
_Avoid_: Local account, browser user

**Cloud Account**:
An authenticated remote account that syncs one **Learner Profile** across devices, distinct from a browser-local **Guest Profile**.
_Avoid_: Cloud profile, remote user, sync account

**Review Reminder**:
An opt-in device push alert notifying a signed-in **Cloud Account** when due **Reviews** are waiting.
_Avoid_: Push notification, alert subscription

**Progress Backup**:
A portable snapshot of a **Learner Profile** exported by the learner for safekeeping or import into another browser or empty account.
_Avoid_: Save file, JSON dump
