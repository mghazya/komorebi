import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { validateContextPack } from "../context.mjs";
import {
  PATTERNS,
  INTERVALS,
  emptyGrammar,
  appendEvents,
  grammarState,
  createGrammarSession,
  exposeQuestion,
  activeQuestion,
  answerGrammar,
  advanceGrammar,
  completionEvents,
  validateGrammar,
} from "../grammar.mjs";
import { createGrammarStore, createGrammarDrafts } from "../grammar-store.mjs";
const bank = validateContextPack(
  JSON.parse(
    fs.readFileSync(
      new URL("../data/grammar-pilot-bank.json", import.meta.url),
    ),
  ),
);
const now = 1700000000000;
function completed(
  doc = emptyGrammar(),
  mode = "enroll",
  time = now,
  id = "session-1",
  miss = false,
) {
  let s = createGrammarSession(bank, doc, mode, "guest:test", time, id);
  s = exposeQuestion(s, time);
  while (!s.finishedAt) {
    const q = activeQuestion(s);
    s = answerGrammar(
      s,
      miss && !s.followup
        ? q.choices.find((c) => c.id !== q.correctChoice).id
        : q.correctChoice,
    );
    s = advanceGrammar(s, time);
  }
  return s;
}
function apply(doc, s) {
  return appendEvents(
    doc,
    [...s.exposureEvents, ...completionEvents(s)],
    s.finishedAt,
  );
}
class Memory {
  map = new Map();
  get length() {
    return this.map.size;
  }
  key(i) {
    return [...this.map.keys()][i];
  }
  getItem(k) {
    return this.map.get(k) ?? null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}
const locks = { request: async (_key, fn) => fn() };
test("bank contains 36 annotated, unique sentences with balanced choices and three kinds each", () => {
  const seen = new Set();
  for (const p of bank.patterns) {
    assert.equal(p.questions.length, 6);
    for (const kind of ["cloze", "comprehension"])
      assert.equal(p.questions.filter((q) => q.kind === kind).length, 3);
    for (const scope of ["primary", "follow"]) {
      const keys = p.questions.map((q) =>
        scope === "primary" ? q.correctChoice : q.followUp.correctChoice,
      );
      for (const key of "ABC")
        assert.equal(keys.filter((k) => k === key).length, 2);
    }
    for (const q of p.questions)
      for (const x of [q, q.followUp]) {
        assert.ok(!seen.has(x.japanese), x.japanese);
        seen.add(x.japanese);
        assert.equal(x.words.map((w) => w.text).join(""), x.japanese);
        for (const w of x.words)
          if (w.blank) {
            assert.equal(w.kana, undefined);
            assert.equal(w.meaning, undefined);
          }
      }
  }
  assert.equal(seen.size, 36);
});
test("enrollment, correct reviews, overdue non-penalty, lapse, and free practice", () => {
  let doc = apply(emptyGrammar(), completed());
  let r = grammarState(doc)[PATTERNS[0]];
  assert.equal(r.step, 2);
  assert.equal(r.nextReviewAt, now + INTERVALS[2]);
  const late = r.nextReviewAt + 86400000;
  doc = apply(doc, completed(doc, "review", late, "late"));
  r = grammarState(doc)[PATTERNS[0]];
  assert.equal(r.step, 3);
  assert.equal(r.nextReviewAt, late + INTERVALS[3]);
  const before = JSON.stringify(grammarState(doc));
  const free = completed(doc, "practice", late, "free", true);
  doc = apply(doc, free);
  assert.equal(grammarState(doc)[PATTERNS[0]].nextReviewAt, r.nextReviewAt);
  assert.equal(grammarState(doc)[PATTERNS[0]].step, 3);
  assert.notEqual(JSON.stringify(grammarState(doc)), before);
  doc = apply(doc, completed(doc, "review", r.nextReviewAt, "miss", true));
  assert.equal(grammarState(doc)[PATTERNS[0]].step, 1);
});
test("unenrolled and overdue free practice never creates or changes schedules", () => {
  let doc = apply(emptyGrammar(), completed(emptyGrammar(), "practice"));
  assert.equal(grammarState(doc)[PATTERNS[0]].step, 0);
  doc = apply(doc, completed(doc, "enroll", now, "enroll"));
  const before = grammarState(doc);
  doc = apply(
    doc,
    completed(doc, "practice", now + INTERVALS[6], "overdue-free"),
  );
  for (const id of PATTERNS) {
    assert.equal(grammarState(doc)[id].nextReviewAt, before[id].nextReviewAt);
    assert.equal(grammarState(doc)[id].version, before[id].version);
  }
});
test("missed follow-up permits continuation and never erases primary miss", () => {
  let s = createGrammarSession(
    bank,
    emptyGrammar(),
    "enroll",
    "guest:test",
    now,
    "miss-follow",
  );
  let q = activeQuestion(s);
  s = answerGrammar(s, q.choices.find((c) => c.id !== q.correctChoice).id);
  s = advanceGrammar(s, now);
  assert.equal(s.followup, true);
  q = activeQuestion(s);
  s = answerGrammar(s, q.choices.find((c) => c.id !== q.correctChoice).id);
  s = advanceGrammar(s, now);
  assert.equal(s.position, 1);
  assert.equal(Object.values(s.answers)[0].correct, false);
});
test("unseen-first rotates per kind; repeated and follow-up exposures retained", () => {
  let doc = emptyGrammar();
  const seen = new Set();
  for (let i = 0; i < 3; i++) {
    const s = completed(doc, "practice", now + i, `session-${i}`, true);
    for (const q of s.questions) {
      assert.ok(!seen.has(q.id));
      seen.add(q.id);
    }
    doc = apply(doc, s);
  }
  assert.equal(seen.size, 18);
  const s = completed(doc, "practice", now + 4, "repeat");
  assert.ok(s.questions.every((q) => seen.has(q.id)));
  for (const p of bank.patterns)
    assert.equal(grammarState(doc)[p.id].exposed.length, 12);
});
test("out-of-order retry after >50 attempts is ignored, same cycle advances once", () => {
  const first = completed();
  let doc = apply(emptyGrammar(), first);
  const due = grammarState(doc)[PATTERNS[0]].nextReviewAt;
  const a = completed(doc, "review", due, "device-a"),
    b = completed(doc, "review", due + 1, "device-b", true);
  doc = apply(apply(doc, a), b);
  assert.equal(grammarState(doc)[PATTERNS[0]].version, 2);
  assert.equal(grammarState(doc)[PATTERNS[0]].attempts, 3);
  for (let i = 0; i < 55; i++)
    doc = apply(doc, completed(doc, "practice", due + i + 2, `free-${i}`));
  const before = JSON.stringify(doc);
  doc = apply(doc, first);
  assert.equal(JSON.stringify(doc), before);
  const collision = structuredClone(completionEvents(first));
  collision[0].answers[0].correct = false;
  collision[0].answers[0].followUpCorrect = true;
  assert.throws(() => appendEvents(doc, collision), /reused/);
});
test("invalid, incomplete and non-pilot data fail without mutating core profile", () => {
  const core = {
    progress: { "kanji:一": { stage: 4, availableAt: now } },
    unlockedLevel: 3,
    history: [1],
    contextPractice: {},
  };
  const before = JSON.stringify(core);
  apply(emptyGrammar(), completed());
  assert.equal(JSON.stringify(core), before);
  assert.throws(
    () =>
      createGrammarSession(
        { ...bank, id: "pack:beginner-8" },
        emptyGrammar(),
        "enroll",
        "x",
      ),
    /Only Packs 1–7/,
  );
  assert.throws(
    () =>
      completionEvents(
        createGrammarSession(bank, emptyGrammar(), "enroll", "x"),
      ),
    /unfinished/,
  );
  assert.throws(
    () => validateGrammar({ schemaVersion: 2, events: [] }),
    /Unsupported/,
  );
});
test("account-scoped resumable drafts lock first answers and reject stale tab writes", () => {
  const memory = new Memory(),
    drafts = createGrammarDrafts("guest:test", memory);
  let s = exposeQuestion(
    createGrammarSession(
      bank,
      emptyGrammar(),
      "enroll",
      "guest:test",
      now,
      "draft",
    ),
    now,
  );
  drafts.save(s);
  const stale = structuredClone(s);
  const q = activeQuestion(s);
  s = answerGrammar(s, q.choices.find((c) => c.id !== q.correctChoice).id);
  drafts.save(s);
  assert.equal(drafts.list()[0].answers[q.id].correct, false);
  assert.equal(drafts.list()[0].exposureEvents.length, 1);
  assert.throws(() => drafts.save(stale), /another tab/);
  assert.deepEqual(createGrammarDrafts("other", memory).list(), []);
  s = answerGrammar(s, q.correctChoice);
  assert.equal(s.answers[q.id].correct, false);
});
test("isolated store backup round-trip and account guards do not touch core storage", async () => {
  const memory = new Memory();
  memory.setItem("komorebi.study.v1", "unchanged");
  let active = true;
  const a = createGrammarStore({
    owner: "guest:test",
    storage: memory,
    locks,
    isCurrent: () => active,
  });
  const s = completed();
  const { document } = await a.append([
    ...s.exposureEvents,
    ...completionEvents(s),
  ]);
  const backup = JSON.parse(a.backup(document));
  const b = createGrammarStore({
    owner: "guest:test",
    storage: new Memory(),
    locks,
  });
  const restored = await b.restore(backup);
  assert.deepEqual(grammarState(restored.document), grammarState(document));
  assert.equal(memory.getItem("komorebi.study.v1"), "unchanged");
  active = false;
  await assert.rejects(a.append([]), /Account changed/);
});
test("cloud CAS retries merge independent devices and pending outbox survives offline reload", async () => {
  let remote = { document: emptyGrammar(), revision: 0 },
    online = true,
    conflict = true;
  const other = completed(emptyGrammar(), "enroll", now, "other");
  const cloud = {
    async loadGrammar() {
      if (!online) {
        const e = Error("offline");
        e.code = "NETWORK_ERROR";
        throw e;
      }
      return structuredClone(remote);
    },
    async appendGrammar(events, rev) {
      if (conflict) {
        remote = { document: apply(remote.document, other), revision: 1 };
        conflict = false;
      }
      if (rev !== remote.revision) {
        const e = Error("CONFLICT");
        e.code = "CONFLICT";
        throw e;
      }
      remote = {
        document: appendEvents(remote.document, events, now),
        revision: remote.revision + 1,
      };
      return structuredClone(remote);
    },
  };
  const memory = new Memory(),
    store = createGrammarStore({
      owner: "account:x",
      cloud,
      storage: memory,
      locks,
    });
  await store.load();
  const mine = completed(emptyGrammar(), "enroll", now, "mine");
  const result = await store.append(completionEvents(mine));
  assert.equal(result.pending, false);
  assert.equal(grammarState(result.document)[PATTERNS[0]].version, 1);
  assert.equal(grammarState(result.document)[PATTERNS[0]].attempts, 2);
  online = false;
  const free = completed(result.document, "practice", now + 1, "offline");
  assert.equal((await store.append(completionEvents(free))).pending, true);
  const reloaded = createGrammarStore({
    owner: "account:x",
    cloud,
    storage: memory,
    locks,
  });
  assert.equal(grammarState(await reloaded.load())[PATTERNS[0]].attempts, 3);
  online = true;
  assert.equal((await reloaded.retry()).pending, false);
  assert.equal(grammarState(remote.document)[PATTERNS[0]].attempts, 3);
  assert.equal(reloaded.pending().length, 0);
});
test("JSONB key order does not turn a legitimate retry into a collision", () => {
  const s = completed();
  let doc = apply(emptyGrammar(), s);
  doc = JSON.parse(
    JSON.stringify(doc, (k, v) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).reverse())
        : v,
    ),
  );
  assert.doesNotThrow(() => appendEvents(doc, completionEvents(s)));
});
test("ending a missed session preserves first-answer evidence for the same due cycle", () => {
  let doc = apply(emptyGrammar(), completed());
  const due = grammarState(doc)[PATTERNS[0]].nextReviewAt;
  let partial = createGrammarSession(
    bank,
    doc,
    "review",
    "guest:test",
    due,
    "partial",
  );
  const q = activeQuestion(partial);
  partial = answerGrammar(
    partial,
    q.choices.find((c) => c.id !== q.correctChoice).id,
    due,
  );
  doc = appendEvents(doc, partial.answerEvents, due);
  assert.equal(grammarState(doc)[PATTERNS[0]].step, 2);
  doc = apply(doc, completed(doc, "review", due + 1, "restart"));
  assert.equal(grammarState(doc)[PATTERNS[0]].step, 1);
});
test("actual cloud client grammar methods use isolated endpoints and reject account switches", async () => {
  const { createCloudClient, AUTH_STORAGE_KEY } = await import("../cloud.mjs");
  const memory = new Memory();
  const auth = (id) => ({
    access_token: "disposable-test-token",
    refresh_token: "disposable-refresh",
    expires_at: Math.floor(now / 1000) + 3600,
    user: { id, email: "test@example.invalid" },
  });
  memory.setItem(
    AUTH_STORAGE_KEY,
    JSON.stringify({
      version: 1,
      url: "https://example.supabase.co",
      session: auth("a"),
    }),
  );
  const requests = [];
  let switchAccount = false;
  const client = createCloudClient(
    { url: "https://example.supabase.co", anonKey: "public-test-key" },
    {
      storage: memory,
      now: () => now,
      fetch: async (url, options) => {
        requests.push({ url, options });
        if (switchAccount)
          memory.setItem(
            AUTH_STORAGE_KEY,
            JSON.stringify({
              version: 1,
              url: "https://example.supabase.co",
              session: auth("b"),
            }),
          );
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify(
              url.includes("/rpc/")
                ? { document: emptyGrammar(), revision: 1 }
                : [],
            ),
        };
      },
    },
  );
  assert.deepEqual(await client.loadGrammar(), {
    document: emptyGrammar(),
    revision: 0,
  });
  await client.appendGrammar([], 0);
  assert.ok(requests[0].url.includes("grammar_review_state"));
  assert.ok(requests[1].url.includes("append_grammar_events"));
  assert.ok(requests.every((r) => !r.url.includes("learner_progress")));
  switchAccount = true;
  await assert.rejects(client.loadGrammar(), (e) => e.code === "AUTH_CHANGED");
});
test("draft quota failure does not pretend answers were saved", () => {
  const storage = new Memory(),
    drafts = createGrammarDrafts("guest:test", storage);
  const s = createGrammarSession(
    bank,
    emptyGrammar(),
    "enroll",
    "guest:test",
    now,
    "quota",
  );
  storage.setItem = () => {
    throw Error("QuotaExceeded");
  };
  assert.throws(() => drafts.save(s), /QuotaExceeded/);
  assert.equal(s.draftRevision, undefined);
});

