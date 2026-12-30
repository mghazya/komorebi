import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  CONTEXT_PACK_1_PATH,
  CONTEXT_PACK_2_PATH,
  CONTEXT_PACK_3_PATH,
  CONTEXT_PACK_4_PATH,
  CONTEXT_PACK_5_PATH,
  CONTEXT_PACK_6_PATH,
  CONTEXT_PACK_7_PATH,
  CONTEXT_PACK_8_PATH,
  CONTEXT_PACK_9_PATH,
  CONTEXT_PACK_10_PATH,
  CONTEXT_PACK_11_PATH,
  CONTEXT_PACK_12_PATH,
  CONTEXT_PACKS,
  CONTEXT_PACK_META,
  getContextPackMeta,
  ContextPackError,
  validateContextPack,
  loadContextPack,
  createContextPractice,
} from '../context.mjs';
import { runMechanicalChecks } from '../scripts/validate-context-packs.mjs';
import { renderStudySession, renderDashboard, renderPage } from '../app-view.mjs';
import { projectWorkspace } from '../workspace-projection.mjs';
import { verifyReleaseAssets } from '../scripts/release-assets.mjs';
import {
  createProfileStore,
  validateProfile,
  serializeBackup,
  parseBackupDocument,
  readBackupFile,
} from '../profile.mjs';
import { createCurriculum } from '../curriculum.mjs';
import { newProfile } from '../engine.mjs';
import { renderContextSession } from '../app-view.mjs';

const packRaw = JSON.parse(fs.readFileSync(new URL('../data/context-pack-1.json', import.meta.url), 'utf8'));
const level1Raw = JSON.parse(fs.readFileSync(new URL('../data/level-1.json', import.meta.url), 'utf8'));
const level1Curriculum = createCurriculum({ subjects: level1Raw, availableLevels: [1], loadedLevels: [1] });

const SAVE_OK = Object.freeze({ ok: true, blocked: false, stale: false, notice: null });
const SAVE_STALE = Object.freeze({ ok: false, blocked: false, stale: true, notice: null });
const saveFail = (notice = null, { blocked = false } = {}) => ({ ok: false, blocked, stale: false, notice });

test('Beginner Pack 1 structure, varied answer positions, Q3/Q6 edits, follow-ups, worked examples, and Level 1 subject links', () => {
  const pack = validateContextPack(packRaw);
  assert.equal(pack.id, 'pack:beginner-1');
  assert.equal(pack.label, '3 patterns · 6 questions');
  assert.equal(pack.patterns.length, 3);

  const level1Ids = new Set(level1Raw.map((item) => item.id));
  for (const pattern of pack.patterns) {
    assert.equal(pattern.examples.length, 2, `${pattern.id} should have 2 examples`);
    assert.equal(pattern.questions.length, 2, `${pattern.id} should have 2 questions`);
    assert.equal(pattern.questions.filter((q) => q.isFreshSentence).length, 1, `${pattern.id} must have 1 fresh unseen sentence`);
    for (const subjId of pattern.subjectIds) {
      assert.ok(level1Ids.has(subjId), `Subject ${subjId} in ${pattern.id} must exist in data/level-1.json`);
    }
    for (const q of pattern.questions) {
      assert.ok(q.followUp, `${q.id} must include a prewritten followUp question`);
      assert.notEqual(q.followUp.japanese, q.japanese, `${q.id} followUp must be a fresh sentence, not a repeat`);
      assert.ok(q.followUp.workedExample?.japanese, `${q.id} followUp must include a workedExample`);
      assert.ok(q.followUp.workedExample?.breakdown, `${q.id} followUp workedExample must include a breakdown`);
    }
  }

  const questions = pack.patterns.flatMap((p) => p.questions);
  assert.equal(questions.length, 6);
  assert.deepEqual(
    questions.map((q) => q.correctChoice),
    ['B', 'C', 'A', 'C', 'B', 'A'],
    'Correct answer positions must be varied (2 A, 2 B, 2 C)'
  );
  assert.deepEqual(
    questions.map((q) => q.followUp.correctChoice),
    ['A', 'B', 'C', 'B', 'C', 'A'],
    'Follow-up correct answer positions must also be varied (2 A, 2 B, 2 C)'
  );

  // Verify Q3 edit: ここは駅（　）入り口です。 with choices の, は, を
  const q3 = questions[2];
  assert.equal(q3.id, 'question:no-modifier-1');
  assert.equal(q3.japanese, 'ここは駅（　）入り口です。');
  assert.equal(q3.correctChoice, 'A');
  assert.deepEqual(q3.choices.map((c) => c.text), ['の', 'は', 'を']);

  // Verify Q6 edit: テーブルの上にりんごが三つあります。 with choices A/B/C
  const q6 = questions[5];
  assert.equal(q6.id, 'question:ni-ga-arimasu-2');
  assert.equal(q6.japanese, 'テーブルの上にりんごが三つあります。');
  assert.equal(q6.correctChoice, 'A');
  assert.equal(q6.choices[0].text, 'There are three apples on the table.');
  assert.equal(q6.choices[1].text, 'There are three people at the table.');
  assert.equal(q6.choices[2].text, 'There are three apples under the table.');
});

test('Pack loads on demand only when opened, and a failed pack download leaves lessons/reviews usable', async () => {
  const fetchedUrls = [];
  const recordingFetch = async (url) => {
    fetchedUrls.push(url);
    return { ok: true, json: async () => packRaw };
  };

  // Constructing Practice in Context and reading its catalog performs no Grammar Pack fetch
  const learner = newProfile('Learner', 'learner-on-demand');
  const practice = createContextPractice({
    fetch: recordingFetch,
    getProfile: () => learner,
  });
  const catalog = practice.catalog(learner);
  assert.equal(catalog.packs.length, CONTEXT_PACKS.length);
  assert.deepEqual(fetchedUrls, [], 'Constructing Practice in Context and reading catalog must not fetch any Grammar Pack');

  // Opening a pack triggers the fetch on demand
  const openOutcome = await practice.open(CONTEXT_PACK_META.id);
  assert.equal(openOutcome.ok, true);
  assert.deepEqual(fetchedUrls, [CONTEXT_PACK_1_PATH]);

  // Failed pack download throws ContextPackError cleanly
  await assert.rejects(
    () => loadContextPack({ fetch: async () => ({ ok: false, status: 503 }) }),
    (err) => err instanceof ContextPackError && err.code === 'NETWORK'
  );
});

test('Wrong-answer flow: explains misunderstanding, locks missed sentence against immediate repeat, shows fresh follow-up, and shows worked example on follow-up miss', async () => {
  const controller = createContextPractice({
    fetch: async () => ({ ok: true, json: async () => packRaw }),
    getProfile: () => newProfile('Learner', 'learner-1'),
    getCurriculum: () => level1Curriculum,
  });

  await controller.open('pack:beginner-1');

  // 1. Question 1 starts in quiz phase with reading hidden and no feedback
  const v1 = controller.view();
  assert.equal(v1.phase, 'quiz');
  assert.equal(v1.eyebrow, 'QUESTION 1 OF 6 · EXAMPLE CHECK');
  assert.equal(v1.showReading, false);
  assert.equal(v1.question.japanese, 'ふじ山は大きい山です。');
  assert.equal(v1.pattern.linkedSubjects.length > 0, true);

  // 2. Select wrong choice A on Q1:
  //    - Explains why Choice A doesn't work
  //    - Locks Q1 against immediately repeating the missed sentence ("B" is blocked)
  //    - Offers "Try follow-up question" (canStartFollowUp: true, canAdvance: false)
  const wrongOut = controller.choose('A');
  assert.equal(wrongOut.ok, true);
  assert.equal(wrongOut.view.feedback.stage, 'primary');
  assert.equal(wrongOut.view.feedback.correct, false);
  assert.match(wrongOut.view.feedback.explanation, /大きい \(おおきい\) means “big,” not “above”/);
  assert.equal(wrongOut.view.canStartFollowUp, true);
  assert.equal(wrongOut.view.canAdvance, false);
  assert.equal(wrongOut.view.choices.find((c) => c.id === 'A').stateClass, 'is-incorrect');
  assert.equal(wrongOut.view.choices.find((c) => c.id === 'B').disabled, true);

  const repeatOut = controller.choose('B');
  assert.equal(repeatOut.ok, false);
  assert.equal(repeatOut.blocked, true);

  const blockedAdvance = await controller.next();
  assert.equal(blockedAdvance.ok, false);
  assert.equal(blockedAdvance.blocked, true);
  assert.match(blockedAdvance.notice, /follow-up/i);

  // 3. Transition to fresh follow-up question for Q1 (same grammar point は…です, fresh sentence あの女の人は大人です。)
  const fuStart = controller.startFollowUp();
  assert.equal(fuStart.ok, true);
  assert.equal(fuStart.view.inFollowUp, true);
  assert.equal(fuStart.view.eyebrow, 'FOLLOW-UP FOR QUESTION 1 · SAME GRAMMAR POINT');
  assert.equal(fuStart.view.activeQuestion.japanese, 'あの女の人は大人です。');
  assert.equal(fuStart.view.feedback, null);

  // 4. Answer Q1 follow-up correctly ('A') -> resolves question so learner can continue to Q2
  const fuRight = controller.choose('A');
  assert.equal(fuRight.ok, true);
  assert.equal(fuRight.view.feedback.stage, 'followup');
  assert.equal(fuRight.view.feedback.correct, true);
  assert.equal(fuRight.view.feedback.workedExample, null);
  assert.equal(fuRight.view.canAdvance, true);
  assert.equal(fuRight.view.nextActionLabel, 'Next question (2 of 6)');

  // 5. Advance to Q2, miss BOTH original ('A') AND follow-up ('A') -> worked example attached and step resolved
  const advQ2 = await controller.next();
  assert.equal(advQ2.ok, true);
  assert.equal(advQ2.advanced, true);
  assert.equal(advQ2.view.position, 1);

  controller.choose('A'); // miss Q2 original (correct is 'C')
  controller.startFollowUp();
  const q2FuMiss = controller.choose('A'); // miss Q2 follow-up (correct is 'B')
  assert.equal(q2FuMiss.ok, true);
  assert.equal(q2FuMiss.view.feedback.correct, false);
  assert.equal(q2FuMiss.view.canAdvance, true);
  assert.ok(q2FuMiss.view.feedback.workedExample);
  assert.equal(q2FuMiss.view.feedback.workedExample.japanese, 'あの山はふじ山です。');
  assert.match(q2FuMiss.view.feedback.workedExample.englishText, /^“.*”$/);
  assert.match(q2FuMiss.view.feedback.workedExample.breakdown, /Step 1: Identify who or what the sentence is about/);
});

test('Separate first-attempt and follow-up scoring + unfinished pack guard', async () => {
  let savedProfile = null;
  let saveCalls = 0;
  const learner = newProfile('Learner 1', 'learner-1');
  const controller = createContextPractice({
    fetch: async () => ({ ok: true, json: async () => packRaw }),
    getProfile: () => learner,
    saveProfile: async (nextProfile) => {
      saveCalls += 1;
      savedProfile = nextProfile;
      return SAVE_OK;
    },
  });

  await controller.open('pack:beginner-1');

  // Q1: miss original ('A'), blocked before follow-up, start follow-up, answer follow-up right ('A')
  controller.choose('A');
  const blockedMid = await controller.next();
  assert.equal(blockedMid.ok, false);
  assert.equal(blockedMid.blocked, true);
  assert.equal(saveCalls, 0);

  controller.startFollowUp();
  controller.choose('A');
  assert.equal(controller.view().canAdvance, true);
  await controller.next();

  // Unfinished after 1 question: leaving does not save completion
  assert.equal(saveCalls, 0);

  // Q2: right on 1st try ('C')
  controller.choose('C');
  await controller.next();

  // Q3: miss original ('B'), start follow-up, miss follow-up too ('A' instead of 'C') -> worked example shown
  controller.choose('B');
  controller.startFollowUp();
  controller.choose('A');
  assert.ok(controller.view().feedback.workedExample);
  await controller.next();

  // Q4..Q6: right on 1st try ('C', 'B', 'A')
  for (const [idx, pick] of [[3, 'C'], [4, 'B'], [5, 'A']]) {
    controller.choose(pick);
    if (idx < 5) {
      await controller.next();
    }
  }

  const doneOut = await controller.next();
  assert.equal(doneOut.ok, true);
  assert.equal(doneOut.completed, true);
  assert.equal(doneOut.view.phase, 'done');
  assert.equal(saveCalls, 1);

  const finalScore = doneOut.view.score;
  assert.equal(finalScore.complete, true);
  assert.equal(finalScore.total, 6);
  assert.equal(finalScore.correct, 4, '4 of 6 answered right on the first attempt');
  assert.deepEqual(finalScore.missedQuestions, ['question:wa-desu-1', 'question:no-modifier-1']);
  assert.deepEqual(finalScore.followUp, {
    attempted: 2,
    correct: 1,
    workedExamplesShown: 1,
    items: {
      'question:wa-desu-1': {
        followUpId: 'followup:wa-desu-1',
        choiceId: 'A',
        correct: true,
        workedExampleShown: false,
      },
      'question:no-modifier-1': {
        followUpId: 'followup:no-modifier-1',
        choiceId: 'A',
        correct: false,
        workedExampleShown: true,
      },
    },
  });
  assert.deepEqual(savedProfile.contextPractice['pack:beginner-1'].lastScore, { correct: 4, total: 6 });
});

