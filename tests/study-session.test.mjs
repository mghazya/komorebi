import test from 'node:test';
import assert from 'node:assert/strict';

import { createCurriculum } from '../curriculum.mjs';
import { createStudySession } from '../study-session.mjs';
import { newProfile } from '../engine.mjs';

const SAMPLE_ITEMS = [
  {
    id: 'rad-1',
    type: 'radical',
    level: 1,
    character: '一',
    meaning: 'Ground',
    meanings: ['Ground'],
    meaningMnemonic: 'One horizontal line on the ground.',
  },
  {
    id: 'kan-1',
    type: 'kanji',
    level: 1,
    character: '一',
    meaning: 'One',
    meanings: ['One', 'Single'],
    readings: ['いち'],
    meaningMnemonic: 'One line.',
    readingMnemonic: 'Ichi is one.',
  },
  {
    id: 'voc-1',
    type: 'vocabulary',
    level: 1,
    character: '一つ',
    meaning: 'One Thing',
    meanings: ['One Thing'],
    readings: ['ひとつ'],
    meaningMnemonic: 'One tsu is one thing.',
    readingMnemonic: 'Hitotsu means one thing.',
  },
];

function createMemoryReviewStore(initial = {}) {
  const map = new Map(Object.entries(initial));
  const writes = [];
  return {
    writes,
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      writes.push(['set', key, value]);
      map.set(key, String(value));
    },
    removeItem(key) {
      writes.push(['remove', key]);
      map.delete(key);
    },
  };
}

const SAVE_OK = Object.freeze({ ok: true, blocked: false, stale: false, notice: null });
const SAVE_STALE = Object.freeze({ ok: false, blocked: false, stale: true, notice: null });
const saveFail = (notice = null, { blocked = false } = {}) => ({ ok: false, blocked, stale: false, notice });

function makeHarness(overrides = {}) {
  let currentProfile = overrides.profile || newProfile('Learner', 'prof-1');
  const saveCalls = [];
  const reviewStore = overrides.reviewStore || createMemoryReviewStore();
  const changes = [];
  let nowValue = overrides.nowValue ?? 1_700_000_000_000;
  let currentCurriculum = overrides.curriculum || createCurriculum({
    subjects: overrides.items || SAMPLE_ITEMS,
    availableLevels: overrides.availableLevels || [1, 2],
    loadedLevels: overrides.loadedLevels || [1, 2],
  });

  const controller = createStudySession({
    getCurriculum: () => currentCurriculum,
    getProfile: () => currentProfile,
    saveProfile: overrides.saveProfile || (async (next) => {
      saveCalls.push(next);
      currentProfile = next;
      return SAVE_OK;
    }),
    reviewStore,
    onChange: (v) => changes.push(v),
    now: () => nowValue,
    random: overrides.random || (() => 0.42),
  });

  return {
    controller,
    getProfile: () => currentProfile,
    setProfile: (p) => { currentProfile = p; },
    setCurriculum: (c) => { currentCurriculum = c; },
    saveCalls,
    reviewStore,
    changes,
    advanceNow: (ms) => { nowValue += ms; },
  };
}

const OUTCOME_KEYS = [
  'ok',
  'view',
  'notice',
  'levelUnlocked',
  'retry',
  'blocked',
  'stale',
  'saveFailed',
  'sessionEmptied',
];

function assertUniformOutcome(outcome) {
  for (const key of OUTCOME_KEYS) {
    assert.ok(key in outcome, `Outcome missing key: ${key}`);
  }
}

test('createStudySession idle view, uniform outcomes, and Free Practice flow with zero SRS/store writes', async () => {
  const { controller, saveCalls, reviewStore } = makeHarness({
    items: [SAMPLE_ITEMS[1]], // kanji 一 (meaning + reading)
    random: () => 0.9, // keeps [meaning, reading] order deterministic
  });

  const idle = controller.view();
  assert.equal(idle.active, false);
  assert.equal(idle.busy, false);
  assert.equal(idle.resumableReview, null);

  // Empty pool returns uniform failed outcome
  const emptyStart = controller.start({ mode: 'practice', subjects: [] });
  assertUniformOutcome(emptyStart);
  assert.equal(emptyStart.ok, false);
  assert.ok(emptyStart.notice);

  // Start Free Practice with 1 kanji (meaning + reading)
  const started = controller.start({ mode: 'practice', filter: 'kanji', query: '' });
  assertUniformOutcome(started);
  assert.equal(started.ok, true);
  assert.equal(started.view.active, true);
  assert.equal(started.view.mode, 'practice');
  assert.equal(started.view.phase, 'quiz');
  assert.equal(started.view.progress.total, 2);
  assert.equal(started.view.kind, 'meaning');
  assert.ok(started.view.prompt);
  assert.ok(started.view.subtext);
  assert.ok(started.view.inputLabel);
  assert.equal(started.view.canShowInfo, false);
  assert.deepEqual(started.view.revealable, { meaning: false, reading: false });

  // Kana in meaning prompt triggers Retry without incrementing answers/mistakes or exposing canShowInfo
  const retryOut = await controller.submitAnswer({ answer: 'いち' });
  assertUniformOutcome(retryOut);
  assert.equal(retryOut.ok, true);
  assert.equal(retryOut.retry, true);
  assert.equal(retryOut.view.feedback.retry, true);
  assert.equal(retryOut.view.canShowInfo, false);
  assert.deepEqual(retryOut.view.revealable, { meaning: false, reading: false });
  assert.equal(retryOut.view.progress.answers, 0);
  assert.deepEqual(retryOut.view.hints, []);

  // toggleInfo must fail during retry
  const infoDuringRetry = controller.toggleInfo();
  assertUniformOutcome(infoDuringRetry);
  assert.equal(infoDuringRetry.ok, false);

  // Submit meaning with a small typo ('Singel' for 'Single')
  const typoOut = await controller.submitAnswer({ answer: 'Singel' });
  assertUniformOutcome(typoOut);
  assert.equal(typoOut.ok, true);
  assert.equal(typoOut.retry, false);
  assert.equal(typoOut.view.feedback.correct, true);
  assert.equal(typoOut.view.feedback.typo, true);
  assert.equal(typoOut.view.feedback.summary, 'Accepted as “Single” · One');
  assert.equal(typoOut.view.canShowInfo, true);
  // Reading is still waiting in queue, so reading must NOT be revealable yet
  assert.equal(typoOut.view.revealable.meaning, true);
  assert.equal(typoOut.view.revealable.reading, false);
  assert.deepEqual(typoOut.view.hints, [
    'Check your spelling: Correct spelling is “Single”.',
  ]);

  // Toggle info open and closed
  const openInfo = controller.toggleInfo();
  assert.equal(openInfo.ok, true);
  assert.equal(openInfo.view.infoOpen, true);
  const closeInfo = controller.toggleInfo();
  assert.equal(closeInfo.ok, true);
  assert.equal(closeInfo.view.infoOpen, false);

  const cont1 = await controller.continueAnswer();
  assert.equal(cont1.ok, true);
  assert.equal(cont1.view.kind, 'reading');

  // Test Retry on reading with alternative kunyomi 'ひと'
  const readingRetry = await controller.submitAnswer({ answer: 'ひと' });
  assert.equal(readingRetry.retry, true);
  assert.equal(readingRetry.view.canShowInfo, false);
  assert.equal(readingRetry.view.progress.answers, 1);

  // Submit correct reading in romaji ('ichi' -> converted to 'いち')
  const readingOk = await controller.submitAnswer({ answer: 'ichi' });
  assert.equal(readingOk.ok, true);
  assert.equal(readingOk.retry, false);
  assert.equal(readingOk.view.feedback.correct, true);
  // Both parts now tested -> both revealable
  assert.equal(readingOk.view.revealable.meaning, true);
  assert.equal(readingOk.view.revealable.reading, true);

  const cont2 = await controller.continueAnswer();
  assert.equal(cont2.ok, true);
  assert.equal(cont2.view.phase, 'done');
  assert.equal(cont2.view.progress.finishedCount, 1);

  assert.equal(saveCalls.length, 0, 'Free Practice must never call saveProfile');
  assert.equal(reviewStore.writes.length, 0, 'Free Practice must never write to reviewStore');
});

test('Free Practice unknown/incorrect answers re-queue and filter/search selects matching pool', async () => {
  const { controller } = makeHarness();
  const started = controller.start({ mode: 'practice', filter: 'vocabulary', query: 'One Thing' });
  assert.equal(started.ok, true);
  assert.equal(started.view.progress.selectedCount, 1);
  assert.equal(started.view.item.id, 'voc-1');

  // Answer unknown on first question -> re-queued
  const miss = await controller.submitAnswer({ unknown: true });
  assert.equal(miss.ok, true);
  assert.equal(miss.view.feedback.correct, false);
  assert.equal(miss.view.canShowInfo, true);
  assert.equal(miss.view.progress.answers, 1);

  const cont = await controller.continueAnswer();
  assert.equal(cont.ok, true);
  // Both questions remain in queue (1 was re-queued)
  assert.equal(cont.view.progress.remaining, 2);
  assert.equal(cont.view.phase, 'quiz');
});

test('Async-save guard enforces busy lock, stale-save/session discard, active-save token, and rollback on failure', async () => {
  const resolvers = [];
  let saveMode = 'pending';
  const h = makeHarness({
    saveProfile: () => {
      if (saveMode === 'fail') return Promise.resolve(saveFail());
      if (saveMode === 'blocked') return Promise.resolve(saveFail('Resolve cloud sync first.', { blocked: true }));
      if (saveMode === 'reject') return Promise.reject(new Error('network down'));
      return new Promise((resolve) => {
        resolvers.push(resolve);
      });
    },
  });

  // reset() is removed; forced leave replaces it
  assert.equal('reset' in h.controller, false);

  // Start a Free Practice session first so we can verify snapshot preservation on save failure
  h.controller.start({ mode: 'practice', subjects: [SAMPLE_ITEMS[0]] });
  assert.equal(h.controller.view().active, true);

  // 1. Concurrent busy lock while save is pending
  const pendingSave = h.controller.markKnown('rad-1');
  assert.equal(h.controller.view().busy, true);

  const blockedSubmit = await h.controller.submitAnswer({ answer: 'Ground' });
  assert.equal(blockedSubmit.ok, false);
  assert.equal(blockedSubmit.blocked, true);

  const blockedStart = h.controller.start({ mode: 'practice', subjects: [SAMPLE_ITEMS[0]] });
  assert.equal(blockedStart.ok, false);
  assert.equal(blockedStart.blocked, true);

  const blockedLeave = h.controller.leave();
  assert.equal(blockedLeave.ok, false);
  assert.equal(blockedLeave.blocked, true);

  const blockedToggleInfo = h.controller.toggleInfo();
  assert.equal(blockedToggleInfo.ok, false);
  assert.equal(blockedToggleInfo.blocked, true);

  const blockedDismiss = h.controller.dismissMilestone();
  assert.equal(blockedDismiss.ok, false);
  assert.equal(blockedDismiss.blocked, true);

  // 2. Stale outcome discards silently without rollback, notice, or extra onChange
  const changesBeforeStale = h.changes.length;
  resolvers.shift()(SAVE_STALE);
  const staleOutcomeOut = await pendingSave;
  assertUniformOutcome(staleOutcomeOut);
  assert.equal(staleOutcomeOut.ok, false);
  assert.equal(staleOutcomeOut.stale, true);
  assert.equal(staleOutcomeOut.blocked, false);
  assert.equal(staleOutcomeOut.saveFailed, false);
  assert.equal(staleOutcomeOut.notice, null);
  assert.equal(h.controller.view().busy, false);
  assert.equal(h.controller.view().active, true);
  assert.equal(h.changes.length, changesBeforeStale, 'stale save must not fire extra onChange');

  // 3. Stale-session discard when leave({ force: true }) is called mid-save,
  //    and active-save token ensures only the latest save releases busy
  const pending2 = h.controller.markKnown('rad-1');
  assert.equal(h.controller.view().busy, true);
  const forcedLeave = h.controller.leave({ force: true });
  assert.equal(forcedLeave.ok, true);
  assert.equal(h.controller.view().active, false);
  assert.equal(h.controller.view().busy, false);

  const pending3 = h.controller.markKnown('rad-1');
  assert.equal(h.controller.view().busy, true);

  const changesBeforeOldResolve = h.changes.length;
  resolvers.shift()(SAVE_OK);
  const staleLeaveOut = await pending2;
  assertUniformOutcome(staleLeaveOut);
  assert.equal(staleLeaveOut.ok, false);
  assert.equal(staleLeaveOut.stale, true);
  assert.equal(staleLeaveOut.notice, null);
  assert.equal(h.controller.view().busy, true, 'superseded save must not release busy for newer save');
  assert.equal(h.changes.length, changesBeforeOldResolve);

  resolvers.shift()(SAVE_OK);
  const latestOut = await pending3;
  assert.equal(latestOut.ok, true);
  assert.equal(h.controller.view().busy, false);

  // 4. Rollback on failed, blocked, and rejected saves
  h.controller.start({ mode: 'practice', subjects: [SAMPLE_ITEMS[0]] });
  await h.controller.submitAnswer({ answer: 'Ground' });
  const beforeFailView = h.controller.view();

  for (const mode of ['fail', 'blocked', 'reject']) {
    saveMode = mode;
    const failOut = await h.controller.markKnown('rad-1');
    assertUniformOutcome(failOut);
    assert.equal(failOut.ok, false);
    assert.equal(failOut.saveFailed, true);
    assert.equal(failOut.blocked, mode === 'blocked');
    assert.ok(failOut.notice);
    if (mode === 'blocked') {
      assert.equal(failOut.notice, 'Resolve cloud sync first.');
    }
    assert.equal(h.controller.view().busy, false);
    assert.equal(h.controller.view().phase, beforeFailView.phase);
    assert.equal(h.controller.view().progress.answers, beforeFailView.progress.answers);
    assert.equal(h.controller.view().feedback.correct, true);
  }
});

