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
  const contextCatalog = {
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
      filter: 'radical',
      search: '',
      dashboardLevel: 3, // exceeds learnerLevel (2)
      libraryLevel: null,
      libraryPage: 0,
      libraryPageSize: 48,
    },
    studySession: { active: false, resumableReview: { remainingCount: 4 } },
    contextPractice: { active: false },
    contextCatalog,
    now,
    draftAnswer: '',
  });

  const projected = projectWorkspace(snapshot);
  assert.equal(projected.screen, 'dashboard');
  assert.equal(projected.props.learnerLevel, 2);
  assert.equal(projected.props.selectedLevel, 2);
  assert.deepEqual(projected.props.availableLevels, [1, 2]);
  assert.equal(projected.props.nextLevel, 3);
  assert.equal(projected.props.filter, 'radical');
  assert.equal(projected.props.now, now);
  assert.deepEqual(projected.props.resumableReview, { remainingCount: 4 });
  assert.deepEqual(projected.props.contextCatalog, contextCatalog);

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
    contextCatalog: { totalPacks: 0, completedCount: 0, packs: [] },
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
  assert.deepEqual(emptyProjected.props.subjects, []);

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
