/** Scheduled grammar reviews (Packs 1–7). Immutable events live outside core learner profiles. */
export const PILOT_PACK = "pack:beginner-1";
export const SCHEDULED_PACKS = Object.freeze([
  Object.freeze({
    id: "pack:beginner-1",
    title: "Beginner Pack 1",
    path: "./data/grammar-pilot-bank.json",
    patterns: Object.freeze([
      "grammar:wa-desu",
      "grammar:no-modifier",
      "grammar:ni-ga-arimasu",
    ]),
  }),
  Object.freeze({
    id: "pack:beginner-2",
    title: "Beginner Pack 2",
    path: "./data/grammar-review-bank-2.json",
    patterns: Object.freeze([
      "grammar:ka-question",
      "grammar:mo-also",
      "grammar:wo-kudasai",
    ]),
  }),
  Object.freeze({
    id: "pack:beginner-3",
    title: "Beginner Pack 3",
    path: "./data/grammar-review-bank-3.json",
    patterns: Object.freeze([
      "grammar:ni-ga-imasu",
      "grammar:to-and",
      "grammar:deshita-past",
    ]),
  }),
  Object.freeze({
    id: "pack:beginner-4",
    title: "Beginner Pack 4",
    path: "./data/grammar-review-bank-4.json",
    patterns: Object.freeze([
      "grammar:ni-destination",
      "grammar:wo-object",
      "grammar:masu-polite",
    ]),
  }),
  Object.freeze({
    id: "pack:beginner-5",
    title: "Beginner Pack 5",
    path: "./data/grammar-review-bank-5.json",
    patterns: Object.freeze([
      "grammar:de-action",
      "grammar:to-accompaniment",
      "grammar:kara-origin",
    ]),
  }),
  Object.freeze({
    id: "pack:beginner-6",
    title: "Beginner Pack 6",
    path: "./data/grammar-review-bank-6.json",
    patterns: Object.freeze([
      "grammar:ni-time",
      "grammar:kara-made",
      "grammar:mashita-past",
    ]),
  }),
  Object.freeze({
    id: "pack:beginner-7",
    title: "Beginner Pack 7",
    path: "./data/grammar-review-bank-7.json",
    patterns: Object.freeze([
      "grammar:i-adjective",
      "grammar:adjective-negative",
      "grammar:ga-contrast",
    ]),
  }),
]);
export const SCHEDULED_PACK_IDS = Object.freeze(
  SCHEDULED_PACKS.map((p) => p.id),
);
export const PATTERNS = Object.freeze(
  SCHEDULED_PACKS.flatMap((p) => p.patterns),
);
export const INTERVALS = Object.freeze(
  [0, 1, 3, 7, 14, 30, 90].map((d) => d * 86400000),
);
export const emptyGrammar = () => ({ schemaVersion: 1, events: [] });
const copy = (v) => JSON.parse(JSON.stringify(v));
const finiteTime = (n) => Number.isSafeInteger(n) && n >= 0;
const identifier = (s) =>
  typeof s === "string" && /^[a-zA-Z0-9:_-]{1,180}$/.test(s);
export function validateGrammar(value) {
  if (
    !value ||
    value.schemaVersion !== 1 ||
    !Array.isArray(value.events) ||
    value.events.length > 50000
  )
    throw Error("Unsupported or oversized grammar backup.");
  if (JSON.stringify(value).length > 8000000)
    throw Error("Grammar storage is full. Export a backup before continuing.");
  const ids = new Set();
  for (const e of value.events) {
    if (
      !e ||
      !identifier(e.id) ||
      ids.has(e.id) ||
      !PATTERNS.includes(e.patternId) ||
      !finiteTime(e.at) ||
      (e.receivedAt !== undefined && !finiteTime(e.receivedAt))
    )
      throw Error("Invalid grammar event.");
    ids.add(e.id);
    if (e.type === "exposure") {
      if (
        !identifier(e.questionId) ||
        !["primary", "followup"].includes(e.role)
      )
        throw Error("Invalid sentence exposure.");
    } else if (e.type === "answer") {
      if (
        !identifier(e.questionId) ||
        !["primary", "followup"].includes(e.role) ||
        typeof e.correct !== "boolean" ||
        !["enroll", "review", "practice"].includes(e.mode) ||
        !Number.isSafeInteger(e.version) ||
        e.version < 0 ||
        !finiteTime(e.targetDueAt)
      )
        throw Error("Invalid saved answer.");
    } else if (e.type === "attempt") {
      if (
        !["enroll", "review", "practice"].includes(e.mode) ||
        !Number.isSafeInteger(e.version) ||
        e.version < 0 ||
        !finiteTime(e.targetDueAt) ||
        !Array.isArray(e.answers) ||
        e.answers.length !== 2 ||
        new Set(e.answers.map((a) => a.questionId)).size !== 2
      )
        throw Error("Invalid grammar attempt.");
      for (const a of e.answers)
        if (
          !identifier(a.questionId) ||
          typeof a.correct !== "boolean" ||
          (a.followUpCorrect !== null &&
            typeof a.followUpCorrect !== "boolean") ||
          (!a.correct && a.followUpCorrect === null)
        )
          throw Error("Incomplete grammar attempt.");
    } else throw Error("Unknown grammar event type.");
  }
  return copy(value);
}
const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, canonical(v[k])]),
        )
      : v;