test('dismissMilestone is a no-op when no milestone is present', () => {
  const h = makeHarness();
  h.controller.start({ mode: 'practice', subjects: [SAMPLE_ITEMS[0]] });
  const beforeChanges = h.changes.length;
  const out = h.controller.dismissMilestone();
  assert.equal(out.ok, true);
  assert.equal(h.changes.length, beforeChanges);
});

test('Lesson start selects eligible unlocked subjects up to batchSize, navigates via stepLesson, and transitions to quiz', () => {
  // rad-1 (level 1 radical), kan-1 (level 1 kanji), voc-1 (level 1 vocab), plus a locked level-2 item
  const items = [
    ...SAMPLE_ITEMS,
    {
      id: 'rad-2',
      type: 'radical',
      level: 2,
      character: '二',
      meaning: 'Two',
      meanings: ['Two'],
    },
  ];
  const profile = newProfile('Learner', 'prof-1');
  profile.settings = { ...profile.settings, batchSize: 3 };
  // Make batchSize 3 so rad-1, kan-1, voc-1 are selected, and rad-2 (level 2) is excluded
  const h = makeHarness({ items, profile });

  const started = h.controller.start({ mode: 'lesson' });
  assertUniformOutcome(started);
  assert.equal(started.ok, true);
  assert.equal(started.view.active, true);
  assert.equal(started.view.mode, 'lesson');
  assert.equal(started.view.phase, 'learn');
  assert.equal(started.view.position, 0);
  assert.deepEqual(started.view.selected.map((i) => i.id), ['rad-1', 'kan-1', 'voc-1']);
  assert.equal(started.view.item.id, 'rad-1');
  assert.equal(started.view.tray.length, 3);
  assert.equal(started.view.tray[0].active, true);
  assert.equal(started.view.tray[0].completed, false);

  // 'prev' at position 0 is a no-op / fails cleanly
  const prevAtZero = h.controller.stepLesson('prev');
  assert.equal(prevAtZero.ok, false);
  assert.equal(h.controller.view().position, 0);

  // 'next' advances to position 1
  const next1 = h.controller.stepLesson('next');
  assert.equal(next1.ok, true);
  assert.equal(next1.view.position, 1);
  assert.equal(next1.view.item.id, 'kan-1');
  assert.equal(next1.view.tray[0].completed, true);
  assert.equal(next1.view.tray[1].active, true);

  // 'prev' returns to position 0
  const prev1 = h.controller.stepLesson('prev');
  assert.equal(prev1.ok, true);
  assert.equal(prev1.view.position, 0);
  assert.equal(prev1.view.item.id, 'rad-1');

  // Numeric tray jump to index 2
  const jump2 = h.controller.stepLesson(2);
  assert.equal(jump2.ok, true);
  assert.equal(jump2.view.position, 2);
  assert.equal(jump2.view.item.id, 'voc-1');

  // Out-of-bounds jump fails
  assert.equal(h.controller.stepLesson(99).ok, false);
  assert.equal(h.controller.stepLesson(-1).ok, false);

  // 'next' at last position transitions from learn to quiz with meaning/reading prompts
  const toQuiz = h.controller.stepLesson('next');
  assert.equal(toQuiz.ok, true);
  assert.equal(toQuiz.view.phase, 'quiz');
  // rad-1 (1) + kan-1 (2) + voc-1 (2) = 5 questions
  assert.equal(toQuiz.view.progress.total, 5);
  assert.ok(toQuiz.view.item);
  assert.ok(toQuiz.view.kind === 'meaning' || toQuiz.view.kind === 'reading');
  assert.ok(toQuiz.view.prompt);

  // stepLesson in quiz phase fails
  assert.equal(h.controller.stepLesson('next').ok, false);
});

test('Lesson completion enters saving phase synchronously, rolls back on failure, and discards stale saves', async () => {
  let resolveSave;
  let saveBehavior = 'pending';
  const savedProfiles = [];
  const h = makeHarness({
    items: [SAMPLE_ITEMS[0]], // rad-1 (meaning only)
    saveProfile: (next) => {
      if (saveBehavior === 'fail') return Promise.resolve(saveFail());
      if (saveBehavior === 'reject') return Promise.reject(new Error('offline'));
      if (saveBehavior === 'ok') {
        savedProfiles.push(next);
        return Promise.resolve(SAVE_OK);
      }
      return new Promise((resolve) => {
        resolveSave = (val) => {
          if (val?.ok) savedProfiles.push(next);
          resolve(val);
        };
      });
    },
  });

  h.controller.start({ mode: 'lesson' });
  h.controller.stepLesson('next'); // -> quiz
  assert.equal(h.controller.view().phase, 'quiz');

  await h.controller.submitAnswer({ answer: 'Ground' });
  assert.equal(h.controller.view().feedback.correct, true);

  // 1. Synchronous saving phase + onChange before saveProfile resolves
  const changesBefore = h.changes.length;
  const finishPromise = h.controller.continueAnswer();
  assert.equal(h.controller.view().phase, 'saving');
  assert.equal(h.controller.view().savingReason, 'lesson');
  assert.equal(h.controller.view().busy, true);
  assert.ok(h.changes.length > changesBefore);
  assert.equal(h.changes.at(-1).phase, 'saving');

  // 2. Rollback on failed save keeps session in quiz without losing batch progress
  resolveSave(saveFail());
  const failOut = await finishPromise;
  assert.equal(failOut.ok, false);
  assert.equal(failOut.saveFailed, true);
  assert.equal(h.controller.view().phase, 'quiz');
  assert.equal(h.controller.view().busy, false);
  assert.equal(h.controller.view().progress.remaining, 1);
  assert.equal(h.controller.view().feedback.correct, true);
  assert.deepEqual(h.controller.view().selected.map((i) => i.id), ['rad-1']);

  // 3. Retry after failure succeeds and persists startLearning
  saveBehavior = 'ok';
  const retryOut = await h.controller.continueAnswer();
  assert.equal(retryOut.ok, true);
  assert.equal(retryOut.levelUnlocked, null);
  assert.equal(retryOut.view.phase, 'done');
  assert.equal(retryOut.view.busy, false);
  assert.equal(savedProfiles.length, 1);
  assert.equal(savedProfiles[0].progress['rad-1'].stage, 1);

  // 4. Stale discard when forced leave happens mid-save (e.g. owner change)
  saveBehavior = 'pending';
  h.controller.start({ mode: 'lesson' });
  h.controller.stepLesson('next');
  await h.controller.submitAnswer({ answer: 'Ground' });
  const stalePromise = h.controller.continueAnswer();
  assert.equal(h.controller.view().phase, 'saving');

  const changesBeforeLeave = h.changes.length;
  h.controller.leave({ force: true });
  assert.equal(h.changes.length, changesBeforeLeave + 1, 'forced leave must notify onChange');
  const changesAfterLeave = h.changes.length;
  resolveSave(SAVE_OK);
  const staleOut = await stalePromise;
  assertUniformOutcome(staleOut);
  assert.equal(staleOut.ok, false);
  assert.equal(staleOut.stale, true);
  assert.equal(staleOut.notice, null);
  assert.equal(h.controller.view().active, false);
  assert.equal(h.controller.view().busy, false);
  assert.equal(h.changes.length, changesAfterLeave);
});

test('markKnown reports levelUnlocked, rejects already-Guru+, and removes/clamps/empties mid-Lesson batch', async () => {
  // 1. Standalone markKnown unlocking Level 2
  const items = [
    ...SAMPLE_ITEMS,
    { id: 'rad-2', type: 'radical', level: 2, character: '二', meaning: 'Two', meanings: ['Two'] },
  ];
  let shouldFail = false;
  const h = makeHarness({
    items,
    saveProfile: async (next) => {
      if (shouldFail) return saveFail();
      h.setProfile(next);
      return SAVE_OK;
    },
  });

  // Mark kan-1 (the only level-1 kanji) as Guru -> unlocks level 2
  const unlockOut = await h.controller.markKnown('kan-1');
  assertUniformOutcome(unlockOut);
  assert.equal(unlockOut.ok, true);
  assert.equal(unlockOut.levelUnlocked, 2);
  assert.equal(h.getProfile().progress['kan-1'].stage, 5);

  // Calling markKnown again on kan-1 returns already-known notice
  const alreadyOut = await h.controller.markKnown('kan-1');
  assert.equal(alreadyOut.ok, false);
  assert.match(alreadyOut.notice, /Already at Guru/i);

  // 2. Mid-Lesson learn-phase markKnown
  const h2 = makeHarness({
    items: SAMPLE_ITEMS,
    saveProfile: async (next) => {
      if (shouldFail) return saveFail();
      h2.setProfile(next);
      return SAVE_OK;
    },
  });
  h2.controller.start({ mode: 'lesson' });
  h2.controller.stepLesson('next'); // position 1 -> kan-1
  assert.equal(h2.controller.view().position, 1);
  assert.deepEqual(h2.controller.view().selected.map((i) => i.id), ['rad-1', 'kan-1', 'voc-1']);

  // Failed save leaves selected and position untouched
  shouldFail = true;
  const failOut = await h2.controller.markKnown('rad-1');
  assert.equal(failOut.ok, false);
  assert.equal(failOut.saveFailed, true);
  assert.deepEqual(h2.controller.view().selected.map((i) => i.id), ['rad-1', 'kan-1', 'voc-1']);
  assert.equal(h2.controller.view().position, 1);

  // Removing item before position decrements position
  shouldFail = false;
  const rmBefore = await h2.controller.markKnown('rad-1');
  assert.equal(rmBefore.ok, true);
  assert.equal(rmBefore.sessionEmptied, false);
  assert.deepEqual(rmBefore.view.selected.map((i) => i.id), ['kan-1', 'voc-1']);
  assert.equal(rmBefore.view.position, 0);
  assert.equal(rmBefore.view.item.id, 'kan-1');

  // Removing item after position keeps position
  const rmAfter = await h2.controller.markKnown('voc-1');
  assert.equal(rmAfter.ok, true);
  assert.equal(rmAfter.sessionEmptied, false);
  assert.deepEqual(rmAfter.view.selected.map((i) => i.id), ['kan-1']);
  assert.equal(rmAfter.view.position, 0);

  // Removing last remaining item closes session with sessionEmptied: true
  const rmLast = await h2.controller.markKnown('kan-1');
  assert.equal(rmLast.ok, true);
  assert.equal(rmLast.sessionEmptied, true);
  assert.equal(rmLast.view.active, false);
  assert.match(rmLast.notice, /No lessons left/i);
});

