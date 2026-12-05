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