test("Packs 2–4 review banks have 108 unique sentences, balanced keys, readings, and no へ/に overlap", () => {
  const seen = new Set();
  for (const p of bank.patterns) {
    for (const q of p.questions) {
      seen.add(q.japanese);
      seen.add(q.followUp.japanese);
    }
  }
  const banks = [2, 3, 4].map((n) =>
    validateContextPack(
      JSON.parse(
        fs.readFileSync(
          new URL(`../data/grammar-review-bank-${n}.json`, import.meta.url),
        ),
      ),
    ),
  );
  let pack2To4Count = 0;
  for (const b of banks) {
    assert.equal(b.patterns.length, 3);
    for (const p of b.patterns) {
      assert.ok(PATTERNS.includes(p.id), `Missing pattern in PATTERNS: ${p.id}`);
      assert.equal(p.questions.length, 6);
      for (const kind of ["cloze", "comprehension"]) {
        assert.equal(p.questions.filter((q) => q.kind === kind).length, 3);
      }
      for (const scope of ["primary", "follow"]) {
        const keys = p.questions.map((q) =>
          scope === "primary" ? q.correctChoice : q.followUp.correctChoice,
        );
        for (const key of "ABC") {
          assert.equal(keys.filter((k) => k === key).length, 2);
        }
      }
      for (const q of p.questions) {
        for (const x of [q, q.followUp]) {
          assert.ok(!seen.has(x.japanese), `Duplicate sentence: ${x.japanese}`);
          seen.add(x.japanese);
          pack2To4Count++;
          assert.equal(x.words.map((w) => w.text).join(""), x.japanese);
          assert.ok(typeof x.reading === "string" && x.reading.trim().length > 0, `Missing reading on ${x.id}`);
          for (const w of x.words) {
            if (w.blank) {
              assert.equal(w.kana, undefined);
              assert.equal(w.romaji, undefined);
              assert.equal(w.meaning, undefined);
            }
          }
          if (p.id === "grammar:ni-destination" && x.kind === "cloze") {
            const choiceTexts = x.choices.map((c) => c.text.trim());
            assert.ok(
              !(choiceTexts.includes("に") && choiceTexts.includes("へ")),
              `Overlapping に/へ distractors in ${x.id}`,
            );
          }
        }
      }
    }
  }
  assert.equal(pack2To4Count, 108);
  assert.equal(seen.size, 144);
});