function makeDueProgress(stage, offsetMs, nowVal) {
  return {
    stage,
    availableAt: nowVal - offsetMs,
    startedAt: nowVal - 100_000,
    lastReviewedAt: null,
    correctReviews: stage,
    incorrectReviews: 0,
    passedAt: stage >= 5 ? nowVal - 50_000 : null,
  };
}

test('Review start batches by reviewBatchSize, caps active pool at 10, and refills from unstarted as subjects complete', async () => {
  const nowVal = 1_700_000_000_000;
  // Create 21 due radicals (r-0 .. r-20) + 1 future radical (r-future)
  const items = Array.from({ length: 21 }, (_, i) => ({
    id: `r-${i}`,
    type: 'radical',
    level: 1,
    character: `字${i}`,
    meaning: `Mean${i}`,
    meanings: [`Mean${i}`],
  }));
  items.push({
    id: 'r-future',
    type: 'radical',
    level: 1,
    character: '未',
    meaning: 'Future',
    meanings: ['Future'],
  });

  const profile = newProfile('Learner', 'prof-1');
  profile.settings = { ...profile.settings, reviewBatchSize: 20 };
  for (let i = 0; i < 21; i++) {
    profile.progress[`r-${i}`] = makeDueProgress(1, (21 - i) * 1000, nowVal);
  }
  profile.progress['r-future'] = makeDueProgress(1, -60_000, nowVal);

  const h = makeHarness({ items, profile, nowValue: nowVal });

  // Starting with 0 due subjects returns ok: false with caught-up notice
  const noDueProfile = newProfile('Empty', 'prof-empty');
  const hEmpty = makeHarness({ items, profile: noDueProfile, nowValue: nowVal });
  const emptyReview = hEmpty.controller.start({ mode: 'review' });
  assertUniformOutcome(emptyReview);
  assert.equal(emptyReview.ok, false);
  assert.match(emptyReview.notice, /caught up/i);

  // Start review: reviewBatchSize=20 selects r-0..r-19 (excludes r-20 and r-future)
  const started = h.controller.start({ mode: 'review' });
  assertUniformOutcome(started);
  assert.equal(started.ok, true);
  assert.equal(started.view.mode, 'review');
  assert.equal(started.view.phase, 'quiz');
  assert.equal(started.view.progress.selectedCount, 20);
  assert.deepEqual(
    started.view.selected.map((i) => i.id),
    Array.from({ length: 20 }, (_, i) => `r-${i}`),
  );
  // Active pool is capped at 10 subjects (each radical has 1 question)
  assert.equal(started.view.progress.remaining, 10);
  assert.equal(started.view.wrapUp.available, true);

  // Complete all 20 subjects one by one; as each finishes, unstarted refills the active pool
  let seenIds = new Set();
  for (let step = 0; step < 20; step++) {
    const cur = h.controller.view();
    assert.equal(cur.phase, 'quiz');
    seenIds.add(cur.item.id);
    const sub = await h.controller.submitAnswer({ answer: cur.item.meaning });
    assert.equal(sub.ok, true);
    const cont = await h.controller.continueAnswer();
    assert.equal(cont.ok, true);
    if (step < 10) {
      // While unstarted has subjects, remaining stays 10
      assert.equal(cont.view.progress.remaining, 10);
      assert.equal(cont.view.progress.finishedCount, step + 1);
      assert.equal(cont.view.wrapUp.available, step < 9);
    }
  }

  assert.equal(h.controller.view().phase, 'done');
  assert.equal(h.controller.view().progress.finishedCount, 20);
  assert.equal(seenIds.size, 20);
  assert.ok(seenIds.has('r-19'), '20th subject r-19 was refilled from unstarted');
  assert.ok(!seenIds.has('r-20'), '21st subject r-20 was excluded by reviewBatchSize=20');
  assert.ok(!seenIds.has('r-future'), 'non-due subject r-future was excluded');
});

test('Review saves atomically per Subject on final correct part, ignores Retry, and rolls back on failure', async () => {
  const nowVal = 1_700_000_000_000;
  const items = [
    SAMPLE_ITEMS[1], // kan-1 (level 1 kanji, meaning + reading)
    { id: 'rad-2', type: 'radical', level: 2, character: '二', meaning: 'Two', meanings: ['Two'] },
  ];
  const profile = newProfile('Learner', 'prof-1');
  profile.progress['kan-1'] = makeDueProgress(4, 1000, nowVal);

  let saveMode = 'ok';
  const saveCalls = [];
  const h = makeHarness({
    items,
    profile,
    nowValue: nowVal,
    saveProfile: async (next) => {
      if (saveMode === 'fail') return saveFail();
      if (saveMode === 'blocked') return saveFail('Resolve cloud sync first.', { blocked: true });
      if (saveMode === 'reject') throw new Error('network error');
      saveCalls.push(next);
      h.setProfile(next);
      return SAVE_OK;
    },
  });

  const started = h.controller.start({ mode: 'review' });
  assert.equal(started.ok, true);
  assert.equal(started.view.progress.remaining, 2);

  // Part 1: trigger Retry first, then answer correctly (must NOT save yet)
  const kind1 = h.controller.view().kind;
  const retry1 = await h.controller.submitAnswer({ answer: kind1 === 'meaning' ? 'いち' : 'ひと' });
  assert.equal(retry1.retry, true);
  assert.equal(retry1.view.progress.answers, 0);
  assert.equal(saveCalls.length, 0);

  const ans1 = await h.controller.submitAnswer({ answer: kind1 === 'meaning' ? 'One' : 'ichi' });
  assert.equal(ans1.ok, true);
  assert.equal(ans1.view.feedback.correct, true);
  assert.equal(ans1.view.progress.answers, 1);
  assert.equal(ans1.view.progress.finishedCount, 0);
  assert.equal(saveCalls.length, 0, 'must not save before final queued part');

  await h.controller.continueAnswer();
  const kind2 = h.controller.view().kind;
  assert.notEqual(kind2, kind1);

  // Part 2: Retry must not increment answers or trigger save
  const retry2 = await h.controller.submitAnswer({ answer: kind2 === 'meaning' ? 'いち' : 'ひと' });
  assert.equal(retry2.retry, true);
  assert.equal(retry2.view.progress.answers, 1);
  assert.equal(saveCalls.length, 0);

  // Save failures ('fail', 'blocked', 'reject') roll back answers/correct/feedback/finished/queue
  const finalAnswer = kind2 === 'meaning' ? 'One' : 'ichi';
  for (const mode of ['fail', 'blocked', 'reject']) {
    saveMode = mode;
    const failOut = await h.controller.submitAnswer({ answer: finalAnswer });
    assert.equal(failOut.ok, false);
    assert.equal(failOut.saveFailed, true);
    assert.ok(failOut.notice);
    assert.equal(failOut.view.progress.answers, 1);
    assert.equal(failOut.view.progress.correct, 1);
    assert.equal(failOut.view.progress.finishedCount, 0);
    assert.equal(failOut.view.progress.remaining, 1);
    assert.equal(Boolean(failOut.view.feedback && !failOut.view.feedback.retry), false);
    assert.equal(saveCalls.length, 0);
  }

  // Now allow save to succeed: saves completeReview + recordLevelUnlock (level 2 unlocked)
  saveMode = 'ok';
  const okOut = await h.controller.submitAnswer({ answer: finalAnswer });
  assert.equal(okOut.ok, true);
  assert.equal(okOut.levelUnlocked, 2);
  assert.equal(okOut.view.progress.answers, 2);
  assert.equal(okOut.view.progress.correct, 2);
  assert.equal(okOut.view.progress.finishedCount, 1);
  assert.equal(saveCalls.length, 1);
  assert.equal(h.getProfile().progress['kan-1'].stage, 5);
  assert.equal(h.getProfile().unlockedLevel, 2);

  const doneOut = await h.controller.continueAnswer();
  assert.equal(doneOut.ok, true);
  assert.equal(doneOut.view.phase, 'done');
});

test('Review discards stale async save completions on stale outcome or forced exit without crashing', async () => {
  const nowVal = 1_700_000_000_000;
  const items = [SAMPLE_ITEMS[0]]; // rad-1
  const profile1 = newProfile('Learner 1', 'prof-1');
  profile1.progress['rad-1'] = makeDueProgress(1, 1000, nowVal);

  let resolveSave;
  const h = makeHarness({
    items,
    profile: profile1,
    nowValue: nowVal,
    saveProfile: () => new Promise((resolve) => {
      resolveSave = resolve;
    }),
  });

  // 1. Stale save outcome mid-save: discards silently without rollback, notice, or extra onChange
  h.controller.start({ mode: 'review' });
  const pending1 = h.controller.submitAnswer({ answer: 'Ground' });
  assert.equal(h.controller.view().busy, true);

  const changesBeforeStale = h.changes.length;
  resolveSave(SAVE_STALE);
  const staleSwitchOut = await pending1;
  assertUniformOutcome(staleSwitchOut);
  assert.equal(staleSwitchOut.ok, false);
  assert.equal(staleSwitchOut.stale, true);
  assert.equal(staleSwitchOut.notice, null);
  assert.equal(staleSwitchOut.saveFailed, false);
  assert.equal(h.controller.view().busy, false);
  assert.equal(h.controller.view().feedback.correct, true, 'stale save must not roll back session state');
  assert.equal(h.changes.length, changesBeforeStale, 'stale save must not send extra change notification');

  // 2. Forced leave mid-save (even if save fails after leaving)
  const profile3 = newProfile('Learner 3', 'prof-3');
  profile3.progress['rad-1'] = makeDueProgress(1, 1000, nowVal);
  h.setProfile(profile3);
  h.controller.leave({ force: true });
  h.controller.start({ mode: 'review' });
  const pending2 = h.controller.submitAnswer({ answer: 'Ground' });
  assert.equal(h.controller.view().busy, true);

  const forcedLeave = h.controller.leave({ force: true });
  assert.equal(forcedLeave.ok, true);
  assert.equal(h.controller.view().active, false);
  assert.equal(h.controller.view().busy, false);

  // Even when save fails after session was cleared, it must discard cleanly without crashing
  const changesBeforeFailResolve = h.changes.length;
  resolveSave(saveFail('Ignored failure'));
  const staleLeaveOut = await pending2;
  assertUniformOutcome(staleLeaveOut);
  assert.equal(staleLeaveOut.ok, false);
  assert.equal(staleLeaveOut.stale, true);
  assert.equal(staleLeaveOut.notice, null);
  assert.equal(h.controller.view().active, false);
  assert.equal(h.controller.view().busy, false);
  assert.equal(h.changes.length, changesBeforeFailResolve);
});