test('Completing, missing, or leaving a question never changes existing kanji stages or review dates', async () => {
  let baseProfile = {
    id: 'learner-srs',
    name: 'SRS Learner',
    createdAt: 1762300000000,
    unlockedLevel: 2,
    progress: {
      'radical:mountain': { stage: 6, availableAt: 1763500000000, passedAt: 1762310000000 },
      'kanji:山': { stage: 5, availableAt: 1762900000000, passedAt: 1762320000000 },
      'vocabulary:入り口': { stage: 3, availableAt: 1762360000000 },
      'vocabulary:ふじ山': { stage: 1, availableAt: 1762339200000 },
    },
    history: [{ type: 'review', id: 'kanji:山', at: 1762320000000 }],
    settings: { batchSize: 5 },
  };
  const snapshotProgress = JSON.stringify(baseProfile.progress);
  const snapshotHistory = JSON.stringify(baseProfile.history);
  let saveCalls = 0;

  const controller = createContextPractice({
    fetch: async () => ({ ok: true, json: async () => packRaw }),
    getProfile: () => baseProfile,
    saveProfile: async (nextProfile) => {
      saveCalls += 1;
      baseProfile = nextProfile;
      return SAVE_OK;
    },
    now: () => 1762335000000,
  });

  // 1. Leaving mid-pack after missing and answering follow-up does not touch profile at all
  await controller.open('pack:beginner-1');
  controller.choose('C'); // miss Q1
  controller.startFollowUp();
  controller.choose('A'); // resolve Q1 via follow-up
  await controller.next();
  controller.choose('A'); // miss Q2 and leave
  controller.leave();
  assert.equal(saveCalls, 0);
  assert.equal(JSON.stringify(baseProfile.progress), snapshotProgress);

  // 2. Completing the pack with misses & follow-ups updates only contextPractice
  await controller.open('pack:beginner-1');
  // Q1: miss original ('A'), get follow-up right ('A')
  controller.choose('A');
  controller.startFollowUp();
  controller.choose('A');
  await controller.next();
  // Q2: right ('C')
  controller.choose('C');
  await controller.next();
  // Q3: right ('A')
  controller.choose('A');
  await controller.next();
  // Q4: miss original ('A'), miss follow-up ('A') -> worked example
  controller.choose('A');
  controller.startFollowUp();
  controller.choose('A');
  await controller.next();
  // Q5: right ('B')
  controller.choose('B');
  await controller.next();
  // Q6: right ('A')
  controller.choose('A');

  const doneOut = await controller.next();
  assert.equal(doneOut.ok, true);
  assert.equal(saveCalls, 1);
  assert.equal(doneOut.view.score.correct, 4);
  assert.equal(doneOut.view.score.total, 6);
  assert.equal(doneOut.view.score.followUp.attempted, 2);
  assert.equal(doneOut.view.score.followUp.correct, 1);
  assert.equal(doneOut.view.score.followUp.workedExamplesShown, 1);

  assert.equal(JSON.stringify(baseProfile.progress), snapshotProgress, 'SRS stages and availableAt dates must be untouched');
  assert.equal(JSON.stringify(baseProfile.history), snapshotHistory, 'SRS history must be untouched');
  assert.equal(baseProfile.unlockedLevel, 2, 'unlockedLevel must be untouched');
  assert.deepEqual(baseProfile.contextPractice['pack:beginner-1'], {
    completedAt: 1762335000000,
    patterns: ['grammar:wa-desu', 'grammar:no-modifier', 'grammar:ni-ga-arimasu'],
    lastScore: { correct: 4, total: 6 },
    bestScore: { correct: 4, total: 6 },
    missedQuestions: ['question:wa-desu-1', 'question:no-modifier-2'],
    followUp: {
      attempted: 2,
      correct: 1,
      workedExamplesShown: 1,
      items: {
        'question:wa-desu-1': {
          followUpId: 'followup:wa-desu-1',
          choiceId: 'A',
          correct: true,
          workedExampleShown: false,
        },
        'question:no-modifier-2': {
          followUpId: 'followup:no-modifier-2',
          choiceId: 'A',
          correct: false,
          workedExampleShown: true,
        },
      },
    },
    attempts: 1,
  });
});

async function completePackWithOneFollowUp({ profile, saveProfile, now }) {
  const controller = createContextPractice({
    fetch: async () => ({ ok: true, json: async () => packRaw }),
    getProfile: () => profile,
    saveProfile,
    now: () => now,
  });
  await controller.open('pack:beginner-1');
  const q1 = controller.view().question;
  const wrongChoice = q1.choices.find((c) => c.id !== q1.correctChoice).id;
  controller.choose(wrongChoice);
  controller.startFollowUp();
  controller.choose(q1.followUp.correctChoice);
  let out = await controller.next();
  while (out.view.phase === 'quiz') {
    controller.choose(out.view.question.correctChoice);
    out = await controller.next();
  }
  return out;
}

test('Storage verification: guest reload, backup round-trip, two-session sync, and two-account isolation', async () => {
  // 1. Guest reload & multi-guest isolation in localStorage
  const guest1 = {
    ...newProfile('Guest 1', 'guest-1'),
    progress: { 'kanji:山': { stage: 4, availableAt: 1762400000000 } },
  };
  const guest2 = {
    ...newProfile('Guest 2', 'guest-2'),
    progress: { 'kanji:川': { stage: 2, availableAt: 1762380000000 } },
  };
  let guest1Completed = null;
  const guestOutcome = await completePackWithOneFollowUp({
    profile: guest1,
    saveProfile: async (next) => {
      guest1Completed = next;
      return SAVE_OK;
    },
    now: 1762336000000,
  });
  assert.equal(guestOutcome.ok, true);
  const savedStore = JSON.stringify({
    version: 1,
    activeProfileId: guest1Completed.id,
    profiles: [guest1Completed, guest2],
  });

  // Simulate reload through readState's validateProfile map
  const reloadedData = JSON.parse(savedStore);
  reloadedData.profiles = reloadedData.profiles.map(validateProfile);
  assert.deepEqual(reloadedData.profiles[0].contextPractice['pack:beginner-1'].lastScore, { correct: 5, total: 6 });
  assert.deepEqual(reloadedData.profiles[0].contextPractice['pack:beginner-1'].followUp.correct, 1);
  assert.deepEqual(reloadedData.profiles[0].progress, guest1.progress);
  assert.equal(reloadedData.profiles[1].contextPractice, undefined, 'Guest 2 must remain isolated');

  // 2. Backup round-trip (serializeBackup -> parseBackupDocument & readBackupFile)
  const backupText = serializeBackup(reloadedData.profiles[0], { exportedAt: '2026-11-05T09:00:00.000Z' });
  const parsedFromDoc = parseBackupDocument(JSON.parse(backupText));
  assert.deepEqual(parsedFromDoc, reloadedData.profiles[0]);
  const parsedFromFile = await readBackupFile({
    size: Buffer.byteLength(backupText, 'utf8'),
    text: async () => backupText,
  });
  assert.deepEqual(parsedFromFile, reloadedData.profiles[0]);

  // 3. Sync across two sessions for the same account + 4. Isolation between two disposable accounts
  const remoteRows = new Map();
  let activeSessionUser = { id: 'acct-disposable-a', email: 'a@example.com' };

  const makeMockCloud = (getSessionFn, extra = {}) => ({
    isConfigured: true,
    getSession: getSessionFn,
    async loadProfile() {
      const s = getSessionFn();
      if (!s) throw new Error('Not signed in');
      const row = remoteRows.get(s.user.id);
      return row ? JSON.parse(JSON.stringify(row)) : null;
    },
    async saveProfile(profile, expectedRevision) {
      const s = getSessionFn();
      if (!s) throw new Error('Not signed in');
      const current = remoteRows.get(s.user.id);
      const currentRev = current ? current.revision : 0;
      assert.equal(expectedRevision, currentRev, 'Expected revision must match remote revision');
      const nextRow = {
        profile: JSON.parse(JSON.stringify({ ...profile, id: s.user.id })),
        revision: currentRev + 1,
      };
      remoteRows.set(s.user.id, nextRow);
      return JSON.parse(JSON.stringify(nextRow));
    },
    ...extra,
  });

  remoteRows.set('acct-disposable-a', {
    revision: 1,
    profile: {
      id: 'acct-disposable-a',
      name: 'Account A',
      createdAt: 1762300000000,
      progress: { 'kanji:入': { stage: 5, availableAt: 1762900000000, passedAt: 1762300000000 } },
    },
  });

  const storage1 = new Map();
  const storage2 = new Map();
  const mockStore = (m) => ({
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  });

  const profileStore1 = createProfileStore({
    cloud: makeMockCloud(
      () => (activeSessionUser ? { user: activeSessionUser } : null),
      {
        async signOut() {
          activeSessionUser = null;
        },
        async signIn(email) {
          activeSessionUser = { id: 'acct-disposable-b', email };
          return { user: activeSessionUser };
        },
      },
    ),
    storage: mockStore(storage1),
    events: null,
    newProfile: (name, id) => newProfile(name, id),
  });
  const profileStore2 = createProfileStore({
    cloud: makeMockCloud(() => ({ user: { id: 'acct-disposable-a', email: 'a@example.com' } })),
    storage: mockStore(storage2),
    events: null,
    newProfile: (name, id) => newProfile(name, id),
  });

  await profileStore1.start();
  await profileStore2.start();

  const syncOutcome = await completePackWithOneFollowUp({
    profile: profileStore1.view().profile,
    saveProfile: (next) => profileStore1.save(next),
    now: 1762337000000,
  });
  assert.equal(syncOutcome.ok, true);

  await profileStore2.reload();
  assert.deepEqual(profileStore2.view().profile.contextPractice['pack:beginner-1'].lastScore, { correct: 5, total: 6 });
  assert.deepEqual(profileStore2.view().profile.contextPractice['pack:beginner-1'].followUp.correct, 1);

  const signOutOutcome = await profileStore1.signOut();
  assert.equal(signOutOutcome.ok, true);
  const signInOutcome = await profileStore1.signIn('b@example.com', 'password123');
  assert.equal(signInOutcome.ok, true);
  assert.equal(profileStore1.view().profile.contextPractice, undefined, 'Account B must not inherit Account A completion');

  profileStore1.dispose();
  profileStore2.dispose();
});