test("multi-pack scheduled review works across Packs 1–7 and rejects unscheduled Pack 8", () => {
  const bank2 = validateContextPack(
    JSON.parse(
      fs.readFileSync(
        new URL("../data/grammar-review-bank-2.json", import.meta.url),
      ),
    ),
  );
  const bank5 = validateContextPack(
    JSON.parse(
      fs.readFileSync(
        new URL("../data/grammar-review-bank-5.json", import.meta.url),
      ),
    ),
  );
  const pack8 = validateContextPack(
    JSON.parse(
      fs.readFileSync(
        new URL("../data/context-pack-8.json", import.meta.url),
      ),
    ),
  );
  assert.throws(
    () => createGrammarSession(pack8, emptyGrammar(), "enroll", "guest:test", now),
    /Only Packs 1–7/,
  );

  // Also verify Packs 5–7 review banks have 108 unique sentences and balanced keys
  const seen57 = new Set();
  for (const n of [5, 6, 7]) {
    const b = validateContextPack(
      JSON.parse(
        fs.readFileSync(
          new URL(`../data/grammar-review-bank-${n}.json`, import.meta.url),
        ),
      ),
    );
    assert.equal(b.patterns.length, 3);
    for (const p of b.patterns) {
      assert.ok(PATTERNS.includes(p.id), `Missing pattern in PATTERNS: ${p.id}`);
      assert.equal(p.questions.length, 6);
      for (const kind of ["cloze", "comprehension"]) {
        assert.equal(p.questions.filter((q) => q.kind === kind).length, 3);
      }
      for (const scope of ["primary", "follow"]) {
        const keys = p.questions.map((q) =>
          scope === "primary" ? q.correctChoice : q.followUp.correctChoice,
        );
        for (const key of "ABC") {
          assert.equal(keys.filter((k) => k === key).length, 2);
        }
      }
      for (const q of p.questions) {
        for (const x of [q, q.followUp]) {
          assert.ok(!seen57.has(x.japanese), `Duplicate sentence: ${x.japanese}`);
          seen57.add(x.japanese);
        }
      }
    }
  }
  assert.equal(seen57.size, 108);
  assert.ok(bank5.patterns.length === 3);

  // Enroll Pack 1 and Pack 2 independently
  let doc = apply(emptyGrammar(), completed(emptyGrammar(), "enroll", now, "p1-enroll"));
  let s2 = createGrammarSession(bank2, doc, "enroll", "guest:test", now, "p2-enroll");
  s2 = exposeQuestion(s2, now);
  while (!s2.finishedAt) {
    s2 = answerGrammar(s2, activeQuestion(s2).correctChoice);
    s2 = advanceGrammar(s2, now);
  }
  doc = apply(doc, s2);
  const st = grammarState(doc);
  assert.equal(st["grammar:wa-desu"].step, 2);
  assert.equal(st["grammar:ka-question"].step, 2);
  assert.equal(st["grammar:ni-ga-imasu"].step, 0);

  // Combined review session when both Packs 1 & 2 are due
  const dueTime = st["grammar:wa-desu"].nextReviewAt;
  const combined = createGrammarSession(
    [bank, bank2],
    doc,
    "review",
    "guest:test",
    dueTime,
    "combined-review",
  );
  assert.equal(combined.questions.length, 12);
});