test('Review detects milestones (stages 5, 7, 8, 9 up or down) on view() and Outcome, and dismissMilestone notifies onChange', async () => {
  const nowVal = 1_700_000_000_000;
  const items = [
    { id: 'r-guru', type: 'radical', level: 1, character: '一', meaning: 'One', meanings: ['One'] },
    { id: 'r-master', type: 'radical', level: 1, character: '二', meaning: 'Two', meanings: ['Two'] },
    { id: 'r-enlight', type: 'radical', level: 1, character: '三', meaning: 'Three', meanings: ['Three'] },
    { id: 'r-burn', type: 'radical', level: 1, character: '四', meaning: 'Four', meanings: ['Four'] },
    { id: 'r-down', type: 'radical', level: 1, character: '五', meaning: 'Five', meanings: ['Five'] },
    { id: 'r-non', type: 'radical', level: 1, character: '六', meaning: 'Six', meanings: ['Six'] },
  ];
  const profile = newProfile('Learner', 'prof-1');
  profile.progress = {
    'r-guru': makeDueProgress(4, 6000, nowVal),     // 4 -> 5 (Guru I, up)
    'r-master': makeDueProgress(6, 5000, nowVal),   // 6 -> 7 (Master, up)
    'r-enlight': makeDueProgress(7, 4000, nowVal),  // 7 -> 8 (Enlightened, up)
    'r-burn': makeDueProgress(8, 3000, nowVal),     // 8 -> 9 (Burned, up)
    'r-down': makeDueProgress(5, 2000, nowVal),     // miss -> 3 (Apprentice III, down from Guru I)
    'r-non': makeDueProgress(1, 1000, nowVal),      // 1 -> 2 (no milestone)
  };

  const h = makeHarness({ items, profile, nowValue: nowVal });
  h.controller.start({ mode: 'review' });

  const expectedUp = {
    'r-guru': { stageBefore: 4, stageAfter: 5, stageName: 'Guru I', stageBeforeName: 'Apprentice IV' },
    'r-master': { stageBefore: 6, stageAfter: 7, stageName: 'Master', stageBeforeName: 'Guru II' },
    'r-enlight': { stageBefore: 7, stageAfter: 8, stageName: 'Enlightened', stageBeforeName: 'Master' },
    'r-burn': { stageBefore: 8, stageAfter: 9, stageName: 'Burned', stageBeforeName: 'Enlightened' },
  };

  // Process all 6 subjects in queue order
  let missedDownOnce = false;
  while (h.controller.view().phase === 'quiz') {
    const cur = h.controller.view().item;
    if (cur.id === 'r-down' && !missedDownOnce) {
      missedDownOnce = true;
      // Miss once, then answer correctly on retry-queue pass
      const missOut = await h.controller.submitAnswer({ unknown: true });
      assert.equal(missOut.milestone, null);
      await h.controller.continueAnswer();
      continue;
    }

    const changesBefore = h.changes.length;
    const subOut = await h.controller.submitAnswer({ answer: cur.meaning });
    assertUniformOutcome(subOut);
    assert.equal(subOut.ok, true);

    if (expectedUp[cur.id]) {
      const exp = expectedUp[cur.id];
      assert.ok(subOut.milestone, `expected milestone for ${cur.id}`);
      assert.equal(subOut.milestone.direction, 'up');
      assert.equal(subOut.milestone.stageBefore, exp.stageBefore);
      assert.equal(subOut.milestone.stageAfter, exp.stageAfter);
      assert.equal(subOut.milestone.stageName, exp.stageName);
      assert.equal(subOut.milestone.stageBeforeName, exp.stageBeforeName);
      assert.equal(subOut.milestone.item.id, cur.id);
      assert.deepEqual(subOut.view.milestone, subOut.milestone);

      // dismissMilestone clears it and notifies onChange
      const beforeDismissChanges = h.changes.length;
      const dismissOut = h.controller.dismissMilestone();
      assert.equal(dismissOut.ok, true);
      assert.equal(dismissOut.view.milestone, null);
      assert.equal(h.controller.view().milestone, null);
      assert.equal(h.changes.length, beforeDismissChanges + 1, 'dismissMilestone must trigger onChange');
    } else if (cur.id === 'r-non') {
      assert.equal(subOut.milestone, null);
      assert.equal(subOut.view.milestone, null);
    }

    // Wait: r-down after being missed once returns later in the queue!
    await h.controller.continueAnswer();
    assert.equal(h.controller.view().milestone, null);
    assert.ok(h.changes.length >= changesBefore);
  }

  // Verify r-down was demoted from 5 to 3 and we can also test down milestone explicitly
  assert.equal(h.getProfile().progress['r-down'].stage, 3);

  // Explicit single-subject test for down milestone (stage 5 -> 3)
  const pDown = newProfile('Down', 'prof-down');
  pDown.progress['r-down'] = makeDueProgress(5, 1000, nowVal);
  const hDown = makeHarness({ items: [items[4]], profile: pDown, nowValue: nowVal });
  hDown.controller.start({ mode: 'review' });
  await hDown.controller.submitAnswer({ unknown: true });
  await hDown.controller.continueAnswer();
  const downOut = await hDown.controller.submitAnswer({ answer: 'Five' });
  assert.ok(downOut.milestone);
  assert.equal(downOut.milestone.direction, 'down');
  assert.equal(downOut.milestone.stageBefore, 5);
  assert.equal(downOut.milestone.stageAfter, 3);
  assert.equal(downOut.milestone.stageName, 'Apprentice III');
  assert.equal(downOut.milestone.stageBeforeName, 'Guru I');
  assert.deepEqual(downOut.view.milestone, downOut.milestone);
});

test('toggleWrapUp reversibly pauses unstarted Review subjects and restores them on cancel', async () => {
  const nowVal = 1_700_000_000_000;
  const items = Array.from({ length: 14 }, (_, idx) => ({
    id: `rad-${idx + 1}`,
    type: 'radical',
    level: 1,
    character: String.fromCharCode(0x4e00 + idx),
    meaning: `Rad${idx + 1}`,
    meanings: [`Rad${idx + 1}`],
    meaningMnemonic: 'Mnemonic',
  }));
  const profile = newProfile('Wrap', 'prof-wrap');
  for (const item of items) {
    profile.progress[item.id] = makeDueProgress(1, 1000, nowVal);
  }
  const h = makeHarness({ items, profile, nowValue: nowVal });

  // Idle toggleWrapUp fails cleanly
  const idleOut = h.controller.toggleWrapUp();
  assertUniformOutcome(idleOut);
  assert.equal(idleOut.ok, false);

  const started = h.controller.start({ mode: 'review', batchSize: 0 });
  assert.equal(started.ok, true);
  assert.equal(started.view.selected.length, 14);
  assert.equal(started.view.wrapUp.available, true);
  assert.equal(started.view.wrapUp.active, false);
  assert.equal(started.view.wrapUp.pausedCount, 0);

  // Toggle on -> 4 unstarted moved to paused, selected shrinks to 10
  const wrapOn = h.controller.toggleWrapUp();
  assertUniformOutcome(wrapOn);
  assert.equal(wrapOn.ok, true);
  assert.equal(wrapOn.view.wrapUp.active, true);
  assert.equal(wrapOn.view.wrapUp.available, true);
  assert.equal(wrapOn.view.wrapUp.pausedCount, 4);
  assert.equal(wrapOn.view.selected.length, 10);

  // Toggle off -> restores all 14
  const wrapOff = h.controller.toggleWrapUp();
  assert.equal(wrapOff.ok, true);
  assert.equal(wrapOff.view.wrapUp.active, false);
  assert.equal(wrapOff.view.wrapUp.pausedCount, 0);
  assert.equal(wrapOff.view.selected.length, 14);

  // Toggle on again and finish the 10 active subjects -> session completes without refilling the 4 paused
  h.controller.toggleWrapUp();
  for (let i = 0; i < 10; i++) {
    const cur = h.controller.view().item;
    await h.controller.submitAnswer({ answer: cur.meaning });
    await h.controller.continueAnswer();
  }
  const doneView = h.controller.view();
  assert.equal(doneView.phase, 'done');
  assert.equal(doneView.completion.finishedCount, 10);
});

test('reviewStore checkpoint, resumableReview summary, and corrupt/invalid record eviction', () => {
  const nowVal = 1_700_000_000_000;
  const items = Array.from({ length: 12 }, (_, idx) => ({
    id: `rad-${idx + 1}`,
    type: 'radical',
    level: 1,
    character: String.fromCharCode(0x4e00 + idx),
    meaning: `Rad${idx + 1}`,
    meanings: [`Rad${idx + 1}`],
    meaningMnemonic: 'Mnemonic',
  }));
  const profile = newProfile('Store', 'prof-store');
  for (const item of items) {
    profile.progress[item.id] = makeDueProgress(1, 1000, nowVal);
  }

  // 1. Corrupt / empty / wrong-profile / missing-subject records are silently evicted on read
  const key = 'komorebi.review-session.prof-store';
  const badRecords = [
    '{not-valid-json',
    '',
    JSON.stringify({ profileId: 'other-prof', selectedIds: ['rad-1'], queue: [{ id: 'rad-1', kind: 'meaning' }] }),
    JSON.stringify({ profileId: 'prof-store', selectedIds: ['rad-1'], queue: [] }),
    JSON.stringify({ profileId: 'prof-store', selectedIds: ['missing-id'], queue: [{ id: 'missing-id', kind: 'meaning' }] }),
  ];

  for (const bad of badRecords) {
    const store = createMemoryReviewStore({ [key]: bad });
    const hBad = makeHarness({ items, profile, reviewStore: store, nowValue: nowVal });
    const idle = hBad.controller.view();
    assert.equal(idle.active, false);
    assert.equal(idle.resumableReview, null);
    assert.equal(store.getItem(key), null, `Expected invalid record to be evicted: ${bad}`);
  }

  // 2. Active review checkpoints schema with pausedIds when wrapping up, and idle view exposes resumableReview
  const store = createMemoryReviewStore();
  const h = makeHarness({ items, profile, reviewStore: store, nowValue: nowVal });

  // Idle checkpoint returns ok: false
  assert.equal(h.controller.checkpoint().ok, false);

  h.controller.start({ mode: 'review', batchSize: 0 });
  h.controller.toggleWrapUp();
  const cpOut = h.controller.checkpoint();
  assertUniformOutcome(cpOut);
  assert.equal(cpOut.ok, true);

  const savedRaw = store.getItem(key);
  assert.ok(savedRaw, 'Expected checkpoint to persist to reviewStore');
  const saved = JSON.parse(savedRaw);
  assert.equal(saved.profileId, 'prof-store');
  assert.equal(saved.wrappingUp, true);
  assert.equal(saved.selectedIds.length, 10);
  assert.equal(saved.unstartedIds.length, 0);
  assert.equal(saved.pausedIds.length, 2);
  assert.equal(saved.queue.length, 10);
  assert.equal(saved.totalQuestions, 10);
  assert.equal(saved.startedAt, nowVal);

  // Forced leave leaves reviewStore intact and idle view exposes resumableReview
  h.controller.leave({ force: true });
  const idle = h.controller.view();
  assert.equal(idle.active, false);
  assert.deepEqual(idle.resumableReview, {
    remainingCount: 10,
    startedAt: nowVal,
    wrappingUp: true,
  });
});

test('Review auto-resumes legacy records without pausedIds and round-trips pausedIds across leave/resume', async () => {
  const nowVal = 1_700_000_000_000;
  const items = Array.from({ length: 13 }, (_, idx) => ({
    id: `rad-${idx + 1}`,
    type: 'radical',
    level: 1,
    character: String.fromCharCode(0x4e00 + idx),
    meaning: `Rad${idx + 1}`,
    meanings: [`Rad${idx + 1}`],
    meaningMnemonic: 'Mnemonic',
  }));
  const profile = newProfile('Resume', 'prof-resume');
  for (const item of items) {
    profile.progress[item.id] = makeDueProgress(1, 1000, nowVal);
  }
  const key = 'komorebi.review-session.prof-resume';

  // 1. Legacy record without pausedIds hydrates cleanly
  const legacyRecord = {
    profileId: 'prof-resume',
    selectedIds: ['rad-1', 'rad-2', 'rad-3'],
    unstartedIds: ['rad-3'],
    activeIds: ['rad-1', 'rad-2'],
    queue: [{ id: 'rad-2', kind: 'meaning' }],
    mistakes: { 'rad-1': 1 },
    finished: ['rad-1'],
    answers: 2,
    correct: 1,
    startedAt: nowVal - 5000,
    wrappingUp: false,
    totalQuestions: 3,
  };
  const legacyStore = createMemoryReviewStore({ [key]: JSON.stringify(legacyRecord) });
  const hLegacy = makeHarness({ items, profile, reviewStore: legacyStore, nowValue: nowVal });
  const resumedLegacy = hLegacy.controller.start({ mode: 'review' });
  assert.equal(resumedLegacy.ok, true);
  assert.equal(resumedLegacy.view.item.id, 'rad-2');
  assert.equal(resumedLegacy.view.progress.finishedCount, 1);
  assert.equal(resumedLegacy.view.progress.answers, 2);
  assert.equal(resumedLegacy.view.progress.correct, 1);
  assert.equal(resumedLegacy.view.wrapUp.pausedCount, 0);
  assert.equal(resumedLegacy.view.wrapUp.available, true);

  // Starting with resume: false ignores stored record and starts fresh
  hLegacy.controller.leave();
  const fresh = hLegacy.controller.start({ mode: 'review', resume: false, batchSize: 0 });
  assert.equal(fresh.ok, true);
  assert.equal(fresh.view.selected.length, 13);

  // 2. Full pausedIds round-trip across leave() and resume
  const store = createMemoryReviewStore();
  const h = makeHarness({ items, profile, reviewStore: store, nowValue: nowVal });
  h.controller.start({ mode: 'review', batchSize: 0 });
  h.controller.toggleWrapUp();
  const firstItem = h.controller.view().item;
  await h.controller.submitAnswer({ answer: firstItem.meaning });
  await h.controller.continueAnswer();

  // leave() checkpoints active review state
  const left = h.controller.leave();
  assert.equal(left.ok, true);
  assert.equal(h.controller.view().active, false);
  assert.equal(h.controller.view().resumableReview.wrappingUp, true);
  assert.equal(h.controller.view().resumableReview.remainingCount, 9);

  // New controller instance resumes exact queue, finished, and pausedIds Wrap-up state
  const h2 = makeHarness({ items, profile: h.getProfile(), reviewStore: store, nowValue: nowVal + 1000 });
  const resumed = h2.controller.start({ mode: 'review' });
  assert.equal(resumed.ok, true);
  assert.equal(resumed.view.wrapUp.active, true);
  assert.equal(resumed.view.wrapUp.pausedCount, 3);
  assert.equal(resumed.view.progress.finishedCount, 1);
  assert.equal(resumed.view.progress.remaining, 9);

  // Cancelling wrap-up after resume restores the 3 paused subjects
  const cancelled = h2.controller.toggleWrapUp();
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.view.wrapUp.active, false);
  assert.equal(cancelled.view.wrapUp.pausedCount, 0);
  assert.equal(cancelled.view.selected.length, 13);
});

