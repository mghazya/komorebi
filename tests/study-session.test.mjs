import test from 'node:test';
import assert from 'node:assert/strict';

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

function makeHarness(overrides = {}) {
  let currentProfile = overrides.profile || newProfile('Learner', 'prof-1');
  const saveCalls = [];
  const reviewStore = overrides.reviewStore || createMemoryReviewStore();
  const changes = [];
  let nowValue = overrides.nowValue ?? 1_700_000_000_000;

  const controller = createStudySession({
    getItems: () => overrides.items || SAMPLE_ITEMS,
    getProfile: () => currentProfile,
    saveProfile: overrides.saveProfile || (async (next) => {
      saveCalls.push(next);
      currentProfile = next;
      return true;
    }),
    getLevelOptions: () => ({ levels: [1, 2], loadedLevels: [1, 2] }),
    reviewStore,
    onChange: (v) => changes.push(v),
    now: () => nowValue,
    random: overrides.random || (() => 0.42),
  });

  return {
    controller,
    getProfile: () => currentProfile,
    setProfile: (p) => { currentProfile = p; },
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
  });

  const idle = controller.view();
  assert.equal(idle.active, false);
  assert.equal(idle.busy, false);
  assert.equal(idle.resumableReview, null);

  // Empty pool returns uniform failed outcome
  const emptyStart = controller.start({ mode: 'practice', items: [] });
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

  // First question (with deterministic random 0.42, check which kind is first)
  const firstKind = started.view.kind;
  assert.ok(firstKind === 'meaning' || firstKind === 'reading');
  assert.ok(started.view.prompt);
  assert.ok(started.view.subtext);
  assert.ok(started.view.inputLabel);
  assert.equal(started.view.canShowInfo, false);

  // If reading is first, test Retry with an alternative reading ('ひと' or 'いつ' or romaji/wrong script)
  // For kanji 一, taught reading is いち; alternative kunyomi is ひと.
  if (firstKind === 'meaning') {
    // Kana in meaning prompt triggers Retry without incrementing answers/mistakes or exposing canShowInfo
    const retryOut = await controller.submitAnswer({ answer: 'いち' });
    assertUniformOutcome(retryOut);
    assert.equal(retryOut.ok, true);
    assert.equal(retryOut.retry, true);
    assert.equal(retryOut.view.feedback.retry, true);
    assert.equal(retryOut.view.canShowInfo, false);
    assert.equal(retryOut.view.progress.answers, 0);
    assert.deepEqual(retryOut.view.hints, []);

    // toggleInfo must fail during retry
    const infoDuringRetry = controller.toggleInfo();
    assertUniformOutcome(infoDuringRetry);
    assert.equal(infoDuringRetry.ok, false);

    // Submit meaning with a small typo ('Ome' for 'One' or 'Singel' for 'Single')
    const typoOut = await controller.submitAnswer({ answer: 'Singel' });
    assertUniformOutcome(typoOut);
    assert.equal(typoOut.ok, true);
    assert.equal(typoOut.retry, false);
    assert.equal(typoOut.view.feedback.correct, true);
    assert.equal(typoOut.view.feedback.typo, true);
    assert.equal(typoOut.view.canShowInfo, true);
    // Reading is still waiting in queue, so reading must NOT be revealable yet
    assert.equal(typoOut.view.revealable.meaning, true);
    assert.equal(typoOut.view.revealable.reading, false);
    assert.ok(typoOut.view.hints.length > 0);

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

    // Now test Retry on reading with alternative kunyomi 'ひと'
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
  } else {
    // Reading first
    const readingRetry = await controller.submitAnswer({ answer: 'ひと' });
    assert.equal(readingRetry.retry, true);
    assert.equal(readingRetry.view.canShowInfo, false);
    assert.equal(readingRetry.view.progress.answers, 0);

    const readingOk = await controller.submitAnswer({ answer: 'ichi' });
    assert.equal(readingOk.ok, true);
    assert.equal(readingOk.view.feedback.correct, true);
    assert.equal(readingOk.view.revealable.reading, true);
    assert.equal(readingOk.view.revealable.meaning, false);

    await controller.continueAnswer();
    const meaningOk = await controller.submitAnswer({ answer: 'Singel' });
    assert.equal(meaningOk.view.feedback.correct, true);
    assert.equal(meaningOk.view.feedback.typo, true);
    assert.equal(meaningOk.view.revealable.meaning, true);
    assert.equal(meaningOk.view.revealable.reading, true);

    const cont2 = await controller.continueAnswer();
    assert.equal(cont2.view.phase, 'done');
  }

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

