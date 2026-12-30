import { KANJI_READINGS } from './kanji-readings.mjs';
import { batchSizeOf, dailyLessonTargetOf } from './profile.mjs';
/**
 * Komorebi's WaniKani-inspired learning engine. No storage or DOM dependencies.
 *
 * SRS intervals match the exported WaniKani systems (2026-10-11).
 * Levels 1–2 use accelerated Apprentice waits (2h, 4h, 8h, 23h);
 * later levels use 4h, 8h, 23h, 47h. Guru onward uses 167h, 335h,
 * 719h, 2879h. Existing stored due dates are never recomputed.
 * These are interval durations; this engine does not round new due dates to the hour.
 * An item must reach Guru once to unlock its dependents; later mistakes never undo that
 * unlock. A level unlocks once ceil(90%) of the previous level's kanji reached Guru once.
 * Meaning + reading form one review. Pass mistakes for both questions combined.
 */

export const STAGE_NAMES = Object.freeze([
  'Not started', 'Apprentice I', 'Apprentice II', 'Apprentice III',
  'Apprentice IV', 'Guru I', 'Guru II', 'Master', 'Enlightened', 'Burned',
]);

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** Accelerated schedule (Levels 1–2). Kept under its historical name for compatibility. */
export const STAGE_INTERVALS = Object.freeze([
  0, 2 * HOUR, 4 * HOUR, 8 * HOUR, DAY - HOUR, 7 * DAY - HOUR,
  14 * DAY - HOUR, 30 * DAY - HOUR, 120 * DAY - HOUR, null,
]);
export const ACCELERATED_INTERVALS = STAGE_INTERVALS;
/** Standard schedule (Level 3 and above). */
export const STANDARD_INTERVALS = Object.freeze([
  0, 4 * HOUR, 8 * HOUR, DAY - HOUR, 2 * DAY - HOUR, 7 * DAY - HOUR,
  14 * DAY - HOUR, 30 * DAY - HOUR, 120 * DAY - HOUR, null,
]);
export const ACCELERATED_MAX_LEVEL = 2;
export const LEVEL_UNLOCK_RATIO = 0.9;
export const HISTORY_LIMIT = 5000;

/** Wait after entering `stage` for a subject of `level`. Unknown level → accelerated (legacy Level 1 behaviour). */
export function intervalFor(stage, level) {
  const table = Number.isInteger(level) && level > ACCELERATED_MAX_LEVEL ? STANDARD_INTERVALS : ACCELERATED_INTERVALS;
  return table[stage] ?? null;
}

const levelFrom = (levelOf, id) => {
  const value = typeof levelOf === 'function' ? levelOf(id) : levelOf && typeof levelOf === 'object' ? levelOf[id] : undefined;
  return Number.isInteger(value) ? value : undefined;
};
const historyOf = (profile) => Array.isArray(profile?.history) ? profile.history : [];
const appendHistory = (profile, entry) => [...historyOf(profile), entry].slice(-HISTORY_LIMIT);

