# Design Proposal — Pack 1 Three-Pattern Ongoing Grammar Review Pilot

- **Status**: **Design Proposal (Awaiting Approval Before Implementation)**
- **Prepared**: 2026-11-16
- **Baseline Commit**: `1b788af7b8721669263465c00edf8b56d86ceeda` (`main`)
- **Pilot Target**: `pack:beginner-1` (`grammar:wa-desu`, `grammar:no-modifier`, `grammar:ni-ga-arimasu`)

> [!IMPORTANT]
> **Product Defaults Disclaimer**
> All review intervals, step counts, cooldown lengths, and sentence-bank sizes in this proposal are **pragmatic product design defaults** chosen for predictable learner experience, family usability, and maintainable authoring scope—not claims of scientifically optimal memory parameters.

---

## 1. Independent Per-Pattern Grammar Scheduling

### 1.1 Strict Separation from Core SRS (`profile.progress`)
Grammar review scheduling is stored in a dedicated top-level profile dictionary, `profile.grammarProgress`, keyed by stable pattern ID (`grammar:<slug>`).

- **Zero coupling to core SRS**:
  - `profile.progress` (which tracks `radical:*`, `kanji:*`, and `vocabulary:*` across stages 1–9), `profile.unlockedLevel`, and `profile.history` are **never read or mutated** by grammar review scheduling.
  - Functions in [`engine.mjs`](file:///Users/nene/.gemini/antigravity/scratch/komorebi/engine.mjs) (`availableLessons`, `dueReviews`, `completeReview`, `levelProgress`, `learnerLevel`) remain 100% untouched.
- **Preserves `profile.contextPractice`**:
  - Aggregate pack completion records under `profile.contextPractice[packId]` remain intact so historical pack completions and scores are never lost.

```mermaid
flowchart LR
  subgraph CoreSRS["Core Character & Word SRS (Untouched)"]
    P["profile.progress<br/>(radical:*, kanji:*, vocabulary:*)"]
  end
  subgraph ContextSystem["Practice in Context Subsystem"]
    CP["profile.contextPractice[packId]<br/>(Aggregate pack history & scores)"]
    GP["profile.grammarProgress[patternId]<br/>(Per-pattern review schedule & variant history)"]
  end
```

### 1.2 Per-Pattern State Schema (`profile.grammarProgress[patternId]`)
Each enrolled grammar pattern stores a self-contained record separating **schedule state**, **conflict-safe attempt history**, **cumulative exposure**, and **recency ordering**:

```json
{
  "grammar:wa-desu": {
    "packId": "pack:beginner-1",
    "step": 2,
    "scheduleVersion": 1,
    "enrolledAt": 1763300000000,
    "lastReviewedAt": 1763300000000,
    "nextReviewAt": 1763559200000,
    "firstTryCorrectTotal": 2,
    "firstTryAttemptsTotal": 2,
    "followUpCorrectTotal": 0,
    "followUpAttemptsTotal": 0,
    "exposedQuestionIds": ["question:wa-desu-1", "question:wa-desu-2"],
    "recentQuestionOrder": ["question:wa-desu-1", "question:wa-desu-2"],
    "exposedFollowUpIds": [],
    "recentFollowUpOrder": [],
    "appliedAttemptIds": ["att-1763300000000-8b4e1a"],
    "recentAttempts": [
      {
        "attemptId": "att-1763300000000-8b4e1a",
        "submode": "enroll",
        "at": 1763300000000,
        "targetDueAt": null,
        "scheduleVersionAtStart": 0,
        "scheduleApplied": true,
        "firstTryCorrect": 2,
        "firstTryTotal": 2,
        "followUpCorrect": 0,
        "followUpTotal": 0,
        "questionIds": ["question:wa-desu-1", "question:wa-desu-2"],
        "followUpIds": []
      }
    ]
  }
}
```

---

## 2. Dashboard States & Pilot Scope (`pack:beginner-1` Only)

> [!NOTE]
> **Pilot Scope Boundary**: During this pilot, scheduled grammar review (`grammarProgress` enrollment, `Practised` / `Review due` schedule badges, and due-pattern review sessions) is enabled **only for Beginner Pack 1 (`pack:beginner-1`)** (`PILOT_SCHEDULED_PACK_IDS = new Set(['pack:beginner-1'])`). **Packs 2–10 retain their exact current behavior** (`Completed · X/6 first try`, `Practice Beginner Pack N again`, no `grammarProgress` enrollment) until their reviewed 6-variant sentence banks are ready.

Completing Pack 1 **never** displays `"Mastered"` or implies permanent completion. The **Practice in Context** panel on the dashboard ([`app.mjs`](file:///Users/nene/.gemini/antigravity/scratch/komorebi/app.mjs#L262-L273)) surfaces explicit states for Pack 1 at both the **panel level** and the **pack card level**:

### 2.1 Four Explicit Pattern & Pack States (Pack 1 Pilot)

| State Label | Condition | Dashboard Badge & Next-Review Display |
| :--- | :--- | :--- |
| **Not practised** | Pack 1 has no `contextPractice['pack:beginner-1']` and no `grammarProgress` for its 3 patterns | `Not practised · 3 patterns · 6 questions` |
| **Practised (Legacy — Unscheduled)** | Pack 1 has a legacy `contextPractice['pack:beginner-1']` record from before per-pattern scheduling, but its patterns have no `grammarProgress` entries | `Practised · Last score X/6 first try · Review schedule not started` |
| **Practised (Scheduled)** | Pack 1 has `grammarProgress` and all 3 patterns have `nextReviewAt > now` | `Practised · Next review in Xd / on <Mon D>` (shows earliest `nextReviewAt` across the 3 patterns) |
| **Review due** | At least 1 of Pack 1’s 3 patterns has `nextReviewAt <= now` | `Review due · N of 3 patterns ready now` |

### 2.2 Per-Pattern Status Chips on Pack 1 Card
Once enrolled, Pack 1 displays a compact status line per pattern so the learner can see individual schedules at a glance:
- `A は B です` — `Review due now` *(or `Practised · Next review Nov 19`)*
- `A の B` — `Practised · Next review Nov 17`
- `A に B があります` — `Review due now`

---

## 3. Interval Ladder, Enrollment, Lapse, Overdue & Replay Rules

### 3.1 Six-Step Interval Ladder (Product Default)
Instead of WaniKani’s 9-stage character SRS (which starts at 4 hours and ends in permanent "Burned" retirement), grammar review uses a **6-step day-scale ladder** (`step` `1` through `6`) that never permanently retires a pattern:

| Step | Internal Stage Name | Wait Interval (`GRAMMAR_INTERVALS_MS[step]`) | Product Default Rationale |
| :---: | :--- | :--- | :--- |
| **1** | Practised / Reset | **1 day** (`86,400,000 ms`) | Next-day check after initial practice with a miss, or after a review lapse. |
| **2** | Consolidating I | **3 days** (`259,200,000 ms`) | Initial interval when all first-attempt checks in initial pack practice pass, or after passing Step 1. |
| **3** | Consolidating II | **7 days** (`604,800,000 ms`) | One-week spacing to verify retention across a full week. |
| **4** | Steady I | **14 days** (`1,209,600,000 ms`) | Two-week spacing. |
| **5** | Steady II | **30 days** (`2,592,000,000 ms`) | Monthly maintenance check. |
| **6** | Long-Term Refresh | **90 days** (`7,776,000,000 ms`, repeats) | Quarterly refresher; grammar never "burns" permanently. |

### 3.2 Explicit Enrollment Trigger
Enrollment into `profile.grammarProgress` is **always an explicit user action**, never a side effect of free practice:
- **New Pack 1 Completion (`submode: 'enroll'`)**: Clicking **`Learn Pack 1 & start review schedule`** and completing all 6 questions enrolls each of Pack 1’s 3 patterns:
  - If all primary questions for that pattern were answered right on the **first attempt** (`2/2`), the pattern enrolls at **Step 2 (`+3 days`)**.
  - If any primary question for that pattern was missed on the first attempt (`0/2` or `1/2`), the pattern enrolls at **Step 1 (`+1 day`)**.
- **Legacy Completed Pack 1**: Explicit **`Enroll in grammar reviews (6-question check)`** action (Section 8.2).
- **"Practice freely" never enrolls** unenrolled patterns (Section 3.5).

### 3.3 Lapse Behavior on Scheduled Review
During a scheduled grammar review (`submode: 'review'`):
- **What Triggers a Lapse**: **Only answering incorrectly on the first attempt** (`firstTryCorrect < firstTryTotal`) triggers a lapse. **Merely being late / overdue (`now > nextReviewAt`) never triggers a lapse or step penalty.**
- **First-Attempt Pass (Even When Overdue)**: `nextStep = Math.min(6, currentStep + 1)`, `nextReviewAt = now + GRAMMAR_INTERVALS_MS[nextStep]`.
- **First-Attempt Miss (Lapse)**:
  - Steps `1–2` reset to **Step 1 (`+1 day`)**.
  - Steps `3–4` drop by 2 steps (`Math.max(1, currentStep - 2)`), with `nextReviewAt = now + GRAMMAR_INTERVALS_MS[nextStep]`.
  - Steps `5–6` drop to **Step 2 (`+3 days`)** so a single slip on a long-interval pattern schedules a prompt 3-day consolidation without pretending the pattern is brand new, while a miss at Step 2 resets to **Step 1 (`+1 day`)**.

### 3.4 Resumable Session Drafts, Partial Sessions & Overdue Items
- **Account-Scoped Resumable Session Draft (`komorebi.context-draft.v1:<ownerId>`)**:
  - As soon as a primary question or follow-up question is **displayed**, and whenever a first-attempt choice is submitted, the client persists an in-progress session draft under `komorebi.context-draft.v1:<ownerId>` (where `ownerId` is `user.id` for signed-in accounts or `guest:<profileId>` for local guests).
  - The draft stores: `sessionId`, `attemptIdsByPattern`, `packId`, `submode`, `startedAt`, `position`, `inFollowUp`, `displayedQuestionIds`, `displayedFollowUpIds`, `firstAttempts`, `triedChoices`, `followUpResults`, `awaitingFollowUp`, `resolved`, `selectedChoice`, `feedback`, `showReading`, and `activeWordHelp`.
- **Reload vs. Abandon Behavior**:
  - **Reload / Resume**: Reloading the page offers/resumes the draft for that exact `ownerId`, restoring `firstAttempts` and `displayedQuestionIds` so a learner cannot reload mid-question to erase a miss or treat a seen sentence as unseen.
  - **Abandon / Exit**: Schedule updates (`step`, `nextReviewAt`) wait until session completion (`finishContextPractice`). However, if a learner explicitly abandons/exits an incomplete session, all `displayedQuestionIds` and `displayedFollowUpIds` recorded in the draft are flushed into `exposedQuestionIds` / `exposedFollowUpIds` and `recentQuestionOrder` / `recentFollowUpOrder` (for enrolled patterns) before clearing the draft—so abandoning a session **never** makes already-seen sentences `"FRESH UNSEEN SENTENCE"` again.
- **Overdue Items**: If a pattern is overdue (`now > nextReviewAt`), the next interval is computed relative to the actual completion timestamp `now` (`now + GRAMMAR_INTERVALS_MS[nextStep]`), never backdated to the old `nextReviewAt`.

### 3.5 Separating "Practice freely" from Scheduled Review (Strictly Schedule-Neutral)
**"Practice freely" (`submode: 'practice'`) is strictly schedule-neutral in every state**:
- **Not-yet-due patterns**: Does **not** increase `step` or push `nextReviewAt` further out.
- **Overdue patterns (`nextReviewAt <= now`)**: Does **not** advance, reset, or clear the due review; the pattern remains `Review due` until completed in `submode: 'review'`.
- **Unenrolled patterns** (new or legacy): Does **not** silently enroll the pattern into `profile.grammarProgress`.
- **What "Practice freely" DOES do**: Serves unseen-first/rotated sentence variants, updates `exposedQuestionIds` / `exposedFollowUpIds` and `recentQuestionOrder` / `recentFollowUpOrder` (when enrolled, or in a lightweight free-practice exposure list), and updates `profile.contextPractice[packId]` scores.
- Header and completion screen explicitly state: `Practice freely · Does not enroll or change your grammar review schedule.`

---

## 4. First-Attempt Grading & Multi-Question Combination Rule

### 4.1 First-Attempt Result Is the Sole Scheduling Input
- When a primary question `q` is presented, the learner’s **very first choice** (`firstAttempts[q.id] === true | false`) is locked immediately.
- If the learner misses `q` on the first attempt:
  1. The app explains why the chosen distractor does not work.
  2. The learner opens the fresh follow-up question `q.followUp` (testing the same `conceptTag` on a different sentence).
  3. If `q.followUp` is answered **incorrectly**, the app displays the **worked explanation (`workedExample`)** and **allows immediate continuation** (`Next question` / `Finish`)—never forcing the learner to keep answering until correct.
  4. **Crucial Rule**: Answering `q.followUp` right on the first try records `followUpCorrectTotal += 1` and shows `"Follow-up: Understood"` on the session summary, **but `firstAttempts[q.id]` remains `false` and the pattern is graded as a first-attempt miss for scheduling.**

### 4.2 Combining Multiple Questions for One Pattern
- **In a Scheduled Grammar Review Session (`submode: 'review'`)**:
  - Each due pattern is tested by **2 primary questions** (1 comprehension + 1 cloze, drawn unseen-first from the pattern’s bank) to test both recognition and active particle/predicate selection.
  - **Strict All-Pass Rule**: Both primary questions (`2/2`) must be answered right on the **first attempt** for the pattern to advance (`step + 1`). If either primary question is missed on the first attempt (`1/2` or `0/2`), the pattern follows the lapse rule (Section 3.3).
- **In Initial Pack Enrollment (`submode: 'learn'`)**:
  - Each pattern is also tested by **2 primary questions** (1 comprehension + 1 cloze). Answering `2/2` right on the first attempt enrolls at **Step 2 (`+3d`)**; `1/2` or `0/2` enrolls at **Step 1 (`+1d`)**.

---

## 5. Sentence Variant Bank, Selection History & Cooldown Rules

### 5.1 Initial Pilot Bank Size (`pack:beginner-1`)
We expand each of the 3 patterns in [`data/context-pack-1.json`](file:///Users/nene/.gemini/antigravity/scratch/komorebi/data/context-pack-1.json) from 2 primary questions to **6 primary questions + 6 paired fresh follow-ups**:
- **Per Pattern**:
  - **6 primary variants** (`question:<pattern>-1` .. `question:<pattern>-6`): **3 `comprehension`** + **3 `cloze`**, balanced across correct choices (`2 A`, `2 B`, `2 C`).
  - **6 fresh follow-up variants** (`followup:<pattern>-1` .. `followup:<pattern>-6`), each with a worked example and balanced correct choices (`2 A`, `2 B`, `2 C`).
  - **Total per pattern**: **12 distinct original reviewed sentences**.
- **Total across Pack 1 Pilot (3 patterns)**: **18 primary variants + 18 follow-up variants = 36 original reviewed sentences**.

### 5.2 Separate Exposure Tracking & Recency Ordering (Primary + Follow-Up)
We separate **cumulative exposure** from **recency ordering** and track **both** primary questions and follow-ups:
- **`exposedQuestionIds` & `exposedFollowUpIds`** (cumulative sets stored as arrays): Every primary `question:*` or `followup:*` ID ever displayed to the learner for this pattern (including abandoned sessions via draft flush). Never shrinks during normal rotation.
- **`recentQuestionOrder` & `recentFollowUpOrder`** (recency queues, oldest → most recent): Tracks display recency for least-recently-seen rotation and immediate cooldown (`recentQuestionOrder.at(-1)`).

When building a session for `pattern`, `selectQuestionsForPattern(pattern, grammarRecord, count = 2)` selects `1 comprehension` + `1 cloze` using deterministic rules:

1. **Unseen Priority (via `exposedQuestionIds`)**:
   - Partition `pattern.questions` by `kind` (`comprehension` vs. `cloze`).
   - Within each `kind`, filter for questions whose `id` is **not** in `grammarRecord.exposedQuestionIds`.
2. **Immediate Cooldown Guard (via `recentQuestionOrder`)**:
   - Never select `recentQuestionOrder.at(-1)` if any other variant of that `kind` exists.
3. **Least-Recently-Seen Rotation on Bank Exhaustion**:
   - Because each pattern has 3 `comprehension` and 3 `cloze` primary variants (6 total), a learner sees **100% unseen primary sentences across their first 3 full sessions** (initial enrollment + 2 scheduled reviews).
   - Once all 3 variants of a `kind` are in `exposedQuestionIds`, the selector picks the variant that appears **earliest** (oldest) in `recentQuestionOrder` (excluding `recentQuestionOrder.at(-1)`), and moves the newly displayed IDs to the tail of `recentQuestionOrder` (and `exposedFollowUpIds` / `recentFollowUpOrder` whenever a follow-up is displayed).
4. **Honest UI Labelling When Bank Is Exhausted**:
   - A question’s eyebrow badge displays `FRESH UNSEEN SENTENCE` **only** when `!grammarRecord?.exposedQuestionIds?.includes(q.id)` (and `q.isFreshSentence` during initial enrollment).
   - Once a variant is in `exposedQuestionIds`, the eyebrow badge honestly displays:
     `QUESTION X OF Y · REVIEW VARIANT` (never claiming an already-seen sentence is unseen).

---

## 6. Meaningful Context Variation & Follow-Up Design

### 6.1 Genuine Structural & Situational Variety (Not Just Noun Swaps)
Every primary variant and its follow-up in Pack 1 is tagged with a `conceptTag` and varies sentence structure, demonstratives/modifiers, and common beginner traps:

| Pattern | Variant Pair (`question:*` / `followup:*`) | Kind | `conceptTag` & Grammatical Distinction Tested |
| :--- | :--- | :--- | :--- |
| **`grammar:wa-desu`** | `1`: `ふじ山は大きい山です。` → `あの女の人は大人です。`<br/>`2`: `これ（　）ビルの入り口です。` → `あの山（　）ふじ山です。`<br/>`3`: `この川は長い川です。` → `その本は新しい本です。`<br/>`4`: `ここ（　）駅の入り口です。` → `あそこ（　）大きい病院です。`<br/>`5`: `あの男の人は先生です。` → `この人は私の友だちです。`<br/>`6`: `私の部屋は二階（　）。` → `川の近くは静か（　）。` | Comp<br/>Cloze<br/>Comp<br/>Cloze<br/>Comp<br/>Cloze | `wa-desu:adj-noun-predicate` (Topic + Adj-Noun identification)<br/>`wa-desu:topic-particle-wa` (Topic `は` vs object `を` / location `に`)<br/>`wa-desu:demonstrative-topic` (Demonstrative + Noun topic identification)<br/>`wa-desu:place-topic-wa` (Place topic `ここは` vs existence `ここに`)<br/>`wa-desu:person-role-id` (Identifying a person’s role/relationship)<br/>`wa-desu:copula-desu-predicate` (Polite copula `です` vs action verb `ます`) |
| **`grammar:no-modifier`** | `1`: `ここは駅（　）入り口です。` → `これはホテル（　）入り口です。`<br/>`2`: `テーブルの下` → `机の上`<br/>`3`: `日本語の本はこれです。` → `英語の先生はあの人です。`<br/>`4`: `山（　）上は寒いです。` → `箱（　）中は空です。`<br/>`5`: `私の友だちの部屋は広いです。` → `駅の近くの店は便利です。`<br/>`6`: `このビル（　）一階は店です。` → `あのホテル（　）二階は静かです。` | Cloze<br/>Comp<br/>Comp<br/>Cloze<br/>Comp<br/>Cloze | `no-modifier:noun-link-no` (Linking two nouns with `の` vs `は`/`を`)<br/>`no-modifier:head-noun-order` (Spatial head noun comes second in `A の B`)<br/>`no-modifier:category-head-noun` (`日本語の本` = book of Japanese, not Japanese of book)<br/>`no-modifier:spatial-part-no` (Connecting whole `山`/`箱` to part `上`/`中`)<br/>`no-modifier:chained-modification` (Interpreting head noun in `A の B`)<br/>`no-modifier:building-floor-no` (Whole-to-part modification with floors) |
| **`grammar:ni-ga-arimasu`** | `1`: `このビルに入り口が二つ（　）。` → `へやに大きい机が一つ（　）。`<br/>`2`: `テーブルの上にりんごが三つあります。` → `机の下に箱が二つあります。`<br/>`3`: `部屋（　）新しいテレビがあります。` → `箱の中（　）時計があります。`<br/>`4`: `駅の近くに大きい木があります。` → `川の近くに白い橋があります。`<br/>`5`: `机の上に本（　）あります。` → `かばんの中に水（　）あります。`<br/>`6`: `一階に店が三つあります。` → `この町に大きい山が一つあります。` | Cloze<br/>Comp<br/>Cloze<br/>Comp<br/>Cloze<br/>Comp | `ni-ga-arimasu:inanimate-verb` (`あります` inanimate vs `います` animate / `入ります`)<br/>`ni-ga-arimasu:spatial-counter` (Location `の上`/`の下` + inanimate counter + `あります`)<br/>`ni-ga-arimasu:location-particle-ni` (Static existence location `に` vs action `で` / object `を`)<br/>`ni-ga-arimasu:landmark-proximity` (`Aの近くにBがあります` existence near landmark)<br/>`ni-ga-arimasu:subject-particle-ga` (Existence subject `が` vs object `を` / destination `に`)<br/>`ni-ga-arimasu:quantity-placement` (Post-particle counter `BがNつあります` comprehension) |

---

## 7. Vocabulary Assistance vs. Grammar-Answer Secrecy

Tap-to-read word help remains available on every primary and follow-up sentence during both initial pack practice and scheduled grammar reviews:

1. **Zero Penalty for Vocabulary Lookup**:
   - Tapping any word button (`data-action="context-word-help"`) opens the inline word-help tray without altering `firstAttempts`, `selectedChoice`, `step`, or `nextReviewAt`.
2. **Cloze Blank Secrecy**:
   - In `kind: "cloze"` questions, the blank token `（　）` (`blank: true`) is rendered as an inert `<span class="context-word-blank" aria-label="blank">（　）</span>` and validated by [`validateWordsList`](file:///Users/nene/.gemini/antigravity/scratch/komorebi/context.mjs#L177-L209) to forbid `kana`, `romaji`, or `meaning`.
3. **Comprehension Target-Grammar Gloss Boundary**:
   - In `kind: "comprehension"` questions, word-help buttons provide **word-level** readings and grammatical role labels (e.g., `は` → `"topic marker"`, `の` → `"noun modifier"`, `に` → `"location marker (at, in)"`, `が` → `"subject marker"`, `あります` → `"exists (inanimate)"`).
   - Word help **never** states the whole-sentence translation or reveals which noun is the head noun in `A の B` (e.g., for `テーブルの下`, tapping `の` shows `"noun modifier"`, not `"under the table"`).
   - **Mechanical aid caveat**: `scripts/validate-context-packs.mjs` can include a string-overlap check flagging if any word-help `meaning` in a comprehension question equals or contains the full `correctChoice` text; however, **string checks are only mechanical aids, not proof of pedagogical correctness**—every gloss and distractor still requires human/linguistic review.

---

## 8. Preserving Legacy History & Enrolling Existing Learners

### 8.1 Lossless Preservation of `profile.contextPractice`
- Existing learners who completed Packs 1–10 already have `profile.contextPractice[packId]` records (`completedAt`, `lastScore`, `bestScore`, `missedQuestions`, `followUp`, `attempts`).
- **No fabricated per-pattern mastery**:
  - [`validateProfile`](file:///Users/nene/.gemini/antigravity/scratch/komorebi/profile.mjs#L20-L60) does **not** auto-generate `profile.grammarProgress` from old `profile.contextPractice` scores, because a past aggregate score (e.g., `5/6` on a pack weeks ago) does not establish current per-pattern recall or unseen-variant history.

### 8.2 Explicit Enrollment Path for Previous Learners
When a learner has `profile.contextPractice['pack:beginner-1']` (completed previously) but no `profile.grammarProgress` entries for Pack 1’s patterns:
- The Pack 1 card shows:
  - Status pill: `Practised · Last score X/6 first try · Review schedule not started`
  - Primary button (explicit enrollment): **`Enroll in grammar reviews (6-question check)`** (`data-action="context-enroll"`, `data-pack="pack:beginner-1"`)
  - Secondary button (strictly schedule-neutral): **`Practice freely (no schedule)`** (`data-action="context-practice"`, `data-pack="pack:beginner-1"`)
- Taking **`Enroll in grammar reviews`** runs a 6-question check (2 unseen-preferred questions per pattern) and initializes `profile.grammarProgress` for each of the 3 patterns at **Step 2 (`+3d`)** if `2/2` first-try correct, or **Step 1 (`+1d`)** if `0/2` or `1/2` first-try correct.
- Taking **`Practice freely`** does **not** enroll the patterns or create `grammarProgress` entries.

---

## 9. Account Sync, Backups, Older-Client Safety & Conflict-Safe Attempt Protocol

### 9.1 Schema, Backup Compatibility & Protecting Against Older Clients (`profile.mjs`)
- **Why keeping `BACKUP_VERSION = 1` is NOT sufficient**:
  - Keeping `BACKUP_VERSION = 1` allows older backups (without `grammarProgress`) to import cleanly into the new client, **but it does NOT make new fields safe with older clients or already-open older tabs**. An older client build that strips or omits unknown fields—or an older tab whose in-memory profile pre-dates `grammarProgress`—would silently erase `grammarProgress` if allowed to overwrite the profile on save.
- **Concrete Older-Client & Stale-Tab Protections**:
  1. **Monotonic Profile Schema Tag (`profileSchemaVersion: 2` when `grammarProgress` is present)**:
     - [`validateProfile(value)`](file:///Users/nene/.gemini/antigravity/scratch/komorebi/profile.mjs#L20-L60) validates optional `value.grammarProgress` and optional `value.profileSchemaVersion` (`>= 1`).
     - **Refuse silent downgrade on save**: Both local [`persist()`](file:///Users/nene/.gemini/antigravity/scratch/komorebi/app.mjs#L130-L137) and cloud `saveProfile` check whether the currently stored profile has `grammarProgress` / `profileSchemaVersion: 2`. If a save payload attempts to write without `grammarProgress` over a stored profile that already contains `grammarProgress` (or has a higher `profileSchemaVersion`), the save is rejected as a conflict/stale-client error (`CLIENT_OUTDATED` / `CONFLICT`) rather than overwriting `grammarProgress` with an empty/missing field.
  2. **Cache-Busting & Service Worker Update**:
     - Bump all browser asset query strings (`?v=...`) and `sw.js` cache name on release so reloading a stale tab immediately loads the updated client.
  3. **Backup Export/Import**:
     - Importing a v1 backup *without* `grammarProgress` works seamlessly; exporting a profile *with* `grammarProgress` sets `profileSchemaVersion: 2` inside `profile` so an older client build cannot silently overwrite a newer cloud row.
- **Validated `grammarProgress[patternId]` Fields**:
  - Every key must start with `grammar:` (never `radical:`, `kanji:`, or `vocabulary:`).
  - `packId` (`pack:*`), `step` (integer `1..6`), `scheduleVersion` (integer `>= 0`), `enrolledAt` / `lastReviewedAt` / `nextReviewAt` (finite `>= 0`).
  - `firstTryCorrectTotal`, `firstTryAttemptsTotal`, `followUpCorrectTotal`, `followUpAttemptsTotal` (integers `>= 0`, `correct <= attempts`).
  - `exposedQuestionIds`, `recentQuestionOrder`, `exposedFollowUpIds`, `recentFollowUpOrder`, `appliedAttemptIds` (string arrays), and `recentAttempts` (array of attempt objects).
  - Unknown future `grammar:*` keys are preserved losslessly on load and backup export/import.

### 9.2 Conflict-Safe Attempt Protocol (Replacing `lastSessionId`-Only & Timestamp-Wins)
1. **Unique Attempt IDs & Bounded Ledger (`attemptId` + `appliedAttemptIds` + `recentAttempts`)**:
   - Every session creates a unique `attemptId` per pattern (`att-${startedAt}-${randomHex}`).
   - `appliedAttemptIds` retains up to the last `50` processed `attemptId`s per pattern (plus `recentAttempts` retains the last `24` full attempt records).
   - **Delayed Duplicate Delivery**: Even if an old request/draft is retried after several newer attempts have already been recorded, `appliedAttemptIds.includes(attempt.attemptId)` catches and ignores the duplicate as an exact no-op.
2. **Two Devices Reviewing the Same Due Pattern (`targetDueAt` & `scheduleVersion` Guard)**:
   - When Device A and Device B both start a review while a pattern is at `scheduleVersion = V0`, `nextReviewAt = T0`:
     - Device A finishes first, appending `attemptA` (`scheduleVersionAtStart: V0, targetDueAt: T0, scheduleApplied: true`), incrementing `scheduleVersion` to `V1`, and advancing `nextReviewAt` to `T1`.
     - Device B finishes offline and reconnects later with `attemptB` (`scheduleVersionAtStart: V0, targetDueAt: T0`). Cloud optimistic concurrency (`expectedRevision`) returns `409 CONFLICT`, triggering `mergeProfilesOnConflict(remoteProfile, localPendingProfile)`.
     - **Conflict Merge Rule (`mergeGrammarPatternRecord`)**:
       - Union `recentAttempts` and `appliedAttemptIds` by `attemptId` so **both `attemptA` and `attemptB` are preserved** (neither device’s practice record is lost) and `firstTry*` / `followUp*` totals are summed over unique attempts without double-counting.
       - Union `exposedQuestionIds` / `exposedFollowUpIds` and merge `recentQuestionOrder` / `recentFollowUpOrder`.
       - Because `remoteRec.scheduleVersion` (`V1`) is already `> attemptB.scheduleVersionAtStart` (`V0`), the due cycle `T0` has already been resolved: `attemptB` is recorded with `scheduleApplied: false` and **`step` / `nextReviewAt` are NOT advanced a second time for the same due cycle**. (Exception: if `attemptB` was a miss and `attemptA` passed, the learner still sees `attemptB` in their attempt history, and the pattern is not doubly promoted.)
3. **Concurrent Core SRS + Grammar Saves & Offline Reconnection**:
   - **Core SRS + Grammar Separation**: On any `409 CONFLICT` (cloud) or `savedRaw !== current` (local multi-tab), `mergeProfilesOnConflict(latestStored, pendingLocal)` reconciles **disjoint domains independently**:
     - `progress` (`radical:*`, `kanji:*`, `vocabulary:*`), `history`, and `unlockedLevel` are merged/preserved without being clobbered by a grammar-only save.
     - `grammarProgress` is merged per-pattern via `mergeGrammarPatternRecord`.
     - `contextPractice` is reconciled by unique `attemptId` / `sessionId` so pack counts are never double-counted.
   - **Offline Reconnection**: Unsynced updates remain stored in `komorebi.cloud-draft.v1:<userId>`. On reconnect, `sync.push()` sends with `expectedRevision`; if another device saved in the meantime (`409`), the client fetches the latest remote row, runs `mergeProfilesOnConflict(remote, draft)`, and retries with the new revision.
   - **Cross-Tab Listener**: A `window.addEventListener('storage', ...)` handler updates idle dashboard tabs when another tab saves `komorebi.study.v1` or `komorebi.context-draft.v1:<ownerId>`.

---

## 10. Pilot UI Flow & Sketches

### 10.1 Dashboard Panel & Pack 1 Card Sketch
```text
┌────────────────────────────────────────────────────────────────────────────┐
│ PRACTICE IN CONTEXT · GRAMMAR & READING           1 pattern due · 2 steady │
│ Beginner Grammar Packs                                                     │
│ ┌────────────────────────────────────────────────────────────────────────┐ │
│ │ ⏰ Review due: 1 grammar pattern ready in Beginner Pack 1              │ │
│ │    [ Review due grammar (2 questions) → ]                              │ │
│ └────────────────────────────────────────────────────────────────────────┘ │
│                                                                            │
│ ┌───────────────────────────────────┐  ┌─────────────────────────────────┐ │
│ │ Beginner Pack 1      [Review due] │  │ Beginner Pack 2     [Completed] │ │
│ │ Copula, Modifier & Existence      │  │ Questions, Shared Topics & Req. │ │
│ │                                   │  │                                 │ │
│ │ • A は B です   Practised · Nov 19│  │ Completed · 6/6 first try       │ │
│ │ • A の B        Review due now    │  │ (Unchanged during Pack 1 pilot) │ │
│ │ • A に B があります Practised·Nov19│  │                                 │ │
│ │                                   │  │ [ Practice Pack 2 again → ]     │ │
│ │ [ Review due patterns (1) → ]     │  └─────────────────────────────────┘ │
│ │ [ Practice freely (no schedule) ] │                                      │
│ └───────────────────────────────────┘                                      │
└────────────────────────────────────────────────────────────────────────────┘
```

### 10.2 Session & Completion Summary Flow
1. **Starting a Due Review**:
   - Clicking `Review due patterns` on Pack 1 loads `data/context-pack-1.json` on demand and builds a focused session containing **only** the due pattern(s) (`2 questions` per due pattern: `1 comprehension` + `1 cloze`, unseen-first).
2. **During the Session**:
   - Header shows: `Grammar review · Beginner Pack 1 · Question 1 of 2` (or `Free practice · Beginner Pack 1` when replaying an unscheduled/not-yet-due pack).
   - Eyebrow shows: `QUESTION 1 OF 2 · FRESH UNSEEN SENTENCE` (or `REVIEW VARIANT` once the 6-variant bank has been cycled).
   - Wrong answer → explains the chosen option → unlocks `Try follow-up question` (`FOLLOW-UP FOR QUESTION 1 · SAME GRAMMAR POINT`).
3. **Completion Screen**:
   - Shows per-pattern outcome and next review date:
     - `A の B` — `2/2 first try · Step 1 → Step 2 · Next review in 3 days (Nov 19)`
     - Or on a miss: `A の B` — `1/2 first try (1/1 follow-up understood) · Step 1 · Next review in 1 day (Nov 17)`
   - Explicitly confirms: `Saved to your grammar review schedule. Your kanji, vocabulary, and radical review dates are unchanged.`

---

## 11. Acceptance Tests & Expansion Plan to All 30 Patterns

### 11.1 Pilot Acceptance Tests (`tests/context-practice.test.mjs`)
1. **AT-1 — Core SRS Invariance**: Completing Pack 1 enrollment, a scheduled grammar review (with misses and follow-ups), and a `"Practice freely"` replay leaves a populated 9-stage `profile.progress` (`radical:*`, `kanji:*`, `vocabulary:*`), `profile.unlockedLevel`, and `profile.history` byte-for-byte identical.
2. **AT-2 — First-Attempt Grading, Overdue Non-Lapse & Follow-Up Continuation**:
   - Pattern with `2/2` first-try correct enrolls at `step: 2` (`+3d`) and advances to `step: 3` (`+7d`) on a due review.
   - Pattern with `1/2` first-try correct + `1/1` follow-up correct enrolls at `step: 1` (`+1d`)—proving the follow-up does not erase the initial mistake.
   - Missing a due review at `step: 4` drops the pattern to `step: 2` (`+3d`); missing its follow-up too displays `workedExample` and allows immediate continuation (`next-context-question`) without forcing retries until correct.
   - Completing a review **overdue** (`now > nextReviewAt` by e.g. 10 days) with `2/2` first-try correct advances `step` normally (`nextReviewAt = now + interval`)—proving lateness alone never triggers a lapse.
3. **AT-3 — Unseen-First Selection, Separate Exposure/Recency & Follow-Up Tracking**:
   - Across 3 consecutive sessions on `grammar:wa-desu` (2 questions per session = 6 questions), all 6 primary variants (`question:wa-desu-1..6`) are served without a single repeat (`FRESH UNSEEN SENTENCE`).
   - On the 4th session (after all 6 variants are in `exposedQuestionIds`), the selector rotates using `recentQuestionOrder` (never `recentQuestionOrder.at(-1)`) and renders `REVIEW VARIANT` instead of `FRESH UNSEEN SENTENCE`.
   - Displayed follow-up IDs are recorded in `exposedFollowUpIds` and `recentFollowUpOrder`.
4. **AT-4 — Resumable Account-Scoped Draft & Reload/Abandon Exposure Preservation**:
   - Answering Q1 (wrong) and displaying Q2, then reloading mid-session restores the draft for that `ownerId` with `firstAttempts[Q1] === false` and `displayedQuestionIds` intact (cannot re-roll Q1 or reset Q1’s first attempt).
   - Explicitly abandoning the session does **not** advance `step` or `nextReviewAt`, but flushes `displayedQuestionIds` and `displayedFollowUpIds` into `exposedQuestionIds` / `exposedFollowUpIds` so those sentences are not marked `"FRESH UNSEEN SENTENCE"` on the next session.
5. **AT-5 — Pilot Scope (Pack 1 Only) & Schedule-Neutral "Practice freely"**:
   - Packs 2–10 retain their current behavior (`Completed`, no `grammarProgress` enrollment, no `Review due` badges).
   - Running `"Practice freely"` (`submode: 'practice'`) on Pack 1 when patterns are **not yet due**, **overdue**, or **unenrolled** (including legacy Pack 1) never enrolls patterns and never alters `step` or `nextReviewAt`.
   - Enrollment into `grammarProgress` happens only via explicit `submode: 'enroll'` actions.
6. **AT-6 — Word-Help Availability & Mechanical Answer-Leakage Check**:
   - All 36 sentences in `data/context-pack-1.json` pass mechanical word-help validation; cloze blanks have no `kana`/`romaji`/`meaning`; mechanical string-overlap check flags any comprehension word gloss that leaks the full `correctChoice` text (noting that mechanical checks are aids, not proof of pedagogical quality); toggling word help never alters `firstAttempts` or scheduling.
7. **AT-7 — Conflict-Safe Attempt Protocol, Delayed Duplicates & Multi-Device / Core+Grammar Reconciliation**:
   - Re-delivering an older `attemptId` present in `appliedAttemptIds` after 5 newer attempts have occurred is an exact no-op.
   - Two devices offline-reviewing the same due cycle (`scheduleVersion: V0, targetDueAt: T0`) and reconnecting out-of-order preserve **both** `attemptId` records in `recentAttempts` and `firstTry*` counters, while advancing `step` **only once** for that due cycle.
   - Concurrent core SRS review (Tab A) and grammar review (Tab B) merge cleanly without overwriting either domain.
8. **AT-8 — Backup Round-Trip & Older-Client Write Protection**:
   - Exporting and re-importing a backup with `grammarProgress` and `profileSchemaVersion: 2` is lossless (`serializeBackup` → `parseBackupDocument`).
   - Attempting to save a stale/older-client payload (missing `grammarProgress` / lower `profileSchemaVersion`) over a stored profile that already has `grammarProgress` is rejected (`CONFLICT` / `CLIENT_OUTDATED`) rather than silently erasing grammar progress.

### 11.2 Expansion Path to the Remaining 27 Patterns (Packs 2–10) After Pilot
1. **Pilot Gating (`pack:beginner-1` Only First)**:
   - During the pilot, only `pack:beginner-1` is enabled for scheduled grammar review; Packs 2–10 retain their current behavior until their reviewed 6-variant banks are ready.
2. **Content Rollout in 3 Reviewed Batches**:
   - After user approval of the Pack 1 pilot, author the additional 4 primary + 4 follow-up variants per pattern (+24 sentences per pack) in three focused batches:
     - **Batch A**: Packs 2–4 (9 patterns, +72 sentences)
     - **Batch B**: Packs 5–7 (9 patterns, +72 sentences)
     - **Batch C**: Packs 8–10 (9 patterns, +72 sentences, using explicit `A:` / `B:` dialogue turns for conversational patterns)

---

## 12. Consolidated Project Ledger (Completed, Remaining & Uncertainties)

To ensure continuity without depending on prior chat history, this summary reconciles [`ANTIGRAVITY_FULL_HANDOFF_2026-11-16.md`](file:///Users/nene/Documents/Codex/2026-10-06/c/outputs/komorebi/docs/ANTIGRAVITY_FULL_HANDOFF_2026-11-16.md) with current `main` (`1b788af`):

- **Verified Live on `main` (`1b788af`)**:
  - 60 WaniKani levels (`9,409` subjects), dependency-based lessons/reviews, early-level timings, 90% kanji Guru level unlock.
  - Visible `Radical · Meaning` / `Kanji · Meaning` / `Vocabulary · Meaning` labels (PR #9) and corrected kanji reading categories + nanori retry prompts (PR #10).
  - Beginner Grammar Packs 1–10 (`30` patterns, `60` primary + `60` follow-up exercises, `35` of `147` tracked N5 meanings live), tap-to-read word help (PR #13), validator structural invariants (PR #14), and explicit `A:` / `B:` dialogue formatting in Packs 8 & 10 (PR #15).
- **Next Priority (This Proposal)**:
  - Pack 1 three-pattern ongoing grammar review pilot (awaiting your design approval before implementation).
- **Future Curriculum Backlog (On Hold Until Pilot Completes)**:
  - Expand 6-variant sentence banks to Packs 2–10.
  - Proposed Packs 11–13 (with Pack 13 explicitly teaching verb `て-form` formation before `〜て下さい` / `〜ています`, and separating ongoing action `16#2` from resulting state `16#1`, plus distinguishing `ましょう` `337#1` from `ましょうか` `337#2`).
- **Known Uncertainties & Follow-Ups (Tracked, Not Assumed Complete)**:
  - End-to-end Web Push notification delivery across opted-in devices and the 1-hour rate cap require live evidence verification before claiming push reminders are complete.
  - Real-device Safari/Firefox and physical phone browser-zoom checks (distinct from simulated Chromium viewports).
  - Historical Gading TXT backup import and William (`cybersfx12@gmail.com`) onboarding status remain unverified in repository logs; real accounts will never be modified or re-imported blindly.