test('Async-save guard enforces busy lock, stale-owner/session discard, and rollback on failure', async () => {
  let resolveSave;
  let saveMode = 'pending';
  const h = makeHarness({
    saveProfile: () => {
      if (saveMode === 'false') return Promise.resolve(false);
      if (saveMode === 'blocked') return Promise.resolve('blocked');
      if (saveMode === 'reject') return Promise.reject(new Error('network down'));
      return new Promise((resolve) => {
        resolveSave = resolve;
      });
    },
  });

  // Start a Free Practice session first so we can verify snapshot preservation on save failure
  h.controller.start({ mode: 'practice', items: [SAMPLE_ITEMS[0]] });
  assert.equal(h.controller.view().active, true);

  // 1. Concurrent busy lock while save is pending
  const pendingSave = h.controller.markKnown('rad-1');
  assert.equal(h.controller.view().busy, true);

  const blockedSubmit = await h.controller.submitAnswer({ answer: 'Ground' });
  assert.equal(blockedSubmit.ok, false);
  assert.equal(blockedSubmit.blocked, true);

  const blockedStart = h.controller.start({ mode: 'practice', items: [SAMPLE_ITEMS[0]] });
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

  // 2. Stale-owner discard when profile switches mid-save
  h.setProfile(newProfile('Learner 2', 'prof-2'));
  resolveSave(true);
  const staleOwnerOut = await pendingSave;
  assert.equal(staleOwnerOut.ok, false);
  assert.equal(staleOwnerOut.stale, true);
  assert.equal(h.controller.view().busy, false);
  assert.equal(h.controller.view().active, false, 'orphaned session from previous owner is cleared');

  // 3. Stale-session discard when reset() is called mid-save
  const pending2 = h.controller.markKnown('rad-1');
  assert.equal(h.controller.view().busy, true);
  h.controller.reset();
  assert.equal(h.controller.view().busy, false);
  resolveSave(true);
  const staleResetOut = await pending2;
  assert.equal(staleResetOut.ok, false);
  assert.equal(staleResetOut.stale, true);

  // 4. Rollback on false, blocked, and rejected saves
  h.controller.start({ mode: 'practice', items: [SAMPLE_ITEMS[0]] });
  await h.controller.submitAnswer({ answer: 'Ground' });
  const beforeFailView = h.controller.view();

  for (const mode of ['false', 'blocked', 'reject']) {
    saveMode = mode;
    const failOut = await h.controller.markKnown('rad-1');
    assert.equal(failOut.ok, false);
    assert.equal(failOut.saveFailed, true);
    assert.ok(failOut.notice);
    assert.equal(h.controller.view().busy, false);
    assert.equal(h.controller.view().phase, beforeFailView.phase);
    assert.equal(h.controller.view().progress.answers, beforeFailView.progress.answers);
    assert.equal(h.controller.view().feedback.correct, true);
  }
});