test('End-to-end Practice in Context flow: miss original -> explain -> follow-up understood, miss follow-up -> worked example, and completion breakdown', async () => {
  let activeProfile = {
    ...newProfile('Active Learner', 'learner-active'),
    progress: {
      'kanji:山': { stage: 5, availableAt: 1762900000000, passedAt: 1762300000000 },
      'vocabulary:入り口': { stage: 2, availableAt: 1762350000000 },
    },
  };
  let inactiveProfile = {
    ...newProfile('Other Learner', 'learner-other'),
    progress: { 'kanji:川': { stage: 3, availableAt: 1762360000000 } },
  };
  const srsSnapshot = JSON.stringify(activeProfile.progress);

  const controller = createContextPractice({
    fetch: async () => ({ ok: true, json: async () => packRaw }),
    getProfile: () => activeProfile,
    saveProfile: async (next) => {
      if (next.id === activeProfile.id) activeProfile = validateProfile(next);
      return SAVE_OK;
    },
    getCurriculum: () => level1Curriculum,
    now: () => 1762336000000,
  });

  // 1. Open pack -> starts at Question 1
  const openOut = await controller.open('pack:beginner-1');
  assert.equal(openOut.ok, true);
  assert.equal(controller.view().position, 0);

  // 2. Q1: miss original ('A'), cannot advance until follow-up is completed
  controller.choose('A');
  const blockedNext = await controller.next();
  assert.equal(blockedNext.ok, false);
  assert.equal(blockedNext.blocked, true);
  assert.equal(controller.view().position, 0, 'Cannot skip follow-up after missing original question');

  const fuStart = controller.startFollowUp();
  assert.equal(fuStart.ok, true);
  assert.equal(fuStart.view.inFollowUp, true);
  controller.choose('A'); // Q1 follow-up correct ('A')
  const advQ2 = await controller.next();
  assert.equal(advQ2.ok, true);
  assert.equal(advQ2.view.position, 1);
  assert.equal(advQ2.view.inFollowUp, false);

  // 3. Q2: miss original ('A'), then miss follow-up ('A' instead of 'B') -> shows worked example and lets learner continue
  controller.choose('A');
  controller.startFollowUp();
  controller.choose('A');
  assert.ok(controller.view().feedback.workedExample, 'Worked example shown when follow-up is missed');
  const advQ3 = await controller.next();
  assert.equal(advQ3.ok, true);
  assert.equal(advQ3.view.position, 2);

  // 4. Q3..Q6: right on first attempt ('A', 'C', 'B', 'A')
  for (const [idx, pick] of [[2, 'A'], [3, 'C'], [4, 'B'], [5, 'A']]) {
    assert.equal(controller.view().position, idx);
    controller.choose(pick);
    await controller.next();
  }

  // 5. Pack is done, completion screen shows both first-attempt score (4/6) and follow-up outcome (1/2)
  const doneView = controller.view();
  assert.equal(doneView.phase, 'done');
  const doneHtml = renderContextSession(doneView);
  assert.match(doneHtml, /4\/6/);
  assert.match(doneHtml, /1\/2/);
  assert.match(doneHtml, /First try: Missed/);
  assert.match(doneHtml, /Follow-up: Understood/);
  assert.match(doneHtml, /Follow-up: Missed · Worked example reviewed/);

  assert.deepEqual(activeProfile.contextPractice['pack:beginner-1'].lastScore, { correct: 4, total: 6 });
  assert.equal(activeProfile.contextPractice['pack:beginner-1'].followUp.attempted, 2);
  assert.equal(activeProfile.contextPractice['pack:beginner-1'].followUp.correct, 1);
  assert.equal(activeProfile.contextPractice['pack:beginner-1'].followUp.workedExamplesShown, 1);
  assert.equal(JSON.stringify(activeProfile.progress), srsSnapshot);
  assert.equal(inactiveProfile.contextPractice, undefined);

  // 6. Catalog summary reflects first-try and follow-up counts
  const cat = controller.catalog(activeProfile);
  assert.equal(cat.completedCount, 1);
  assert.deepEqual(cat.packs[0].record.lastScore, { correct: 4, total: 6 });
  assert.equal(cat.packs[0].record.followUp.correct, 1);
  assert.equal(cat.packs[0].record.followUp.attempted, 2);
});

test('Automated mechanical checks: coverage checklist, resumable skip, Packs 2-4 structure, on-demand loading, and multi-pack completion isolation', async () => {
  // 1. Run mechanical validator twice to verify idempotency and resumable skip of approved packs
  const checkRun1 = runMechanicalChecks();
  const checkRun2 = runMechanicalChecks();
  assert.equal(checkRun1.ok, true);
  assert.deepEqual(checkRun1, checkRun2, 'Rerunning mechanical checks must be idempotent and resume from checklist');
  assert.deepEqual(checkRun1.skippedApprovedPacks, [
    'pack:beginner-1',
    'pack:beginner-2',
    'pack:beginner-3',
    'pack:beginner-4',
    'pack:beginner-5',
    'pack:beginner-6',
    'pack:beginner-7',
    'pack:beginner-8',
    'pack:beginner-9',
    'pack:beginner-10',
    'pack:beginner-11',
    'pack:beginner-12',
  ]);
  assert.equal(checkRun1.totalChecklistEntries, 147);
  assert.equal(checkRun1.taughtMeaningsCount, 42);
  assert.ok(checkRun1.flaggedMeaningsCount >= 8, 'Ambiguous/overlapping or deferred items must be flagged');

  // 2. Verify each of the new packs (Packs 2-10) loads on demand by packId
  const packPathsById = {
    'pack:beginner-1': CONTEXT_PACK_1_PATH,
    'pack:beginner-2': CONTEXT_PACK_2_PATH,
    'pack:beginner-3': CONTEXT_PACK_3_PATH,
    'pack:beginner-4': CONTEXT_PACK_4_PATH,
    'pack:beginner-5': CONTEXT_PACK_5_PATH,
    'pack:beginner-6': CONTEXT_PACK_6_PATH,
    'pack:beginner-7': CONTEXT_PACK_7_PATH,
    'pack:beginner-8': CONTEXT_PACK_8_PATH,
    'pack:beginner-9': CONTEXT_PACK_9_PATH,
    'pack:beginner-10': CONTEXT_PACK_10_PATH,
    'pack:beginner-11': CONTEXT_PACK_11_PATH,
    'pack:beginner-12': CONTEXT_PACK_12_PATH,
  };
  let learner = {
    ...newProfile('Multi-Pack Learner', 'learner-multipack'),
    progress: {
      'kanji:山': { stage: 5, availableAt: 1762900000000, passedAt: 1762300000000 },
      'vocabulary:入る': { stage: 3, availableAt: 1762360000000 },
    },
  };
  const srsBefore = JSON.stringify(learner.progress);

  for (const meta of CONTEXT_PACKS.slice(1)) {
    assert.equal(getContextPackMeta(meta.id)?.path, packPathsById[meta.id]);
    const raw = JSON.parse(fs.readFileSync(new URL(`.${meta.path}`, import.meta.url), 'utf8'));
    let fetchedUrl = null;
    const controller = createContextPractice({
      fetch: async (url) => {
        fetchedUrl = url;
        return { ok: true, json: async () => raw };
      },
      getProfile: () => learner,
      saveProfile: async (nextProfile) => {
        learner = nextProfile;
        return SAVE_OK;
      },
      now: () => 1762340000000,
    });

    const openOut = await controller.open(meta.id);
    assert.equal(openOut.ok, true);
    assert.equal(fetchedUrl, meta.path, `${meta.id} must load on demand from ${meta.path}`);
    assert.equal(controller.view().totalQuestions, 6);

    // Miss Q1 on first attempt, then get Q1 follow-up right; answer Q2..Q6 right on first attempt
    const q1 = controller.view().question;
    const q1Wrong = q1.choices.find((c) => c.id !== q1.correctChoice).id;
    controller.choose(q1Wrong);
    controller.startFollowUp();
    controller.choose(q1.followUp.correctChoice);
    await controller.next();

    for (let i = 1; i < 6; i++) {
      controller.choose(controller.view().question.correctChoice);
      const nextOut = await controller.next();
      if (i === 5) {
        assert.equal(nextOut.ok, true);
        assert.equal(nextOut.completed, true);
        assert.equal(nextOut.view.score.correct, 5);
        assert.equal(nextOut.view.score.followUp.attempted, 1);
        assert.equal(nextOut.view.score.followUp.correct, 1);
      }
    }
  }

  // Verify all new packs saved their separate first-attempt and follow-up scores without touching SRS
  assert.equal(JSON.stringify(learner.progress), srsBefore, 'Completing Packs 2-7 must never alter kanji/vocab stages or review dates');
  for (const pid of [
    'pack:beginner-2',
    'pack:beginner-3',
    'pack:beginner-4',
    'pack:beginner-5',
    'pack:beginner-6',
    'pack:beginner-7',
  ]) {
    assert.deepEqual(learner.contextPractice[pid].lastScore, { correct: 5, total: 6 });
    assert.equal(learner.contextPractice[pid].followUp.attempted, 1);
    assert.equal(learner.contextPractice[pid].followUp.correct, 1);
  }
  const validatedLearner = validateProfile(learner);
  assert.deepEqual(validatedLearner, learner);
});