export function newProfile(name = 'Learner', id) {
  return {
    id: id || globalThis.crypto?.randomUUID?.() || `learner-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    name: String(name).trim() || 'Learner',
    createdAt: Date.now(),
    progress: {},
    history: [],
    settings: { batchSize: 5 },
  };
}

const progressOf = (profile) => profile?.progress || {};
export const hasPassed = (record) => Boolean(record && (record.stage >= 5 || record.passedAt != null));
const depId = (dep) => typeof dep === 'string' ? dep : dep?.id;

/**
 * ctx.maxLevel (optional): the learner's actual level. A not-yet-started subject above it is
 * locked (levelLocked). Started subjects are never re-locked. Dependencies are global IDs, so
 * prerequisites from other levels are checked through the shared progress map.
 */
export function statusFor(item, profile, now = Date.now(), ctx = {}) {
  const record = progressOf(profile)[item.id];
  const stage = record?.stage || 0;
  const unmetDependencies = (item.dependencies || []).map(depId).filter((id) => id && !hasPassed(progressOf(profile)[id]));
  const levelLocked = stage === 0 && Number.isInteger(ctx?.maxLevel) && Number.isInteger(item.level) && item.level > ctx.maxLevel;
  let state;
  if (stage >= 9) state = 'burned';
  else if (stage > 0) state = record.availableAt <= now ? 'review' : 'learning';
  else state = unmetDependencies.length || levelLocked ? 'locked' : 'lesson';
  return {
    state,
    stage,
    passed: hasPassed(record),
    stageName: STAGE_NAMES[stage] || STAGE_NAMES[0],
    availableAt: stage > 0 && stage < 9 ? record.availableAt : null,
    unmetDependencies,
    levelLocked,
  };
}

/** Progress of one level: Radicals, Kanji, Vocabulary, and the kanji count needed (ceil 90%) to unlock next level. */
export function levelProgress(items, profile, level) {
  const prog = progressOf(profile);
  const radicals = items.filter((item) => item.type === 'radical' && item.level === level);
  const kanji = items.filter((item) => item.type === 'kanji' && item.level === level);
  const vocabulary = items.filter((item) => item.type === 'vocabulary' && item.level === level);

  const radicalsPassed = radicals.filter((item) => hasPassed(prog[item.id])).length;
  const kanjiPassed = kanji.filter((item) => hasPassed(prog[item.id])).length;
  const vocabularyPassed = vocabulary.filter((item) => hasPassed(prog[item.id])).length;

  return {
    level,
    kanjiTotal: kanji.length,
    kanjiPassed,
    required: levelUnlockThreshold(kanji.length),
    radicalTotal: radicals.length,
    radicalPassed: radicalsPassed,
    vocabularyTotal: vocabulary.length,
    vocabularyPassed: vocabularyPassed,
  };
}

/** ceil(90%): 17 of 18, 27 of 30, 0 of 0. */
export function levelUnlockThreshold(kanjiTotal) {
  // Integer arithmetic avoids floating-point surprises such as 0.9 * 10 = 9.000000000000002.
  return Math.ceil((kanjiTotal * 9) / 10);
}

const storedLevel = (profile) => Number.isInteger(profile?.unlockedLevel) ? profile.unlockedLevel : 0;

/**
 * The learner's actual level. Walks the available levels in order: the next level is unlocked
 * when it was recorded as earned (profile.unlockedLevel, permanent) or when the current level's
 * kanji meet the 90 % rule. Guru is judged by passedAt/stage>=5, so later demotion never re-locks.
 * A level whose data failed to load cannot be judged; only a recorded unlock passes it.
 * options.levels: available level numbers (default: levels present in items).
 * options.loadedLevels: levels whose data loaded (default: levels present in items).
 */
export function learnerLevel(items, profile, options = {}) {
  const present = [...new Set(items.map((item) => item.level).filter(Number.isInteger))].sort((a, b) => a - b);
  const levels = (options.levels?.length ? [...options.levels] : present).filter(Number.isInteger).sort((a, b) => a - b);
  if (!levels.length) return 1;
  const loaded = options.loadedLevels ? new Set(options.loadedLevels) : new Set(present);
  const stored = storedLevel(profile);
  let level = levels[0];
  for (let i = 0; i < levels.length - 1; i++) {
    const next = levels[i + 1];
    let unlocked = stored >= next;
    if (!unlocked && loaded.has(levels[i])) {
      const progress = levelProgress(items, profile, levels[i]);
      unlocked = progress.kanjiPassed >= progress.required;
    }
    if (!unlocked) break;
    level = next;
  }
  return level;
}

/** Record an earned level permanently. Returns the same object when nothing changes. */
export function recordLevelUnlock(profile, level) {
  if (!Number.isInteger(level) || level <= 1 || level <= storedLevel(profile)) return profile;
  return { ...profile, unlockedLevel: level };
}

const TYPE_ORDER = Object.freeze({ radical: 0, kanji: 1, vocabulary: 2 });

/**
 * Lessons whose prerequisites are met, from levels up to ctx.maxLevel (default: the derived
 * learner level for these items).
 * Orders strictly by:
 * 1. level (ascending: earlier levels first)
 * 2. subject type (WaniKani order: radical -> kanji -> vocabulary)
 * 3. array order / dependency sequence
 */
export function availableLessons(items, profile, ctx) {
  const maxLevel = Number.isInteger(ctx?.maxLevel) ? ctx.maxLevel : learnerLevel(items, profile);
  return items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => statusFor(item, profile, Date.now(), { maxLevel }).state === 'lesson')
    .sort((a, b) => {
      const levelDiff = (a.item.level ?? 0) - (b.item.level ?? 0);
      if (levelDiff !== 0) return levelDiff;
      const typeDiff = (TYPE_ORDER[a.item.type] ?? 9) - (TYPE_ORDER[b.item.type] ?? 9);
      if (typeDiff !== 0) return typeDiff;
      return a.index - b.index;
    })
    .map(({ item }) => item);
}

/**
 * Local calendar date string YYYY-MM-DD.
 */
export function localDateKey(timestamp = Date.now()) {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Total cumulative days studied.
 * Uses profile.daysStudied if defined; otherwise calculates unique active dates from history.
 */
export function daysStudiedOf(profile, now = Date.now()) {
  if (profile && Number.isInteger(profile.daysStudied) && profile.daysStudied >= 0) {
    return profile.daysStudied;
  }
  const history = historyOf(profile);
  const days = new Set();
  for (const entry of history) {
    if (entry && Number.isFinite(entry.at)) {
      days.add(localDateKey(entry.at));
    }
  }
  return days.size;
}

/**
 * Check if the learner has recorded any study activity today.
 */
export function hasStudiedToday(profile, now = Date.now()) {
  const todayKey = localDateKey(now);
  if (profile?.lastStudiedDate === todayKey) return true;
  if (lessonsStartedToday(profile, now) > 0) return true;
  const today = new Date(now);
  const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const history = historyOf(profile);
  return history.some((entry) => entry && entry.at >= startOfDay && (entry.type === 'review' || entry.type === 'lesson'));
}

/**
 * Increment daysStudied when studying on a new calendar day.
 */
export function recordStudyDay(profile, now = Date.now()) {
  if (!profile) return profile;
  const todayKey = localDateKey(now);
  if (profile.lastStudiedDate === todayKey) return profile;
  const currentDays = daysStudiedOf(profile, now);
  return {
    ...profile,
    daysStudied: currentDays + 1,
    lastStudiedDate: todayKey,
  };
}

/**
 * Count of lessons started today (calendar day based on local time).
 */
export function lessonsStartedToday(profile, now = Date.now()) {
  const today = new Date(now);
  const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const history = historyOf(profile);
  let count = 0;
  for (const entry of history) {
    if (entry && entry.type === 'lesson' && entry.at >= startOfDay) {
      count += Array.isArray(entry.itemIds) ? entry.itemIds.length : (entry.itemId ? 1 : 0);
    }
  }
  return count;
}

export function dueReviews(items, profile, now = Date.now()) {
  return items
    .filter((item) => statusFor(item, profile, now).state === 'review')
    .sort((a, b) => progressOf(profile)[a.id].availableAt - progressOf(profile)[b.id].availableAt);
}

/**
 * Start only quiz-completed lessons. The caller supplies available subject IDs.
 * levelOf (optional): id → subject level (function or map) to choose the SRS timing.
 */
export function startLearning(profile, itemIds, now = Date.now(), levelOf) {
  const freshIds = [...new Set(itemIds)].filter((id) => !progressOf(profile)[id]?.stage);
  if (!freshIds.length) return profile;
  const progress = { ...progressOf(profile) };
  for (const id of freshIds) {
    progress[id] = {
      stage: 1,
      availableAt: now + intervalFor(1, levelFrom(levelOf, id)),
      startedAt: now,
      lastReviewedAt: null,
      correctReviews: 0,
      incorrectReviews: 0,
      passedAt: null,
    };
  }
  const prof = recordStudyDay(profile, now);
  return {
    ...prof,
    progress,
    history: appendHistory(prof, { type: 'lesson', at: now, itemIds: freshIds }),
  };
}

/**
 * A perfect review advances one stage. Otherwise lose ceil(mistakes / 2)
 * stages while Apprentice, twice that many from Guru onward, with a floor of 1.
 * Calling this again before the next due time is an intentional no-op.
 */
export function completeReview(profile, id, { mistakes = 0, level } = {}, now = Date.now()) {
  const previous = progressOf(profile)[id];
  if (!previous || previous.stage < 1 || previous.stage >= 9 || previous.availableAt > now) return profile;
  if (!Number.isInteger(mistakes) || mistakes < 0) throw new RangeError('mistakes must be a non-negative integer');
  const correct = mistakes === 0;
  const penalty = Math.ceil(mistakes / 2) * (previous.stage >= 5 ? 2 : 1);
  const stage = correct ? Math.min(9, previous.stage + 1) : Math.max(1, previous.stage - penalty);
  const next = {
    ...previous,
    stage,
    availableAt: stage === 9 ? null : now + intervalFor(stage, Number.isInteger(level) ? level : undefined),
    lastReviewedAt: now,
    correctReviews: (previous.correctReviews || 0) + Number(correct),
    incorrectReviews: (previous.incorrectReviews || 0) + Number(!correct),
    passedAt: previous.passedAt ?? (previous.stage >= 5 || stage >= 5 ? now : null),
  };
  const prof = recordStudyDay(profile, now);
  return {
    ...prof,
    progress: { ...progressOf(prof), [id]: next },
    history: appendHistory(prof, {
      type: 'review', at: now, itemId: id,
      fromStage: previous.stage, toStage: stage, mistakes, correct,
    }),
  };
}


/** Guru I stage index. Reaching this (or setting passedAt) permanently unlocks dependents. */
export const GURU_STAGE = 5;

/**
 * Mark one subject as already known: Guru I (stage 5), with the Guru review interval.
 * Never demotes a higher stage or Burned. Sets passedAt so dependents unlock permanently
 * (same as reaching Guru via reviews). Idempotent when already Guru+.
 * levelOf via options.level chooses accelerated vs standard Guru wait.
 */
export function markAsGuru(profile, id, { level } = {}, now = Date.now()) {
  if (!id) return profile;
  const previous = progressOf(profile)[id];
  const fromStage = previous?.stage || 0;
  if (fromStage >= GURU_STAGE) {
    // Already Guru or higher — keep stage/schedule; only fill missing passedAt.
    if (previous.passedAt != null) return profile;
    return {
      ...profile,
      progress: {
        ...progressOf(profile),
        [id]: { ...previous, passedAt: now },
      },
      history: appendHistory(profile, {
        type: 'mark-known', at: now, itemId: id, fromStage, toStage: fromStage, alreadyPassed: true,
      }),
    };
  }
  // Keep every existing field (extensions included), like completeReview does, then apply Guru.
  const next = {
    ...(previous || {}),
    stage: GURU_STAGE,
    availableAt: now + intervalFor(GURU_STAGE, Number.isInteger(level) ? level : undefined),
    startedAt: previous?.startedAt ?? now,
    lastReviewedAt: previous?.lastReviewedAt ?? null,
    correctReviews: previous?.correctReviews || 0,
    incorrectReviews: previous?.incorrectReviews || 0,
    passedAt: previous?.passedAt ?? now,
  };
  return {
    ...profile,
    progress: { ...progressOf(profile), [id]: next },
    history: appendHistory(profile, {
      type: 'mark-known', at: now, itemId: id, fromStage, toStage: GURU_STAGE,
    }),
  };
}

/** Bulk mark-known. levelOf: id → level (function or map). Skips empty ids. Does not demote. */
export function markAsGuruMany(profile, ids, levelOf, now = Date.now()) {
  let next = profile;
  for (const id of [...new Set(ids || [])]) {
    if (!id) continue;
    next = markAsGuru(next, id, { level: levelFrom(levelOf, id) }, now);
  }
  return next;
}

/** Default placement quiz size (subjects). Keeps the session short on mobile. */
export const PLACEMENT_SAMPLE_SIZE = 10;
/** Pass when at least this fraction of questions in the batch are correct. */
export const PLACEMENT_PASS_RATIO = 0.9;
/** Alternate pass: this many consecutive correct answers (early strong streak). */
export const PLACEMENT_STREAK_PASS = 8;

/**
 * Pick subjects for a placement quiz from levels 1..maxLevel that are not yet Guru+.
 * Prefers the learner's current maxLevel, then fills from lower levels. Mixes types.
 * Includes locked subjects so a fluent learner can place without grinding unlocks first.
 * random: () => [0,1) for tests.
 */
export function selectPlacementSample(items, profile, { maxLevel = 1, size = PLACEMENT_SAMPLE_SIZE, random = Math.random } = {}) {
  const cap = Number.isInteger(maxLevel) && maxLevel >= 1 ? maxLevel : 1;
  const pool = items.filter((item) => Number.isInteger(item.level) && item.level >= 1 && item.level <= cap && !hasPassed(progressOf(profile)[item.id]));
  if (!pool.length) return [];
  const byLevel = new Map();
  for (const item of pool) {
    const list = byLevel.get(item.level) || [];
    list.push(item);
    byLevel.set(item.level, list);
  }
  const shuffle = (arr) => {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  const picked = [];
  const levels = [...byLevel.keys()].sort((a, b) => b - a); // current level first
  for (const level of levels) {
    if (picked.length >= size) break;
    for (const item of shuffle(byLevel.get(level))) {
      if (picked.length >= size) break;
      picked.push(item);
    }
  }
  return picked;
}

/**
 * Question kinds a placement subject must answer correctly before it can be granted Guru.
 * expected: the full placement queue ([{ id, kind }], from buildQuizQueue) — authoritative.
 * Without it, the subject-ID prefix decides conservatively: radicals need a meaning;
 * kanji and vocabulary need a meaning and a reading. Other IDs need the kinds actually asked.
 */
function requiredPlacementKinds(answers, expected) {
  const required = new Map();
  if (Array.isArray(expected) && expected.length) {
    for (const q of expected) {
      if (!q?.id || !q.kind) continue;
      const set = required.get(q.id) || new Set();
      set.add(q.kind);
      required.set(q.id, set);
    }
    return required;
  }
  for (const a of answers) {
    if (!a?.id) continue;
    let set = required.get(a.id);
    if (!set) {
      set = new Set(a.id.startsWith('radical:') ? ['meaning'] : /^(kanji|vocabulary):/.test(a.id) ? ['meaning', 'reading'] : []);
      required.set(a.id, set);
    }
    if (!/^(radical|kanji|vocabulary):/.test(a.id) && a.kind) set.add(a.kind);
  }
  return required;
}

/**
 * Score a placement attempt.
 * answers: [{ id, kind, correct: boolean }, ...] in the order asked (one answer per question).
 * options.expected: the full placement queue, so a subject whose reading was never asked
 * (for example after an early streak finish) cannot be granted.
 * Pass policy (unchanged): correct/total >= PLACEMENT_PASS_RATIO, or a consecutive correct
 * streak of PLACEMENT_STREAK_PASS. grantIds: subjects with every expected part answered
 * correctly and no wrong answer. incompleteIds: answered subjects still missing a part.
 */
export function scorePlacement(answers = [], { expected } = {}) {
  const list = Array.isArray(answers) ? answers.filter(Boolean) : [];
  const total = list.length;
  const correctCount = list.filter((a) => a.correct).length;
  let streak = 0;
  let bestStreak = 0;
  for (const a of list) {
    if (a.correct) { streak += 1; bestStreak = Math.max(bestStreak, streak); }
    else streak = 0;
  }
  const ratio = total ? correctCount / total : 0;
  const passed = total > 0 && (ratio >= PLACEMENT_PASS_RATIO || bestStreak >= PLACEMENT_STREAK_PASS);
  const required = requiredPlacementKinds(list, expected);
  const byId = new Map();
  for (const a of list) {
    if (!a.id) continue;
    const entry = byId.get(a.id) || { id: a.id, correctKinds: new Set(), wrong: false };
    if (a.correct) entry.correctKinds.add(a.kind);
    else entry.wrong = true;
    byId.set(a.id, entry);
  }
  const grantIds = [];
  const incompleteIds = [];
  for (const entry of byId.values()) {
    const kinds = [...(required.get(entry.id) || [])];
    const complete = kinds.length > 0 && kinds.every((kind) => entry.correctKinds.has(kind));
    if (!entry.wrong && complete) grantIds.push(entry.id);
    else if (!entry.wrong) incompleteIds.push(entry.id);
  }
  return {
    total,
    correct: correctCount,
    ratio,
    bestStreak,
    passed,
    grantIds,
    incompleteIds,
  };
}

/**
 * Whether a placement quiz should end now. remaining: questions still queued.
 * It ends when nothing is left, or early after a PLACEMENT_STREAK_PASS streak — but never in
 * the middle of a subject: if an answered subject still has a queued part (a kanji/vocabulary
 * reading after its meaning), that part is asked first.
 */
export function placementShouldFinish(answers = [], remaining = []) {
  const queue = Array.isArray(remaining) ? remaining : [];
  if (!queue.length) return true;
  const scored = scorePlacement(answers);
  if (!(scored.passed && scored.bestStreak >= PLACEMENT_STREAK_PASS)) return false;
  const answered = new Set((Array.isArray(answers) ? answers : []).map((a) => a?.id).filter(Boolean));
  return !queue.some((q) => answered.has(q?.id));
}

/**
 * Subjects on `level` that are currently lesson-ready (deps met, not level-locked) and not yet Guru.
 * Used when offering to graduate the rest of a cleared level after a strong placement.
 */
export function graduateLevelCandidates(items, profile, level, ctx = {}) {
  if (!Number.isInteger(level)) return [];
  const maxLevel = Number.isInteger(ctx?.maxLevel) ? ctx.maxLevel : level;
  return items.filter((item) => {
    if (item.level !== level) return false;
    if (hasPassed(progressOf(profile)[item.id])) return false;
    const st = statusFor(item, profile, Date.now(), { maxLevel });
    return st.state === 'lesson' || st.state === 'review' || st.state === 'learning';
  });
}

export function stats(items, profile, now = Date.now(), ctx = {}) {
  const result = {
    total: items.length, lessons: 0, reviews: 0, locked: 0, learned: 0,
    burned: 0, stages: Array(10).fill(0), nextReviewAt: null,
    byType: {}, correctReviews: 0, incorrectReviews: 0, accuracy: null,
  };
  for (const item of items) {
    const status = statusFor(item, profile, now, ctx);
    const group = result.byType[item.type] ||= { total: 0, learned: 0, passed: 0, burned: 0 };
    group.total += 1;
    result.stages[status.stage] += 1;
    if (status.state === 'lesson') result.lessons += 1;
    if (status.state === 'review') result.reviews += 1;
    if (status.state === 'locked') result.locked += 1;
    if (status.stage > 0) { result.learned += 1; group.learned += 1; }
    if (status.state === 'burned') { result.burned += 1; group.burned += 1; }
    const record = progressOf(profile)[item.id];
    if (hasPassed(record)) group.passed += 1;
    result.correctReviews += record?.correctReviews || 0;
    result.incorrectReviews += record?.incorrectReviews || 0;
    if (status.availableAt != null && (result.nextReviewAt == null || status.availableAt < result.nextReviewAt)) {
      result.nextReviewAt = status.availableAt;
    }
  }
  const reviews = result.correctReviews + result.incorrectReviews;
  if (reviews) result.accuracy = Math.round(100 * result.correctReviews / reviews);
  return result;
}

const BURNED_STAGE = 9;
const POST_1000_MILESTONE_STEP = 50;

const FORECAST_SPANS = Object.freeze([
  { label: 'Now', minHours: -Infinity, maxHours: 0 },
  { label: 'In 4 hours', minHours: 0, maxHours: 4 },
  { label: 'In 8 hours', minHours: 4, maxHours: 8 },
  { label: 'Later today', minHours: 8, maxHours: 24 },
]);

/**
 * 24-hour Review forecast buckets and active Subject count for bar scaling.
 */
export function reviewForecast(profile, now = Date.now()) {
  const activeRecords = Object.values(progressOf(profile)).filter(
    (record) => record && Number.isFinite(record.stage) && record.stage > 0 && record.stage < BURNED_STAGE
  );
  const buckets = FORECAST_SPANS.map((span) => ({ label: span.label, count: 0 }));
  for (const record of activeRecords) {
    if (!Number.isFinite(record.availableAt)) continue;
    const hours = (record.availableAt - now) / HOUR;
    const idx = FORECAST_SPANS.findIndex((span) => hours > span.minHours && hours <= span.maxHours);
    if (idx !== -1) buckets[idx].count += 1;
  }
  return { active: activeRecords.length, buckets };
}

const STUDY_MILESTONES = Object.freeze([10, 20, 30, 40, 50, 75, 100, 150, 200, 250, 300, 365, 500, 1000]);

/**
 * Study-habit milestone metrics across fixed milestones and 50-day intervals above 1000.
 */
export function studyHabitMilestones(profile, now = Date.now()) {
  const count = daysStudiedOf(profile, now);
  const studiedToday = hasStudiedToday(profile, now);
  const aboveMax = count >= STUDY_MILESTONES[STUDY_MILESTONES.length - 1];
  const nextMilestone = aboveMax
    ? (Math.floor(count / POST_1000_MILESTONE_STEP) + 1) * POST_1000_MILESTONE_STEP
    : STUDY_MILESTONES.find((m) => m > count);
  const prevMilestone = aboveMax
    ? Math.floor(count / POST_1000_MILESTONE_STEP) * POST_1000_MILESTONE_STEP
    : ([...STUDY_MILESTONES].reverse().find((m) => m <= count) || 0);
  const milestoneRange = Math.max(1, nextMilestone - prevMilestone);
  const progressInMilestone = Math.max(0, count - prevMilestone);
  const milestonePct = Math.min(100, Math.round((progressInMilestone / milestoneRange) * 100));
  const daysLeft = nextMilestone - count;
  return { count, studiedToday, prevMilestone, nextMilestone, milestonePct, daysLeft };
}

/**
 * Daily Lesson pacing metrics from Learner Profile preferences and available lesson count.
 */
export function dailyLessonPacing(profile, availableLessonsOrStats = 0, now = Date.now()) {
  const rawLessons = typeof availableLessonsOrStats === 'object' && availableLessonsOrStats !== null
    ? availableLessonsOrStats.lessons
    : availableLessonsOrStats;
  const available = Number.isFinite(rawLessons) ? Math.max(0, rawLessons) : 0;
  const dailyTarget = dailyLessonTargetOf(profile);
  const doneToday = lessonsStartedToday(profile, now);
  const targetMet = dailyTarget > 0 && doneToday >= dailyTarget;
  const remainingToday = dailyTarget > 0 ? Math.max(0, dailyTarget - doneToday) : available;
  const displayLessons = dailyTarget > 0 ? Math.min(remainingToday, available) : available;
  const batchSize = batchSizeOf(profile);
  return { dailyTarget, doneToday, targetMet, remainingToday, displayLessons, batchSize, reserveCount: available };
}

const SRS_TIER_RANGES = Object.freeze([
  { name: 'Apprentice', start: 1, end: 4 },
  { name: 'Guru', start: 5, end: 6 },
  { name: 'Master', start: 7, end: 7 },
  { name: 'Enlightened', start: 8, end: 8 },
  { name: 'Burned', start: 9, end: 9 },
]);

/**
 * SRS tier totals derived from stats().stages (or a stage distribution array).
 */
export function srsTiers(stagesOrStats) {
  const stages = Array.isArray(stagesOrStats)
    ? stagesOrStats
    : Array.isArray(stagesOrStats?.stages)
      ? stagesOrStats.stages
      : [];
  return SRS_TIER_RANGES.map(({ name, start, end }) => {
    let count = 0;
    for (let stage = start; stage <= end; stage += 1) {
      const value = stages[stage];
      if (Number.isFinite(value)) count += value;
    }
    return { name, count };
  });
}

/** Exact normalized matches only: no edit-distance guesses or semantic fuzzing. */
export function normalizeMeaning(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const ROMAJI = Object.freeze({
  a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お',
  ka: 'か', ki: 'き', ku: 'く', ke: 'け', ko: 'こ',
  ga: 'が', gi: 'ぎ', gu: 'ぐ', ge: 'げ', go: 'ご',
  sa: 'さ', si: 'し', shi: 'し', su: 'す', se: 'せ', so: 'そ',
  za: 'ざ', zi: 'じ', ji: 'じ', zu: 'ず', ze: 'ぜ', zo: 'ぞ',
  ta: 'た', ti: 'ち', chi: 'ち', tu: 'つ', tsu: 'つ', te: 'て', to: 'と',
  da: 'だ', di: 'ぢ', du: 'づ', de: 'で', do: 'ど',
  na: 'な', ni: 'に', nu: 'ぬ', ne: 'ね', no: 'の',
  ha: 'は', hi: 'ひ', hu: 'ふ', fu: 'ふ', he: 'へ', ho: 'ほ',
  ba: 'ば', bi: 'び', bu: 'ぶ', be: 'べ', bo: 'ぼ',
  pa: 'ぱ', pi: 'ぴ', pu: 'ぷ', pe: 'ぺ', po: 'ぽ',
  ma: 'ま', mi: 'み', mu: 'む', me: 'め', mo: 'も',
  ya: 'や', yu: 'ゆ', yo: 'よ',
  ra: 'ら', ri: 'り', ru: 'る', re: 'れ', ro: 'ろ',
  wa: 'わ', wo: 'を', wi: 'うぃ', we: 'うぇ',
  kya: 'きゃ', kyu: 'きゅ', kyo: 'きょ',
  gya: 'ぎゃ', gyu: 'ぎゅ', gyo: 'ぎょ',
  sha: 'しゃ', shu: 'しゅ', sho: 'しょ', she: 'しぇ',
  sya: 'しゃ', syu: 'しゅ', syo: 'しょ', sye: 'しぇ',
  ja: 'じゃ', ju: 'じゅ', jo: 'じょ', je: 'じぇ',
  jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ', jye: 'じぇ',
  zya: 'じゃ', zyu: 'じゅ', zyo: 'じょ', zye: 'じぇ',
  cha: 'ちゃ', chu: 'ちゅ', cho: 'ちょ', che: 'ちぇ',
  cya: 'ちゃ', cyu: 'ちゅ', cyo: 'ちょ', cye: 'ちぇ',
  tya: 'ちゃ', tyu: 'ちゅ', tyo: 'ちょ', tye: 'ちぇ',
  dya: 'ぢゃ', dyu: 'ぢゅ', dyo: 'ぢょ', dye: 'ぢぇ',
  nya: 'にゃ', nyu: 'にゅ', nyo: 'にょ', nye: 'にぇ',
  hya: 'ひゃ', hyu: 'ひゅ', hyo: 'ひょ', hye: 'ひぇ',
  bya: 'びゃ', byu: 'びゅ', byo: 'びょ', bye: 'びぇ',
  pya: 'ぴゃ', pyu: 'ぴゅ', pyo: 'ぴょ', pye: 'ぴぇ',
  mya: 'みゃ', myu: 'みゅ', myo: 'みょ', mye: 'みぇ',
  rya: 'りゃ', ryu: 'りゅ', ryo: 'りょ', rye: 'りぇ',
  fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ', fya: 'ふゃ', fyu: 'ふゅ', fyo: 'ふょ',
  va: 'ゔぁ', vi: 'ゔぃ', vu: 'ゔ', ve: 'ゔぇ', vo: 'ゔぉ', vya: 'ゔゃ', vyu: 'ゔゅ', vyo: 'ゔょ',
  tsa: 'つぁ', tsi: 'つぃ', tse: 'つぇ', tso: 'つぉ',
  tha: 'てゃ', thi: 'てぃ', thu: 'てゅ', the: 'てぇ', tho: 'てょ',
  dha: 'でゃ', dhi: 'でぃ', dhu: 'でゅ', dhe: 'でぇ', dho: 'でょ',
  twa: 'とぁ', twi: 'とぃ', twu: 'とぅ', twe: 'とぇ', two: 'とぉ',
  dwa: 'どぁ', dwi: 'どぃ', dwu: 'どぅ', dwe: 'どぇ', dwo: 'どぉ',
  kwa: 'くぁ', kwi: 'くぃ', kwu: 'くぅ', kwe: 'くぇ', kwo: 'くぉ',
  gwa: 'ぐぁ', gwi: 'ぐぃ', gwu: 'ぐぅ', gwe: 'ぐぇ', gwo: 'ぐぉ',
  qa: 'くぁ', qi: 'くぃ', qu: 'く', qe: 'くぇ', qo: 'くぉ',
  ye: 'いぇ', wyi: 'ゐ', wye: 'ゑ',
  xa: 'ぁ', xi: 'ぃ', xu: 'ぅ', xe: 'ぇ', xo: 'ぉ',
  la: 'ぁ', li: 'ぃ', lu: 'ぅ', le: 'ぇ', lo: 'ぉ',
  xya: 'ゃ', xyu: 'ゅ', xyo: 'ょ', lya: 'ゃ', lyu: 'ゅ', lyo: 'ょ',
  xtsu: 'っ', xtu: 'っ', ltsu: 'っ', ltu: 'っ',
  xwa: 'ゎ', lwa: 'ゎ', xka: 'ゕ', xke: 'ゖ',
});

/**
 * Convert a complete or incremental romaji, hiragana, or katakana answer into hiragana.
 * In incremental mode (during live typing), a terminal "n" without next character remains "n"
 * so syllables like "na" or "nya" can be typed without becoming "んあ" or "んや".
 */
export function toHiragana(value, { incremental = false } = {}) {
  const input = String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60))
    .replace(/[’]/g, "'")
    .replace(/-/g, 'ー');
  let result = '';
  for (let i = 0; i < input.length;) {
    const char = input[i];
    const next = input[i + 1];
    if (char === 'n') {
      if (next === "'") { result += 'ん'; i += 2; continue; }
      if (next === 'n') {
        result += 'ん';
        // "nna" -> んな; standalone "nn" and "nnk" consume both n's.
        i += /[aiueoy]/.test(input[i + 2] || '') ? 1 : 2;
        continue;
      }
      if (!next) {
        if (incremental) { result += 'n'; i += 1; continue; }
        result += 'ん'; i += 1; continue;
      }
      if (!/[aiueoy]/.test(next)) { result += 'ん'; i += 1; continue; }
    }
    if (/[bcdfghjkmprstvwz]/.test(char) && char === next) {
      result += 'っ'; i += 1; continue;
    }
    // Hepburn spells まっちゃ as matcha instead of maccha.
    if (char === 't' && input.slice(i + 1, i + 3) === 'ch') {
      result += 'っ'; i += 1; continue;
    }
    let matched = false;
    for (const length of [4, 3, 2, 1]) {
      const kana = ROMAJI[input.slice(i, i + length)];
      if (kana) { result += kana; i += length; matched = true; break; }
    }
    if (!matched) { result += char; i += 1; }
  }
  return result.normalize('NFC');
}

const normalizeReading = (value) => toHiragana(value).replace(/\s+/g, '').trim();
const readingText = (value) => typeof value === 'string' ? value : value?.reading || value?.text || '';
const meaningText = (value) => typeof value === 'string' ? value : value?.meaning || value?.text || '';

/** Extract non-empty reading strings from a Subject (supports plain strings and { reading, text } objects). */
export function readingsOf(subject) {
  return (subject?.readings || []).map(readingText).filter(Boolean);
}

/** Standard Damerau-Levenshtein edit distance (supports transpositions) */
export function damerauLevenshtein(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  const d = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = 0; i <= m; i++) d[i][0] = i;
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[m][n];
}

function maxAllowedDistance(targetLength) {
  if (targetLength <= 3) return 0;
  if (targetLength <= 7) return 1;
  return 2;
}

function findClosestMeaning(normalizedInput, rawAccepted, maxDistanceForTarget) {
  let closest = null;
  let minDistance = Infinity;
  for (const raw of rawAccepted) {
    const target = normalizeMeaning(meaningText(raw));
    if (!target) continue;
    const maxDist = maxDistanceForTarget(target.length);
    if (maxDist <= 0) continue;
    const dist = damerauLevenshtein(normalizedInput, target);
    if (dist > 0 && dist <= maxDist && dist < minDistance) {
      minDistance = dist;
      closest = meaningText(raw);
    }
  }
  return closest ? { matchedMeaning: closest, distance: minDistance } : null;
}

const READING_LABELS = { onyomi: 'on’yomi', kunyomi: 'kun’yomi', nanori: 'nanori (name reading)' };
const READING_CATEGORIES = Object.keys(READING_LABELS);
const PRIMARY_FALLBACK_ORDER = ['kunyomi', 'nanori', 'onyomi'];

/** Classify a kanji Subject's readings against the Kanji Readings dataset (returns null for non-kanji). */
export function classifyKanjiReadings(subject) {
  if (!subject || subject.type !== 'kanji') return null;
  const data = KANJI_READINGS[subject.character] || null;
  const categories = {
    onyomi: [...(data?.onyomi || [])],
    kunyomi: [...(data?.kunyomi || [])],
    nanori: [...(data?.nanori || [])],
  };
  const normalizedByCategory = Object.fromEntries(
    READING_CATEGORIES.map((category) => [category, categories[category].map(normalizeReading)])
  );
  const accepted = readingsOf(subject).map(normalizeReading);
  const primaryType = data?.primaryType
    || (accepted.length
      ? PRIMARY_FALLBACK_ORDER.find((category) => accepted.some((r) => normalizedByCategory[category].includes(r))) || null
      : null);
  const matchingCategories = data && accepted.length
    ? READING_CATEGORIES.filter((category) => accepted.every((r) => normalizedByCategory[category].includes(r)))
    : [];
  const taughtCategory = matchingCategories.includes(primaryType)
    ? primaryType
    : matchingCategories.length === 1
      ? matchingCategories[0]
      : null;
  const hasOtherInTaughtCategory = Boolean(
    taughtCategory && (categories[taughtCategory].length > 1 || accepted.length > 1)
  );
  return {
    ...categories,
    hasDataset: Boolean(data),
    primaryType,
    taughtCategory,
    hasOtherInTaughtCategory,
  };
}

const DEFAULT_MEANING_MNEMONIC = 'Look closely at the character and connect its shape with its meaning.';

const CONTEXT_PARTICLES = [
  'から', 'まで', 'より', 'ので', 'のに', 'って',
  'には', 'では', 'とは', 'への', 'との', 'での',
  'の', 'を', 'に', 'が', 'は', 'で', 'と', 'へ', 'も', 'や', 'な',
];

function isFullContextSentence(entry) {
  const jp = (entry?.japanese || '').trim();
  const en = (entry?.english || '').trim();
  if (/[。！？?!」』）)]$/.test(jp)) return true;
  if (en.length > 25 && /^[A-Z"“]/.test(en) && /[.!?"]$/.test(en)) return true;
  return false;
}

function inferPatternLabel(word, japanese) {
  const jp = (japanese || '').trim();
  if (!word || !jp) return 'Other';
  const idx = jp.indexOf(word);
  if (idx === -1) return 'Other';
  const before = jp.slice(0, idx);
  const after = jp.slice(idx + word.length);
  if (before && !after) {
    const bp = CONTEXT_PARTICLES.find((p) => before.endsWith(p) && before.length > p.length) || '';
    return `〜${bp}${word}`;
  }
  if (!before && after) {
    const ap = CONTEXT_PARTICLES.find((p) => after.startsWith(p) && after.length > p.length) || '';
    return `${word}${ap}〜`;
  }
  if (before && after) {
    const bp = CONTEXT_PARTICLES.find((p) => before.endsWith(p) && before.length > p.length) || '';
    const ap = CONTEXT_PARTICLES.find((p) => after.startsWith(p) && after.length > p.length) || '';
    return `〜${bp}${word}${ap}〜`;
  }
  return word;
}

/**
 * Partition a vocabulary subject's sentences into WaniKani-style Patterns of Use
 * (grouped collocations) and full Context Sentences.
 */
export function splitVocabularyContext(subject) {
  const raw = subject?.sentences;
  if (!raw?.length) return { patterns: [], sentences: [] };
  const list = raw.map((s) => ({
    japanese: s?.japanese || '',
    english: s?.english || '',
  }));
  if (subject.type !== 'vocabulary') {
    return { patterns: [], sentences: list };
  }

  const collocations = [];
  const sentences = [];
  let seenSentence = false;
  for (const entry of list) {
    if (seenSentence || isFullContextSentence(entry)) {
      seenSentence = true;
      sentences.push(entry);
    } else {
      collocations.push(entry);
    }
  }

  if (!collocations.length) {
    return { patterns: [], sentences };
  }

  const word = (subject.character || '').trim();
  const groups = new Map();
  for (const item of collocations) {
    const label = inferPatternLabel(word, item.japanese);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(item);
  }

  return {
    patterns: Array.from(groups, ([pattern, items]) => ({ pattern, items })),
    sentences,
  };
}

/** Project a pure, HTML-free Subject info view model gated by reveal flags. */
export function subjectInfo(subject, { revealMeaning = true, revealReading = true } = {}) {
  if (!subject) return null;
  const readings = readingsOf(subject);
  const isKanji = subject.type === 'kanji';
  const classified = isKanji ? classifyKanjiReadings(subject) : null;
  const sentences = revealMeaning && subject.sentences?.length
    ? subject.sentences.map((s) => ({
        japanese: s?.japanese || '',
        english: s?.english || '',
      }))
    : [];
  const context = revealMeaning && subject.sentences?.length
    ? splitVocabularyContext(subject)
    : null;

  return {
    id: subject.id,
    type: subject.type,
    level: subject.level,
    meaning: subject.meaning,
    readings,
    meaningSection: revealMeaning
      ? {
          meanings: subject.meanings?.length ? [...subject.meanings] : (subject.meaning ? [subject.meaning] : []),
          mnemonic: subject.meaningMnemonic || DEFAULT_MEANING_MNEMONIC,
        }
      : null,
    readingSection: !revealReading || subject.type === 'radical' || !readings.length
      ? null
      : {
          isKanji,
          kanjiReadings: classified?.hasDataset ? classified : null,
          readings,
          mnemonic: subject.readingMnemonic || '',
          otherReadings: !isKanji && subject.otherReadings?.length ? [...subject.otherReadings] : [],
        },
    components: (subject.components || []).map((c) => ({
      id: c?.id || '',
      name: c?.name || '',
      character: c?.character || '',
      fallbackType: c?.id?.startsWith('radical:') ? 'radical' : 'kanji',
    })),
    sentences,
    context,
    sourceUrl: subject.sourceUrl || null,
  };
}
const SUBJECT_LABELS = { radical: 'Radical', kanji: 'Kanji', vocabulary: 'Vocabulary' };
export function subjectKindLabel(item, kind) {
  const type = SUBJECT_LABELS[item?.type] || 'Subject';
  const part = kind === 'reading' ? 'Reading' : 'Meaning';
  return `${type} · ${part}`;
}
export function meaningPrompt(item) {
  if (item?.type === 'radical') return 'What is this radical’s name?';
  if (item?.type === 'kanji') return 'What does this kanji mean?';
  if (item?.type === 'vocabulary') return 'What does this word mean?';
  return 'What does this mean?';
}
export function meaningSubtext(item) {
  if (item?.type === 'radical') return 'Enter this radical’s name in English.';
  if (item?.type === 'kanji') return 'Enter this kanji’s meaning in English.';
  if (item?.type === 'vocabulary') return 'Enter this word’s meaning in English.';
  return 'Enter an English meaning.';
}
export function readingTypeLabel(item) {
  return READING_LABELS[classifyKanjiReadings(item)?.taughtCategory] || '';
}
export function readingPrompt(item) {
  if (item.type !== 'kanji') return 'How do you read this word?';
  const label = readingTypeLabel(item);
  if (label === READING_LABELS.nanori) return 'What is the nanori (name reading)?';
  return label ? `What is the ${label} reading?` : 'What is the taught kanji reading?';
}
export function readingSubtext(item) {
  if (item?.type !== 'kanji') return 'Enter this word’s reading in kana or romaji.';
  const label = readingTypeLabel(item);
  if (label === READING_LABELS.nanori) return 'Enter the nanori (name reading) taught in this lesson, in kana or romaji.';
  return `Enter the ${label || 'kanji'} reading taught in this lesson, in kana or romaji.`;
}
export function answerInputLabel(item, kind) {
  if (kind === 'meaning') {
    if (item?.type === 'radical') return `${subjectKindLabel(item, 'meaning')} — What is this radical’s name? Enter the English name.`;
    if (item?.type === 'kanji') return `${subjectKindLabel(item, 'meaning')} — What does this kanji mean? Enter an English meaning.`;
    if (item?.type === 'vocabulary') return `${subjectKindLabel(item, 'meaning')} — What does this word mean? Enter an English meaning.`;
    return 'Meaning in English';
  }
  return `${subjectKindLabel(item, 'reading')} — ${readingPrompt(item)} Enter kana or romaji.`;
}

export function checkAnswer(item, kind, answer) {
  if (kind === 'meaning') {
    const normalized = normalizeMeaning(answer);
    if (!normalized) return { correct: false, retry: true, message: 'Type an English meaning to continue.' };
    if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(normalized)) {
      return { correct: false, retry: true, message: 'This question asks for the English meaning.' };
    }
    const rawAccepted = [...(item.meanings || []), item.meaning].filter(Boolean);
    const accepted = rawAccepted.map(meaningText).map(normalizeMeaning);
    if (accepted.includes(normalized)) {
      return { correct: true };
    }
    const typoMatch = findClosestMeaning(normalized, rawAccepted, maxAllowedDistance);
    if (typoMatch) {
      return {
        correct: true,
        typo: true,
        matchedMeaning: typoMatch.matchedMeaning,
        distance: typoMatch.distance
      };
    }
    const nearMissMatch = normalized.length >= 3
      ? findClosestMeaning(normalized, rawAccepted, () => 2)
      : null;
    const result = { correct: false, message: `Meaning: ${item.meaning || meaningText(item.meanings?.[0])}` };
    if (nearMissMatch) result.nearMiss = nearMissMatch.matchedMeaning;
    return result;
  }
  if (kind !== 'reading') throw new TypeError(`Unknown question kind: ${kind}`);
  const normalized = normalizeReading(answer);
  if (!normalized) return { correct: false, retry: true, message: 'Type the reading in kana or romaji.' };
  if (!/^[\p{Script=Hiragana}ー]+$/u.test(normalized)) {
    return { correct: false, retry: true, message: 'Use kana or romaji for the reading.' };
  }
  const accepted = readingsOf(item).map(normalizeReading);
  if (accepted.includes(normalized)) return { correct: true };
  const classification = classifyKanjiReadings(item);
  const alternatives = [
    ...(item.otherReadings || []),
    ...(classification?.onyomi || []),
    ...(classification?.kunyomi || []),
    ...(classification?.nanori || []),
  ].map(readingText).map(normalizeReading);
  if (classification && alternatives.includes(normalized)) {
    const label = READING_LABELS[classification.taughtCategory] || '';
    const message = label === READING_LABELS.nanori
      ? 'This question asks for nanori (a name reading). No mistake counted.'
      : label
        ? `We’re looking for the ${label} reading. No mistake counted.`
        : 'That is another valid reading of this kanji. Try the kanji reading taught in this lesson. No mistake counted.';
    return { correct: false, retry: true, message };
  }
  return { correct: false, message: `Reading: ${readingsOf(item).join(' / ')}` };
}

/** Library search: matches a character, any meaning, or any reading (case-insensitive). */
export function matchesSearch(item, query = '') {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  return `${item.character || ''} ${item.meaning || ''} ${(item.meanings || []).join(' ')} ${(item.readings || []).join(' ')}`.toLowerCase().includes(q);
}

/**
 * Free-practice pool. Uses the visible library list (type filter + search) when it has
 * subjects; a leftover search that matches nothing is ignored so practice never fails
 * because of a stale query. Returns at most `limit` items.
 */
export function practicePool(items, filter = 'all', query = '', limit = 10) {
  const ofType = items.filter((i) => filter === 'all' || i.type === filter);
  const matches = ofType.filter((i) => matchesSearch(i, query));
  return (matches.length ? matches : ofType.length ? ofType : items).slice(0, limit);
}
