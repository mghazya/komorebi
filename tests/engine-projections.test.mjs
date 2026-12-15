import test from 'node:test';
import assert from 'node:assert/strict';
import {
  newProfile,
  reviewForecast,
  studyHabitMilestones,
  dailyLessonPacing,
  srsTiers,
  stats,
} from '../engine.mjs';

const HOUR = 60 * 60 * 1000;

test('reviewForecast buckets active subjects across 24h boundaries and excludes >24h and Burned', () => {
  const now = 1_700_000_000_000;
  const profile = newProfile('Learner');
  profile.progress = {
    'rad:due-past': { stage: 1, availableAt: now - 5 * 60 * 1000 },
    'rad:due-exact': { stage: 2, availableAt: now },
    'kan:in-4h-edge': { stage: 3, availableAt: now + 4 * HOUR },
    'kan:in-4h-mid': { stage: 4, availableAt: now + 2 * HOUR },
    'voc:in-8h-edge': { stage: 5, availableAt: now + 8 * HOUR },
    'voc:later-edge': { stage: 6, availableAt: now + 24 * HOUR },
    'voc:tomorrow': { stage: 7, availableAt: now + 24 * HOUR + 1 },
    'kan:burned': { stage: 9, availableAt: now },
  };

  const forecast = reviewForecast(profile, now);
  assert.equal(forecast.active, 7);
  assert.deepEqual(forecast.buckets, [
    { label: 'Now', count: 2 },
    { label: 'In 4 hours', count: 2 },
    { label: 'In 8 hours', count: 1 },
    { label: 'Later today', count: 1 },
  ]);
});

test('studyHabitMilestones computes progression for 0 days, exact milestone hit, and >1000 days', () => {
  const now = new Date(2026, 9, 28, 12, 0, 0).getTime();

  const zeroProfile = newProfile('Zero');
  assert.deepEqual(studyHabitMilestones(zeroProfile, now), {
    count: 0,
    studiedToday: false,
    prevMilestone: 0,
    nextMilestone: 10,
    milestonePct: 0,
    daysLeft: 10,
  });

  const exactProfile = { ...newProfile('Exact'), daysStudied: 50, lastStudiedDate: '2026-10-28' };
  assert.deepEqual(studyHabitMilestones(exactProfile, now), {
    count: 50,
    studiedToday: true,
    prevMilestone: 50,
    nextMilestone: 75,
    milestonePct: 0,
    daysLeft: 25,
  });

  const overThousand = { ...newProfile('Veteran'), daysStudied: 1025 };
  assert.deepEqual(studyHabitMilestones(overThousand, now), {
    count: 1025,
    studiedToday: false,
    prevMilestone: 1000,
    nextMilestone: 1050,
    milestonePct: 50,
    daysLeft: 25,
  });

  const exactOverThousand = { ...newProfile('Legend'), daysStudied: 1050 };
  assert.deepEqual(studyHabitMilestones(exactOverThousand, now), {
    count: 1050,
    studiedToday: false,
    prevMilestone: 1050,
    nextMilestone: 1100,
    milestonePct: 0,
    daysLeft: 50,
  });
});

test('dailyLessonPacing handles target off, unmet, met, and reserve clamping', () => {
  const now = new Date(2026, 9, 28, 12, 0, 0).getTime();

  const offProfile = {
    ...newProfile('Off'),
    settings: { batchSize: 3, dailyLessonTarget: 0 },
    history: [{ type: 'lesson', at: now, itemIds: ['a', 'b'] }],
  };
  assert.deepEqual(dailyLessonPacing(offProfile, { lessons: 12 }, now), {
    dailyTarget: 0,
    doneToday: 2,
    targetMet: false,
    remainingToday: 12,
    displayLessons: 12,
    batchSize: 3,
    reserveCount: 12,
  });

  const unmetProfile = {
    ...newProfile('Unmet'),
    settings: { batchSize: 5, dailyLessonTarget: 10 },
    history: [{ type: 'lesson', at: now, itemIds: ['a', 'b', 'c'] }],
  };
  assert.deepEqual(dailyLessonPacing(unmetProfile, 4, now), {
    dailyTarget: 10,
    doneToday: 3,
    targetMet: false,
    remainingToday: 7,
    displayLessons: 4,
    batchSize: 5,
    reserveCount: 4,
  });

  const metProfile = {
    ...newProfile('Met'),
    settings: { batchSize: 10, dailyLessonTarget: 5 },
    history: [{ type: 'lesson', at: now, itemIds: ['a', 'b', 'c', 'd', 'e', 'f'] }],
  };
  assert.deepEqual(dailyLessonPacing(metProfile, { lessons: 20 }, now), {
    dailyTarget: 5,
    doneToday: 6,
    targetMet: true,
    remainingToday: 0,
    displayLessons: 0,
    batchSize: 10,
    reserveCount: 20,
  });
});

test('srsTiers derives Apprentice through Burned totals from stats().stages', () => {
  const now = 1_700_000_000_000;
  const subjects = [
    { id: 'r1', type: 'radical', level: 1, meaning: 'One', meanings: ['One'] },
    { id: 'r2', type: 'radical', level: 1, meaning: 'Two', meanings: ['Two'] },
    { id: 'r3', type: 'radical', level: 1, meaning: 'Three', meanings: ['Three'] },
    { id: 'k1', type: 'kanji', level: 1, meaning: 'K1', meanings: ['K1'], readings: ['a'], radicals: [] },
    { id: 'k2', type: 'kanji', level: 1, meaning: 'K2', meanings: ['K2'], readings: ['b'], radicals: [] },
    { id: 'v1', type: 'vocabulary', level: 1, meaning: 'V1', meanings: ['V1'], readings: ['c'], kanji: [] },
    { id: 'v2', type: 'vocabulary', level: 1, meaning: 'V2', meanings: ['V2'], readings: ['d'], kanji: [] },
  ];
  const profile = newProfile('Learner');
  profile.progress = {
    r1: { stage: 1, availableAt: now },
    r2: { stage: 4, availableAt: now },
    r3: { stage: 5, availableAt: now },
    k1: { stage: 6, availableAt: now },
    k2: { stage: 7, availableAt: now },
    v1: { stage: 8, availableAt: now },
    v2: { stage: 9, availableAt: null },
  };
  const s = stats(subjects, profile, now, { maxLevel: 1 });
  assert.deepEqual(srsTiers(s), [
    { name: 'Apprentice', count: 2 },
    { name: 'Guru', count: 2 },
    { name: 'Master', count: 1 },
    { name: 'Enlightened', count: 1 },
    { name: 'Burned', count: 1 },
  ]);
  assert.deepEqual(srsTiers([5, 1, 2, 0, 1, 3, 0, 2, 1, 4]), [
    { name: 'Apprentice', count: 4 },
    { name: 'Guru', count: 3 },
    { name: 'Master', count: 2 },
    { name: 'Enlightened', count: 1 },
    { name: 'Burned', count: 4 },
  ]);
});
