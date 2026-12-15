/**
 * HTML-free Study Session controller.
 * Owns session state transitions, queue/revealability rules, async-save locking,
 * stale-owner/session protection, and resumable Review storage.
 */
import {
  PLACEMENT_SAMPLE_SIZE,
  STAGE_NAMES,
  answerInputLabel,
  availableLessons,
  checkAnswer,
  classifyKanjiReadings,
  completeReview,
  dueReviews,
  graduateLevelCandidates,
  hasPassed,
  intervalFor,
  learnerLevel,
  markAsGuru,
  markAsGuruMany,
  meaningPrompt,
  meaningSubtext,
  placementShouldFinish,
  practicePool,
  readingPrompt,
  readingSubtext,
  readingsOf,
  recordLevelUnlock,
  scorePlacement,
  selectPlacementSample,
  startLearning,
  subjectInfo,
  subjectKindLabel,
  toHiragana,
} from './engine.mjs';
import { batchSizeOf, reviewBatchSizeOf } from './profile.mjs';

const ACTIVE_REVIEW_POOL_SIZE = 10;
const READING_CATEGORY_NAMES = {
  onyomi: 'on’yomi',
  kunyomi: 'kun’yomi',
  nanori: 'nanori',
};

const hasReadingQuestion = (subject) => subject.type !== 'radical' && readingsOf(subject).length > 0;

function questionsForSubject(subject) {
  return [
    { id: subject.id, kind: 'meaning' },
    ...(hasReadingQuestion(subject) ? [{ id: subject.id, kind: 'reading' }] : []),
  ];
}

/** queue[0] is the question being answered. Returns which parts may be shown now. */
function revealableParts(subject, kind, queue) {
  const waiting = (other) => queue.slice(1).some((q) => q.id === subject.id && q.kind === other);
  return {
    meaning: kind === 'meaning' || !waiting('meaning'),
    reading: hasReadingQuestion(subject) && (kind === 'reading' || !waiting('reading')),
  };
}

/** Text for the feedback line. feedback: { correct, retry, message }. */
function feedbackSummary(subject, kind, feedback, queue) {
  if (feedback.retry) return feedback.message || 'Use the reading taught in the lesson.';
  if (!feedback.correct) {
    return `Answer: ${kind === 'meaning' ? (subject.meanings || [subject.meaning]).join(' / ') : readingsOf(subject).join(' / ')}`;
  }
  const show = revealableParts(subject, kind, queue);
  const parts = [show.meaning ? subject.meaning : '', show.reading ? readingsOf(subject).join(' / ') : '']
    .filter(Boolean)
    .join(' · ');
  if (feedback.typo && feedback.matchedMeaning) {
    return `Accepted as “${feedback.matchedMeaning}” · ${parts}`;
  }
  return parts;
}

/** Generate smart hint banners for post-answer feedback. */
function hintBanners(subject, kind, feedback) {
  if (!feedback || feedback.retry) return [];
  const banners = [];
  const meaningsCount = [...new Set([...(subject.meanings || []), subject.meaning].filter(Boolean))].length;

  if (feedback.correct) {
    if (feedback.typo && feedback.matchedMeaning) {
      banners.push(`Check your spelling: Correct spelling is “${feedback.matchedMeaning}”.`);
    } else if (kind === 'meaning' && meaningsCount > 1) {
      banners.push('Did you know this item has multiple possible meanings?');
    }
    if (kind === 'reading') {
      if (subject.type === 'kanji') {
        const classification = classifyKanjiReadings(subject);
        const categoryName = READING_CATEGORY_NAMES[classification?.taughtCategory];
        if (classification?.hasOtherInTaughtCategory && categoryName) {
          banners.push(`This kanji has other ${categoryName} readings you may encounter.`);
        }
      } else if (subject.type === 'vocabulary' && readingsOf(subject).length > 1) {
        banners.push('This vocabulary has other readings you may encounter.');
      }
    }
  } else {
    if (kind === 'meaning' && feedback.nearMiss) {
      banners.push(`Almost! Did you mean “${feedback.nearMiss}”?`);
    }
    banners.push(kind === 'meaning' ? 'Need help? View the correct meaning and mnemonic.' : 'Need help? View the correct reading and mnemonic.');
  }

  return banners;
}