test('Tap-to-read word help: interactive words, cloze blank hiding, contextual readings, and answer isolation', async () => {
  const controller = createContextPractice({
    fetch: async () => ({
      ok: true,
      json: async () => JSON.parse(fs.readFileSync(CONTEXT_PACK_1_PATH, 'utf8')),
    }),
    getProfile: () => newProfile('Word Help User', 'wh-user'),
  });
  await controller.open('pack:beginner-1');

  // 1. Session initialization includes activeWordHelp: null
  let v = controller.view();
  assert.equal(v.activeWordHelp, null);

  // 2. Q1 words are defined and match sentence exactly
  const q1 = v.question;
  assert.ok(Array.isArray(q1.words) && q1.words.length > 0);
  const q1Reconstructed = q1.words.map((w) => w.text).join('');
  assert.equal(q1Reconstructed, q1.japanese);

  // Contextual particles: は has kana 'わ' and romaji 'wa'
  const waWord = q1.words.find((w) => w.text === 'は');
  assert.ok(waWord);
  assert.equal(waWord.kana, 'わ');
  assert.equal(waWord.romaji, 'wa');
  assert.equal(waWord.meaning, 'topic marker');

  // 3. Toggling word help with setWordHelp
  controller.setWordHelp(0); // activate word 0: ふじ山
  assert.equal(controller.view().activeWordHelp, 0);

  // Calling again with the same index toggles off (null)
  controller.setWordHelp(0);
  assert.equal(controller.view().activeWordHelp, null);

  // Setting another word
  controller.setWordHelp(2); // 大きい
  assert.equal(controller.view().activeWordHelp, 2);

  // 4. Word help does not alter answer choice selection or scores
  assert.equal(controller.view().selectedChoice, null);
  controller.choose('B'); // Choose correct answer B
  assert.equal(controller.view().selectedChoice, 'B');
  assert.equal(controller.view().isResolved, true);
  // Word help is preserved when an answer is selected (does not clear)
  assert.equal(controller.view().activeWordHelp, 2);

  // Toggling word help after an answer has been selected does not clear or change the chosen answer
  controller.setWordHelp(1);
  v = controller.view();
  assert.equal(v.activeWordHelp, 1);
  assert.equal(v.selectedChoice, 'B');
  assert.equal(v.isResolved, true);

  // 5. Render checks for word buttons, .context-word-cluster, and word help tray
  const htmlWordActive = renderContextSession(v);
  assert.match(htmlWordActive, /class="context-word-btn is-active"[^>]*data-word-index="1"/);
  assert.match(htmlWordActive, /aria-expanded="true"/);
  assert.match(htmlWordActive, /aria-controls="context-word-help-tray"/);
  assert.match(htmlWordActive, /class="context-word-help-tray has-word"/);
  assert.match(htmlWordActive, /class="context-word-help-kana"[^>]*>わ<\/span>/);
  assert.match(htmlWordActive, /class="context-word-help-romaji">wa<\/span>/);
  assert.match(htmlWordActive, /class="context-word-help-meaning">topic marker<\/span>/);
  assert.match(htmlWordActive, /data-action="close-context-word-help"/);
  assert.match(htmlWordActive, /<span class="context-word-cluster">/);

  // Render when word help is closed (idle)
  controller.setWordHelp(null);
  const htmlIdle = renderContextSession(controller.view());
  assert.match(htmlIdle, /class="context-word-help-tray is-idle"/);
  assert.match(htmlIdle, /Tap or click a word for reading &amp; meaning/);
  assert.doesNotMatch(htmlIdle, /class="context-word-help-tray has-word"/);

  // 6. Q3 Cloze blank hiding and compound word:
  //    ここは駅（　）入り口です。
  await controller.next(); // Q1 -> Q2
  controller.choose(controller.view().question.correctChoice);
  await controller.next(); // Q2 -> Q3
  const q3View = controller.view();
  const q3 = q3View.question;
  assert.ok(q3.words);
  const blankIdx = q3.words.findIndex((w) => w.blank);
  assert.ok(blankIdx >= 0, 'Cloze question must include a blank word item');
  const blankWord = q3.words[blankIdx];
  assert.equal(blankWord.text, '（　）');
  assert.equal(blankWord.kana, undefined);
  assert.equal(blankWord.meaning, undefined);
  assert.equal(controller.setWordHelp(blankIdx).ok, false, 'Cloze blank index must be rejected');

  // Compound word: 入り口 is treated as one word
  const entranceWord = q3.words.find((w) => w.text === '入り口');
  assert.ok(entranceWord, '入り口 must be a single entry');
  assert.equal(entranceWord.kana, 'いりぐち');
  assert.equal(entranceWord.romaji, 'iriguchi');
  assert.equal(entranceWord.meaning, 'entrance');

  // Render Q3 to check blank rendering
  const htmlQ3 = renderContextSession(q3View);
  assert.match(htmlQ3, /<span class="context-word-blank" aria-label="blank">（　）<\/span>/);
  // Ensure the blank is NOT wrapped in a word button
  assert.doesNotMatch(htmlQ3, /<button[^>]*class="context-word-btn"[^>]*>（　）<\/button>/);
  // Ensure 入り口 is rendered as one button
  assert.match(htmlQ3, /<button type="button" class="context-word-btn "[^>]*>入り口<\/button>/);

  // 7. Validation rejects malformed word definitions
  const pack1 = validateContextPack(JSON.parse(fs.readFileSync(CONTEXT_PACK_1_PATH, 'utf8')));
  assert.throws(
    () => validateContextPack({
      ...pack1,
      patterns: [{
        ...pack1.patterns[0],
        questions: [{
          ...pack1.patterns[0].questions[0],
          words: [{ text: 'wrong', kana: 'w', romaji: 'w', meaning: 'm' }], // mismatch
        }],
      }],
    }),
    /does not match sentence/
  );

  // 8. Verify across all 10 packs that every primary and follow-up question includes validated word help
  for (let packNum = 1; packNum <= 10; packNum++) {
    const raw = JSON.parse(fs.readFileSync(`data/context-pack-${packNum}.json`, 'utf8'));
    const validated = validateContextPack(raw);
    for (const pat of validated.patterns) {
      for (const q of pat.questions) {
        for (const item of [q, q.followUp]) {
          assert.ok(Array.isArray(item.words) && item.words.length > 0, `Missing words in ${item.id}`);
          if (Array.isArray(item.dialogue)) {
            assert.equal(
              item.words.map((w) => w.text).join(''),
              item.dialogue.map((t) => t.japanese).join(''),
              `Dialogue word mismatch in ${item.id}`
            );
          } else {
            assert.equal(item.words.map((w) => w.text).join(''), item.japanese, `Mismatch in ${item.id}`);
          }
          for (const w of item.words) {
            if (w.blank) {
              assert.equal(w.kana, undefined, `Blank in ${item.id} must not leak kana`);
              assert.equal(w.meaning, undefined, `Blank in ${item.id} must not leak meaning`);
            } else if (!w.punctuation) {
              assert.ok(w.text && w.kana && w.romaji && w.meaning, `Missing fields in ${item.id} word ${w.text}`);
            }
          }
        }
      }
    }
  }
});

test('Release readiness: centralized asset versioning, 360px / 200% zoom styling, cloze secrecy, and scoring invariance', async () => {
  // 1. Structural release asset versioning invariants (clean imports, uniform tag, complete importmap, valid CSP hash)
  const releaseAssets = verifyReleaseAssets();
  assert.equal(releaseAssets.ok, true);
  assert.ok(releaseAssets.tag, 'index.html must define a unified release tag');

  // 2. CSS supports long word-help cards at 360px viewport and 200% text size
  const css = fs.readFileSync('style.css', 'utf8');
  assert.match(css, /\.context-word-help-main[\s\S]*?overflow-wrap:\s*anywhere;/, 'context-word-help-main must support overflow-wrap: anywhere');
  assert.match(css, /\.context-word-help-main[\s\S]*?word-break:\s*break-word;/, 'context-word-help-main must support word-break: break-word');
  assert.match(css, /\.context-word-help-card[\s\S]*?align-items:\s*flex-start;/, 'context-word-help-card must align top to keep close button stable');
  assert.match(css, /@media\s*\(max-width:\s*380px\)/, 'style.css must have dedicated 360-380px narrow phone media query');

  // 3. Render longest word card (下げませんでした in Pack 6 Q6)
  const pack6Controller = createContextPractice({
    fetch: async () => ({
      ok: true,
      json: async () => JSON.parse(fs.readFileSync(CONTEXT_PACK_6_PATH, 'utf8')),
    }),
    getProfile: () => newProfile('Pack 6 Learner', 'p6-learner'),
  });
  await pack6Controller.open('pack:beginner-6');
  while (pack6Controller.view().question.id !== 'question:mashita-past-2') {
    pack6Controller.choose(pack6Controller.view().question.correctChoice);
    await pack6Controller.next();
  }
  const wordIdx = pack6Controller.view().question.words.findIndex((w) => w.text === '下げませんでした');
  assert.ok(wordIdx >= 0);
  pack6Controller.setWordHelp(wordIdx);

  const htmlLongCard = renderContextSession(pack6Controller.view());
  assert.match(htmlLongCard, /下げませんでした/);
  assert.match(htmlLongCard, /さげませんでした/);
  assert.match(htmlLongCard, /sagemasen deshita/);
  assert.match(htmlLongCard, /did not lower/);
  assert.match(htmlLongCard, /data-action="close-context-word-help"/);

  // 4. Hidden cloze answers across all fill-in-the-blank questions
  for (let pNum = 1; pNum <= 10; pNum++) {
    const raw = JSON.parse(fs.readFileSync(`data/context-pack-${pNum}.json`, 'utf8'));
    for (const pat of raw.patterns) {
      for (const q of pat.questions) {
        for (const item of [q, q.followUp]) {
          if (item.kind === 'cloze') {
            assert.ok(item.japanese.includes('（　）') || item.japanese.includes('(  )'), `${item.id} cloze must contain blank indicator`);
            const blankW = item.words.find((w) => w.blank);
            assert.ok(blankW, `${item.id} must define a blank word object`);
            assert.equal(blankW.kana, undefined);
            assert.equal(blankW.romaji, undefined);
            assert.equal(blankW.meaning, undefined);
          }
        }
      }
    }
  }

  // 5. Unchanged scoring & isolation when toggling word help
  const sScoringController = createContextPractice({
    fetch: async () => ({
      ok: true,
      json: async () => JSON.parse(fs.readFileSync(CONTEXT_PACK_6_PATH, 'utf8')),
    }),
    getProfile: () => newProfile('Scoring Learner', 'scoring-learner'),
  });
  await sScoringController.open('pack:beginner-6');
  sScoringController.setWordHelp(0);
  sScoringController.setWordHelp(1);
  sScoringController.setWordHelp(null);
  assert.equal(sScoringController.view().selectedChoice, null, 'Word help lookup must never select a choice');
  assert.equal(sScoringController.view().resolvedCount, 0, 'Word help lookup must never resolve a question');

  sScoringController.choose(sScoringController.view().question.correctChoice);
  const resolvedBefore = sScoringController.view().resolvedCount;
  const choiceBefore = sScoringController.view().selectedChoice;
  sScoringController.setWordHelp(2);
  assert.equal(sScoringController.view().resolvedCount, resolvedBefore, 'Word help lookup must never alter resolvedCount');
  assert.equal(sScoringController.view().selectedChoice, choiceBefore, 'Word help lookup must never alter selectedChoice');
});

function copyValidatorFixture(tmpDir) {
  fs.cpSync('data', path.join(tmpDir, 'data'), { recursive: true });
  fs.cpSync('authoring', path.join(tmpDir, 'authoring'), { recursive: true });
}

test('Validator enforces all structural and mechanical checks on live/approved packs (approval status never skips structural validation)', () => {
  // 1. All 10 packs are unconditionally reported as structurally validated
  const result = runMechanicalChecks();
  assert.equal(result.ok, true);
  assert.deepEqual(result.structurallyValidatedPacks, [
    'pack:beginner-1',
    'pack:beginner-2',
    'pack:beginner-3',
    'pack:beginner-4',
    'pack:beginner-5',
    'pack:beginner-6',
    'pack:beginner-7',
    'pack:beginner-8',
    'pack:beginner-9',
    'pack:beginner-10',
    'pack:beginner-11',
    'pack:beginner-12',
  ]);
  assert.deepEqual(result.skippedFromRegeneration, [
    'pack:beginner-1',
    'pack:beginner-2',
    'pack:beginner-3',
    'pack:beginner-4',
    'pack:beginner-5',
    'pack:beginner-6',
    'pack:beginner-7',
    'pack:beginner-8',
    'pack:beginner-9',
    'pack:beginner-10',
    'pack:beginner-11',
    'pack:beginner-12',
  ]);

  // Helper to run checks in an isolated temporary root directory with a modified pack
  const runWithModifiedPack = (packFileName, modifierFn) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'validator-regression-'));
    try {
      copyValidatorFixture(tmpDir);

      const packFilePath = path.join(tmpDir, 'data', packFileName);
      const raw = JSON.parse(fs.readFileSync(packFilePath, 'utf8'));
      modifierFn(raw);
      fs.writeFileSync(packFilePath, JSON.stringify(raw, null, 2));

      runMechanicalChecks({ rootDir: tmpDir });
      assert.fail(`Expected runMechanicalChecks to throw on corrupted ${packFileName}`);
    } catch (err) {
      if (err.name === 'AssertionError') throw err;
      return err.message;
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  };

  // 2. Regression Check A: Live pack:beginner-1 missing follow-up throws
  const errA = runWithModifiedPack('context-pack-1.json', (pack) => {
    delete pack.patterns[0].questions[0].followUp;
  });
  assert.match(errA, /missing a valid fresh follow-up question/, 'Live pack with missing follow-up must fail validation');

  // 3. Regression Check B: Live pack:beginner-5 with broken choice explanation throws
  const errB = runWithModifiedPack('context-pack-5.json', (pack) => {
    const correctC = pack.patterns[0].questions[0].choices.find(
      (c) => c.id === pack.patterns[0].questions[0].correctChoice
    );
    correctC.explanation = 'Random invalid feedback text without affirmation';
  });
  assert.match(errB, /must affirm why it works/, 'Live pack with non-affirming correct choice feedback must fail validation');

  // 4. Regression Check C: Live pack:beginner-7 with broken key variety throws
  const errC = runWithModifiedPack('context-pack-7.json', (pack) => {
    // Replace any correctChoice C with B (and affirm B, distractor C) so position C is never used
    for (const pat of pack.patterns) {
      for (const q of pat.questions) {
        for (const item of [q, q.followUp]) {
          if (item && item.correctChoice === 'C') {
            item.correctChoice = 'B';
            const bChoice = item.choices.find((c) => c.id === 'B');
            if (bChoice) bChoice.explanation = 'That’s right! Choice B is correct.';
            const cChoice = item.choices.find((c) => c.id === 'C');
            if (cChoice) cChoice.explanation = 'Not quite. Choice C is incorrect.';
          }
        }
      }
    }
  });
  assert.match(errC, /do not use choice position C/, 'Live pack with unvaried answer keys must fail validation');
});