test('Review clears reviewStore on completion only after final save succeeds', async () => {
  const nowVal = 1_700_000_000_000;
  const items = [
    {
      id: 'rad-1',
      type: 'radical',
      level: 1,
      character: '一',
      meaning: 'Ground',
      meanings: ['Ground'],
      meaningMnemonic: 'Mnemonic',
    },
  ];
  let profile = newProfile('Clear', 'prof-clear');
  profile.progress['rad-1'] = makeDueProgress(1, 1000, nowVal);
  const store = createMemoryReviewStore();
  const key = 'komorebi.review-session.prof-clear';

  let shouldFail = true;
  const h = makeHarness({
    items,
    profile,
    reviewStore: store,
    nowValue: nowVal,
    saveProfile: async (next) => {
      if (shouldFail) return saveFail();
      profile = next;
      return SAVE_OK;
    },
  });

  h.controller.start({ mode: 'review' });
  assert.ok(store.getItem(key), 'Active review should be checkpointed in reviewStore');

  // Final save fails -> reviewStore must remain intact
  const failedOut = await h.controller.submitAnswer({ answer: 'Ground' });
  assert.equal(failedOut.ok, false);
  assert.equal(failedOut.saveFailed, true);
  assert.ok(store.getItem(key), 'reviewStore must not be cleared when final save fails');

  // Retry succeeds, then continueAnswer completes review and clears reviewStore
  shouldFail = false;
  const okOut = await h.controller.submitAnswer({ answer: 'Ground' });
  assert.equal(okOut.ok, true);
  assert.ok(store.getItem(key), 'reviewStore still present until continueAnswer finishes');

  const doneOut = await h.controller.continueAnswer();
  assert.equal(doneOut.ok, true);
  assert.equal(doneOut.view.phase, 'done');
  assert.equal(store.getItem(key), null, 'reviewStore must be cleared after completion');
});