const REVIEW_SESSION_KEY = (profileId) => `komorebi.review-session.${profileId}`;
const BLOCKED_SAVE_NOTICE = 'Resolve the cloud connection before making more changes.';

function normalizeSaveResult(result, failNotice) {
  if (result === true) {
    return { ok: true, blocked: false, notice: null };
  }
  if (result === 'blocked') {
    return { ok: false, blocked: true, notice: BLOCKED_SAVE_NOTICE };
  }
  if (result && typeof result === 'object') {
    const ok = Boolean(result.ok);
    const blocked = !ok && Boolean(result.blocked);
    const rawNotice = typeof result.notice === 'string' && result.notice.trim()
      ? result.notice
      : null;
    return {
      ok,
      blocked,
      notice: rawNotice || (ok ? null : (blocked ? BLOCKED_SAVE_NOTICE : failNotice)),
    };
  }
  return { ok: false, blocked: false, notice: failNotice };
}

const defaultReviewStore = () => {
  try {
    if (typeof globalThis.localStorage !== 'undefined') return globalThis.localStorage;
  } catch {}
  return {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  };
};

const MILESTONE_STAGES = new Set([5, 7, 8, 9]);

function detectMilestone(subject, stageBefore, stageAfter) {
  if (stageAfter > stageBefore && MILESTONE_STAGES.has(stageAfter)) {
    return {
      item: subject,
      stageBefore,
      stageAfter,
      direction: 'up',
      stageName: STAGE_NAMES[stageAfter] || 'Guru',
      stageBeforeName: STAGE_NAMES[stageBefore] || 'Apprentice',
    };
  }
  if (stageAfter < stageBefore && MILESTONE_STAGES.has(stageBefore)) {
    return {
      item: subject,
      stageBefore,
      stageAfter,
      direction: 'down',
      stageName: STAGE_NAMES[stageAfter] || 'Apprentice',
      stageBeforeName: STAGE_NAMES[stageBefore] || 'Guru',
    };
  }
  return null;
}

