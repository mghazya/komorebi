import test from 'node:test';
import assert from 'node:assert/strict';
import { projectWorkspace } from '../workspace-projection.mjs';
import { renderDashboard, renderStudyLibrary } from '../app-view.mjs';
import { createCurriculum } from '../curriculum.mjs';
import {
  newProfile,
  stats,
  levelProgress,
  dailyLessonPacing,
  srsTiers,
  reviewForecast,
  studyHabitMilestones,
} from '../engine.mjs';

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  if (value instanceof Map || value instanceof Set) return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) {
    deepFreeze(value[key]);
  }
  return value;
}

function makeFixtureCurriculum() {
  const subjects = [
    { id: 'r1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
    { id: 'k1', type: 'kanji', level: 1, character: '一', meaning: 'One', meanings: ['One'], readings: ['いち', 'ひと'], componentIds: ['r1'] },
    { id: 'v1', type: 'vocabulary', level: 1, character: '一', meaning: 'One', meanings: ['One'], readings: ['いち'], componentIds: ['k1'] },
    { id: 'r2', type: 'radical', level: 2, character: '二', meaning: 'Two', meanings: ['Two'] },
    { id: 'k2', type: 'kanji', level: 2, character: '二', meaning: 'Two', meanings: ['Two'], readings: ['に'], componentIds: ['r2'] },
    { id: 'v2', type: 'vocabulary', level: 2, character: '二つ', meaning: 'Two Things', meanings: ['Two Things'], readings: ['ふたつ'], componentIds: ['k2'] },
    { id: 'k3', type: 'kanji', level: 3, character: '三', meaning: 'Three', meanings: ['Three'], readings: ['さん'] },
  ];
  return createCurriculum({
    subjects,
    availableLevels: [1, 2, 3],
    loadedLevels: [1, 2, 3],
    failedLevels: [],
  });
}

test('projectWorkspace projects dashboard, clamps dashboardLevel to learnerLevel, agrees with Learning Engine, and never mutates snapshot', () => {
  const now = Date.UTC(2026, 11, 23, 12, 0, 0);
  const curriculum = makeFixtureCurriculum();
  const profile = newProfile('Aki');
  // Pass level 1 kanji so learnerLevel is 2 (level 2 kanji not passed yet)
  profile.progress = {
    r1: { stage: 5, nextReviewAt: now + 3600_000 },
    k1: { stage: 5, nextReviewAt: now + 7200_000 },
    r2: { stage: 1, nextReviewAt: now - 1000 },
  };
  const grammarPackCatalog = {
    totalPacks: 1,
    completedCount: 0,
    packs: [{ id: 'pack-1', title: 'Pack 1', label: 'Level 1' }],
    nextPack: { id: 'pack-1', title: 'Pack 1', label: 'Level 1' },
  };
  const snapshot = deepFreeze({
    curriculum,
    profileView: { mode: 'guest', profile },
    shell: {
      view: 'dashboard',
      filter: 'all', // normalized to 'radical' by projection on read
      search: '',
      dashboardLevel: 3, // exceeds learnerLevel (2)
      libraryLevel: null,
      libraryPage: 0,
      libraryPageSize: 48,
    },
    studySession: { active: false, resumableReview: { remainingCount: 4 } },
    contextPractice: { active: false },
    grammarPackCatalog,
    now,
    draftAnswer: '',
  });

  const projected = projectWorkspace(snapshot);
  assert.equal(projected.screen, 'dashboard');
  assert.equal(projected.props.learnerLevel, 2);
  assert.equal(projected.props.selectedLevel, 2);
  assert.equal(projected.props.prevDashboardLevel, 1);
  assert.equal(projected.props.nextDashboardLevel, null);
  assert.deepEqual(projected.props.availableLevels, [1, 2]);
  assert.equal(projected.props.nextLevel, 3);
  assert.equal(projected.props.filter, 'radical');
  assert.equal(projected.props.now, now);
  assert.deepEqual(projected.props.resumableReview, { remainingCount: 4 });
  assert.deepEqual(projected.props.contextCatalog, grammarPackCatalog);

  // Dashboard aggregates agree with Learning Engine
  const expectedStats = stats(curriculum.subjects, profile, now, { maxLevel: 2 });
  assert.deepEqual(projected.props.stats, expectedStats);
  assert.deepEqual(projected.props.levelProgress, levelProgress(curriculum.subjects, profile, 2));
  assert.deepEqual(projected.props.dailyPacing, dailyLessonPacing(profile, expectedStats, now));
  assert.deepEqual(projected.props.srsTiers, srsTiers(expectedStats));
  assert.deepEqual(projected.props.forecast, reviewForecast(profile, now));
  assert.deepEqual(projected.props.milestones, studyHabitMilestones(profile, now));

  // Subjects are filtered to selectedLevel + filter and carry resolved status
  assert.deepEqual(
    projected.props.subjects.map((entry) => entry.subject.id),
    ['r2'],
  );
  assert.deepEqual(
    projected.props.subjects[0].status,
    curriculum.statusOf(curriculum.get('r2'), profile, now),
  );

  // Lower bound clamping: requested level below min available level clamps to minLevel
  const belowMinSnap = deepFreeze({
    ...snapshot,
    shell: { ...snapshot.shell, dashboardLevel: 0 },
  });
  const belowMinProjected = projectWorkspace(belowMinSnap);
  assert.equal(belowMinProjected.props.selectedLevel, 1);
  assert.equal(belowMinProjected.props.prevDashboardLevel, null);
  assert.equal(belowMinProjected.props.nextDashboardLevel, 2);

  // Middle level within [1, 3] exposes both prev and next targets
  const level3Profile = newProfile('Aki');
  level3Profile.progress = {
    k1: { stage: 5, nextReviewAt: now + 7200_000 },
    k2: { stage: 5, nextReviewAt: now + 7200_000 },
  };
  const midProjected = projectWorkspace(deepFreeze({
    ...snapshot,
    profileView: { mode: 'guest', profile: level3Profile },
    shell: { ...snapshot.shell, dashboardLevel: 2 },
  }));
  assert.equal(midProjected.props.learnerLevel, 3);
  assert.equal(midProjected.props.selectedLevel, 2);
  assert.equal(midProjected.props.prevDashboardLevel, 1);
  assert.equal(midProjected.props.nextDashboardLevel, 3);
});

test('projectWorkspace projects Study Library with level clamping, page clamping, filter, and search without mutating snapshot', () => {
  const now = Date.UTC(2026, 11, 23, 12, 0, 0);
  const curriculum = makeFixtureCurriculum();
  const profile = newProfile('Aki');
  profile.progress = {
    r1: { stage: 5, nextReviewAt: now + 3600_000 },
    k1: { stage: 5, nextReviewAt: now + 7200_000 },
  };
  // learnerLevel is 2

  // 1. Unavailable level (99) falls back to learnerLevel (2), page (10) clamps to last page (1) with pageSize 2
  const outOfRangeSnap = deepFreeze({
    curriculum,
    profileView: { mode: 'guest', profile },
    shell: {
      view: 'library',
      filter: 'all',
      search: '',
      dashboardLevel: null,
      libraryLevel: 99,
      libraryPage: 10,
      libraryPageSize: 2,
    },
    studySession: { active: false },
    contextPractice: { active: false },
    grammarPackCatalog: { totalPacks: 0, completedCount: 0, packs: [] },
    now,
    draftAnswer: '',
  });
  const projected = projectWorkspace(outOfRangeSnap);
  assert.equal(projected.screen, 'library');
  assert.equal(projected.props.learnerLevel, 2);
  assert.equal(projected.props.selectedLevel, 2);
  assert.equal(projected.props.totalSubjects, 7);
  assert.equal(projected.props.filteredCount, 3); // r2, k2, v2
  assert.equal(projected.props.loadedLevelsCount, 3);
  assert.deepEqual(projected.props.availableLevels, [1, 2, 3]);
  assert.deepEqual(projected.props.failedLevels, []);
  assert.equal(projected.props.pageSize, 2);
  assert.equal(projected.props.page, 1); // clamped from 10 -> 1
  assert.equal(projected.props.prevPage, 0);
  assert.equal(projected.props.nextPage, null);
  assert.deepEqual(
    projected.props.subjects.map((entry) => entry.subject.id),
    ['v2'],
  );
  assert.deepEqual(
    projected.props.subjects[0].status,
    curriculum.statusOf(curriculum.get('v2'), profile, now),
  );

  // 2. Negative page clamps to 0; valid locked available level (3) is browseable
  const lockedBrowseSnap = deepFreeze({
    ...outOfRangeSnap,
    shell: {
      ...outOfRangeSnap.shell,
      libraryLevel: 3,
      libraryPage: -4,
    },
  });
  const lockedProjected = projectWorkspace(lockedBrowseSnap);
  assert.equal(lockedProjected.props.selectedLevel, 3);
  assert.equal(lockedProjected.props.page, 0);
  assert.equal(lockedProjected.props.prevPage, null);
  assert.equal(lockedProjected.props.nextPage, null);
  assert.deepEqual(
    lockedProjected.props.subjects.map((entry) => entry.subject.id),
    ['k3'],
  );

  // 3. Filter and search across 'all' levels
  const filterSearchSnap = deepFreeze({
    ...outOfRangeSnap,
    shell: {
      ...outOfRangeSnap.shell,
      libraryLevel: 'all',
      filter: 'vocabulary',
      search: 'ふたつ',
      libraryPage: 0,
      libraryPageSize: 48,
    },
  });
  const searched = projectWorkspace(filterSearchSnap);
  assert.equal(searched.props.selectedLevel, 'all');
  assert.equal(searched.props.filter, 'vocabulary');
  assert.equal(searched.props.search, 'ふたつ');
  assert.equal(searched.props.filteredCount, 1);
  assert.deepEqual(
    searched.props.subjects.map((entry) => entry.subject.id),
    ['v2'],
  );

  // 4. Empty search result clamps page to 0
  const emptySnap = deepFreeze({
    ...outOfRangeSnap,
    shell: {
      ...outOfRangeSnap.shell,
      libraryLevel: 'all',
      filter: 'all',
      search: 'no-such-subject',
      libraryPage: 5,
    },
  });
  const emptyProjected = projectWorkspace(emptySnap);
  assert.equal(emptyProjected.props.filteredCount, 0);
  assert.equal(emptyProjected.props.page, 0);
  assert.equal(emptyProjected.props.prevPage, null);
  assert.equal(emptyProjected.props.nextPage, null);
  assert.deepEqual(emptyProjected.props.subjects, []);

  // Middle page of 3 (pageSize 1 over 3 subjects on level 2) exposes both prevPage and nextPage
  const middlePageProjected = projectWorkspace(deepFreeze({
    ...outOfRangeSnap,
    shell: {
      ...outOfRangeSnap.shell,
      libraryLevel: 2,
      filter: 'all',
      search: '',
      libraryPage: 1,
      libraryPageSize: 1,
    },
  }));
  assert.equal(middlePageProjected.props.page, 1);
  assert.equal(middlePageProjected.props.prevPage, 0);
  assert.equal(middlePageProjected.props.nextPage, 2);

  // Projected props render cleanly with app-view renderers
  const libraryHtml = renderStudyLibrary(searched.props);
  assert.match(libraryHtml, /Two Things/);
  assert.match(libraryHtml, /ふたつ/);

  const dashHtml = renderDashboard(projectWorkspace(deepFreeze({
    ...outOfRangeSnap,
    shell: { ...outOfRangeSnap.shell, view: 'dashboard', filter: 'radical', dashboardLevel: 2 },
  })).props);
  assert.match(dashHtml, /Level 2/);
  assert.match(dashHtml, /Two/);
});

test('projectWorkspace projects active Study Session with draftAnswer, canMarkKnown, nextGrammarPack, chrome, and bodyClasses', () => {
  const now = Date.UTC(2026, 11, 23, 12, 0, 0);
  const curriculum = makeFixtureCurriculum();
  const profile = newProfile('Aki');
  profile.progress = {
    r1: { stage: 5, availableAt: now + 3600_000 },
    k1: { stage: 2, availableAt: now - 1000 }, // 1 due review
  };

  // 1. Active Lesson (learn phase): unpassed subject -> canMarkKnown=true, lesson-active=true
  const lessonLearn = projectWorkspace(deepFreeze({
    curriculum,
    profileView: { mode: 'guest', profile, guest: { storageOK: true } },
    shell: { view: 'dashboard', filter: 'radical', search: '' },
    studySession: {
      active: true,
      mode: 'lesson',
      phase: 'learn',
      item: curriculum.get('k1'),
      position: 0,
      progress: { selectedCount: 1, finishedCount: 0 },
      tray: [],
    },
    contextPractice: { active: false },
    grammarPackCatalog: { totalPacks: 1, completedCount: 0, packs: [], nextPack: { id: 'pack:a', title: 'Pack A', label: 'L1' } },
    reviewReminder: null,
    busy: null,
    now,
    draftAnswer: 'いち',
  }));
  assert.equal(lessonLearn.screen, 'study-session');
  assert.equal(lessonLearn.props.canMarkKnown, true);
  assert.equal(lessonLearn.props.nextGrammarPack, null);
  assert.equal(lessonLearn.chrome.studyMode, 'lesson');
  assert.equal(lessonLearn.chrome.contextActive, false);
  assert.equal(lessonLearn.chrome.dueReviews, 1);
  assert.equal(lessonLearn.chrome.level, 1);
  assert.equal(lessonLearn.chrome.profileName, 'Aki');
  assert.deepEqual(lessonLearn.bodyClasses, {
    'quiz-active': false,
    'review-active': false,
    'lesson-active': true,
  });
  assert.equal(lessonLearn.busy, null);

  // Already Guru subject in learn phase -> canMarkKnown=false
  const lessonPassed = projectWorkspace(deepFreeze({
    curriculum,
    profileView: { mode: 'guest', profile },
    shell: { view: 'dashboard' },
    studySession: {
      active: true,
      mode: 'lesson',
      phase: 'learn',
      item: curriculum.get('r1'),
    },
    contextPractice: { active: false },
    now,
    draftAnswer: '',
  }));
  assert.equal(lessonPassed.props.canMarkKnown, false);

  // 2. Active Review quiz: preserves draftAnswer when no feedback or retry, clears on graded feedback
  const reviewQuiz = projectWorkspace(deepFreeze({
    curriculum,
    profileView: { mode: 'guest', profile },
    shell: { view: 'dashboard' },
    studySession: {
      active: true,
      mode: 'review',
      phase: 'quiz',
      item: curriculum.get('k1'),
      kind: 'reading',
      feedback: null,
    },
    contextPractice: { active: false },
    now,
    draftAnswer: 'い',
  }));
  assert.equal(reviewQuiz.screen, 'study-session');
  assert.equal(reviewQuiz.props.draftAnswer, 'い');
  assert.equal(reviewQuiz.props.canMarkKnown, false);
  assert.deepEqual(reviewQuiz.bodyClasses, {
    'quiz-active': true,
    'review-active': true,
    'lesson-active': false,
  });

  const reviewGraded = projectWorkspace(deepFreeze({
    curriculum,
    profileView: { mode: 'guest', profile },
    shell: { view: 'dashboard' },
    studySession: {
      active: true,
      mode: 'review',
      phase: 'quiz',
      item: curriculum.get('k1'),
      kind: 'reading',
      feedback: { correct: true, retry: false, answer: 'いち' },
    },
    contextPractice: { active: false },
    now,
    draftAnswer: 'い',
  }));
  assert.equal(reviewGraded.props.draftAnswer, '');

  // 3. Completed Review offers nextGrammarPack from catalog, and a different catalog offers a different pack
  const pack1 = { id: 'pack:beginner-1', title: 'Pack 1', label: 'Level 1' };
  const pack2 = { id: 'pack:beginner-2', title: 'Pack 2', label: 'Level 1' };
  const reviewDoneA = projectWorkspace(deepFreeze({
    curriculum,
    profileView: { mode: 'guest', profile },
    shell: { view: 'dashboard' },
    studySession: {
      active: true,
      mode: 'review',
      phase: 'done',
      completion: { finishedCount: 1, accuracy: 100 },
    },
    contextPractice: { active: false },
    grammarPackCatalog: { totalPacks: 2, completedCount: 0, packs: [pack1, pack2], nextPack: pack1 },
    now,
    draftAnswer: '',
  }));
  assert.equal(reviewDoneA.screen, 'study-session');
  assert.deepEqual(reviewDoneA.props.nextGrammarPack, pack1);
  assert.deepEqual(reviewDoneA.bodyClasses, {
    'quiz-active': false,
    'review-active': false,
    'lesson-active': false,
  });

  const reviewDoneB = projectWorkspace(deepFreeze({
    curriculum,
    profileView: { mode: 'guest', profile },
    shell: { view: 'dashboard' },
    studySession: {
      active: true,
      mode: 'review',
      phase: 'done',
      completion: { finishedCount: 1, accuracy: 100 },
    },
    contextPractice: { active: false },
    grammarPackCatalog: { totalPacks: 2, completedCount: 1, packs: [pack1, pack2], nextPack: pack2 },
    now,
    draftAnswer: '',
  }));
  assert.deepEqual(reviewDoneB.props.nextGrammarPack, pack2);

  // Completed Lesson does NOT offer nextGrammarPack
  const lessonDone = projectWorkspace(deepFreeze({
    curriculum,
    profileView: { mode: 'guest', profile },
    shell: { view: 'dashboard' },
    studySession: {
      active: true,
      mode: 'lesson',
      phase: 'done',
      selected: [curriculum.get('k1')],
      completion: { firstReviewIntervalMs: 7200_000, accuracy: 100 },
    },
    contextPractice: { active: false },
    grammarPackCatalog: { totalPacks: 2, completedCount: 0, packs: [pack1], nextPack: pack1 },
    now,
    draftAnswer: '',
  }));
  assert.equal(lessonDone.props.nextGrammarPack, null);
  assert.deepEqual(lessonDone.bodyClasses, {
    'quiz-active': false,
    'review-active': false,
    'lesson-active': false,
  });

  // Lesson quiz sets both quiz-active and lesson-active
  const lessonQuiz = projectWorkspace(deepFreeze({
    curriculum,
    profileView: { mode: 'guest', profile },
    shell: { view: 'dashboard' },
    studySession: {
      active: true,
      mode: 'lesson',
      phase: 'quiz',
      item: curriculum.get('k1'),
      kind: 'meaning',
    },
    contextPractice: { active: false },
    now,
    draftAnswer: '',
  }));
  assert.deepEqual(lessonQuiz.bodyClasses, {
    'quiz-active': true,
    'review-active': false,
    'lesson-active': true,
  });
});

test('projectWorkspace projects active Practice in Context, Guide, Settings (unknownCount & Review Reminder), chrome, and busy', () => {
  const now = Date.UTC(2026, 11, 23, 12, 0, 0);
  const curriculum = createCurriculum({
    subjects: [
      { id: 'r1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
      { id: 'k1', type: 'kanji', level: 1, character: '一', meaning: 'One', meanings: ['One'], readings: ['いち'] },
    ],
    availableLevels: [1, 2],
    loadedLevels: [1],
    failedLevels: [2],
  });
  const profile = newProfile('Hana');
  profile.daysStudied = 12;
  profile.settings = { batchSize: 10, dailyLessonTarget: 20, reviewBatchSize: 50 };
  profile.progress = {
    r1: { stage: 2, availableAt: now - 5000 }, // 1 due review
    'unknown:999': { stage: 3, availableAt: now + 3600_000 },
    'unknown:1000': { stage: 5, availableAt: now + 3600_000 },
  };
  const profileView = {
    mode: 'cloud',
    profile,
    cloud: { configured: true, signedIn: true, email: 'hana@example.com', error: 'Sync offline' },
    guest: { storageOK: true },
    capabilities: { canSave: false },
  };

  // 1. Active Practice in Context
  const contextView = { active: true, phase: 'question', position: 0, totalQuestions: 6 };
  const ctxProjected = projectWorkspace(deepFreeze({
    curriculum,
    profileView,
    shell: { view: 'library' },
    studySession: { active: false },
    contextPractice: contextView,
    busy: { message: 'Opening practice pack…' },
    now,
  }));
  assert.equal(ctxProjected.screen, 'context-practice');
  assert.deepEqual(ctxProjected.props, { contextView });
  assert.equal(ctxProjected.chrome.contextActive, true);
  assert.equal(ctxProjected.chrome.studyMode, null);
  assert.equal(ctxProjected.chrome.dueReviews, 1);
  assert.deepEqual(ctxProjected.chrome.failedLevels, [2]);
  assert.deepEqual(ctxProjected.busy, { message: 'Opening practice pack…' });
  assert.deepEqual(ctxProjected.bodyClasses, {
    'quiz-active': false,
    'review-active': false,
    'lesson-active': false,
  });

  // 2. Guide
  const guideProjected = projectWorkspace(deepFreeze({
    curriculum,
    profileView,
    shell: { view: 'guide' },
    studySession: { active: false },
    contextPractice: { active: false },
    busy: null,
    now,
  }));
  assert.equal(guideProjected.screen, 'guide');
  assert.deepEqual(guideProjected.props, {});
  assert.equal(guideProjected.chrome.view, 'guide');
  assert.equal(guideProjected.busy, null);

  // 3. Settings with unknownCount and Review Reminder states
  const reminderStates = [
    { message: 'Reminders are on for this device.', canEnable: true, enabled: true, pending: false, error: null },
    { message: 'Sign in to enable reminders.', canEnable: false, enabled: false, pending: false, error: null },
    { message: 'Enabling reminders…', canEnable: true, enabled: false, pending: true, error: null },
    { message: 'Unavailable', canEnable: false, enabled: false, pending: false, error: 'Permission denied' },
  ];
  for (const reviewReminder of reminderStates) {
    const settingsProjected = projectWorkspace(deepFreeze({
      curriculum,
      profileView,
      shell: { view: 'settings' },
      studySession: { active: false },
      contextPractice: { active: false },
      reviewReminder,
      busy: null,
      now,
    }));
    assert.equal(settingsProjected.screen, 'settings');
    assert.equal(settingsProjected.props.profileName, 'Hana');
    assert.equal(settingsProjected.props.daysStudied, 12);
    assert.equal(settingsProjected.props.batchSize, 10);
    assert.equal(settingsProjected.props.dailyLessonTarget, 20);
    assert.equal(settingsProjected.props.reviewBatchSize, 50);
    assert.equal(settingsProjected.props.inCloud, true);
    assert.equal(settingsProjected.props.cloudEmail, 'hana@example.com');
    assert.equal(settingsProjected.props.cloudError, true);
    assert.equal(settingsProjected.props.unknownCount, 2);
    assert.deepEqual(settingsProjected.props.counts, curriculum.counts);
    assert.deepEqual(settingsProjected.props.loadedLevels, [1]);
    assert.deepEqual(settingsProjected.props.reviewReminder, reviewReminder);
    assert.equal(settingsProjected.chrome.view, 'settings');
    assert.equal(settingsProjected.chrome.account, profileView);
  }
});