test("read-only familiarity heuristic prefers familiar kanji/vocab without mutating core progress or breaking unseen rotation", async () => {
  const { scoreQuestionFamiliarity, selectVariants, summarizeGrammarStatus } = await import("../grammar.mjs");
  const { recommendNextGrammarPack, CONTEXT_PACKS, ALL_PACKS_PRACTISED_MESSAGE } = await import("../context.mjs");

  const bank2 = validateContextPack(
    JSON.parse(
      fs.readFileSync(
        new URL("../data/grammar-review-bank-2.json", import.meta.url),
      ),
    ),
  );
  const pat = bank2.patterns[0]; // grammar:ka-question
  // Variant q3 uses vocabulary:本, q5 uses no Guru subjects unless added
  const progress = {
    "vocabulary:本": { stage: 6, availableAt: now },
    "vocabulary:川": { stage: 2, availableAt: now },
  };
  const before = JSON.stringify(progress);
  const scoreWithGuru = scoreQuestionFamiliarity({ subjectIds: ["vocabulary:本"] }, progress);
  const scoreWithLearning = scoreQuestionFamiliarity({ subjectIds: ["vocabulary:川"] }, progress);
  const scoreUnseen = scoreQuestionFamiliarity({ subjectIds: ["vocabulary:山"] }, progress);
  assert.equal(scoreWithGuru, 2);
  assert.equal(scoreWithLearning, 1);
  assert.equal(scoreUnseen, 0);
  assert.equal(scoreQuestionFamiliarity({ subjectIds: ["vocabulary:本"] }, null), 0);

  // Unseen familiarity tie-breaking chooses the higher-familiarity unseen variant first
  const emptyRecord = { exposed: [], recent: [] };
  const chosenWithProgress = selectVariants(pat, emptyRecord, { profileProgress: progress });
  assert.equal(chosenWithProgress[0].id, "question:ka-question-3"); // has vocabulary:本 (Guru)
  // Core progress is strictly read-only
  assert.equal(JSON.stringify(progress), before);

  // Once question:ka-question-3 is exposed, unseen-first still wins over repeating a familiar sentence
  const afterSeen = selectVariants(
    pat,
    { exposed: ["question:ka-question-3"], recent: ["question:ka-question-3"] },
    { profileProgress: progress },
  );
  assert.notEqual(afterSeen[0].id, "question:ka-question-3");

  // Low-kanji learner (empty progress) still receives full kana-supported variants
  const lowKanji = selectVariants(pat, emptyRecord, { profileProgress: {} });
  assert.equal(lowKanji.length, 2);
  assert.ok(lowKanji.every((q) => typeof q.reading === "string" && q.reading.length > 0));

  // summarizeGrammarStatus reports due / enrolled counts cleanly
  const doc = apply(emptyGrammar(), completed(emptyGrammar(), "enroll", now, "sum-1"));
  const beforeDue = summarizeGrammarStatus(doc, now);
  assert.equal(beforeDue.enrolledCount, 3);
  assert.equal(beforeDue.dueCount, 0);
  assert.ok(beforeDue.nextReviewAt > now);
  const whenDue = summarizeGrammarStatus(doc, beforeDue.nextReviewAt);
  assert.equal(whenDue.dueCount, 3);

  // recommendNextGrammarPack follows prerequisites, ignores draft packs, and returns honest end copy
  const draftPack11 = { id: "pack:beginner-11", title: "Beginner Pack 11", status: "draft", prerequisites: ["pack:beginner-7"] };
  const withDraft = [...CONTEXT_PACKS, draftPack11];
  const freshProfile = { contextPractice: {} };
  assert.equal(recommendNextGrammarPack(freshProfile, withDraft).recommendedPack.id, "pack:beginner-1");

  const allLiveDone = {
    contextPractice: Object.fromEntries(CONTEXT_PACKS.map((p) => [p.id, { completedAt: now }])),
  };
  const endRec = recommendNextGrammarPack(allLiveDone, withDraft);
  assert.equal(endRec.recommendedPack, null);
  assert.equal(endRec.allPractised, true);
  assert.equal(endRec.endOfPublishedMessage, ALL_PACKS_PRACTISED_MESSAGE);
});