test('Placement start captures placementLevel, selects not-yet-Guru subjects, and returns notice when none eligible', () => {
  const subjects = [
    { id: 'rad-1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
    { id: 'kan-1', type: 'kanji', level: 1, character: '一', meaning: 'One', meanings: ['One'], readings: ['いち'] },
    { id: 'rad-2', type: 'radical', level: 2, character: '二', meaning: 'Two', meanings: ['Two'] },
    { id: 'rad-3', type: 'radical', level: 3, character: '三', meaning: 'Three', meanings: ['Three'] },
  ];
  // Profile at level 2: rad-1 and kan-1 are Guru (stage 5), rad-2 is not yet Guru, rad-3 is level 3 (above maxLevel)
  const profile = newProfile('Placer', 'prof-place-1');
  profile.progress['rad-1'] = { stage: 5, nextReviewAt: null };
  profile.progress['kan-1'] = { stage: 5, nextReviewAt: null };

  const h = makeHarness({ items: subjects, profile });
  const startOut = h.controller.start({ mode: 'placement' });
  assertUniformOutcome(startOut);
  assert.equal(startOut.ok, true);
  assert.equal(startOut.view.mode, 'placement');
  assert.equal(startOut.view.phase, 'quiz');
  assert.equal(startOut.view.placementLevel, 2);
  assert.deepEqual(startOut.view.selected.map((i) => i.id), ['rad-2']);

  // When all subjects up to learner's level are already Guru+, start returns an informative notice without starting
  const guruAllProfile = newProfile('AllGuru', 'prof-place-2');
  guruAllProfile.progress['rad-1'] = { stage: 5, nextReviewAt: null };
  guruAllProfile.progress['kan-1'] = { stage: 5, nextReviewAt: null };
  guruAllProfile.progress['rad-2'] = { stage: 5, nextReviewAt: null };
  // Level 2 has only rad-2, which is Guru, and no level 2 kanji exist so learnerLevel is 2
  const h2 = makeHarness({ items: subjects, profile: guruAllProfile });
  const emptyOut = h2.controller.start({ mode: 'placement' });
  assertUniformOutcome(emptyOut);
  assert.equal(emptyOut.ok, false);
  assert.equal(emptyOut.view.active, false);
  assert.match(emptyOut.notice, /already Guru/i);
});

test('Placement never re-queues misses, ignores Retry, and enforces incomplete-Subject 8-streak guard', async () => {
  // 1. Misses are not re-queued and failing placement finishes without saving
  const missSubjects = [
    { id: 'rad-m1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
    { id: 'rad-m2', type: 'radical', level: 1, character: '二', meaning: 'Two', meanings: ['Two'] },
  ];
  const hMiss = makeHarness({ items: missSubjects, random: () => 0 });
  hMiss.controller.start({ mode: 'placement', pool: missSubjects });
  const initialRemaining = hMiss.controller.view().progress.remaining;
  assert.equal(initialRemaining, 2);

  // Miss first question
  await hMiss.controller.submitAnswer({ answer: 'wrong' });
  await hMiss.controller.continueAnswer();
  assert.equal(hMiss.controller.view().progress.remaining, 1, 'missed placement question must not re-queue');

  // Answer second correctly -> 50% (< 90%, streak 1 < 8) -> done without saving
  const q2 = hMiss.controller.view().item;
  await hMiss.controller.submitAnswer({ answer: q2.meaning });
  const doneMiss = await hMiss.controller.continueAnswer();
  assert.equal(doneMiss.ok, true);
  assert.equal(doneMiss.view.phase, 'done');
  assert.equal(doneMiss.view.completion.placementScore.passed, false);
  assert.deepEqual(doneMiss.view.completion.placementGranted, []);
  assert.equal(hMiss.saveCalls.length, 0);

  // 2. Retry leaves placementAnswers/counters/queue untouched + 8-streak incomplete-Subject guard
  // Build 10 subjects (8 radicals + 1 kanji + 1 extra radical) where kanji meaning is answered
  // inside the first 8 questions, leaving kanji reading still queued at streak 8.
  const streakSubjects = [
    { id: 'kan-s', type: 'kanji', level: 1, character: '一', meaning: 'One', meanings: ['One'], readings: ['いち', 'いつ'] },
    ...Array.from({ length: 8 }, (_, idx) => ({
      id: `rad-s${idx + 1}`,
      type: 'radical',
      level: 1,
      character: String.fromCharCode(0x4e00 + idx),
      meaning: `Rad${idx + 1}`,
      meanings: [`Rad${idx + 1}`],
    })),
  ];
  const hStreak = makeHarness({ items: streakSubjects, random: () => 0 });
  hStreak.controller.start({ mode: 'placement', pool: streakSubjects });

  // Answer 8 questions in a row, triggering a Retry on the kanji reading first
  let answeredCount = 0;
  let retried = false;
  while (answeredCount < 8) {
    const v = hStreak.controller.view();
    assert.equal(v.phase, 'quiz');
    if (!retried && v.item.id === 'kan-s' && v.kind === 'reading') {
      // Non-hiragana input triggers Retry on reading without penalizing
      const retryOut = await hStreak.controller.submitAnswer({ answer: '123' });
      assert.equal(retryOut.retry, true);
      assert.equal(retryOut.view.progress.answers, answeredCount, 'Retry must not increment answers');
      assert.equal(retryOut.view.progress.remaining, 10 - answeredCount, 'Retry must not alter queue');
      retried = true;
    }
    const ans = v.kind === 'meaning' ? v.item.meaning : v.item.readings[0];
    await hStreak.controller.submitAnswer({ answer: ans });
    await hStreak.controller.continueAnswer();
    answeredCount += 1;
  }

  // After 8 consecutive correct answers, kan-s still has its other part in the queue!
  // So Placement MUST NOT finish early yet.
  const after8 = hStreak.controller.view();
  assert.equal(after8.phase, 'quiz', 'Must not end early at 8-streak while kan-s still has a queued part');
  assert.ok(after8.progress.remaining > 0);

  // Continue answering until kan-s's remaining part is answered (and no other started subject has queued parts)
  while (hStreak.controller.view().phase === 'quiz') {
    const v = hStreak.controller.view();
    const ans = v.kind === 'meaning' ? v.item.meaning : v.item.readings[0];
    await hStreak.controller.submitAnswer({ answer: ans });
    await hStreak.controller.continueAnswer();
    if (hStreak.controller.view().phase === 'done') break;
  }

  const finalView = hStreak.controller.view();
  assert.equal(finalView.phase, 'done');
  assert.equal(finalView.completion.placementScore.passed, true);
  assert.ok(finalView.completion.placementGranted.includes('kan-s'), 'Completed kan-s should be granted Guru I');
});

test('Passing Placement enters saving phase synchronously, rolls back on failure, discards stale saves, and computes graduateCandidates', async () => {
  // Level 1 has kan-1 (in placement sample) and rad-extra (also level 1, not in pool -> graduateCandidate!).
  // Passing kan-1 unlocks Level 2 (rad-2), while graduateLevel stays 1 (start level).
  const subjects = [
    { id: 'kan-1', type: 'kanji', level: 1, character: '一', meaning: 'One', meanings: ['One'], readings: ['いち'] },
    { id: 'rad-extra', type: 'radical', level: 1, character: '丨', meaning: 'Stick', meanings: ['Stick'] },
    { id: 'rad-2', type: 'radical', level: 2, character: '二', meaning: 'Two', meanings: ['Two'] },
  ];

  let saveBehavior = 'fail';
  let resolveSave = null;
  const savedProfiles = [];
  const h = makeHarness({
    items: subjects,
    random: () => 0.99,
    saveProfile: async (next) => {
      if (saveBehavior === 'fail') return saveFail();
      if (saveBehavior === 'pending') {
        return new Promise((resolve) => {
          resolveSave = (val) => {
            if (val?.ok) {
              savedProfiles.push(next);
              h.setProfile(next);
            }
            resolve(val);
          };
        });
      }
      savedProfiles.push(next);
      h.setProfile(next);
      return SAVE_OK;
    },
  });

  // Start placement with only kan-1 in the pool so rad-extra remains a graduateCandidate on Level 1
  h.controller.start({ mode: 'placement', pool: [subjects[0]] });
  assert.equal(h.controller.view().placementLevel, 1);

  // Answer meaning and reading of kan-1
  for (let i = 0; i < 2; i++) {
    const v = h.controller.view();
    const ans = v.kind === 'meaning' ? v.item.meaning : v.item.readings[0];
    await h.controller.submitAnswer({ answer: ans });
    if (i === 0) {
      await h.controller.continueAnswer();
    }
  }

  // 1. Final continueAnswer enters saving synchronously, then rolls back to quiz on failure
  saveBehavior = 'fail';
  const changesBefore = h.changes.length;
  const failOut = await h.controller.continueAnswer();
  assertUniformOutcome(failOut);
  assert.equal(failOut.ok, false);
  assert.equal(failOut.saveFailed, true);
  assert.equal(failOut.view.phase, 'quiz', 'Failed save must roll back to quiz without losing work');
  assert.ok(failOut.view.feedback, 'Feedback on final question must be preserved on rollback');
  assert.equal(h.changes[changesBefore].phase, 'saving', 'Must enter saving phase synchronously');
  assert.equal(h.changes[changesBefore].savingReason, 'placement');

  // 2. Retry succeeds -> unlocks Level 2, keeps graduateLevel = 1, and finds rad-extra as graduateCandidate
  saveBehavior = 'ok';
  const okOut = await h.controller.continueAnswer();
  assert.equal(okOut.ok, true);
  assert.equal(okOut.levelUnlocked, 2);
  assert.equal(okOut.view.phase, 'done');
  assert.deepEqual(okOut.view.completion.placementGranted, ['kan-1']);
  assert.equal(okOut.view.completion.graduateLevel, 1);
  assert.deepEqual(okOut.view.completion.graduateCandidates.map((c) => c.id), ['rad-extra']);
  assert.equal(h.getProfile().progress['kan-1'].stage, 5);
  assert.equal(h.getProfile().unlockedLevel, 2);

  // 3. Stale save discard mid-save via forced leave
  const hStale = makeHarness({
    items: subjects,
    random: () => 0.99,
    saveProfile: async () => new Promise((resolve) => {
      resolveSave = resolve;
    }),
  });
  hStale.controller.start({ mode: 'placement', pool: [subjects[0]] });
  const v1 = hStale.controller.view();
  await hStale.controller.submitAnswer({ answer: v1.kind === 'meaning' ? v1.item.meaning : v1.item.readings[0] });
  await hStale.controller.continueAnswer();
  const v2 = hStale.controller.view();
  await hStale.controller.submitAnswer({ answer: v2.kind === 'meaning' ? v2.item.meaning : v2.item.readings[0] });

  const pendingSave = hStale.controller.continueAnswer();
  assert.equal(hStale.controller.view().phase, 'saving');
  hStale.controller.leave({ force: true });
  resolveSave(SAVE_OK);
  const staleOut = await pendingSave;
  assertUniformOutcome(staleOut);
  assert.equal(staleOut.ok, false);
  assert.equal(staleOut.stale, true);
  assert.equal(staleOut.notice, null);
  assert.equal(hStale.controller.view().active, false);
  assert.equal(hStale.controller.view().busy, false);
});

test('graduatePlacement marks remaining graduateCandidates Guru I, reports levelUnlocked, and clears candidates only on success', async () => {
  // Level 1 has rad-1 (in placement) and kan-1 (not in placement -> graduateCandidate).
  // Graduating kan-1 unlocks Level 2 (rad-2).
  const subjects = [
    { id: 'rad-1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
    { id: 'kan-1', type: 'kanji', level: 1, character: '一', meaning: 'One', meanings: ['One'], readings: ['いち'] },
    { id: 'rad-2', type: 'radical', level: 2, character: '二', meaning: 'Two', meanings: ['Two'] },
  ];

  let shouldFail = false;
  const h = makeHarness({
    items: subjects,
    saveProfile: async (next) => {
      if (shouldFail) return saveFail();
      h.setProfile(next);
      return SAVE_OK;
    },
  });

  // Not in placement done -> returns ok: false
  const idleGrad = await h.controller.graduatePlacement();
  assert.equal(idleGrad.ok, false);

  h.controller.start({ mode: 'placement', pool: [subjects[0]] });
  await h.controller.submitAnswer({ answer: 'Ground' });
  const doneOut = await h.controller.continueAnswer();
  assert.equal(doneOut.ok, true);
  assert.equal(doneOut.view.phase, 'done');
  assert.equal(doneOut.levelUnlocked, null);
  assert.deepEqual(doneOut.view.completion.graduateCandidates.map((c) => c.id), ['kan-1']);
  assert.equal(doneOut.view.completion.extraGraduated, 0);

  // Save failure preserves graduateCandidates and leaves extraGraduated at 0
  shouldFail = true;
  const failGrad = await h.controller.graduatePlacement();
  assertUniformOutcome(failGrad);
  assert.equal(failGrad.ok, false);
  assert.equal(failGrad.saveFailed, true);
  assert.deepEqual(failGrad.view.completion.graduateCandidates.map((c) => c.id), ['kan-1']);
  assert.equal(failGrad.view.completion.extraGraduated, 0);

  // Save success marks kan-1 Guru I, reports levelUnlocked: 2, clears graduateCandidates, updates extraGraduated
  shouldFail = false;
  const okGrad = await h.controller.graduatePlacement();
  assertUniformOutcome(okGrad);
  assert.equal(okGrad.ok, true);
  assert.equal(okGrad.levelUnlocked, 2);
  assert.deepEqual(okGrad.view.completion.graduateCandidates, []);
  assert.equal(okGrad.view.completion.extraGraduated, 1);
  assert.equal(h.getProfile().progress['kan-1'].stage, 5);
  assert.match(okGrad.notice, /Marked 1 more Level 1 subject Guru I/i);

  // Calling graduatePlacement again when no candidates remain returns ok: false
  const secondGrad = await h.controller.graduatePlacement();
  assert.equal(secondGrad.ok, false);
});

test('Study Session view().subjectInfo gates meaning, reading, and sentences by revealable and stays null before answering or on Retry', async () => {
  const vocabWithSentences = {
    ...SAMPLE_ITEMS[2],
    sentences: [{ japanese: '一つください。', english: 'One please.' }],
    sourceUrl: 'https://www.wanikani.com/vocabulary/%E4%B8%80%E3%81%A4',
  };
  const h = makeHarness({ items: [vocabWithSentences] });

  const started = h.controller.start({ mode: 'practice', subjects: [vocabWithSentences] });
  assert.equal(started.ok, true);
  assert.equal(started.view.kind, 'reading');
  assert.equal(started.view.subjectInfo, null);

  // Answering reading sets revealable={meaning:false, reading:true} while projecting full subjectInfo for foldable drawer
  const readingOk = await h.controller.submitAnswer({ answer: 'hitotsu' });
  assert.equal(readingOk.view.canShowInfo, true);
  assert.deepEqual(readingOk.view.revealable, { meaning: false, reading: true });
  assert.ok(readingOk.view.subjectInfo);
  assert.ok(readingOk.view.subjectInfo.meaningSection);
  assert.ok(readingOk.view.subjectInfo.readingSection);
  assert.deepEqual(readingOk.view.subjectInfo.sentences, [
    { japanese: '一つください。', english: 'One please.' },
  ]);

  // Continuing to meaning prompt resets subjectInfo to null
  const nextPrompt = await h.controller.continueAnswer();
  assert.equal(nextPrompt.view.kind, 'meaning');
  assert.equal(nextPrompt.view.subjectInfo, null);

  // Retry on meaning keeps subjectInfo null
  const meaningRetry = await h.controller.submitAnswer({ answer: 'ひとつ' });
  assert.equal(meaningRetry.retry, true);
  assert.equal(meaningRetry.view.subjectInfo, null);

  // Answering meaning reveals meaningSection, readingSection, and sentences
  const meaningOk = await h.controller.submitAnswer({ answer: 'One Thing' });
  assert.deepEqual(meaningOk.view.revealable, { meaning: true, reading: true });
  assert.deepEqual(meaningOk.view.subjectInfo.meaningSection, {
    meanings: ['One Thing'],
    mnemonic: 'One tsu is one thing.',
  });
  assert.ok(meaningOk.view.subjectInfo.readingSection);
  assert.deepEqual(meaningOk.view.subjectInfo.sentences, [
    { japanese: '一つください。', english: 'One please.' },
  ]);
  assert.equal(meaningOk.view.subjectInfo.sourceUrl, 'https://www.wanikani.com/vocabulary/%E4%B8%80%E3%81%A4');

  const doneOut = await h.controller.continueAnswer();
  assert.equal(doneOut.view.phase, 'done');
  assert.equal(doneOut.view.subjectInfo, null);
});

test('Study Session meaning-first Vocabulary reveals sentences immediately while keeping before-answer and Retry hidden across modes', async () => {
  const ataruVocab = {
    id: 'vocabulary:当たる',
    type: 'vocabulary',
    level: 1,
    character: '当たる',
    meaning: 'To Be Right',
    meanings: ['To Be Right', 'To Be On Target', 'To Touch', 'To Hit'],
    readings: ['あたる'],
    otherReadings: [],
    meaningMnemonic: 'When things go right, they are on target.',
    readingMnemonic: 'Shout "Ah" (あ) when your guess is right.',
    components: [{ id: 'kanji:当', name: 'Correct', character: '当' }],
    dependencies: ['kanji:当'],
    sentences: [
      { japanese: '光が当たる', english: 'the light hits, the light shines' },
      { japanese: 'やっぱりそうでしょ？当たってた！', english: 'See? I was right!' },
    ],
    sourceUrl: 'https://www.wanikani.com/vocabulary/%E5%BD%93%E3%81%9F%E3%82%8B',
  };

  for (const mode of ['practice', 'review', 'placement', 'lesson']) {
    const profile = newProfile('Learner', `prof-${mode}`);
    profile.level = 1;
    profile.progress['kanji:当'] = { stage: 5, availableAt: 1_700_100_000_000 };
    if (mode === 'review') {
      profile.progress[ataruVocab.id] = makeDueProgress(1, 1000, 1_700_000_000_000);
    }
    const h = makeHarness({
      profile,
      items: [ataruVocab],
      random: () => 0.99,
    });

    const started = h.controller.start({
      mode,
      ...(mode === 'practice' ? { subjects: [ataruVocab] } : {}),
    });
    assert.equal(started.ok, true, `${mode}: ${started.notice}`);

    const quizStart = mode === 'lesson' ? h.controller.stepLesson('next') : started;
    assert.equal(quizStart.view.phase, 'quiz');
    assert.equal(quizStart.view.kind, 'meaning', `${mode} should ask meaning first with random=0.99`);
    assert.equal(quizStart.view.subjectInfo, null);

    // Retry on meaning (typing kana instead of English) keeps subjectInfo null
    const retryOut = await h.controller.submitAnswer({ answer: 'あたる' });
    assert.equal(retryOut.retry, true);
    assert.equal(retryOut.view.subjectInfo, null);

    // Answering meaning sets revealable={meaning:true, reading:false} while projecting full subjectInfo for foldable drawer
    const meaningOk = await h.controller.submitAnswer({ answer: 'To Hit' });
    assert.deepEqual(meaningOk.view.revealable, { meaning: true, reading: false });
    assert.ok(meaningOk.view.subjectInfo);
    assert.deepEqual(meaningOk.view.subjectInfo.meaningSection, {
      meanings: ['To Be Right', 'To Be On Target', 'To Touch', 'To Hit'],
      mnemonic: 'When things go right, they are on target.',
    });
    assert.ok(meaningOk.view.subjectInfo.readingSection);
    assert.deepEqual(meaningOk.view.subjectInfo.sentences, ataruVocab.sentences);

    // Continuing to reading resets subjectInfo to null
    const nextPrompt = await h.controller.continueAnswer();
    assert.equal(nextPrompt.view.kind, 'reading');
    assert.equal(nextPrompt.view.subjectInfo, null);

    // Answering reading reveals readingSection as well as sentences
    const readingOk = await h.controller.submitAnswer({ answer: 'あたる' });
    assert.deepEqual(readingOk.view.revealable, { meaning: true, reading: true });
    assert.ok(readingOk.view.subjectInfo.readingSection);
    assert.deepEqual(readingOk.view.subjectInfo.sentences, ataruVocab.sentences);
  }
});

test('Study Session reads Profile Store { ok, blocked, stale, notice } saveProfile outcomes directly', async () => {
  let saveResult = SAVE_OK;
  const h = makeHarness({
    items: [SAMPLE_ITEMS[0]],
    saveProfile: async (next) => {
      if (saveResult && saveResult.ok) h.setProfile(next);
      return saveResult;
    },
  });

  // 1. { ok: true, blocked: false, stale: false, notice: null } on lesson completion
  h.controller.start({ mode: 'lesson' });
  h.controller.stepLesson('next');
  await h.controller.submitAnswer({ answer: 'Ground' });
  saveResult = SAVE_OK;
  const okPlain = await h.controller.continueAnswer();
  assertUniformOutcome(okPlain);
  assert.equal(okPlain.ok, true);
  assert.equal(okPlain.blocked, false);
  assert.equal(okPlain.stale, false);
  assert.equal(okPlain.saveFailed, false);
  assert.equal(okPlain.notice, null);
  assert.equal(okPlain.view.phase, 'done');

  // 2. { ok: true, notice } propagates when no higher-priority outcome notice is set
  h.setProfile(newProfile());
  h.controller.start({ mode: 'lesson' });
  h.controller.stepLesson('next');
  await h.controller.submitAnswer({ answer: 'Ground' });
  saveResult = { ok: true, blocked: false, stale: false, notice: 'Synced to cloud.' };
  const okNotice = await h.controller.continueAnswer();
  assert.equal(okNotice.ok, true);
  assert.equal(okNotice.notice, 'Synced to cloud.');

  // 3. { ok: true, notice } does not overwrite higher-priority outcome notice (e.g. markKnown)
  h.setProfile(newProfile());
  h.controller.start({ mode: 'practice', subjects: [SAMPLE_ITEMS[0]] });
  saveResult = { ok: true, blocked: false, stale: false, notice: 'Synced to cloud.' };
  const markOut = await h.controller.markKnown('rad-1');
  assert.equal(markOut.ok, true);
  assert.match(markOut.notice, /Guru I/i);

  // 4. { ok: false, blocked: true, stale: false, notice } rolls back and uses the outcome's notice
  h.setProfile(newProfile());
  h.controller.start({ mode: 'lesson' });
  h.controller.stepLesson('next');
  await h.controller.submitAnswer({ answer: 'Ground' });
  saveResult = { ok: false, blocked: true, stale: false, notice: 'Reconnect your cloud account.' };
  const blockedCustom = await h.controller.continueAnswer();
  assertUniformOutcome(blockedCustom);
  assert.equal(blockedCustom.ok, false);
  assert.equal(blockedCustom.blocked, true);
  assert.equal(blockedCustom.stale, false);
  assert.equal(blockedCustom.saveFailed, true);
  assert.equal(blockedCustom.notice, 'Reconnect your cloud account.');
  assert.equal(blockedCustom.view.phase, 'quiz');

  // 5. { ok: false, blocked: false, stale: false, notice } surfaces custom failure notice
  saveResult = { ok: false, blocked: false, stale: false, notice: 'Saved locally as a draft.' };
  const failCustom = await h.controller.continueAnswer();
  assert.equal(failCustom.ok, false);
  assert.equal(failCustom.blocked, false);
  assert.equal(failCustom.saveFailed, true);
  assert.equal(failCustom.notice, 'Saved locally as a draft.');
  assert.equal(failCustom.view.phase, 'quiz');

  // 6. { ok: false, blocked: false, stale: false, notice: '' | null } falls back to default failure notice
  for (const emptyNotice of ['', null]) {
    saveResult = { ok: false, blocked: false, stale: false, notice: emptyNotice };
    const failDefault = await h.controller.continueAnswer();
    assert.equal(failDefault.ok, false);
    assert.equal(failDefault.blocked, false);
    assert.equal(failDefault.saveFailed, true);
    assert.equal(failDefault.notice, 'Your progress could not be saved. Please try again.');
    assert.equal(failDefault.view.phase, 'quiz');
  }

  // 7. { ok: false, blocked: false, stale: true, notice } discards silently without rollback, notice, or extra onChange
  const changesBeforeStale = h.changes.length;
  saveResult = { ok: false, blocked: false, stale: true, notice: 'Should not appear' };
  const staleOut = await h.controller.continueAnswer();
  assertUniformOutcome(staleOut);
  assert.equal(staleOut.ok, false);
  assert.equal(staleOut.stale, true);
  assert.equal(staleOut.blocked, false);
  assert.equal(staleOut.saveFailed, false);
  assert.equal(staleOut.notice, null);
  assert.equal(h.controller.view().busy, false);
  assert.equal(h.controller.view().phase, 'saving', 'stale outcome must not roll back session');
  assert.equal(h.changes.length, changesBeforeStale + 1, 'only the initial saving-phase onChange fires');

  // 8. Default saveProfile adapter succeeds with uniform outcome
  const defaultCurriculum = createCurriculum({
    subjects: [SAMPLE_ITEMS[0]],
    availableLevels: [1],
    loadedLevels: [1],
  });
  const defaultSession = createStudySession({
    getCurriculum: () => defaultCurriculum,
    getProfile: () => newProfile('Default', 'prof-default'),
  });
  const defaultOut = await defaultSession.markKnown('rad-1');
  assertUniformOutcome(defaultOut);
  assert.equal(defaultOut.ok, true);
  assert.equal(defaultOut.blocked, false);
  assert.equal(defaultOut.stale, false);
});

test('Study Session view().feedback.explanationMnemonic gates on canShowInfo, incorrectness, retry, and revealable across orderings', async () => {
  const kanjiSubject = {
    ...SAMPLE_ITEMS[1],
    otherReadings: ['ひと'],
  };
  const stepsByKind = {
    reading: {
      retryAnswer: 'ひと',
      wrongAnswer: 'やま',
      correctAnswer: 'いち',
      expectedMnemonic: kanjiSubject.readingMnemonic,
    },
    meaning: {
      retryAnswer: 'いち',
      wrongAnswer: 'wrong',
      correctAnswer: 'One',
      expectedMnemonic: kanjiSubject.meaningMnemonic,
    },
  };

  // Free Practice with kanji: verify both reading->meaning and meaning->reading orderings
  for (const firstKind of ['reading', 'meaning']) {
    let harness;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const seed = attempt / 20;
      harness = makeHarness({ items: [kanjiSubject], random: () => seed });
      const started = harness.controller.start({ mode: 'practice', subjects: [kanjiSubject] });
      if (started.view.kind === firstKind) break;
    }
    assert.equal(harness.controller.view().kind, firstKind);
    const secondKind = firstKind === 'reading' ? 'meaning' : 'reading';
    const first = stepsByKind[firstKind];
    const second = stepsByKind[secondKind];

    assert.equal(harness.controller.view().feedback, null);

    // Retry on first part -> explanationMnemonic must stay null
    const retryOut = await harness.controller.submitAnswer({ answer: first.retryAnswer });
    assert.equal(retryOut.retry, true);
    assert.equal(retryOut.view.canShowInfo, false);
    assert.equal(retryOut.view.feedback.explanationMnemonic, null);

    // Wrong answer on first part -> explanationMnemonic equals that part's mnemonic
    const wrongFirst = await harness.controller.submitAnswer({ answer: first.wrongAnswer });
    assert.equal(wrongFirst.view.canShowInfo, true);
    assert.equal(wrongFirst.view.feedback.correct, false);
    assert.equal(wrongFirst.view.revealable[firstKind], true);
    assert.equal(wrongFirst.view.feedback.explanationMnemonic, first.expectedMnemonic);

    // Continue and answer first part correctly -> explanationMnemonic is null
    await harness.controller.continueAnswer();
    while (harness.controller.view().kind === firstKind) {
      const okFirst = await harness.controller.submitAnswer({ answer: first.correctAnswer });
      assert.equal(okFirst.view.feedback.correct, true);
      assert.equal(okFirst.view.feedback.explanationMnemonic, null);
      await harness.controller.continueAnswer();
    }

    // Wrong answer on second part -> explanationMnemonic equals second part's mnemonic
    const wrongSecond = await harness.controller.submitAnswer({ answer: second.wrongAnswer });
    assert.equal(wrongSecond.view.kind, secondKind);
    assert.equal(wrongSecond.view.revealable[secondKind], true);
    assert.equal(wrongSecond.view.feedback.explanationMnemonic, second.expectedMnemonic);
  }
});

test('Study Session Lesson completion projects firstReviewIntervalMs as shortest initial wait across batch subjects', async () => {
  const HOUR = 60 * 60 * 1000;
  const level3Radical = {
    ...SAMPLE_ITEMS[0],
    id: 'radical:lvl3',
    level: 3,
    character: '口',
    meaning: 'Mouth',
    meanings: ['Mouth'],
  };
  const level1Radical = {
    ...SAMPLE_ITEMS[0],
    id: 'radical:lvl1',
    level: 1,
  };

  // Level 3 only -> standard 4h initial wait
  const level3Harness = makeHarness({
    items: [level3Radical],
    profile: { ...newProfile('Learner', 'prof-1'), level: 3 },
    availableLevels: [1, 2, 3],
    loadedLevels: [1, 2, 3],
  });
  assert.equal(level3Harness.controller.start({ mode: 'lesson' }).ok, true);
  level3Harness.controller.stepLesson('next');
  await level3Harness.controller.submitAnswer({ answer: 'Mouth' });
  const done3 = await level3Harness.controller.continueAnswer();
  assert.equal(done3.view.phase, 'done');
  assert.equal(done3.view.completion.firstReviewIntervalMs, 4 * HOUR);

  // Mixed Level 1 + Level 3 -> shortest wait is 2h
  const mixedHarness = makeHarness({
    items: [level3Radical, level1Radical],
    profile: { ...newProfile('Learner', 'prof-1'), level: 3 },
    availableLevels: [1, 2, 3],
    loadedLevels: [1, 2, 3],
  });
  assert.equal(mixedHarness.controller.start({ mode: 'lesson' }).ok, true);
  mixedHarness.controller.stepLesson('next');
  mixedHarness.controller.stepLesson('next');
  for (let i = 0; i < 4 && mixedHarness.controller.view().phase === 'quiz'; i += 1) {
    const currentView = mixedHarness.controller.view();
    await mixedHarness.controller.submitAnswer({ answer: currentView.item.meaning });
    await mixedHarness.controller.continueAnswer();
  }
  const doneMixed = mixedHarness.controller.view();
  assert.equal(doneMixed.phase, 'done');
  assert.equal(doneMixed.completion.firstReviewIntervalMs, 2 * HOUR);

  // Non-Lesson completion -> firstReviewIntervalMs is null
  const practiceHarness = makeHarness({ items: [level1Radical] });
  practiceHarness.controller.start({ mode: 'practice', subjects: [level1Radical] });
  await practiceHarness.controller.submitAnswer({ answer: 'Ground' });
  const donePractice = await practiceHarness.controller.continueAnswer();
  assert.equal(donePractice.view.phase, 'done');
  assert.equal(donePractice.view.completion.firstReviewIntervalMs, null);
});

test('Study Session shows near-miss hint banner with original display casing and suppresses short or distant misses', async () => {
  const sunRadical = {
    ...SAMPLE_ITEMS[0],
    id: 'radical:sun',
    character: '日',
    meaning: 'Sun',
    meanings: ['Sun'],
  };

  const submitAnswer = async (answer) => {
    const harness = makeHarness({ items: [sunRadical] });
    harness.controller.start({ mode: 'practice', subjects: [sunRadical] });
    return harness.controller.submitAnswer({ answer });
  };

  // Adjacent transposition on a 3-char meaning ("Snu" -> "Sun") triggers nearMiss with original casing
  const nearOut = await submitAnswer('Snu');
  assert.equal(nearOut.view.feedback.correct, false);
  assert.equal(nearOut.view.feedback.nearMiss, 'Sun');
  assert.deepEqual(nearOut.view.hints, [
    'Almost! Did you mean “Sun”?',
    'Need help? View the correct meaning and mnemonic.',
  ]);

  // Short (< 3 char) or distant (> 2 edits) misses do not trigger near-miss hints
  const shortOut = await submitAnswer('Su');
  assert.equal(shortOut.view.feedback.correct, false);
  assert.equal(shortOut.view.feedback.nearMiss, undefined);
  assert.deepEqual(shortOut.view.hints, [
    'Need help? View the correct meaning and mnemonic.',
  ]);

  const distantOut = await submitAnswer('Moonlight');
  assert.equal(distantOut.view.feedback.correct, false);
  assert.equal(distantOut.view.feedback.nearMiss, undefined);
  assert.deepEqual(distantOut.view.hints, [
    'Need help? View the correct meaning and mnemonic.',
  ]);
});

test('Study Session reads the current Curriculum from getCurriculum when replaced after construction', async () => {
  const h = makeHarness({ curriculum: createCurriculum() });

  assert.equal(h.controller.start({ mode: 'lesson' }).ok, false);

  h.setCurriculum(createCurriculum({
    subjects: [SAMPLE_ITEMS[1]],
    availableLevels: [1, 2],
    loadedLevels: [1, 2],
  }));

  const started = h.controller.start({ mode: 'lesson' });
  assert.equal(started.ok, true);
  assert.equal(started.view.item.id, 'kan-1');

  const marked = await h.controller.markKnown('kan-1');
  assert.equal(marked.ok, true);
  assert.equal(marked.sessionEmptied, true);
  assert.equal(marked.levelUnlocked, 2);
});

test('Study Session notifies onChange on every state transition', async () => {
  const nowVal = 1_700_000_000_000;

  const expectChange = async (harness, label, fn) => {
    const before = harness.changes.length;
    const res = await fn();
    assert.ok(harness.changes.length > before, `expected onChange for ${label}`);
    return res;
  };
  const expectBusySaveChanges = async (harness, label, fn) => {
    const before = harness.changes.length;
    const res = await fn();
    assert.equal(harness.changes.length, before + 2, `${label} notifies busy start and completion`);
    assert.equal(harness.changes.at(-2).busy, true);
    assert.equal(harness.changes.at(-1).busy, false);
    return res;
  };

  // 1. Lesson: start, stepLesson (next, prev, jump, to quiz), leave
  const hLesson = makeHarness({
    items: SAMPLE_ITEMS,
    random: () => 0.99,
  });

  await expectChange(hLesson, 'start lesson', () => hLesson.controller.start({ mode: 'lesson' }));
  assert.equal(hLesson.changes.at(-1).phase, 'learn');

  await expectChange(hLesson, 'stepLesson next', () => hLesson.controller.stepLesson('next'));
  assert.equal(hLesson.changes.at(-1).position, 1);

  await expectChange(hLesson, 'stepLesson prev', () => hLesson.controller.stepLesson('prev'));
  assert.equal(hLesson.changes.at(-1).position, 0);

  await expectChange(hLesson, 'stepLesson jump', () => hLesson.controller.stepLesson(2));
  assert.equal(hLesson.changes.at(-1).position, 2);

  await expectChange(hLesson, 'stepLesson to quiz', () => hLesson.controller.stepLesson('next'));
  assert.equal(hLesson.changes.at(-1).phase, 'quiz');

  // Leave active lesson notifies onChange
  await expectChange(hLesson, 'leave active session', () => hLesson.controller.leave());
  assert.equal(hLesson.changes.at(-1).active, false);

  // Leaving when already inactive does not fire spurious onChange
  const beforeIdleLeave = hLesson.changes.length;
  hLesson.controller.leave();
  assert.equal(hLesson.changes.length, beforeIdleLeave);

  // 2. Free Practice: start, Retry submit, normal submit, toggleInfo, continueAnswer (advance & complete)
  const hPractice = makeHarness({
    items: [SAMPLE_ITEMS[1]], // kan-1 (meaning + reading)
    random: () => 0.99,
  });
  await expectChange(hPractice, 'start practice', () => hPractice.controller.start({ mode: 'practice', subjects: [SAMPLE_ITEMS[1]] }));
  await expectChange(hPractice, 'submitAnswer Retry', () => hPractice.controller.submitAnswer({ answer: 'いち' }));
  assert.equal(hPractice.changes.at(-1).feedback.retry, true);

  await expectChange(hPractice, 'submitAnswer normal', () => hPractice.controller.submitAnswer({ answer: 'One' }));
  assert.equal(hPractice.changes.at(-1).feedback.correct, true);

  await expectChange(hPractice, 'toggleInfo open', () => hPractice.controller.toggleInfo());
  assert.equal(hPractice.changes.at(-1).infoOpen, true);
  await expectChange(hPractice, 'toggleInfo close', () => hPractice.controller.toggleInfo());
  assert.equal(hPractice.changes.at(-1).infoOpen, false);

  await expectChange(hPractice, 'continueAnswer advance', () => hPractice.controller.continueAnswer());
  assert.equal(hPractice.changes.at(-1).kind, 'reading');

  await expectChange(hPractice, 'submitAnswer reading', () => hPractice.controller.submitAnswer({ answer: 'いち' }));
  await expectChange(hPractice, 'continueAnswer done', () => hPractice.controller.continueAnswer());
  assert.equal(hPractice.changes.at(-1).phase, 'done');

  // 3. Review: start, toggleWrapUp (on/off), milestone submit + dismissMilestone, resume review
  const reviewSubjects = Array.from({ length: 12 }, (_, i) => ({
    id: `r-${i}`,
    type: 'radical',
    level: 1,
    character: `字${i}`,
    meaning: `Mean${i}`,
    meanings: [`Mean${i}`],
  }));
  const reviewProfile = newProfile('Learner', 'prof-rev');
  for (const s of reviewSubjects) {
    reviewProfile.progress[s.id] = makeDueProgress(4, 1000, nowVal); // stage 4 -> 5 milestone
  }
  const hReview = makeHarness({ items: reviewSubjects, profile: reviewProfile, nowValue: nowVal });
  await expectChange(hReview, 'start review', () => hReview.controller.start({ mode: 'review' }));
  await expectChange(hReview, 'toggleWrapUp on', () => hReview.controller.toggleWrapUp());
  assert.equal(hReview.changes.at(-1).wrapUp.active, true);
  await expectChange(hReview, 'toggleWrapUp off', () => hReview.controller.toggleWrapUp());
  assert.equal(hReview.changes.at(-1).wrapUp.active, false);

  const firstSubject = hReview.controller.view().item;
  const reviewSub = await expectBusySaveChanges(
    hReview,
    'review save',
    () => hReview.controller.submitAnswer({ answer: firstSubject.meaning }),
  );
  assert.equal(reviewSub.ok, true);
  assert.ok(reviewSub.milestone);
  assert.equal(hReview.changes.at(-1).milestone.stageAfter, 5);

  await expectChange(hReview, 'dismissMilestone', () => hReview.controller.dismissMilestone());
  assert.equal(hReview.changes.at(-1).milestone, null);

  // Leave and resume review both notify onChange
  await expectChange(hReview, 'leave review', () => hReview.controller.leave());
  await expectChange(hReview, 'resume review', () => hReview.controller.start({ mode: 'review' }));
  assert.equal(hReview.changes.at(-1).active, true);

  // 4. markKnown notifies on busy start, failure, and success
  let failMarkKnown = true;
  const hMark = makeHarness({
    items: SAMPLE_ITEMS,
    saveProfile: async (next) => {
      if (failMarkKnown) return saveFail('Offline');
      hMark.setProfile(next);
      return SAVE_OK;
    },
  });
  await expectBusySaveChanges(hMark, 'markKnown failure', () => hMark.controller.markKnown('rad-1'));

  failMarkKnown = false;
  await expectBusySaveChanges(hMark, 'markKnown success', () => hMark.controller.markKnown('rad-1'));

  // 5. Placement graduation notifies on busy start and completion
  const placementSubjects = [SAMPLE_ITEMS[0], SAMPLE_ITEMS[1]];
  const hPlace = makeHarness({ items: placementSubjects, nowValue: nowVal });
  await expectChange(hPlace, 'start placement', () => hPlace.controller.start({ mode: 'placement', pool: [placementSubjects[0]] }));
  await hPlace.controller.submitAnswer({ answer: placementSubjects[0].meaning });
  await hPlace.controller.continueAnswer();
  assert.equal(hPlace.controller.view().phase, 'done');
  assert.deepEqual(hPlace.controller.view().completion.graduateCandidates.map((c) => c.id), ['kan-1']);

  const gradOut = await expectBusySaveChanges(hPlace, 'graduatePlacement', () => hPlace.controller.graduatePlacement());
  assert.equal(gradOut.ok, true);
  assert.deepEqual(hPlace.changes.at(-1).completion.graduateCandidates, []);
});

test('Review checkpoint is saved under the session owner when the profile switches before forced leave, including after resume', async () => {
  const nowVal = 1_700_000_000_000;
  const subjects = [
    { id: 'rad-1', type: 'radical', level: 1, character: '一', meaning: 'Ground', meanings: ['Ground'] },
    { id: 'rad-2', type: 'radical', level: 1, character: '二', meaning: 'Two', meanings: ['Two'] },
    { id: 'rad-3', type: 'radical', level: 1, character: '三', meaning: 'Three', meanings: ['Three'] },
  ];
  const profileA = newProfile('Learner A', 'prof-a');
  const profileB = newProfile('Learner B', 'prof-b');
  for (const subject of subjects) {
    profileA.progress[subject.id] = makeDueProgress(1, 1000, nowVal);
    profileB.progress[subject.id] = makeDueProgress(1, 1000, nowVal);
  }

  const reviewStore = createMemoryReviewStore();
  const h = makeHarness({
    items: subjects,
    profile: profileA,
    reviewStore,
    nowValue: nowVal,
  });

  // 1. Start a Review as Learner Profile A and answer one Subject
  const started = h.controller.start({ mode: 'review' });
  assert.equal(started.ok, true);
  const firstSubject = h.controller.view().item;
  const sub1 = await h.controller.submitAnswer({ answer: firstSubject.meaning });
  assert.equal(sub1.ok, true);
  await h.controller.continueAnswer();
  assert.equal(h.controller.view().progress.finishedCount, 1);
  assert.equal(h.controller.view().progress.remaining, 2);

  // 2. Switch the owner to B before forced leave (the way the owner-change hook does)
  h.setProfile(profileB);
  const forcedLeave1 = h.controller.leave({ force: true });
  assert.equal(forcedLeave1.ok, true);

  // Checkpoint is stored for A, not B
  assert.equal(reviewStore.getItem('komorebi.review-session.prof-b'), null);
  const storedA1 = JSON.parse(reviewStore.getItem('komorebi.review-session.prof-a'));
  assert.equal(storedA1.profileId, 'prof-a');
  assert.deepEqual(storedA1.finished, [firstSubject.id]);
  assert.equal(storedA1.queue.length, 2);

  // B is offered no resumable Review
  assert.equal(h.controller.view().resumableReview, null);

  // Switching back to A offers the resume
  h.setProfile(profileA);
  assert.deepEqual(h.controller.view().resumableReview, {
    remainingCount: 2,
    startedAt: nowVal,
    wrappingUp: false,
  });

  // 3. Resume as A, answer another Subject, then switch to B before forced leave again
  const resumed = h.controller.start({ mode: 'review' });
  assert.equal(resumed.ok, true);
  assert.equal(resumed.view.progress.finishedCount, 1);
  const secondSubject = h.controller.view().item;
  const sub2 = await h.controller.submitAnswer({ answer: secondSubject.meaning });
  assert.equal(sub2.ok, true);
  await h.controller.continueAnswer();
  assert.equal(h.controller.view().progress.finishedCount, 2);
  assert.equal(h.controller.view().progress.remaining, 1);

  h.setProfile(profileB);
  const forcedLeave2 = h.controller.leave({ force: true });
  assert.equal(forcedLeave2.ok, true);

  // Still stored for A with updated progress, never for B
  assert.equal(reviewStore.getItem('komorebi.review-session.prof-b'), null);
  const storedA2 = JSON.parse(reviewStore.getItem('komorebi.review-session.prof-a'));
  assert.equal(storedA2.profileId, 'prof-a');
  assert.deepEqual(storedA2.finished, [firstSubject.id, secondSubject.id]);
  assert.equal(storedA2.queue.length, 1);
  assert.equal(h.controller.view().resumableReview, null);

  // Switching back to A offers the updated resume
  h.setProfile(profileA);
  assert.deepEqual(h.controller.view().resumableReview, {
    remainingCount: 1,
    startedAt: nowVal,
    wrappingUp: false,
  });
});