function shuffleWithRandom(arr, randomFn) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(randomFn() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Create a Study Session controller behind an HTML-free seam.
 * @param {object} adapters
 */
export function createStudySession(adapters = {}) {
  const getItems = adapters.getItems || (() => []);
  const getItem = adapters.getItem || ((id) => getItems().find((item) => item.id === id));
  const getProfile = adapters.getProfile || (() => null);
  const saveProfile = adapters.saveProfile || (async () => true);
  const getLevelOptions = adapters.getLevelOptions || (() => ({ levels: [], loadedLevels: [] }));
  const reviewStore = adapters.reviewStore || defaultReviewStore();
  const onChange = typeof adapters.onChange === 'function' ? adapters.onChange : null;
  const now = adapters.now || (() => Date.now());
  const random = adapters.random || (() => Math.random());

  let session = null;
  let busy = false;
  let epoch = 0;
  let sessionToken = 0;
  let activeSaveToken = 0;

  function evictReviewStore(profileId) {
    if (!profileId) return;
    try {
      reviewStore.removeItem(REVIEW_SESSION_KEY(profileId));
    } catch {}
  }

  function readValidReviewRecord() {
    const profileId = getProfile()?.id;
    if (!profileId) return null;
    const key = REVIEW_SESSION_KEY(profileId);
    let raw;
    try {
      raw = reviewStore.getItem(key);
    } catch {
      return null;
    }
    if (raw === null || raw === undefined) return null;
    if (typeof raw !== 'string' || !raw) {
      evictReviewStore(profileId);
      return null;
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      evictReviewStore(profileId);
      return null;
    }
    if (
      !data ||
      typeof data !== 'object' ||
      data.profileId !== profileId ||
      !Array.isArray(data.queue) ||
      !data.queue.length
    ) {
      evictReviewStore(profileId);
      return null;
    }
    const resolveSubjects = (ids) => (Array.isArray(ids) ? ids : []).map((id) => getItem(id)).filter(Boolean);
    const selected = resolveSubjects(data.selectedIds);
    const unstarted = resolveSubjects(data.unstartedIds);
    const pausedReviewItems = resolveSubjects(data.pausedIds);
    const queue = data.queue.filter((q) => q && getItem(q.id));
    if (!selected.length || !queue.length) {
      evictReviewStore(profileId);
      return null;
    }
    return { profileId, data, selected, unstarted, pausedReviewItems, queue };
  }

  function readResumableReviewSummary() {
    const record = readValidReviewRecord();
    if (!record) return null;
    const remainingCount = record.unstarted.length + new Set(record.queue.map((q) => q.id)).size;
    return {
      remainingCount,
      startedAt: record.data.startedAt || null,
      wrappingUp: Boolean(record.data.wrappingUp),
    };
  }

  function writeReviewCheckpoint() {
    if (!session || session.mode !== 'review' || session.phase !== 'quiz') return false;
    const profileId = getProfile()?.id;
    if (!profileId) return false;
    try {
      const data = {
        profileId,
        selectedIds: (session.selected || []).map((item) => item.id),
        unstartedIds: (session.unstarted || []).map((item) => item.id),
        pausedIds: (session.pausedReviewItems || []).map((item) => item.id),
        activeIds: [...(session.activeIds || [])],
        queue: (session.queue || []).map((q) => ({ id: q.id, kind: q.kind })),
        mistakes: { ...(session.mistakes || {}) },
        finished: [...(session.finished || [])],
        answers: session.answers || 0,
        correct: session.correct || 0,
        startedAt: session.startedAt || now(),
        wrappingUp: Boolean(session.wrappingUp),
        totalQuestions: session.totalQuestions || 0,
      };
      reviewStore.setItem(REVIEW_SESSION_KEY(profileId), JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }

  function view() {
    if (!session) {
      return {
        active: false,
        busy,
        resumableReview: readResumableReviewSummary(),
      };
    }

    const learning = session.phase === 'learn';
    const quizzing = session.phase === 'quiz';
    const currentQ = quizzing ? session.queue[0] || null : null;
    const item = learning
      ? session.selected[session.position] || null
      : currentQ
        ? getItem(currentQ.id) || null
        : null;
    const kind = quizzing && currentQ ? currentQ.kind : '';
    const feedback = session.feedback ? { ...session.feedback } : null;
    const canShowInfo = Boolean(feedback && !feedback.retry);
    const revealable = quizzing && item && canShowInfo
      ? revealableParts(item, kind, session.queue)
      : { meaning: false, reading: false };
    const hints = canShowInfo && item ? hintBanners(item, kind, feedback) : [];

    if (feedback && item) {
      feedback.summary = feedbackSummary(item, kind, feedback, session.queue);
      const partRevealable =
        (kind === 'meaning' && revealable.meaning) ||
        (kind === 'reading' && revealable.reading);
      feedback.explanationMnemonic =
        canShowInfo && !feedback.correct && !feedback.retry && partRevealable
          ? (kind === 'meaning' ? item.meaningMnemonic : item.readingMnemonic) || null
          : null;
    }

    const selectedCount = session.selected.length;
    const total = learning ? selectedCount : session.totalQuestions;
    const completed = learning ? session.position : Math.max(0, total - session.queue.length);
    const accuracy = session.answers ? Math.round((session.correct / session.answers) * 100) : 100;

    return {
      active: true,
      busy,
      mode: session.mode,
      phase: session.phase,
      savingReason: session.savingReason || null,
      placementLevel: session.placementLevel ?? null,
      selected: [...session.selected],
      position: session.position,
      tray: session.mode === 'lesson'
        ? session.selected.map((sItem, idx) => ({
            id: sItem.id,
            meaning: sItem.meaning,
            type: sItem.type,
            character: sItem.character,
            characterImage: sItem.characterImage,
            active: idx === session.position,
            completed: idx < session.position,
          }))
        : [],
      item,
      kind,
      prompt: quizzing && item ? (kind === 'meaning' ? meaningPrompt(item) : readingPrompt(item)) : '',
      subtext: quizzing && item ? (kind === 'meaning' ? meaningSubtext(item) : readingSubtext(item)) : '',
      subjectKindLabel: quizzing && item ? subjectKindLabel(item, kind) : '',
      inputLabel: quizzing && item ? answerInputLabel(item, kind) : '',
      placeholder: kind === 'reading' ? 'かな or romaji…' : 'Your answer…',
      inputLang: kind === 'reading' ? 'ja' : 'en',
      feedback,
      canShowInfo,
      infoOpen: Boolean(session.infoOpen),
      revealable,
      subjectInfo: quizzing && item && canShowInfo
        ? subjectInfo(item, { revealMeaning: revealable.meaning, revealReading: revealable.reading })
        : null,
      hints,
      milestone: session.milestone ? { ...session.milestone } : null,
      wrapUp: {
        available: Boolean(
          session.mode === 'review' &&
          session.phase === 'quiz' &&
          ((session.unstarted && session.unstarted.length) || session.wrappingUp)
        ),
        active: Boolean(session.wrappingUp),
        pausedCount: session.pausedReviewItems ? session.pausedReviewItems.length : 0,
      },
      progress: {
        completed,
        total,
        finishedCount: session.finished.length,
        selectedCount,
        answers: session.answers,
        correct: session.correct,
        accuracy,
        remaining: session.queue.length,
      },
      completion: session.phase === 'done'
        ? {
            selectedCount,
            finishedCount: session.finished.length,
            answers: session.answers,
            correct: session.correct,
            accuracy,
            firstReviewIntervalMs:
              session.mode === 'lesson' && session.selected.length
                ? Math.min(...session.selected.map((s) => intervalFor(1, s.level)))
                : null,
            placementScore: session.placementScore || null,
            placementGranted: session.placementGranted ? [...session.placementGranted] : null,
            extraGraduated: session.extraGraduated || 0,
            graduateCandidates: session.graduateCandidates ? [...session.graduateCandidates] : null,
            graduateLevel: session.graduateLevel ?? null,
          }
        : null,
    };
  }

  function makeOutcome(overrides = {}) {
    return {
      ok: true,
      view: view(),
      notice: null,
      levelUnlocked: null,
      milestone: null,
      retry: false,
      blocked: false,
      stale: false,
      saveFailed: false,
      sessionEmptied: false,
      ...overrides,
    };
  }

  async function runGuardedSave({
    buildNextProfile,
    snapshot: providedSnapshot = undefined,
    savingPhase = false,
    savingReason = null,
    onSuccess = null,
    failNotice = 'Your progress could not be saved. Please try again.',
  }) {
    if (busy) {
      return makeOutcome({ ok: false, blocked: true, notice: 'A save is already in progress.' });
    }

    const currentProfile = getProfile();
    if (!currentProfile) {
      return makeOutcome({ ok: false, saveFailed: true, notice: failNotice });
    }

    const ownerId = currentProfile.id ?? null;
    const capturedEpoch = epoch;
    const capturedToken = sessionToken;
    const snapshot = providedSnapshot !== undefined
      ? providedSnapshot
      : (session ? structuredClone(session) : null);

    const items = getItems();
    const levelOpts = getLevelOptions();
    const beforeLevel = learnerLevel(items, currentProfile, levelOpts);
    const rawNext = buildNextProfile(currentProfile);
    const afterLevel = learnerLevel(items, rawNext, levelOpts);
    const nextProfile = recordLevelUnlock(rawNext, afterLevel);
    const unlocked = afterLevel > beforeLevel ? afterLevel : null;

    const mySaveToken = ++activeSaveToken;
    busy = true;

    if (savingPhase && session) {
      session.phase = 'saving';
      session.savingReason = savingReason;
      onChange?.(view());
    }

    let result;
    try {
      result = await saveProfile(nextProfile);
    } catch {
      result = false;
    }

    const currentOwnerId = getProfile()?.id ?? null;
    if (currentOwnerId !== ownerId || epoch !== capturedEpoch || sessionToken !== capturedToken) {
      if (currentOwnerId !== ownerId && sessionToken === capturedToken) {
        session = null;
      }
      if (mySaveToken === activeSaveToken) {
        busy = false;
      }
      return makeOutcome({ ok: false, stale: true });
    }

    if (mySaveToken === activeSaveToken) {
      busy = false;
    }

    const normalized = normalizeSaveResult(result, failNotice);
    if (!normalized.ok) {
      session = snapshot;
      onChange?.(view());
      return makeOutcome({
        ok: false,
        blocked: normalized.blocked,
        saveFailed: true,
        notice: normalized.notice,
      });
    }

    const successMeta = onSuccess ? onSuccess(nextProfile) : null;
    const outcomeNotice = successMeta?.notice || normalized.notice || null;
    onChange?.(view());
    return makeOutcome({
      ok: true,
      levelUnlocked: unlocked,
      ...(successMeta || {}),
      notice: outcomeNotice,
    });
  }

  function createSessionState({ mode, phase, selected, unstarted = [], activeIds = [], queue = [] }) {
    return {
      mode,
      phase,
      savingReason: null,
      selected: [...selected],
      unstarted: [...unstarted],
      pausedReviewItems: [],
      activeIds: [...activeIds],
      wrappingUp: false,
      position: 0,
      queue,
      totalQuestions: queue.length,
      mistakes: {},
      finished: [],
      feedback: null,
      infoOpen: false,
      milestone: null,
      answers: 0,
      correct: 0,
      startedAt: now(),
    };
  }

  function start(options = {}) {
    if (busy) {
      return makeOutcome({ ok: false, blocked: true, notice: 'A save is already in progress.' });
    }

    const mode = options.mode;
    if (mode !== 'practice' && mode !== 'lesson' && mode !== 'review' && mode !== 'placement') {
      return makeOutcome({ ok: false, notice: `Unsupported study mode: ${mode}.` });
    }

    if (mode === 'review' && options.resume !== false && !Array.isArray(options.pool)) {
      const saved = readValidReviewRecord();
      if (saved) {
        sessionToken += 1;
        session = {
          ...createSessionState({
            mode: 'review',
            phase: 'quiz',
            selected: saved.selected,
            unstarted: saved.unstarted,
            activeIds: Array.isArray(saved.data.activeIds) ? saved.data.activeIds : [],
            queue: saved.queue.map((q) => ({ id: q.id, kind: q.kind })),
          }),
          pausedReviewItems: saved.pausedReviewItems,
          wrappingUp: Boolean(saved.data.wrappingUp),
          totalQuestions: saved.data.totalQuestions || saved.queue.length,
          mistakes: saved.data.mistakes ? { ...saved.data.mistakes } : {},
          finished: Array.isArray(saved.data.finished) ? [...saved.data.finished] : [],
          answers: saved.data.answers || 0,
          correct: saved.data.correct || 0,
          startedAt: saved.data.startedAt || now(),
        };
        return makeOutcome({ ok: true, notice: 'Resumed your in-progress review session.' });
      }
    }

    const sourceItems = Array.isArray(options.items) ? options.items : getItems();
    let selected = [];
    let phase = 'quiz';
    let placementLevel = null;

    if (mode === 'lesson') {
      const currentProfile = getProfile();
      if (currentProfile) {
        const maxLevel = learnerLevel(sourceItems, currentProfile, getLevelOptions());
        const limit = Number.isInteger(options.batchSize) ? options.batchSize : batchSizeOf(currentProfile);
        selected = Array.isArray(options.pool)
          ? options.pool
          : availableLessons(sourceItems, currentProfile, { maxLevel }).slice(0, limit);
      }
      phase = 'learn';
    } else if (mode === 'review') {
      const currentProfile = getProfile();
      if (currentProfile) {
        const reviewBatch = Number.isInteger(options.batchSize) ? options.batchSize : reviewBatchSizeOf(currentProfile);
        const allDue = Array.isArray(options.pool)
          ? options.pool
          : dueReviews(sourceItems, currentProfile, now());
        selected = reviewBatch > 0 ? allDue.slice(0, reviewBatch) : allDue;
      }
    } else if (mode === 'placement') {
      const currentProfile = getProfile();
      if (currentProfile) {
        placementLevel = learnerLevel(sourceItems, currentProfile, getLevelOptions());
        const size = Number.isInteger(options.batchSize) ? options.batchSize : PLACEMENT_SAMPLE_SIZE;
        selected = Array.isArray(options.pool)
          ? options.pool
          : selectPlacementSample(sourceItems, currentProfile, { maxLevel: placementLevel, size, random });
      }
    } else {
      selected = Array.isArray(options.pool)
        ? options.pool
        : practicePool(sourceItems, options.filter ?? 'all', options.query ?? '', options.limit ?? 10);
    }

    if (!selected.length) {
      return makeOutcome({
        ok: false,
        notice: mode === 'review'
          ? 'You’re all caught up. Come back when reviews are due.'
          : mode === 'placement'
            ? 'Everything up to your level is already Guru or higher.'
            : 'No subjects are available for this session.',
      });
    }

    sessionToken += 1;
    let unstarted = [];
    let activeIds = [];
    let queue = [];
    if (phase === 'quiz') {
      let queueSubjects = selected;
      if (mode === 'review') {
        queueSubjects = selected.slice(0, ACTIVE_REVIEW_POOL_SIZE);
        unstarted = selected.slice(ACTIVE_REVIEW_POOL_SIZE);
        activeIds = queueSubjects.map((subject) => subject.id);
      }
      queue = shuffleWithRandom(queueSubjects.flatMap((subject) => questionsForSubject(subject)), random);
    }
    session = createSessionState({ mode, phase, selected, unstarted, activeIds, queue });
    if (mode === 'placement') {
      session.placementLevel = placementLevel;
      session.placementExpected = queue.map((q) => ({ id: q.id, kind: q.kind }));
      session.placementAnswers = [];
      session.graduateLevel = placementLevel;
    }
    if (mode === 'review') {
      writeReviewCheckpoint();
    }

    return makeOutcome({ ok: true });
  }

  function stepLesson(target) {
    if (busy) return makeOutcome({ ok: false, blocked: true });
    if (!session || session.mode !== 'lesson' || session.phase !== 'learn') {
      return makeOutcome({ ok: false });
    }
    if (target === 'next') {
      if (session.position < session.selected.length - 1) {
        session.position += 1;
        return makeOutcome({ ok: true });
      }
      const queue = shuffleWithRandom(
        session.selected.flatMap((subject) => questionsForSubject(subject)),
        random,
      );
      session.phase = 'quiz';
      session.queue = queue;
      session.totalQuestions = queue.length;
      return makeOutcome({ ok: true });
    }
    if (target === 'prev') {
      if (session.position <= 0) return makeOutcome({ ok: false });
      session.position -= 1;
      return makeOutcome({ ok: true });
    }
    if (typeof target === 'number' && Number.isInteger(target) && target >= 0 && target < session.selected.length) {
      session.position = target;
      return makeOutcome({ ok: true });
    }
    return makeOutcome({ ok: false });
  }

  async function submitAnswer({ answer = '', unknown = false } = {}) {
    if (busy) {
      return makeOutcome({ ok: false, blocked: true });
    }
    if (!session || session.phase !== 'quiz' || (session.feedback && !session.feedback.retry)) {
      return makeOutcome({ ok: false });
    }

    session.milestone = null;
    const q = session.queue[0];
    const item = getItem(q.id);
    if (!item) {
      return makeOutcome({ ok: false });
    }

    let trimmed = String(answer ?? '').trim();
    if (q.kind === 'reading' && !unknown) {
      trimmed = toHiragana(trimmed).trim();
    }

    if (!unknown && !trimmed) {
      return makeOutcome({ ok: false, notice: 'Enter an answer, or choose “I don’t remember yet”.' });
    }

    const result = unknown ? { correct: false } : checkAnswer(item, q.kind, trimmed);
    if (result.retry) {
      session.feedback = {
        ...result,
        retry: true,
        answer: unknown ? '' : trimmed,
      };
      session.infoOpen = false;
      return makeOutcome({
        ok: true,
        retry: true,
        notice: result.message || null,
      });
    }

    const preSubmitSnapshot = structuredClone(session);
    session.answers += 1;
    if (result.correct) {
      session.correct += 1;
    } else {
      session.mistakes[item.id] = (session.mistakes[item.id] || 0) + 1;
    }
    if (session.mode === 'placement') {
      session.placementAnswers = (session.placementAnswers || []).concat([
        { id: item.id, kind: q.kind, correct: Boolean(result.correct) },
      ]);
    }

    session.feedback = {
      ...result,
      retry: false,
      answer: unknown ? '' : trimmed,
    };
    session.infoOpen = false;

    if (
      session.mode === 'review' &&
      result.correct &&
      !session.queue.slice(1).some((x) => x.id === q.id) &&
      !session.finished.includes(q.id)
    ) {
      const stageBefore = getProfile()?.progress?.[q.id]?.stage || 0;
      return runGuardedSave({
        snapshot: preSubmitSnapshot,
        savingPhase: false,
        buildNextProfile: (prof) => completeReview(
          prof,
          q.id,
          { mistakes: session.mistakes[q.id] || 0, level: getItem(q.id)?.level },
          now(),
        ),
        onSuccess: (nextProfile) => {
          const stageAfter = nextProfile.progress?.[q.id]?.stage || 0;
          const milestone = detectMilestone(getItem(q.id), stageBefore, stageAfter);
          if (milestone) {
            session.milestone = milestone;
          }
          session.finished.push(q.id);
          writeReviewCheckpoint();
          return milestone ? { milestone: { ...milestone } } : null;
        },
      });
    }

    if (session.mode === 'review') {
      writeReviewCheckpoint();
    }
    return makeOutcome({ ok: true });
  }

  async function continueAnswer() {
    if (busy) {
      return makeOutcome({ ok: false, blocked: true });
    }
    if (!session || !session.feedback || session.feedback.retry) {
      return makeOutcome({ ok: false });
    }

    const preContinueSnapshot = structuredClone(session);
    session.milestone = null;
    session.infoOpen = false;

    const q = session.queue.shift();
    if (!session.feedback.correct && session.mode !== 'placement') {
      session.queue.push(q);
    } else if (session.feedback.correct && !session.queue.some((x) => x.id === q.id) && !session.finished.includes(q.id)) {
      session.finished.push(q.id);
    }

    if (session.mode === 'review' && session.finished.includes(q.id) && !session.queue.some((x) => x.id === q.id)) {
      session.activeIds = (session.activeIds || []).filter((id) => id !== q.id);
      if (!session.wrappingUp && session.unstarted?.length) {
        const nextSubject = session.unstarted.shift();
        session.activeIds.push(nextSubject.id);
        const newQuestions = shuffleWithRandom(questionsForSubject(nextSubject), random);
        for (const nq of newQuestions) {
          const insertIdx = session.queue.length > 1 ? 1 + Math.floor(random() * session.queue.length) : session.queue.length;
          session.queue.splice(insertIdx, 0, nq);
        }
      }
    }

    session.feedback = null;
    if (session.mode === 'placement') {
      if (placementShouldFinish(session.placementAnswers || [], session.queue)) {
        const level = Number.isInteger(session.placementLevel)
          ? session.placementLevel
          : learnerLevel(getItems(), getProfile(), getLevelOptions());
        const scored = scorePlacement(session.placementAnswers || [], { expected: session.placementExpected });
        const applyPlacementDone = (grantedIds, candidates) => {
          session.phase = 'done';
          session.savingReason = null;
          session.queue = [];
          session.placementScore = scored;
          session.placementGranted = [...grantedIds];
          session.graduateLevel = level;
          session.graduateCandidates = candidates;
        };
        if (!scored.passed) {
          applyPlacementDone([], []);
          return makeOutcome({ ok: true });
        }
        return runGuardedSave({
          snapshot: preContinueSnapshot,
          savingPhase: true,
          savingReason: 'placement',
          buildNextProfile: (prof) => markAsGuruMany(
            prof,
            scored.grantIds,
            (id) => getItem(id)?.level,
            now(),
          ),
          onSuccess: (nextProfile) => {
            const nextMaxLevel = learnerLevel(getItems(), nextProfile, getLevelOptions());
            const candidates = graduateLevelCandidates(getItems(), nextProfile, level, { maxLevel: nextMaxLevel });
            applyPlacementDone(scored.grantIds, candidates);
          },
        });
      }
      return makeOutcome({ ok: true });
    }
    if (!session.queue.length) {
      if (session.mode === 'lesson') {
        const subjectIds = session.selected.map((s) => s.id);
        return runGuardedSave({
          snapshot: preContinueSnapshot,
          savingPhase: true,
          savingReason: 'lesson',
          buildNextProfile: (prof) => startLearning(prof, subjectIds, now(), (id) => getItem(id)?.level),
          onSuccess: () => {
            session.phase = 'done';
            session.savingReason = null;
          },
        });
      }
      session.phase = 'done';
      if (session.mode === 'review') {
        evictReviewStore(getProfile()?.id);
      }
    } else if (session.mode === 'review' && session.phase === 'quiz') {
      writeReviewCheckpoint();
    }

    return makeOutcome({ ok: true });
  }

  function toggleWrapUp() {
    if (busy) return makeOutcome({ ok: false, blocked: true });
    if (!session || session.mode !== 'review' || session.phase !== 'quiz') {
      return makeOutcome({ ok: false });
    }
    if (!session.wrappingUp && !(session.unstarted && session.unstarted.length)) {
      return makeOutcome({ ok: false });
    }
    session.wrappingUp = !session.wrappingUp;
    if (session.wrappingUp) {
      session.pausedReviewItems = [...(session.unstarted || [])];
      const paused = new Set(session.pausedReviewItems.map((item) => item.id));
      session.selected = session.selected.filter((item) => !paused.has(item.id));
      session.unstarted = [];
    } else {
      session.unstarted = [...(session.pausedReviewItems || [])];
      session.selected = session.selected.concat(session.unstarted);
      session.pausedReviewItems = [];
    }
    writeReviewCheckpoint();
    return makeOutcome({
      ok: true,
      notice: session.wrappingUp ? 'Wrapping up: finishing your current items.' : 'Wrap up cancelled.',
    });
  }

  function toggleInfo() {
    if (busy) return makeOutcome({ ok: false, blocked: true });
    if (!session || !session.feedback || session.feedback.retry) {
      return makeOutcome({ ok: false });
    }
    session.infoOpen = !session.infoOpen;
    return makeOutcome({ ok: true });
  }

  function dismissMilestone() {
    if (busy) return makeOutcome({ ok: false, blocked: true });
    if (!session) return makeOutcome({ ok: false });
    session.milestone = null;
    return makeOutcome({ ok: true });
  }

  async function markKnown(itemId) {
    if (busy) {
      return makeOutcome({ ok: false, blocked: true, notice: 'A save is already in progress.' });
    }
    const item = getItem(itemId);
    const currentProfile = getProfile();
    if (!item || !currentProfile) {
      return makeOutcome({ ok: false });
    }
    if (hasPassed(currentProfile.progress?.[item.id])) {
      return makeOutcome({ ok: false, notice: 'Already at Guru or higher.' });
    }

    return runGuardedSave({
      buildNextProfile: (prof) => markAsGuru(prof, item.id, { level: item.level }, now()),
      failNotice: 'Your progress could not be saved. Please try again.',
      onSuccess: () => {
        if (session && session.mode === 'lesson' && session.phase === 'learn') {
          const removed = session.selected.findIndex((x) => x.id === item.id);
          if (removed >= 0) {
            session.selected = session.selected.filter((x) => x.id !== item.id);
            if (!session.selected.length) {
              sessionToken += 1;
              session = null;
              return {
                sessionEmptied: true,
                notice: `“${item.meaning}” is Guru I. No lessons left in this batch.`,
              };
            }
            session.position = Math.min(
              removed < session.position ? session.position - 1 : session.position,
              session.selected.length - 1,
            );
          }
        }
        return {
          notice: `“${item.meaning}” is Guru I. Dependents can unlock.`,
        };
      },
    });
  }

  async function graduatePlacement() {
    if (busy) {
      return makeOutcome({ ok: false, blocked: true, notice: 'A save is already in progress.' });
    }
    if (
      !session ||
      session.mode !== 'placement' ||
      session.phase !== 'done' ||
      !session.graduateCandidates?.length
    ) {
      return makeOutcome({ ok: false });
    }
    const ids = session.graduateCandidates.map((subject) => subject.id);
    const level = session.graduateLevel;
    return runGuardedSave({
      buildNextProfile: (prof) => markAsGuruMany(prof, ids, (id) => getItem(id)?.level, now()),
      onSuccess: () => {
        session.graduateCandidates = [];
        session.extraGraduated = (session.extraGraduated || 0) + ids.length;
        return {
          notice: `Marked ${ids.length} more Level ${level} subject${ids.length === 1 ? '' : 's'} Guru I.`,
        };
      },
    });
  }

  function checkpoint() {
    if (!writeReviewCheckpoint()) {
      return makeOutcome({ ok: false });
    }
    return makeOutcome({ ok: true });
  }

  function leave({ force = false } = {}) {
    if (busy && !force) {
      return makeOutcome({ ok: false, blocked: true });
    }
    if (force && busy) {
      activeSaveToken += 1;
      busy = false;
    }
    writeReviewCheckpoint();
    sessionToken += 1;
    session = null;
    return makeOutcome({ ok: true });
  }

  function reset() {
    epoch += 1;
    sessionToken += 1;
    activeSaveToken += 1;
    busy = false;
    session = null;
    return makeOutcome({ ok: true });
  }

  return {
    view,
    start,
    stepLesson,
    submitAnswer,
    continueAnswer,
    toggleWrapUp,
    toggleInfo,
    dismissMilestone,
    markKnown,
    graduatePlacement,
    checkpoint,
    leave,
    reset,
  };
}