test('Grammar Pack validator reads coverage checklist from authoring/ and names new path in parity error', () => {
  assert.equal(
    fs.existsSync('data/context-coverage-checklist.json'),
    false,
    'Coverage checklist must not live under data/'
  );
  assert.equal(
    fs.existsSync('authoring/context-coverage-checklist.json'),
    true,
    'Coverage checklist must live under authoring/'
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'validator-checklist-path-'));
  try {
    copyValidatorFixture(tmpDir);

    const checklistPath = path.join(tmpDir, 'authoring', 'context-coverage-checklist.json');
    const checklist = JSON.parse(fs.readFileSync(checklistPath, 'utf8'));
    checklist.packs = checklist.packs.filter((p) => p.packId !== 'pack:beginner-1');
    fs.writeFileSync(checklistPath, JSON.stringify(checklist, null, 2));

    assert.throws(
      () => runMechanicalChecks({ rootDir: tmpDir }),
      /Pack pack:beginner-1 is missing from authoring\/context-coverage-checklist\.json/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SRS Progress Invariance: Populated Radicals, Kanji, and Vocabulary across stages 1-9 remain untouched during context practice', async () => {
  const NOW = 1762300000000;
  const populatedProgress = {
    'radical:barb': { stage: 1, availableAt: NOW - 3600000 * 3 },
    'radical:big': { stage: 5, availableAt: NOW + 3600000 * 48, passedAt: NOW - 3600000 * 72 },
    'radical:construction': { stage: 9, availableAt: 0, burnedAt: NOW - 86400000 * 90 },
    'kanji:上': { stage: 2, availableAt: NOW + 3600000 * 8 },
    'kanji:下': { stage: 4, availableAt: NOW - 60000 },
    'kanji:大': { stage: 7, availableAt: NOW + 86400000 * 14, passedAt: NOW - 86400000 * 30 },
    'vocabulary:上': { stage: 3, availableAt: NOW + 3600000 * 24 },
    'vocabulary:大人': { stage: 6, availableAt: NOW + 86400000 * 7, passedAt: NOW - 86400000 * 21 },
    'vocabulary:一人': { stage: 8, availableAt: NOW + 86400000 * 30, passedAt: NOW - 86400000 * 60 },
  };

  const initialSnapshot = JSON.stringify(populatedProgress);

  let learner = {
    ...newProfile('Populated Invariance Learner', 'learner-populated-test'),
    progress: JSON.parse(initialSnapshot),
    history: [
      { type: 'review', id: 'radical:big', at: NOW - 3600000 * 72 },
      { type: 'review', id: 'kanji:大', at: NOW - 86400000 * 30 },
    ],
  };

  const pack1Raw = JSON.parse(fs.readFileSync('data/context-pack-1.json', 'utf8'));
  const controller = createContextPractice({
    fetch: async () => ({ ok: true, json: async () => pack1Raw }),
    getProfile: () => learner,
    saveProfile: async (nextProfile) => {
      learner = nextProfile;
      return SAVE_OK;
    },
    now: () => NOW,
  });

  await controller.open('pack:beginner-1');

  // Wrong choice on Q1
  const wrongOut = controller.choose('A'); // Choice A is distractor for Q1
  assert.equal(wrongOut.view.feedback.correct, false);
  assert.equal(wrongOut.view.canStartFollowUp, true);

  // Follow-up
  const fuStart = controller.startFollowUp();
  assert.equal(fuStart.view.inFollowUp, true);
  const fuOk = controller.choose('A'); // Choice A is correct for follow-up
  assert.equal(fuOk.view.feedback.correct, true);
  await controller.next();

  // Answer remaining 5 questions
  for (let i = 1; i < 6; i++) {
    controller.choose(controller.view().question.correctChoice);
    const out = await controller.next();
    if (i === 5) {
      assert.equal(out.ok, true);
      assert.equal(out.completed, true);
      assert.equal(out.view.score.correct, 5); // 5/6 first-try correct
      assert.equal(out.view.score.followUp.attempted, 1);
      assert.equal(out.view.score.followUp.correct, 1);
    }
  }

  // Assertions:
  // 1. Context completion is recorded
  assert.ok(learner.contextPractice['pack:beginner-1']);
  assert.equal(learner.contextPractice['pack:beginner-1'].lastScore.correct, 5);
  assert.equal(learner.contextPractice['pack:beginner-1'].lastScore.total, 6);
  assert.equal(learner.contextPractice['pack:beginner-1'].followUp.correct, 1);

  // 2. SRS progress is 100% invariant across all 9 populated items and review dates
  assert.equal(
    JSON.stringify(learner.progress),
    initialSnapshot,
    'Learner SRS progress must remain byte-for-byte identical after context practice completion'
  );
  assert.deepEqual(learner.progress, populatedProgress);
});

test('Explicit dialogue formatting in Packs 8-10: separate A/B speaker turns, word-help indexing across turns, cloze secrecy, and ordinary sentences unchanged', async () => {
  const pack8Raw = JSON.parse(fs.readFileSync('data/context-pack-8.json', 'utf8'));
  const pack9Raw = JSON.parse(fs.readFileSync('data/context-pack-9.json', 'utf8'));
  const pack10Raw = JSON.parse(fs.readFileSync('data/context-pack-10.json', 'utf8'));

  const pack8 = validateContextPack(pack8Raw);
  const pack9 = validateContextPack(pack9Raw);
  const pack10 = validateContextPack(pack10Raw);

  // 1. Pack 8: all 6 questions and all 6 follow-ups are explicit 2-turn A/B dialogues
  for (const pat of pack8.patterns) {
    for (const q of pat.questions) {
      for (const item of [q, q.followUp]) {
        assert.ok(Array.isArray(item.dialogue), `${item.id} in Pack 8 must have explicit dialogue array`);
        assert.equal(item.dialogue.length, 2, `${item.id} must have 2 speaker turns`);
        assert.equal(item.dialogue[0].speaker, 'A');
        assert.equal(item.dialogue[1].speaker, 'B');
        assert.doesNotMatch(item.dialogue[0].japanese, /[「」]/);
        assert.doesNotMatch(item.dialogue[1].japanese, /[「」]/);
        assert.equal(item.japanese, `A: ${item.dialogue[0].japanese} B: ${item.dialogue[1].japanese}`);
      }
    }
  }

  // 2. Pack 9: all 6 questions and all 6 follow-ups are ordinary single-speaker sentences (no dialogue array)
  for (const pat of pack9.patterns) {
    for (const q of pat.questions) {
      for (const item of [q, q.followUp]) {
        assert.equal(item.dialogue, undefined, `Ordinary sentence ${item.id} in Pack 9 must not have dialogue turns`);
      }
    }
  }

  // 3. Pack 10: conversational exercises use explicit dialogue turns; single-speaker exercises remain ordinary sentences
  const pack10Questions = pack10.patterns.flatMap((p) => p.questions);
  const expectedDialogueIds = new Set([
    'question:de-means-1',
    'followup:de-means-1',
    'question:particle-yo-ne-1',
    'followup:particle-yo-ne-1',
    'question:particle-yo-ne-2',
    'followup:particle-yo-ne-2',
  ]);
  for (const q of pack10Questions) {
    for (const item of [q, q.followUp]) {
      if (expectedDialogueIds.has(item.id)) {
        assert.ok(Array.isArray(item.dialogue) && item.dialogue.length === 2, `${item.id} must have 2 explicit dialogue turns`);
        assert.equal(item.dialogue[0].speaker, 'A');
        assert.equal(item.dialogue[1].speaker, 'B');
      } else {
        assert.equal(item.dialogue, undefined, `Ordinary sentence ${item.id} in Pack 10 must remain unchanged`);
      }
    }
  }

  // 4. Render checks in app.mjs for dialogue vs ordinary sentences, word help across turns, reading toggle, and cloze secrecy
  const packsById = {
    'pack:beginner-8': pack8Raw,
    'pack:beginner-9': pack9Raw,
  };
  const controller = createContextPractice({
    fetch: async (url) => {
      const id = url.includes('pack-9') ? 'pack:beginner-9' : 'pack:beginner-8';
      return { ok: true, json: async () => packsById[id] };
    },
    getProfile: () => newProfile('Dialogue Learner', 'dialogue-learner'),
  });

  await controller.open('pack:beginner-8');

  // Q1 in Pack 8 (comprehension dialogue):
  // A: これは何ですか。
  // B: 日本語の本です。
  const htmlPack8Q1 = renderContextSession(controller.view());
  assert.match(htmlPack8Q1, /class="context-dialogue"/);
  assert.match(htmlPack8Q1, /<div class="context-dialogue-turn" data-speaker="A"><span class="context-speaker-label" aria-label="Speaker A">A:<\/span>/);
  assert.match(htmlPack8Q1, /<div class="context-dialogue-turn" data-speaker="B"><span class="context-speaker-label" aria-label="Speaker B">B:<\/span>/);
  assert.doesNotMatch(htmlPack8Q1, /context-dialogue-reading/, 'Readings hidden by default');

  // Toggle reading on -> each speaker turn shows its reading inside its turn
  controller.toggleReading();
  const htmlPack8Q1Reading = renderContextSession(controller.view());
  assert.match(htmlPack8Q1Reading, /これは なんですか。/);
  assert.match(htmlPack8Q1Reading, /にほんごの ほんです。/);

  // Tap a word in Speaker B's turn (index 6 is 日本語)
  const bWordIdx = controller.view().question.words.findIndex((w) => w.text === '日本語');
  assert.equal(bWordIdx, 6);
  controller.setWordHelp(bWordIdx);
  const htmlPack8WordB = renderContextSession(controller.view());
  assert.match(htmlPack8WordB, /class="context-word-btn is-active"[^>]*data-word-index="6"[^>]*>日本語<\/button>/);
  assert.match(htmlPack8WordB, /class="context-word-help-text" lang="ja">日本語<\/strong>/);
  assert.match(htmlPack8WordB, /class="context-word-help-kana" lang="ja">にほんご<\/span>/);
  assert.match(htmlPack8WordB, /class="context-word-help-meaning">Japanese language<\/span>/);

  // Q2 in Pack 8 (cloze dialogue):
  // A: その箱の中は（　）ですか。
  // B: お茶です。
  controller.choose(controller.view().question.correctChoice);
  await controller.next();
  const htmlPack8Q2 = renderContextSession(controller.view());
  assert.match(htmlPack8Q2, /<span class="context-word-blank" aria-label="blank">（　）<\/span>/);
  assert.doesNotMatch(htmlPack8Q2, /<button[^>]*>（　）<\/button>/, 'Cloze blank must never be an interactive word button');

  // Ordinary sentence in Pack 9 Q1 renders <p class="context-sentence-jp"> without .context-dialogue
  await controller.leave({ force: true });
  await controller.open('pack:beginner-9');
  const htmlPack9Q1 = renderContextSession(controller.view());
  assert.doesNotMatch(htmlPack9Q1, /class="context-dialogue"/);
  assert.match(htmlPack9Q1, /<p class="context-sentence-jp" lang="ja" aria-label="私は今、冷たい水がほしいです。">/);

  // 5. Validation rejects malformed dialogue structures
  assert.throws(
    () => validateContextPack({
      ...pack8Raw,
      patterns: [{
        ...pack8Raw.patterns[0],
        questions: [{
          ...pack8Raw.patterns[0].questions[0],
          dialogue: [{ speaker: 'A', japanese: 'これは何ですか。', words: pack8Raw.patterns[0].questions[0].dialogue[0].words }],
        }],
      }],
    }),
    /at least two speaker turns/
  );
  assert.throws(
    () => validateContextPack({
      ...pack8Raw,
      patterns: [{
        ...pack8Raw.patterns[0],
        questions: [{
          ...pack8Raw.patterns[0].questions[0],
          dialogue: [
            pack8Raw.patterns[0].questions[0].dialogue[0],
            { ...pack8Raw.patterns[0].questions[0].dialogue[1], speaker: 'C' },
          ],
        }],
      }],
    }),
    /must specify speaker "B"/
  );
});

test('createContextPractice idle view and catalog() progression and fallback', () => {
  let profile = newProfile('Catalog Learner', 'learner-catalog');
  const controller = createContextPractice({
    getProfile: () => profile,
  });

  assert.deepEqual(controller.view(), {
    active: false,
    busy: false,
    busyMessage: null,
  });

  const emptyCatalog = controller.catalog(profile);
  assert.equal(emptyCatalog.totalPacks, 12);
  assert.equal(emptyCatalog.completedCount, 0);
  assert.equal(emptyCatalog.allCompleted, false);
  assert.equal(emptyCatalog.nextPack.id, 'pack:beginner-1');
  assert.equal(emptyCatalog.packs.length, 12);
  assert.equal(emptyCatalog.packs[0].completed, false);
  assert.equal(emptyCatalog.packs[0].record, null);

  profile = {
    ...profile,
    contextPractice: {
      'pack:beginner-1': { lastScore: { correct: 6, total: 6 }, bestScore: { correct: 6, total: 6 }, attempts: 1 },
      'pack:beginner-3': { lastScore: { correct: 5, total: 6 }, bestScore: { correct: 5, total: 6 }, attempts: 1 },
    },
  };
  const partialCatalog = controller.catalog();
  assert.equal(partialCatalog.totalPacks, 12);
  assert.equal(partialCatalog.completedCount, 2);
  assert.equal(partialCatalog.allCompleted, false);
  assert.equal(partialCatalog.nextPack.id, 'pack:beginner-2');
  assert.equal(partialCatalog.packs[0].completed, true);
  assert.equal(partialCatalog.packs[1].completed, false);
  assert.equal(partialCatalog.packs[2].completed, true);

  const allDoneProfile = {
    ...profile,
    contextPractice: Object.fromEntries(
      CONTEXT_PACKS.map((meta) => [
        meta.id,
        { lastScore: { correct: 6, total: 6 }, bestScore: { correct: 6, total: 6 }, attempts: 1 },
      ])
    ),
  };
  const fullCatalog = controller.catalog(allDoneProfile);
  assert.equal(fullCatalog.totalPacks, 12);
  assert.equal(fullCatalog.completedCount, 12);
  assert.equal(fullCatalog.allCompleted, true);
  assert.equal(fullCatalog.nextPack.id, 'pack:beginner-1');
});

test('createContextPractice open() loads on demand, notifies onChange with busy state, and handles download failure', async () => {
  const profile = newProfile('Open Learner', 'learner-open');
  const fetchUrls = [];
  const changeViews = [];

  const controller = createContextPractice({
    getProfile: () => profile,
    fetch: async (url) => {
      fetchUrls.push(url);
      return {
        ok: true,
        json: async () => packRaw,
      };
    },
    onChange: (v) => changeViews.push({ active: v.active, busy: v.busy, busyMessage: v.busyMessage }),
  });

  // Never fetches on creation or catalog()
  controller.catalog();
  assert.equal(fetchUrls.length, 0);

  // Defaults to Pack 1 when packId is omitted
  const openOutcome = await controller.open();
  assert.equal(openOutcome.ok, true);
  assert.equal(openOutcome.blocked, false);
  assert.equal(openOutcome.stale, false);
  assert.equal(openOutcome.loadFailed, false);
  assert.equal(openOutcome.view.active, true);
  assert.equal(openOutcome.view.busy, false);
  assert.equal(openOutcome.view.phase, 'quiz');
  assert.equal(openOutcome.view.pack.id, 'pack:beginner-1');
  assert.equal(fetchUrls.length, 1);
  assert.equal(fetchUrls[0], CONTEXT_PACK_1_PATH);
  assert.deepEqual(changeViews, [
    { active: false, busy: true, busyMessage: 'Opening practice pack…' },
    { active: true, busy: false, busyMessage: null },
  ]);

  // leave() exits an active idle session cleanly and notifies onChange; leaving when already idle does not notify
  const leaveOutcome = controller.leave();
  assert.equal(leaveOutcome.ok, true);
  assert.equal(leaveOutcome.view.active, false);
  assert.deepEqual(changeViews, [
    { active: false, busy: true, busyMessage: 'Opening practice pack…' },
    { active: true, busy: false, busyMessage: null },
    { active: false, busy: false, busyMessage: null },
  ]);
  const idleLeaveOutcome = controller.leave();
  assert.equal(idleLeaveOutcome.ok, true);
  assert.equal(changeViews.length, 3, 'leaving when no session exists must not notify onChange');

  // Failed download returns loadFailed: true, notifies onChange on busy start/end, and leaves controller usable
  const failViews = [];
  const failController = createContextPractice({
    getProfile: () => profile,
    fetch: async () => ({ ok: false, status: 503 }),
    onChange: (v) => failViews.push({ active: v.active, busy: v.busy, busyMessage: v.busyMessage }),
  });
  const failOutcome = await failController.open('pack:beginner-2');
  assert.equal(failOutcome.ok, false);
  assert.equal(failOutcome.loadFailed, true);
  assert.equal(failOutcome.stale, false);
  assert.equal(failOutcome.blocked, false);
  assert.match(failOutcome.notice, /could not be loaded/i);
  assert.equal(failOutcome.view.active, false);
  assert.equal(failOutcome.view.busy, false);
  assert.deepEqual(failViews, [
    { active: false, busy: true, busyMessage: 'Opening practice pack…' },
    { active: false, busy: false, busyMessage: null },
  ]);
});

test('createContextPractice open() enforces single-flight busy lock and discards stale completions', async () => {
  let activeProfile = newProfile('Learner A', 'learner-a');
  let resolveFetch;
  const makeDeferredController = (events) => createContextPractice({
    getProfile: () => activeProfile,
    fetch: () => new Promise((resolve) => {
      resolveFetch = resolve;
    }),
    onChange: (v) => events.push({ active: v.active, busy: v.busy, busyMessage: v.busyMessage }),
  });

  // 1. Concurrent open() and non-forced leave() are blocked while busy; reset() is removed
  const events1 = [];
  const c1 = makeDeferredController(events1);
  assert.equal('reset' in c1, false);
  const pending1 = c1.open('pack:beginner-1');
  assert.equal(c1.view().busy, true);

  const concurrentOpen = await c1.open('pack:beginner-2');
  assert.equal(concurrentOpen.ok, false);
  assert.equal(concurrentOpen.blocked, true);

  const blockedLeave = c1.leave();
  assert.equal(blockedLeave.ok, false);
  assert.equal(blockedLeave.blocked, true);

  // Force leave cancels in-flight open -> notifies onChange busy:false and later resolves stale: true
  const forcedLeave = c1.leave({ force: true });
  assert.equal(forcedLeave.ok, true);
  assert.equal(forcedLeave.view.busy, false);
  assert.equal(forcedLeave.view.active, false);
  assert.deepEqual(events1, [
    { active: false, busy: true, busyMessage: 'Opening practice pack…' },
    { active: false, busy: false, busyMessage: null },
  ]);

  resolveFetch({ ok: true, json: async () => packRaw });
  const staleAfterLeave = await pending1;
  assert.equal(staleAfterLeave.ok, false);
  assert.equal(staleAfterLeave.stale, true);
  assert.equal(c1.view().active, false);
  assert.equal(events1.length, 2);

  // 2. leave({ force: true }) mid-fetch discards a failed fetch silently as stale without loadFailed or notice
  const events2 = [];
  const c2 = makeDeferredController(events2);
  const pending2 = c2.open('pack:beginner-1');
  c2.leave({ force: true });
  resolveFetch({ ok: false, status: 503 });
  const staleAfterFailedFetch = await pending2;
  assert.equal(staleAfterFailedFetch.ok, false);
  assert.equal(staleAfterFailedFetch.stale, true);
  assert.equal(staleAfterFailedFetch.loadFailed, false);
  assert.equal(staleAfterFailedFetch.notice, null);
  assert.equal(c2.view().active, false);
  assert.equal(c2.view().busy, false);
  assert.deepEqual(events2, [
    { active: false, busy: true, busyMessage: 'Opening practice pack…' },
    { active: false, busy: false, busyMessage: null },
  ]);
});

test('Workspace Projection offers the next Grammar Pack from the catalog on dashboard and completed Review', () => {
  const now = Date.UTC(2026, 11, 8, 12, 0);
  let activeProfile = newProfile('UI Catalog Learner', 'learner-ui-catalog');
  const controller = createContextPractice({
    getProfile: () => activeProfile,
  });

  const initialCatalog = controller.catalog();
  assert.equal(initialCatalog.totalPacks, 12);
  assert.equal(initialCatalog.completedCount, 0);
  assert.equal(initialCatalog.nextPack.id, 'pack:beginner-1');

  const dashProjection = projectWorkspace({
    curriculum: level1Curriculum,
    profileView: { mode: 'guest', profile: activeProfile, guest: { storageOK: true } },
    shell: { view: 'dashboard', filter: 'radical', search: '' },
    studySession: { active: false },
    contextPractice: { active: false },
    grammarPackCatalog: initialCatalog,
    now,
    draftAnswer: '',
  });
  const dashboardHtml = renderPage(dashProjection);
  assert.match(dashboardHtml, /12 packs/);
  assert.match(dashboardHtml, /across 12 progressive packs/);
  assert.doesNotMatch(dashboardHtml, /four progressive packs/);

  const reviewDoneView = { active: true, phase: 'done', mode: 'review', completion: { finishedCount: 1, accuracy: 100 } };
  const initialReviewProjection = projectWorkspace({
    curriculum: level1Curriculum,
    profileView: { mode: 'guest', profile: activeProfile, guest: { storageOK: true } },
    shell: { view: 'dashboard', filter: 'radical', search: '' },
    studySession: reviewDoneView,
    contextPractice: { active: false },
    grammarPackCatalog: initialCatalog,
    now,
    draftAnswer: '',
  });
  assert.equal(initialReviewProjection.props.nextGrammarPack.id, 'pack:beginner-1');
  const initialDoneHtml = renderPage(initialReviewProjection);
  assert.match(initialDoneHtml, /data-pack="pack:beginner-1"/);

  activeProfile = {
    ...activeProfile,
    contextPractice: {
      'pack:beginner-1': {
        lastScore: { correct: 6, total: 6 },
        bestScore: { correct: 6, total: 6 },
        attempts: 1,
      },
    },
  };

  const afterCatalog = controller.catalog();
  assert.equal(afterCatalog.totalPacks, 12);
  assert.equal(afterCatalog.completedCount, 1);
  assert.equal(afterCatalog.nextPack.id, 'pack:beginner-2');

  const afterReviewProjection = projectWorkspace({
    curriculum: level1Curriculum,
    profileView: { mode: 'guest', profile: activeProfile, guest: { storageOK: true } },
    shell: { view: 'dashboard', filter: 'radical', search: '' },
    studySession: reviewDoneView,
    contextPractice: { active: false },
    grammarPackCatalog: afterCatalog,
    now,
    draftAnswer: '',
  });
  assert.equal(afterReviewProjection.props.nextGrammarPack.id, 'pack:beginner-2');
  const afterDoneHtml = renderPage(afterReviewProjection);
  assert.match(afterDoneHtml, /data-pack="pack:beginner-2"/);
  assert.doesNotMatch(afterDoneHtml, /data-pack="pack:beginner-1"/);

  // A different catalog offers a different pack (proving no hard-coded pack id)
  const customPack = { id: 'pack:custom-99', title: 'Custom Pack', label: 'Level 2' };
  const customProjection = projectWorkspace({
    curriculum: level1Curriculum,
    profileView: { mode: 'guest', profile: activeProfile, guest: { storageOK: true } },
    shell: { view: 'dashboard', filter: 'radical', search: '' },
    studySession: reviewDoneView,
    contextPractice: { active: false },
    grammarPackCatalog: { totalPacks: 1, completedCount: 0, packs: [customPack], nextPack: customPack },
    now,
    draftAnswer: '',
  });
  assert.deepEqual(customProjection.props.nextGrammarPack, customPack);
  assert.match(renderPage(customProjection), /data-pack="pack:custom-99"/);
});

test('createContextPractice choose() and startFollowUp() handle primary, locked repeat, follow-up, and workedExample', async () => {
  const changes = [];
  const controller = createContextPractice({
    fetch: async () => ({ ok: true, json: async () => packRaw }),
    getProfile: () => newProfile('Learner', 'learner-1'),
    getCurriculum: () => level1Curriculum,
    onChange: (v) => changes.push(v),
  });

  await controller.open('pack:beginner-1');
  const initialView = controller.view();
  assert.equal(initialView.phase, 'quiz');
  assert.equal(initialView.canStartFollowUp, false);
  assert.equal(initialView.canAdvance, false);
  assert.equal(initialView.nextActionLabel, null);
  assert.equal(initialView.eyebrow, 'QUESTION 1 OF 6 · EXAMPLE CHECK');
  assert.equal(initialView.pattern.index, 0);
  assert.equal(initialView.pattern.total, 3);
  assert.ok(initialView.pattern.linkedSubjects.length > 0);
  assert.equal(initialView.targetMeaningText, '');

  // Wrong primary choice locks missed sentence against immediate repeat
  const wrongPrimary = controller.choose('A');
  assert.equal(wrongPrimary.ok, true);
  assert.equal(wrongPrimary.view.feedback.correct, false);
  assert.equal(wrongPrimary.view.feedback.stage, 'primary');
  assert.equal(wrongPrimary.view.canStartFollowUp, true);
  assert.equal(wrongPrimary.view.canAdvance, false);
  assert.equal(wrongPrimary.view.choices.find((c) => c.id === 'A').stateClass, 'is-incorrect');
  assert.equal(wrongPrimary.view.choices.find((c) => c.id === 'B').disabled, true);

  const repeatAttempt = controller.choose('B');
  assert.equal(repeatAttempt.ok, false);
  assert.equal(repeatAttempt.blocked, true);

  // Transition to follow-up
  const fuStart = controller.startFollowUp();
  assert.equal(fuStart.ok, true);
  assert.equal(fuStart.view.inFollowUp, true);
  assert.equal(fuStart.view.eyebrow, 'FOLLOW-UP FOR QUESTION 1 · SAME GRAMMAR POINT');
  assert.equal(fuStart.view.feedback, null);
  assert.equal(fuStart.view.selectedChoice, null);
  assert.equal(fuStart.view.canStartFollowUp, false);
  assert.equal(fuStart.view.canAdvance, false);

  // Miss follow-up ('B' instead of 'A') -> workedExample attached with quoted englishText and question resolved
  const fuMiss = controller.choose('B');
  assert.equal(fuMiss.ok, true);
  assert.equal(fuMiss.view.feedback.correct, false);
  assert.equal(fuMiss.view.feedback.stage, 'followup');
  assert.ok(fuMiss.view.feedback.workedExample);
  assert.match(fuMiss.view.feedback.workedExample.englishText, /^“.*”$/);
  assert.equal(fuMiss.view.canAdvance, true);
  assert.equal(fuMiss.view.nextActionLabel, 'Next question (2 of 6)');
  assert.ok(changes.length >= 4);
});

test('createContextPractice next() gates unresolved questions, saves on completion, and handles saveFailed, blocked, missing profile, and stale saves', async () => {
  const NOW = 1762335000000;
  let activeProfile = {
    ...newProfile('Learner', 'learner-save'),
    unlockedLevel: 2,
    progress: { 'kanji:山': { stage: 5, availableAt: 1762900000000 } },
    history: [{ type: 'review', id: 'kanji:山', at: 1762320000000 }],
  };
  let saveBehavior = async (nextProfile) => {
    activeProfile = nextProfile;
    return SAVE_OK;
  };
  const phases = [];
  const controller = createContextPractice({
    fetch: async () => ({ ok: true, json: async () => packRaw }),
    getProfile: () => activeProfile,
    saveProfile: (nextProfile) => saveBehavior(nextProfile),
    onChange: (v) => phases.push(v.phase),
    now: () => NOW,
  });

  await controller.open('pack:beginner-1');

  // 1. Blocked before choosing
  const blockedUnselected = await controller.next();
  assert.equal(blockedUnselected.ok, false);
  assert.equal(blockedUnselected.blocked, true);
  assert.match(blockedUnselected.notice, /Choose an answer/);

  // 2. Blocked while awaiting follow-up
  controller.choose('A'); // wrong on Q1
  const blockedFollowUp = await controller.next();
  assert.equal(blockedFollowUp.ok, false);
  assert.equal(blockedFollowUp.blocked, true);
  assert.match(blockedFollowUp.notice, /follow-up/i);

  // Resolve Q1 follow-up and advance Q1 -> Q6
  controller.startFollowUp();
  controller.choose('A'); // right on Q1 follow-up
  const adv1 = await controller.next();
  assert.equal(adv1.ok, true);
  assert.equal(adv1.advanced, true);
  assert.equal(adv1.view.position, 1);

  for (let i = 1; i < 6; i++) {
    controller.choose(controller.view().question.correctChoice);
    if (i < 5) {
      await controller.next();
    }
  }
  assert.equal(controller.view().nextActionLabel, 'Finish practice');

  // 3. Final next() enters saving -> saveProfile -> done
  let resolveDeferred;
  saveBehavior = () => new Promise((resolve) => { resolveDeferred = resolve; });
  const pendingDone = controller.next();
  assert.equal(controller.view().phase, 'saving');
  assert.equal(controller.view().busy, true);
  assert.equal(controller.view().eyebrow, 'PRACTICE IN CONTEXT');
  resolveDeferred(SAVE_OK);
  const doneOut = await pendingDone;
  assert.equal(doneOut.ok, true);
  assert.equal(doneOut.completed, true);
  assert.equal(doneOut.view.phase, 'done');
  assert.equal(doneOut.view.busy, false);
  assert.equal(doneOut.view.saveFailed, false);
  assert.equal(doneOut.view.recap.length, 6);
  assert.equal(doneOut.view.nextPack.id, 'pack:beginner-2');
  assert.ok(phases.includes('saving'));

  const answerAllThroughLast = async (target) => {
    await target.open('pack:beginner-1');
    for (let i = 0; i < 6; i++) {
      target.choose(target.view().question.correctChoice);
      if (i < 5) await target.next();
    }
  };

  // 4. saveProfile returns blocked outcome -> phase 'done' with saveFailed: true and store notice
  await answerAllThroughLast(controller);
  saveBehavior = async () => saveFail('Resolve the cloud connection before making more changes.', { blocked: true });
  const blockedSave = await controller.next();
  assert.equal(blockedSave.ok, false);
  assert.equal(blockedSave.blocked, true);
  assert.equal(blockedSave.saveFailed, true);
  assert.equal(blockedSave.view.phase, 'done');
  assert.equal(blockedSave.view.saveFailed, true);
  assert.match(blockedSave.notice, /cloud/i);

  // 5. saveProfile rejects -> phase 'done' with saveFailed: true
  await answerAllThroughLast(controller);
  saveBehavior = async () => { throw new Error('Network down'); };
  const rejectedSave = await controller.next();
  assert.equal(rejectedSave.ok, false);
  assert.equal(rejectedSave.saveFailed, true);
  assert.equal(rejectedSave.view.phase, 'done');
  assert.equal(rejectedSave.view.saveFailed, true);

  // 6. Missing getProfile() -> phase 'done' with saveFailed: true
  const noProfileController = createContextPractice({
    fetch: async () => ({ ok: true, json: async () => packRaw }),
    getProfile: () => null,
  });
  await answerAllThroughLast(noProfileController);
  const missingProfileOut = await noProfileController.next();
  assert.equal(missingProfileOut.ok, false);
  assert.equal(missingProfileOut.saveFailed, true);
  assert.equal(missingProfileOut.view.phase, 'done');
  assert.equal(missingProfileOut.view.saveFailed, true);

  // 7. Stale save outcome ({ stale: true }) discards silently without failure state or notice, notifying onChange when clearing busy
  await answerAllThroughLast(controller);
  let resolveStale;
  saveBehavior = () => new Promise((resolve) => { resolveStale = resolve; });
  const staleSavePromise = controller.next();
  const phasesBeforeStale = phases.length;
  resolveStale(SAVE_STALE);
  const staleOutcomeOut = await staleSavePromise;
  assert.equal(staleOutcomeOut.ok, false);
  assert.equal(staleOutcomeOut.stale, true);
  assert.equal(staleOutcomeOut.saveFailed, false);
  assert.equal(staleOutcomeOut.notice, null);
  assert.equal(controller.view().busy, false);
  assert.equal(controller.view().saveFailed, false);
  assert.equal(phases.length, phasesBeforeStale + 1, 'stale clear notifies onChange when clearing busy');

  // 8. leave({ force: true }) mid-save discards stale completion silently
  controller.leave({ force: true });
  await answerAllThroughLast(controller);
  let resolveAfterLeave;
  saveBehavior = () => new Promise((resolve) => { resolveAfterLeave = resolve; });
  const leaveSavePromise = controller.next();
  controller.leave({ force: true });
  const phasesBeforeLeaveResolve = phases.length;
  resolveAfterLeave(SAVE_OK);
  const staleLeaveOut = await leaveSavePromise;
  assert.equal(staleLeaveOut.ok, false);
  assert.equal(staleLeaveOut.stale, true);
  assert.equal(staleLeaveOut.saveFailed, false);
  assert.equal(staleLeaveOut.notice, null);
  assert.equal(controller.view().active, false);
  assert.equal(controller.view().busy, false);
  assert.equal(phases.length, phasesBeforeLeaveResolve, 'leave-superseded save must not fire extra onChange');
});

test('createContextPractice reads Profile Store { ok, blocked, stale, notice } saveProfile outcomes directly', async () => {
  const NOW = 1762335000000;
  let activeProfile = newProfile('Learner', 'learner-save-contract');
  let saveResult = SAVE_OK;
  const changes = [];
  const controller = createContextPractice({
    fetch: async () => ({ ok: true, json: async () => packRaw }),
    getProfile: () => activeProfile,
    saveProfile: async (nextProfile) => {
      if (saveResult && saveResult.ok) activeProfile = nextProfile;
      return saveResult;
    },
    onChange: (v) => changes.push(v),
    now: () => NOW,
  });

  const answerAllThroughLast = async () => {
    await controller.open('pack:beginner-1');
    for (let i = 0; i < 6; i += 1) {
      controller.choose(controller.view().question.correctChoice);
      if (i < 5) await controller.next();
    }
  };

  // 1. { ok: true, blocked: false, stale: false, notice: null }
  await answerAllThroughLast();
  saveResult = SAVE_OK;
  const okPlain = await controller.next();
  assert.equal(okPlain.ok, true);
  assert.equal(okPlain.blocked, false);
  assert.equal(okPlain.stale, false);
  assert.equal(okPlain.saveFailed, false);
  assert.equal(okPlain.notice, null);
  assert.equal(okPlain.view.phase, 'done');
  assert.equal(okPlain.view.saveFailed, false);

  // 2. { ok: true, ..., notice } propagates notice
  await answerAllThroughLast();
  saveResult = { ok: true, blocked: false, stale: false, notice: 'Saved to cloud.' };
  const okNotice = await controller.next();
  assert.equal(okNotice.ok, true);
  assert.equal(okNotice.notice, 'Saved to cloud.');
  assert.equal(okNotice.view.phase, 'done');

  // 3. { ok: false, blocked: true, stale: false, notice } keeps session open with saveFailed/blocked and store notice
  await answerAllThroughLast();
  saveResult = { ok: false, blocked: true, stale: false, notice: 'Reconnect your cloud account.' };
  const blockedCustom = await controller.next();
  assert.equal(blockedCustom.ok, false);
  assert.equal(blockedCustom.blocked, true);
  assert.equal(blockedCustom.stale, false);
  assert.equal(blockedCustom.saveFailed, true);
  assert.equal(blockedCustom.notice, 'Reconnect your cloud account.');
  assert.equal(blockedCustom.view.phase, 'done');
  assert.equal(blockedCustom.view.saveFailed, true);

  // 4. { ok: false, blocked: true, stale: false, notice: null } falls back to default completion failure notice
  await answerAllThroughLast();
  saveResult = { ok: false, blocked: true, stale: false, notice: null };
  const blockedNoNotice = await controller.next();
  assert.equal(blockedNoNotice.ok, false);
  assert.equal(blockedNoNotice.blocked, true);
  assert.equal(blockedNoNotice.saveFailed, true);
  assert.equal(blockedNoNotice.notice, 'Your completion could not be saved right now, so your profile is unchanged.');
  assert.equal(blockedNoNotice.view.phase, 'done');

  // 5. { ok: false, blocked: false, stale: false, notice } surfaces custom failure notice
  await answerAllThroughLast();
  saveResult = { ok: false, blocked: false, stale: false, notice: 'Saved locally as a draft.' };
  const failCustom = await controller.next();
  assert.equal(failCustom.ok, false);
  assert.equal(failCustom.blocked, false);
  assert.equal(failCustom.saveFailed, true);
  assert.equal(failCustom.notice, 'Saved locally as a draft.');
  assert.equal(failCustom.view.phase, 'done');

  // 6. { ok: false, blocked: false, stale: false, notice: '' | null } falls back to default completion failure notice
  for (const emptyNotice of ['', null]) {
    await answerAllThroughLast();
    saveResult = { ok: false, blocked: false, stale: false, notice: emptyNotice };
    const failDefault = await controller.next();
    assert.equal(failDefault.ok, false);
    assert.equal(failDefault.blocked, false);
    assert.equal(failDefault.saveFailed, true);
    assert.equal(failDefault.notice, 'Your completion could not be saved right now, so your profile is unchanged.');
    assert.equal(failDefault.view.phase, 'done');
  }

  // 7. { ok: false, blocked: false, stale: true, notice } discards silently without failure state or notice, notifying onChange when clearing busy
  await answerAllThroughLast();
  const changesBeforeStale = changes.length;
  saveResult = { ok: false, blocked: false, stale: true, notice: 'Should not appear' };
  const staleOut = await controller.next();
  assert.equal(staleOut.ok, false);
  assert.equal(staleOut.stale, true);
  assert.equal(staleOut.blocked, false);
  assert.equal(staleOut.saveFailed, false);
  assert.equal(staleOut.notice, null);
  assert.equal(controller.view().busy, false);
  assert.equal(controller.view().saveFailed, false);
  assert.equal(controller.view().phase, 'saving');
  assert.equal(changes.length, changesBeforeStale + 2, 'saving start and stale busy clear notify onChange');
  assert.equal(changes.at(-2).busy, true);
  assert.equal(changes.at(-1).busy, false);

  // 8. Default saveProfile adapter succeeds with unified outcome
  const defaultController = createContextPractice({
    fetch: async () => ({ ok: true, json: async () => packRaw }),
    getProfile: () => newProfile('Default', 'learner-default'),
    now: () => NOW,
  });
  await defaultController.open('pack:beginner-1');
  for (let i = 0; i < 6; i += 1) {
    defaultController.choose(defaultController.view().question.correctChoice);
    if (i < 5) await defaultController.next();
  }
  const defaultOut = await defaultController.next();
  assert.equal(defaultOut.ok, true);
  assert.equal(defaultOut.completed, true);
  assert.equal(defaultOut.blocked, false);
  assert.equal(defaultOut.stale, false);
  assert.equal(defaultOut.notice, null);
  assert.equal(defaultOut.view.phase, 'done');
});

test('createContextPractice toggleReading() flips showReading, preserves state, and suppresses duplicate dialogue reading', async () => {
  const pack8Raw = JSON.parse(fs.readFileSync(new URL('../data/context-pack-8.json', import.meta.url), 'utf8'));
  const packs = { 'pack:beginner-1': packRaw, 'pack:beginner-8': pack8Raw };
  const controller = createContextPractice({
    fetch: async (url) => {
      const id = url.includes('pack-8') ? 'pack:beginner-8' : 'pack:beginner-1';
      return { ok: true, json: async () => packs[id] };
    },
    getProfile: () => newProfile('Reading Learner', 'learner-reading'),
  });

  // Idle toggle fails cleanly
  assert.equal(controller.toggleReading().ok, false);

  // Single-sentence pack: showReading starts false, toggles true/false, preserves selectedChoice & activeWordHelp
  await controller.open('pack:beginner-1');
  assert.equal(controller.view().showReading, false);
  assert.equal(controller.view().reading, null);
  assert.ok(controller.view().pattern.examples.every((ex) => ex.reading === null));

  controller.choose('B');
  const firstWordIdx = controller.view().question.words.findIndex((w) => !w.blank && !w.punctuation);
  controller.setWordHelp?.(firstWordIdx);

  const toggledOn = controller.toggleReading();
  assert.equal(toggledOn.ok, true);
  assert.equal(toggledOn.view.showReading, true);
  assert.equal(toggledOn.view.selectedChoice, 'B');
  assert.equal(toggledOn.view.reading, packRaw.patterns[0].questions[0].reading);
  assert.equal(toggledOn.view.pattern.examples[0].reading, packRaw.patterns[0].examples[0].reading || null);

  const toggledOff = controller.toggleReading();
  assert.equal(toggledOff.ok, true);
  assert.equal(toggledOff.view.showReading, false);
  assert.equal(toggledOff.view.selectedChoice, 'B');
  assert.equal(toggledOff.view.reading, null);

  // Dialogue pack (Pack 8): top-level reading is suppressed when dialogue turns supply per-turn readings
  await controller.leave({ force: true });
  await controller.open('pack:beginner-8');
  const q1WithTurns = pack8Raw.patterns[0].questions[0];
  assert.ok(q1WithTurns.dialogue.some((t) => t.reading));
  const dialOn = controller.toggleReading();
  assert.equal(dialOn.ok, true);
  assert.equal(dialOn.view.showReading, true);
  assert.equal(dialOn.view.reading, null);
  assert.ok(dialOn.view.dialogue.some((t) => Boolean(t.reading)));
});

test('createContextPractice setWordHelp() toggles activeWordHelp, preserves choice, and rejects cloze blanks and punctuation', async () => {
  const controller = createContextPractice({
    fetch: async () => ({ ok: true, json: async () => packRaw }),
    getProfile: () => newProfile('Word Help Learner', 'learner-wh'),
  });

  // Idle rejects cleanly
  assert.equal(controller.setWordHelp(0).ok, false);

  await controller.open('pack:beginner-1');
  const q1Words = controller.view().question.words;
  const word0Idx = q1Words.findIndex((w) => !w.blank && !w.punctuation);
  const word1Idx = q1Words.findIndex((w, i) => i > word0Idx && !w.blank && !w.punctuation);
  const punctIdx = q1Words.findIndex((w) => w.punctuation);

  // Set, toggle off, switch, and clear with null
  const set0 = controller.setWordHelp(word0Idx);
  assert.equal(set0.ok, true);
  assert.equal(set0.view.activeWordHelp, word0Idx);

  const toggleOff = controller.setWordHelp(word0Idx);
  assert.equal(toggleOff.ok, true);
  assert.equal(toggleOff.view.activeWordHelp, null);

  controller.choose('B');
  const set1 = controller.setWordHelp(word1Idx);
  assert.equal(set1.ok, true);
  assert.equal(set1.view.activeWordHelp, word1Idx);
  assert.equal(set1.view.selectedChoice, 'B');

  // Punctuation and out-of-bounds indices are rejected without altering activeWordHelp
  if (punctIdx !== -1) {
    const punctOut = controller.setWordHelp(punctIdx);
    assert.equal(punctOut.ok, false);
    assert.equal(controller.view().activeWordHelp, word1Idx);
  }
  assert.equal(controller.setWordHelp(-1).ok, false);
  assert.equal(controller.setWordHelp(999).ok, false);
  assert.equal(controller.setWordHelp(1.5).ok, false);
  assert.equal(controller.view().activeWordHelp, word1Idx);

  const cleared = controller.setWordHelp(null);
  assert.equal(cleared.ok, true);
  assert.equal(cleared.view.activeWordHelp, null);

  // Advance to Q3 (cloze blank question) and verify cloze blank index is rejected
  await controller.next(); // Q1 -> Q2
  controller.choose(controller.view().question.correctChoice);
  await controller.next(); // Q2 -> Q3
  const q3Words = controller.view().question.words;
  const blankIdx = q3Words.findIndex((w) => w.blank);
  assert.ok(blankIdx >= 0);
  const blankOut = controller.setWordHelp(blankIdx);
  assert.equal(blankOut.ok, false);
  assert.equal(controller.view().activeWordHelp, null);
});

test('createContextPractice view() projects pre-indexed tokens, trailingPunct, dialogue turns, and wordHelp', async () => {
  const pack8Raw = JSON.parse(fs.readFileSync(new URL('../data/context-pack-8.json', import.meta.url), 'utf8'));
  const packs = { 'pack:beginner-1': packRaw, 'pack:beginner-8': pack8Raw };
  const controller = createContextPractice({
    fetch: async (url) => {
      const id = url.includes('pack-8') ? 'pack:beginner-8' : 'pack:beginner-1';
      return { ok: true, json: async () => packs[id] };
    },
    getProfile: () => newProfile('Token Learner', 'learner-tok'),
  });

  // Single-sentence Pack 1 Q1: tokens with trailingPunct attached, wordHelp.available/activeWord
  await controller.open('pack:beginner-1');
  let v = controller.view();
  assert.equal(v.dialogue, null);
  assert.ok(Array.isArray(v.tokens) && v.tokens.length > 0);
  assert.equal(v.wordHelp.available, true);
  assert.equal(v.wordHelp.activeWord, null);

  const lastToken = v.tokens[v.tokens.length - 1];
  assert.equal(lastToken.kind, 'word');
  assert.equal(lastToken.trailingPunct, '。');

  const firstWord = v.tokens.find((t) => t.kind === 'word');
  controller.setWordHelp(firstWord.wordIndex);
  v = controller.view();
  assert.equal(v.tokens.find((t) => t.wordIndex === firstWord.wordIndex).active, true);
  assert.equal(v.wordHelp.activeWord.text, firstWord.text);
  assert.equal(v.wordHelp.activeWord.wordIndex, firstWord.wordIndex);
  assert.ok(v.wordHelp.activeWord.kana);
  assert.ok(v.wordHelp.activeWord.meaning);

  // Dialogue Pack 8 Q1: global wordIndex across A/B turns
  await controller.leave({ force: true });
  await controller.open('pack:beginner-8');
  let dv = controller.view();
  assert.ok(Array.isArray(dv.dialogue) && dv.dialogue.length >= 2);
  assert.equal(dv.dialogue[0].speaker, 'A');
  assert.equal(dv.dialogue[1].speaker, 'B');
  const turnAWordCount = pack8Raw.patterns[0].questions[0].dialogue[0].words.length;
  const turnBFirstWord = dv.dialogue[1].tokens.find((t) => t.kind === 'word');
  assert.ok(turnBFirstWord.wordIndex >= turnAWordCount);

  controller.setWordHelp(turnBFirstWord.wordIndex);
  dv = controller.view();
  assert.equal(dv.dialogue[1].tokens.find((t) => t.wordIndex === turnBFirstWord.wordIndex).active, true);
  assert.equal(dv.wordHelp.activeWord.text, turnBFirstWord.text);
  assert.equal(dv.wordHelp.activeWord.wordIndex, turnBFirstWord.wordIndex);
});

test('createContextPractice resolves linked Subjects from getCurriculum when replaced after construction', async () => {
  let currentCurriculum = createCurriculum();
  const controller = createContextPractice({
    fetch: async () => ({ ok: true, json: async () => packRaw }),
    getProfile: () => newProfile('Learner', 'learner-1'),
    getCurriculum: () => currentCurriculum,
  });

  await controller.open('pack:beginner-1');
  assert.deepEqual(controller.view().pattern.linkedSubjects, []);

  currentCurriculum = level1Curriculum;
  const linked = controller.view().pattern.linkedSubjects;
  assert.ok(linked.length > 0);
  assert.deepEqual(
    linked.map((s) => s.id),
    packRaw.patterns[0].subjectIds.filter((id) => Boolean(level1Curriculum.get(id)))
  );
});