test('dismissMilestone does not fire onChange', () => {
  const h = makeHarness();
  h.controller.start({ mode: 'practice', items: [SAMPLE_ITEMS[0]] });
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

test('Lesson completion enters saving phase synchronously, rolls back on failure, and discards stale owner', async () => {
  let resolveSave;
  let saveBehavior = 'pending';
  const savedProfiles = [];
  const h = makeHarness({
    items: [SAMPLE_ITEMS[0]], // rad-1 (meaning only)
    saveProfile: (next) => {
      if (saveBehavior === 'false') return Promise.resolve(false);
      if (saveBehavior === 'reject') return Promise.reject(new Error('offline'));
      if (saveBehavior === 'ok') {
        savedProfiles.push(next);
        return Promise.resolve(true);
      }
      return new Promise((resolve) => {
        resolveSave = (val) => {
          if (val === true) savedProfiles.push(next);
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
  resolveSave(false);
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

  // 4. Stale owner discard if profile changes mid-save
  saveBehavior = 'pending';
  h.controller.start({ mode: 'lesson' });
  h.controller.stepLesson('next');
  await h.controller.submitAnswer({ answer: 'Ground' });
  const stalePromise = h.controller.continueAnswer();
  assert.equal(h.controller.view().phase, 'saving');

  h.setProfile(newProfile('Learner 2', 'prof-2'));
  resolveSave(true);
  const staleOut = await stalePromise;
  assert.equal(staleOut.ok, false);
  assert.equal(staleOut.stale, true);
  assert.equal(h.controller.view().active, false);
  assert.equal(h.controller.view().busy, false);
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
      if (shouldFail) return false;
      h.setProfile(next);
      return true;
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
      if (shouldFail) return false;
      h2.setProfile(next);
      return true;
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

test('Review start batches by reviewBatchSize, caps active pool at 10, and refills from unstarted as items complete', async () => {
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
    profile.progress[`r-${i}`] = {
      stage: 1,
      availableAt: nowVal - (21 - i) * 1000,
      startedAt: nowVal - 100_000,
      lastReviewedAt: null,
      correctReviews: 0,
      incorrectReviews: 0,
      passedAt: null,
    };
  }
  profile.progress['r-future'] = {
    stage: 1,
    availableAt: nowVal + 60_000,
    startedAt: nowVal - 100_000,
    lastReviewedAt: null,
    correctReviews: 0,
    incorrectReviews: 0,
    passedAt: null,
  };

  const h = makeHarness({ items, profile, nowValue: nowVal });

  // Starting with 0 due items returns ok: false with caught-up notice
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

  // Complete all 20 items one by one; as each finishes, unstarted refills the active pool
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
      // While unstarted has items, remaining stays 10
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
  profile.progress['kan-1'] = {
    stage: 4,
    availableAt: nowVal - 1000,
    startedAt: nowVal - 100_000,
    lastReviewedAt: null,
    correctReviews: 3,
    incorrectReviews: 0,
    passedAt: null,
  };

  let saveMode = 'ok';
  const saveCalls = [];
  const h = makeHarness({
    items,
    profile,
    nowValue: nowVal,
    saveProfile: async (next) => {
      if (saveMode === 'false') return false;
      if (saveMode === 'blocked') return 'blocked';
      if (saveMode === 'reject') throw new Error('network error');
      saveCalls.push(next);
      h.setProfile(next);
      return true;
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

  // Save failures ('false', 'blocked', 'reject') roll back answers/correct/feedback/finished/queue
  const finalAnswer = kind2 === 'meaning' ? 'One' : 'ichi';
  for (const mode of ['false', 'blocked', 'reject']) {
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

test('Review discards stale async save completions on profile switch or forced exit without crashing', async () => {
  const nowVal = 1_700_000_000_000;
  const items = [SAMPLE_ITEMS[0]]; // rad-1
  const profile1 = newProfile('Learner 1', 'prof-1');
  profile1.progress['rad-1'] = {
    stage: 1,
    availableAt: nowVal - 1000,
    startedAt: nowVal - 100_000,
    lastReviewedAt: null,
    correctReviews: 0,
    incorrectReviews: 0,
    passedAt: null,
  };

  let resolveSave;
  const h = makeHarness({
    items,
    profile: profile1,
    nowValue: nowVal,
    saveProfile: () => new Promise((resolve) => {
      resolveSave = resolve;
    }),
  });

  // 1. Profile switch mid-save
  h.controller.start({ mode: 'review' });
  const pending1 = h.controller.submitAnswer({ answer: 'Ground' });
  assert.equal(h.controller.view().busy, true);

  const profile2 = newProfile('Learner 2', 'prof-2');
  h.setProfile(profile2);
  resolveSave(true);
  const staleSwitchOut = await pending1;
  assert.equal(staleSwitchOut.ok, false);
  assert.equal(staleSwitchOut.stale, true);
  assert.equal(h.controller.view().active, false);
  assert.equal(h.controller.view().busy, false);
  assert.equal(h.getProfile().progress['rad-1'], undefined, 'new profile must not be mutated');

  // 2. Forced leave mid-save + new session started before save resolves (even if save fails)
  const profile3 = newProfile('Learner 3', 'prof-3');
  profile3.progress['rad-1'] = {
    stage: 1,
    availableAt: nowVal - 1000,
    startedAt: nowVal - 100_000,
    lastReviewedAt: null,
    correctReviews: 0,
    incorrectReviews: 0,
    passedAt: null,
  };
  h.setProfile(profile3);
  h.controller.start({ mode: 'review' });
  const pending2 = h.controller.submitAnswer({ answer: 'Ground' });
  assert.equal(h.controller.view().busy, true);

  const forcedLeave = h.controller.leave({ force: true });
  assert.equal(forcedLeave.ok, true);
  assert.equal(h.controller.view().active, false);

  // Even when save rejects/fails after session was cleared, it must discard cleanly without crashing
  resolveSave(false);
  const staleLeaveOut = await pending2;
  assert.equal(staleLeaveOut.ok, false);
  assert.equal(staleLeaveOut.stale, true);
  assert.equal(h.controller.view().active, false);
  assert.equal(h.controller.view().busy, false);
});

test('Review detects milestones (stages 5, 7, 8, 9 up or down) on view() and Outcome, and dismissMilestone clears silently', async () => {
  const nowVal = 1_700_000_000_000;
  const items = [
    { id: 'r-guru', type: 'radical', level: 1, character: '一', meaning: 'One', meanings: ['One'] },
    { id: 'r-master', type: 'radical', level: 1, character: '二', meaning: 'Two', meanings: ['Two'] },
    { id: 'r-enlight', type: 'radical', level: 1, character: '三', meaning: 'Three', meanings: ['Three'] },
    { id: 'r-burn', type: 'radical', level: 1, character: '四', meaning: 'Four', meanings: ['Four'] },
    { id: 'r-down', type: 'radical', level: 1, character: '五', meaning: 'Five', meanings: ['Five'] },
    { id: 'r-non', type: 'radical', level: 1, character: '六', meaning: 'Six', meanings: ['Six'] },
  ];
  const makeProg = (stage, offset) => ({
    stage,
    availableAt: nowVal - offset,
    startedAt: nowVal - 100_000,
    lastReviewedAt: null,
    correctReviews: stage,
    incorrectReviews: 0,
    passedAt: stage >= 5 ? nowVal - 50_000 : null,
  });

  const profile = newProfile('Learner', 'prof-1');
  profile.progress = {
    'r-guru': makeProg(4, 6000),     // 4 -> 5 (Guru I, up)
    'r-master': makeProg(6, 5000),   // 6 -> 7 (Master, up)
    'r-enlight': makeProg(7, 4000),  // 7 -> 8 (Enlightened, up)
    'r-burn': makeProg(8, 3000),     // 8 -> 9 (Burned, up)
    'r-down': makeProg(5, 2000),     // miss -> 3 (Apprentice III, down from Guru I)
    'r-non': makeProg(1, 1000),      // 1 -> 2 (no milestone)
  };

  const h = makeHarness({ items, profile, nowValue: nowVal });
  h.controller.start({ mode: 'review' });

  const expectedUp = {
    'r-guru': { stageBefore: 4, stageAfter: 5, stageName: 'Guru I', stageBeforeName: 'Apprentice IV' },
    'r-master': { stageBefore: 6, stageAfter: 7, stageName: 'Master', stageBeforeName: 'Guru II' },
    'r-enlight': { stageBefore: 7, stageAfter: 8, stageName: 'Enlightened', stageBeforeName: 'Master' },
    'r-burn': { stageBefore: 8, stageAfter: 9, stageName: 'Burned', stageBeforeName: 'Enlightened' },
  };

  // Process all 6 items in queue order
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

      // dismissMilestone clears it silently without triggering onChange
      const beforeDismissChanges = h.changes.length;
      const dismissOut = h.controller.dismissMilestone();
      assert.equal(dismissOut.ok, true);
      assert.equal(dismissOut.view.milestone, null);
      assert.equal(h.controller.view().milestone, null);
      assert.equal(h.changes.length, beforeDismissChanges, 'dismissMilestone must not trigger onChange');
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

  // Explicit single-item test for down milestone (stage 5 -> 3)
  const pDown = newProfile('Down', 'prof-down');
  pDown.progress['r-down'] = makeProg(5, 1000);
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