const eventBody = (e) => {
  const c = copy(e);
  delete c.receivedAt;
  return JSON.stringify(canonical(c));
};
export function appendEvents(document, incoming, receivedAt = Date.now()) {
  const next = validateGrammar(document),
    byId = new Map(next.events.map((e) => [e.id, e]));
  for (const event of incoming) {
    const old = byId.get(event.id);
    if (old) {
      if (eventBody(old) !== eventBody(event))
        throw Error("An attempt ID was reused with different content.");
      continue;
    }
    const added = { ...copy(event), receivedAt };
    next.events.push(added);
    byId.set(added.id, added);
  }
  return validateGrammar(next);
}
export function grammarState(document) {
  validateGrammar(document);
  const records = Object.fromEntries(
    PATTERNS.map((id) => [
      id,
      {
        step: 0,
        version: 0,
        nextReviewAt: 0,
        attempts: 0,
        firstCorrect: 0,
        firstTotal: 0,
        followCorrect: 0,
        followTotal: 0,
        exposed: [],
        recent: [],
        applied: [],
        historyOnly: [],
        missedCycles: [],
      },
    ]),
  );
  for (const e of document.events) {
    const r = records[e.patternId];
    if (e.type === "exposure") {
      if (!r.exposed.includes(e.questionId)) r.exposed.push(e.questionId);
      r.recent = r.recent
        .filter((id) => id !== e.questionId)
        .concat(e.questionId);
      continue;
    }
    if (e.type === "answer") {
      if (e.role === "primary" && !e.correct && e.mode !== "practice") {
        const cycle = `${e.mode}:${e.version}:${e.targetDueAt}`;
        if (!r.missedCycles.includes(cycle)) r.missedCycles.push(cycle);
      }
      continue;
    }
    r.attempts++;
    r.firstTotal += 2;
    r.firstCorrect += e.answers.filter((a) => a.correct).length;
    for (const a of e.answers)
      if (a.followUpCorrect !== null) {
        r.followTotal++;
        if (a.followUpCorrect) r.followCorrect++;
      }
    const pass =
      e.answers.every((a) => a.correct) &&
      !r.missedCycles.includes(`${e.mode}:${e.version}:${e.targetDueAt}`);
    const eligible =
      e.mode === "enroll"
        ? r.step === 0 && e.version === 0
        : e.mode === "review" &&
          r.step > 0 &&
          e.version === r.version &&
          e.targetDueAt === r.nextReviewAt &&
          e.at >= r.nextReviewAt;
    if (!eligible) {
      r.historyOnly.push(e.id);
      continue;
    }
    r.step =
      e.mode === "enroll"
        ? pass
          ? 2
          : 1
        : pass
          ? Math.min(6, r.step + 1)
          : r.step >= 5
            ? 2
            : Math.max(1, r.step - 2);
    r.version++;
    r.nextReviewAt = e.at + INTERVALS[r.step];
    r.applied.push(e.id);
  }
  return records;
}
export function scoreQuestionFamiliarity(question, profileProgress = null) {
  if (
    !profileProgress ||
    typeof profileProgress !== "object" ||
    !Array.isArray(question?.subjectIds) ||
    !question.subjectIds.length
  )
    return 0;
  let total = 0;
  for (const id of question.subjectIds) {
    const entry = profileProgress[id];
    const stage = Number(entry?.stage);
    if (Number.isFinite(stage) && stage >= 5) total += 2;
    else if (Number.isFinite(stage) && stage >= 1) total += 1;
  }
  return total / question.subjectIds.length;
}
export function summarizeGrammarStatus(document, now = Date.now()) {
  const state = grammarState(document);
  let dueCount = 0;
  let enrolledCount = 0;
  let nextReviewAt = null;
  for (const id of PATTERNS) {
    const r = state[id];
    if (r.step > 0) {
      enrolledCount++;
      if (r.nextReviewAt <= now) dueCount++;
      else if (nextReviewAt === null || r.nextReviewAt < nextReviewAt)
        nextReviewAt = r.nextReviewAt;
    }
  }
  return {
    dueCount,
    enrolledCount,
    totalScheduledPatterns: PATTERNS.length,
    nextReviewAt,
  };
}
export function selectVariants(
  pattern,
  record,
  { profileProgress = null } = {},
) {
  return ["comprehension", "cloze"].map((kind) => {
    const pool = pattern.questions.filter((q) => q.kind === kind);
    if (pool.length < 3)
      throw Error("Pilot needs three variants of each question kind.");
    const rank = (q) =>
      record.exposed.includes(q.id) ? record.recent.indexOf(q.id) + 1 : -1;
    const fam = (q) => scoreQuestionFamiliarity(q, profileProgress);
    return copy(
      [...pool].sort(
        (a, b) =>
          rank(a) - rank(b) || fam(b) - fam(a) || a.id.localeCompare(b.id),
      )[0],
    );
  });
}
export function createGrammarSession(
  packOrPacks,
  document,
  mode,
  owner,
  now = Date.now(),
  id = globalThis.crypto.randomUUID(),
  { profileProgress = null } = {},
) {
  const packList = Array.isArray(packOrPacks) ? packOrPacks : [packOrPacks];
  if (
    !packList.length ||
    !packList.every((p) => p && SCHEDULED_PACK_IDS.includes(p.id)) ||
    !["enroll", "review", "practice"].includes(mode)
  )
    throw Error("Only Packs 1–7 are enabled for scheduled grammar review.");
  const state = grammarState(document);
  const allPatterns = packList.flatMap((p) => p.patterns);
  const patterns = allPatterns.filter(
    (p) =>
      mode === "practice" ||
      (mode === "enroll"
        ? state[p.id].step === 0
        : state[p.id].step > 0 && state[p.id].nextReviewAt <= now),
  );
  if (!patterns.length)
    throw Error(
      mode === "review"
        ? "No grammar reviews are due."
        : "These patterns already have review schedules.",
    );
  const questions = patterns.flatMap((p) =>
    selectVariants(p, state[p.id], { profileProgress }).map((q) => ({
      ...q,
      patternId: p.id,
    })),
  );
  return {
    schemaVersion: 1,
    id,
    owner,
    mode,
    startedAt: now,
    questions,
    position: 0,
    followup: false,
    answers: {},
    followAnswers: {},
    exposureEvents: [],
    answerEvents: [],
    base: Object.fromEntries(
      patterns.map((p) => [
        p.id,
        { version: state[p.id].version, targetDueAt: state[p.id].nextReviewAt },
      ]),
    ),
    finishedAt: null,
  };
}
export function activeQuestion(s) {
  const q = s.questions[s.position];
  return s.followup ? q.followUp : q;
}
export function exposeQuestion(s, now = Date.now()) {
  const next = copy(s),
    q = activeQuestion(next),
    role = next.followup ? "followup" : "primary";
  const id = `${next.id}:seen:${q.id}`;
  if (!next.exposureEvents.some((e) => e.id === id))
    next.exposureEvents.push({
      id,
      type: "exposure",
      patternId: next.questions[next.position].patternId,
      questionId: q.id,
      role,
      at: now,
    });
  return next;
}
export function answerGrammar(s, choiceId, now = Date.now()) {
  const next = copy(s),
    q = activeQuestion(next),
    target = next.followup ? next.followAnswers : next.answers;
  if (!q.choices.some((c) => c.id === choiceId))
    throw Error("Choose one of the listed answers.");
  if (!target[q.id]) {
    target[q.id] = { choiceId, correct: choiceId === q.correctChoice };
    const patternId = next.questions[next.position].patternId;
    next.answerEvents = next.answerEvents || [];
    next.answerEvents.push({
      id: `${next.id}:answer:${q.id}`,
      type: "answer",
      patternId,
      questionId: q.id,
      role: next.followup ? "followup" : "primary",
      correct: choiceId === q.correctChoice,
      mode: next.mode,
      ...next.base[patternId],
      at: now,
    });
  }
  return next;
}
export function advanceGrammar(s, now = Date.now()) {
  const next = copy(s),
    q = next.questions[next.position];
  if (!next.answers[q.id]) throw Error("Answer this question first.");
  if (!next.answers[q.id].correct && !next.followup) {
    next.followup = true;
    return exposeQuestion(next, now);
  }
  if (next.followup && !next.followAnswers[q.followUp.id])
    throw Error("Try the fresh follow-up first.");
  if (next.position === next.questions.length - 1) {
    next.finishedAt = next.finishedAt ?? now;
    return next;
  }
  next.position++;
  next.followup = false;
  return exposeQuestion(next, now);
}
export function completionEvents(s) {
  if (!finiteTime(s.finishedAt))
    throw Error("An unfinished session cannot change a schedule.");
  return Object.keys(s.base).map((patternId) => ({
    id: `${s.id}:attempt:${patternId}`,
    type: "attempt",
    patternId,
    mode: s.mode,
    at: s.finishedAt,
    ...s.base[patternId],
    answers: s.questions
      .filter((q) => q.patternId === patternId)
      .map((q) => {
        if (
          !s.answers[q.id] ||
          (!s.answers[q.id].correct && !s.followAnswers[q.followUp.id])
        )
          throw Error("Incomplete answers.");
        return {
          questionId: q.id,
          correct: s.answers[q.id].correct,
          followUpCorrect: s.followAnswers[q.followUp.id]?.correct ?? null,
        };
      }),
  }));
}
