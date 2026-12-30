import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { icon, glyph, renderBusyCover, renderPage, renderContextSession, renderLevelUpTooltip, renderStudySession, renderDashboard, renderStudyLibrary, renderGuide, renderSettings, renderReviewReminderPanel, renderAccountBanner, renderDataBanner, renderWorkspaceShell, renderGuestProfilesModal, renderCloudAccountModal } from '../app-view.mjs';
import { createWorkspaceShell } from '../workspace-shell.mjs';

test('icon renders known SVG icons with extra classes and falls back to leaf', () => {
  const checkHtml = icon('check', 'status-icon');
  assert.match(checkHtml, /<svg class="icon status-icon" viewBox="0 0 24 24"[^>]*aria-hidden="true">/);
  assert.match(checkHtml, /m5 12 4 4L19 6/);

  const unknownHtml = icon('nonexistent');
  const leafHtml = icon('leaf');
  assert.equal(unknownHtml, leafHtml);
});

test('glyph renders escaped character, sanitized SVG data URL via resolveImage, or graceful fallback', () => {
  assert.equal(glyph({ character: '山<script>' }), '<span lang="ja">山&lt;script&gt;</span>');

  const safeDataUrl = 'data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C/svg%3E';
  const imgHtml = glyph(
    { character: '', characterImage: './data/radicals/stick.svg' },
    'stick radical',
    { resolveImage: (p) => (p === './data/radicals/stick.svg' ? safeDataUrl : null) },
  );
  assert.equal(imgHtml, `<img class="glyph-img" src="${safeDataUrl}" alt="stick radical">`);

  // Missing image or omitted adapter falls back cleanly
  assert.equal(
    glyph({ character: '', characterImage: './data/radicals/stick.svg' }, 'stick radical'),
    '<span class="glyph-missing">image unavailable</span>',
  );
  assert.equal(
    glyph({ character: '', characterImage: './data/radicals/stick.svg' }, ''),
    '<span class="glyph-missing"></span>',
  );

  // Unsafe path or non-SVG URL from adapter is rejected
  let calledForUnsafePath = false;
  assert.equal(
    glyph(
      { character: '', characterImage: '../escape.svg' },
      'bad',
      { resolveImage: () => { calledForUnsafePath = true; return safeDataUrl; } },
    ),
    '<span class="glyph-missing">image unavailable</span>',
  );
  assert.equal(calledForUnsafePath, false);

  assert.equal(
    glyph(
      { character: '', characterImage: './data/radicals/stick.svg' },
      'bad',
      { resolveImage: () => 'javascript:alert(1)' },
    ),
    '<span class="glyph-missing">image unavailable</span>',
  );
});

test('renderContextSession renders saving, done, dialogue, word help, worked example, and Subject chips', () => {
  const savingHtml = renderContextSession({ phase: 'saving' });
  assert.match(savingHtml, /class="session-done session-saving" aria-busy="true"/);
  assert.match(savingHtml, /Saving your practice completion/);

  const doneHtml = renderContextSession({
    phase: 'done',
    eyebrow: 'PRACTICE IN CONTEXT',
    saveFailed: true,
    score: {
      correct: 2,
      total: 3,
      followUp: { attempted: 1, correct: 0, workedExamplesShown: 1 },
    },
    pack: { id: 'beginner-1', patterns: [{}], sources: ['Genki I'] },
    nextPack: { id: 'beginner-2', title: 'Pack 2', label: 'Level 2' },
    recap: [
      { index: 0, pattern: 'は', japanese: '私は学生です', firstCorrect: true, followUpResult: null },
      { index: 1, pattern: 'を', japanese: '水を飲む', firstCorrect: false, followUpResult: { correct: false } },
    ],
  });
  assert.match(doneHtml, /2\/3/);
  assert.match(doneHtml, /0\/1/);
  assert.match(doneHtml, /reviewed 1 worked example/);
  assert.match(doneHtml, /Your completion could not be saved right now/);
  assert.match(doneHtml, /data-pack="beginner-2"/);
  assert.match(doneHtml, /Genki I/);

  const safeDataUrl = 'data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C/svg%3E';
  const activeHtml = renderContextSession({
    phase: 'question',
    eyebrow: 'PRACTICE IN CONTEXT · FOLLOW-UP',
    position: 1,
    totalQuestions: 4,
    resolvedCount: 1,
    progressPct: 25,
    inFollowUp: true,
    showReading: true,
    reading: 'みずをのみます',
    targetMeaningText: 'I drink water.',
    canStartFollowUp: false,
    canAdvance: true,
    nextActionLabel: 'Next question',
    pack: { id: 'beginner-1', title: 'Basics', label: 'Level 1', sources: [] },
    pattern: {
      index: 0,
      total: 2,
      pattern: 'を',
      gloss: 'object marker',
      summary: 'Marks the direct object.',
      readingNote: 'Read as o.',
      examples: [{ japanese: '水を飲む', reading: 'みずをのむ', english: 'drink water', gloss: 'water + drink' }],
      linkedSubjects: [{ id: 'radical:1', type: 'radical', meaning: 'Stick', character: '', characterImage: './data/radicals/stick.svg' }],
    },
    activeQuestion: {
      prompt: 'Choose the right particle.',
      japanese: 'A: 何を飲みますか。 B: 水（　）飲みます。',
      gloss: 'what / water',
    },
    dialogue: [
      {
        speaker: 'A',
        japanese: '何を飲みますか。',
        reading: 'なにをのみますか。',
        tokens: [{ kind: 'word', wordIndex: 0, text: '何', active: true, trailingPunct: '' }],
      },
      {
        speaker: 'B',
        japanese: '水（　）飲みます。',
        reading: '',
        tokens: [{ kind: 'blank', trailingPunct: '。' }],
      },
    ],
    wordHelp: {
      available: true,
      activeWord: { text: '何', kana: 'なに', romaji: 'nani', meaning: 'what' },
    },
    choices: [
      { id: 'A', text: 'を', lang: 'ja', stateClass: 'is-selected', disabled: true, isSelected: true },
    ],
    feedback: {
      correct: false,
      choiceId: 'A',
      explanation: 'Try again.',
      workedExample: {
        japanese: 'パンを食べます',
        reading: 'ぱんをたべます',
        englishText: 'I eat bread.',
        breakdown: 'パン + を + 食べます',
      },
    },
  }, {
    resolveImage: (p) => (p === './data/radicals/stick.svg' ? safeDataUrl : null),
  });

  assert.match(activeHtml, /class="context-dialogue"/);
  assert.match(activeHtml, /data-speaker="A"/);
  assert.match(activeHtml, /class="context-word-help-tray has-word"/);
  assert.match(activeHtml, /class="context-worked-example"/);
  assert.match(activeHtml, /aria-pressed="true"/);
  assert.match(activeHtml, new RegExp(`<img class="glyph-img" src="${safeDataUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" alt="">`));
});

test('app-view.mjs is DOM-free and has zero controller imports', () => {
  const source = fs.readFileSync(new URL('../app-view.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\b(document|window)\b/);
  assert.doesNotMatch(source, /from\s+['"]\.\/(context|study-session|profile|cloud|notifications)\.mjs['"]/);
});

test('renderLevelUpTooltip renders up and down milestones with escaped content and optional radical image', () => {
  assert.equal(renderLevelUpTooltip(null), '');

  const upHtml = renderLevelUpTooltip({
    direction: 'up',
    stageName: 'Guru I',
    stageBeforeName: 'Apprentice IV',
    item: { character: '山', meaning: 'Mountain <peak>' },
  });
  assert.match(upHtml, /class="levelup-tooltip is-up"/);
  assert.match(upHtml, /Level Up/);
  assert.match(upHtml, /Guru I/);
  assert.match(upHtml, /Advanced from Apprentice IV/);
  assert.match(upHtml, /Mountain &lt;peak&gt;/);

  const safeDataUrl = 'data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C/svg%3E';
  const downHtml = renderLevelUpTooltip(
    {
      direction: 'down',
      stageName: 'Apprentice II',
      stageBeforeName: 'Apprentice III',
      item: { character: '', characterImage: './data/radicals/stick.svg', meaning: 'Stick' },
    },
    { resolveImage: (p) => (p === './data/radicals/stick.svg' ? safeDataUrl : null) },
  );
  assert.match(downHtml, /class="levelup-tooltip is-down"/);
  assert.match(downHtml, /Level Down/);
  assert.match(downHtml, /Demoted from Apprentice III/);
  assert.match(downHtml, new RegExp(`<img class="glyph-img" src="${safeDataUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" alt="">`));
});

test('renderStudySession preserves draftAnswer on active or retry quiz and uses feedback.answer after grading', () => {
  const baseQuizView = {
    phase: 'quiz',
    mode: 'review',
    item: { id: 'kanji:山', type: 'kanji', character: '山', meaning: 'Mountain' },
    kind: 'meaning',
    position: 0,
    progress: { selectedCount: 2, finishedCount: 0 },
    subjectKindLabel: 'Kanji · Meaning',
    prompt: 'What does this kanji mean?',
    subtext: 'Enter the primary meaning.',
    inputLabel: 'Kanji · Meaning',
    inputLang: 'en',
    placeholder: 'Your answer…',
    feedback: null,
    infoOpen: false,
    canShowInfo: false,
    hints: [],
    wrapUp: { available: false, active: false },
    milestone: null,
  };

  const activeHtml = renderStudySession(baseQuizView, { draftAnswer: 'mount<draft>' });
  assert.match(activeHtml, /value="mount&lt;draft&gt;"/);

  const retryHtml = renderStudySession(
    { ...baseQuizView, feedback: { retry: true, answer: 'やま', summary: 'Try meaning.' } },
    { draftAnswer: 'moun' },
  );
  assert.match(retryHtml, /value="moun"/);

  const gradedHtml = renderStudySession(
    { ...baseQuizView, feedback: { correct: true, answer: 'mountain', summary: 'Correct.' } },
    { draftAnswer: 'ignored-draft' },
  );
  assert.match(gradedHtml, /value="mountain"/);
  assert.doesNotMatch(gradedHtml, /ignored-draft/);
});

test('renderStudySession renders Lesson first-Review interval, post-Review Grammar Pack CTA, and wrong-answer mnemonic', () => {
  const lessonHours = renderStudySession({
    phase: 'done',
    mode: 'lesson',
    selected: [{ id: 'kanji:一' }, { id: 'kanji:二' }],
    completion: { firstReviewIntervalMs: 2 * 36e5, accuracy: 100 },
  });
  assert.match(lessonHours, /2 subjects planted in your memory\. Your first reviews arrive in 2 hours\./);

  const lessonOneDay = renderStudySession({
    phase: 'done',
    mode: 'lesson',
    selected: [{ id: 'kanji:一' }],
    completion: { firstReviewIntervalMs: 24 * 36e5, accuracy: 100 },
  });
  assert.match(lessonOneDay, /Your first reviews arrive in 1 day\./);

  const reviewWithPack = renderStudySession(
    {
      phase: 'done',
      mode: 'review',
      completion: { finishedCount: 5, accuracy: 80 },
    },
    { nextGrammarPack: { id: 'pack:beginner-2', title: 'Pack 2', label: 'Level 2' } },
  );
  assert.match(reviewWithPack, /data-action="context-practice" data-pack="pack:beginner-2"/);
  assert.match(reviewWithPack, /Practice in context · Pack 2 · Level 2/);

  const reviewWithoutPack = renderStudySession({
    phase: 'done',
    mode: 'review',
    completion: { finishedCount: 5, accuracy: 100 },
  });
  assert.match(reviewWithoutPack, /Practice in context · 3 patterns · 6 questions/);

  const wrongWithMnemonic = renderStudySession({
    phase: 'quiz',
    mode: 'review',
    item: { id: 'kanji:山', type: 'kanji', character: '山', meaning: 'Mountain' },
    kind: 'meaning',
    position: 0,
    progress: { selectedCount: 1, finishedCount: 0 },
    subjectKindLabel: 'Kanji · Meaning',
    prompt: 'What does this kanji mean?',
    subtext: 'Enter the primary meaning.',
    inputLabel: 'Kanji · Meaning',
    inputLang: 'en',
    placeholder: 'Your answer…',
    feedback: {
      correct: false,
      answer: 'river',
      summary: 'Expected Mountain.',
      explanationMnemonic: 'Three peaks rising like a <mountain>.',
    },
    infoOpen: false,
    canShowInfo: true,
    subjectInfo: { id: 'kanji:山', type: 'kanji', level: 1, meaning: 'Mountain', readings: ['さん'], components: [], sentences: [] },
    hints: [],
    wrapUp: { available: false, active: false },
    milestone: null,
  });
  assert.match(wrongWithMnemonic, /<details class="answer-explanation"><summary>Revisit the memory story<\/summary><p>Three peaks rising like a &lt;mountain&gt;\.<\/p><\/details>/);
});

test('renderStudySession delegates Lesson details to Subject view module', () => {
  const learnHtml = renderStudySession({
    phase: 'learn',
    mode: 'lesson',
    position: 0,
    progress: { selectedCount: 1, finishedCount: 0 },
    item: {
      id: 'radical:cross',
      type: 'radical',
      level: 1,
      character: '十',
      meaning: 'Cross',
      meaningMnemonic: 'Two lines crossing.',
    },
    tray: [{ id: 'radical:cross', type: 'radical', character: '十', meaning: 'Cross', active: true, completed: false }],
  });
  assert.match(learnHtml, /class="session-header"/);
  assert.match(learnHtml, /class="lesson-card"/);
  assert.match(learnHtml, /Two lines crossing\./);
  assert.match(learnHtml, /data-action="mark-known"/);
});

test('renderStudySession renders WaniKani-style integrated quiz top bar without Spaced reviews or subject-kind text', () => {
  const quizHtml = renderStudySession({
    phase: 'quiz',
    mode: 'review',
    item: { id: 'kanji:山', type: 'kanji', character: '山', meaning: 'Mountain' },
    kind: 'reading',
    position: 0,
    progress: { selectedCount: 83, finishedCount: 3, accuracy: 92 },
    subjectKindLabel: 'Kanji · Reading',
    prompt: 'What is the on’yomi reading?',
    subtext: 'Enter the on’yomi reading taught in this lesson, in kana or romaji.',
    inputLabel: 'Kanji · Reading: What is the on’yomi reading?',
    inputLang: 'ja',
    placeholder: 'かな or romaji…',
    feedback: null,
    infoOpen: false,
    canShowInfo: false,
    hints: [],
    wrapUp: { available: true, active: true },
    milestone: null,
  });

  assert.doesNotMatch(quizHtml, /class="session-header"/);
  assert.doesNotMatch(quizHtml, /Spaced reviews/);
  assert.doesNotMatch(quizHtml, /class="subject-kind"/);
  assert.match(quizHtml, /class="quiz-progress"/);
  assert.match(quizHtml, /class="quiz-topbar"/);
  assert.match(quizHtml, /class="quiz-icon-btn" data-action="exit-session"/);
  assert.match(quizHtml, /class="quiz-icon-btn wrapup-btn active" data-action="toggle-wrapup"[^>]*aria-pressed="true"/);
  assert.match(quizHtml, /aria-label="92% accuracy, 3 completed, 80 remaining"/);
  assert.match(quizHtml, /title="Accuracy"[\s\S]*<span>92%<\/span>/);
  assert.match(quizHtml, /title="Completed"[\s\S]*<span>3<\/span>/);
  assert.match(quizHtml, /title="Remaining"[\s\S]*<span>80<\/span>/);
});

function makeDashboardInput(overrides = {}) {
  return {
    selectedLevel: 2,
    learnerLevel: 2,
    availableLevels: [1, 2],
    nextLevel: 3,
    failedLevels: [],
    filter: 'radical',
    stats: { lessons: 8, reviews: 0, learned: 12, nextReviewAt: Date.UTC(2026, 11, 8, 12, 30) },
    levelProgress: {
      radicalPassed: 3,
      radicalTotal: 4,
      kanjiPassed: 2,
      kanjiTotal: 10,
      vocabularyPassed: 1,
      vocabularyTotal: 5,
      required: 9,
    },
    dailyPacing: {
      dailyTarget: 10,
      doneToday: 4,
      targetMet: false,
      remainingToday: 6,
      displayLessons: 6,
      batchSize: 5,
      reserveCount: 8,
    },
    srsTiers: [
      { name: 'Apprentice', count: 5 },
      { name: 'Guru', count: 4 },
      { name: 'Master', count: 2 },
      { name: 'Enlightened', count: 1 },
      { name: 'Burned', count: 0 },
    ],
    forecast: {
      active: 6,
      buckets: [
        { label: 'Now', count: 1 },
        { label: '1h', count: 3 },
        { label: '4h', count: 2 },
      ],
    },
    milestones: {
      count: 7,
      studiedToday: true,
      nextMilestone: 14,
      milestonePct: 50,
      daysLeft: 7,
    },
    subjects: [
      { id: 'radical:sun', type: 'radical', level: 2, character: '日', meaning: 'Sun' },
      { id: 'radical:stick', type: 'radical', level: 2, character: '', characterImage: './data/radicals/stick.svg', meaning: 'Stick' },
    ],
    resumableReview: null,
    contextCatalog: {
      totalPacks: 2,
      completedCount: 1,
      packs: [
        {
          id: 'beginner-1',
          title: 'Basics',
          subtitle: 'Particles',
          label: 'Level 1',
          patternsSummary: 'は · を',
          record: { lastScore: { correct: 5, total: 6 }, followUp: { attempted: 1, correct: 1 } },
        },
        {
          id: 'beginner-2',
          title: 'Everyday',
          subtitle: '',
          label: 'Level 2',
          patternsSummary: 'に · で',
          record: null,
        },
      ],
    },
    now: Date.UTC(2026, 11, 8, 12, 0),
    ...overrides,
  };
}

test('renderDashboard renders resumable Review vs regular Review states and daily Lesson target met vs unmet', () => {
  const unmetResumableHtml = renderDashboard(makeDashboardInput({
    resumableReview: { remainingCount: 4 },
    dailyPacing: {
      dailyTarget: 10,
      doneToday: 4,
      targetMet: false,
      remainingToday: 6,
      displayLessons: 6,
      batchSize: 5,
      reserveCount: 9,
    },
  }));
  assert.match(unmetResumableHtml, /data-action="resume-reviews"/);
  assert.match(unmetResumableHtml, /In-progress review/);
  assert.match(unmetResumableHtml, /<strong>4<small>subjects left · tap to resume<\/small><\/strong>/);
  assert.match(unmetResumableHtml, /Continue learning/);
  assert.match(unmetResumableHtml, /5 small lessons now\. 6 left of daily goal \(9 in reserve\)\./);
  assert.match(unmetResumableHtml, /<strong>6<small>left today · 9 in reserve<\/small><\/strong>/);

  const metRegularHtml = renderDashboard(makeDashboardInput({
    stats: { lessons: 8, reviews: 0, learned: 12, nextReviewAt: Date.UTC(2026, 11, 8, 12, 45) },
    dailyPacing: {
      dailyTarget: 10,
      doneToday: 10,
      targetMet: true,
      remainingToday: 0,
      displayLessons: 0,
      batchSize: 5,
      reserveCount: 8,
    },
    resumableReview: null,
  }));
  assert.match(metRegularHtml, /data-action="reviews" disabled/);
  assert.match(metRegularHtml, /next in 45 min/);
  assert.match(metRegularHtml, /Study extra lessons/);
  assert.match(metRegularHtml, /Daily target reached \(10\/10\)\. 8 more in reserve\./);
  assert.match(metRegularHtml, /<strong>10\/10<small>goal met · study more<\/small><\/strong>/);
});

test('renderDashboard renders unlocked, final, incomplete, and failed-next level banners', () => {
  const unlockedHtml = renderDashboard(makeDashboardInput({
    selectedLevel: 2,
    learnerLevel: 2,
    nextLevel: 3,
    levelProgress: {
      radicalPassed: 4,
      radicalTotal: 4,
      kanjiPassed: 9,
      kanjiTotal: 10,
      vocabularyPassed: 2,
      vocabularyTotal: 5,
      required: 9,
    },
  }));
  assert.match(unlockedHtml, /class="level-status-banner unlocked"/);
  assert.match(unlockedHtml, /Level 3 is unlocked! \(9 of 10 kanji Guru’d\)\. Keep reviewing to finish remaining subjects\./);

  const finalHtml = renderDashboard(makeDashboardInput({
    selectedLevel: 2,
    learnerLevel: 2,
    nextLevel: null,
  }));
  assert.match(finalHtml, /class="level-status-banner final-level"/);
  assert.match(finalHtml, /You’ve reached the last level available in this app/);

  const incompleteHtml = renderDashboard(makeDashboardInput({
    selectedLevel: 1,
    learnerLevel: 2,
    nextLevel: 2,
    levelProgress: {
      radicalPassed: 4,
      radicalTotal: 4,
      kanjiPassed: 9,
      kanjiTotal: 10,
      vocabularyPassed: 5,
      vocabularyTotal: 5,
      required: 9,
    },
  }));
  assert.match(incompleteHtml, /class="level-status-banner passed-incomplete"/);
  assert.match(incompleteHtml, /there are subjects you haven&#39;t Guru&#39;d yet/);

  const completedHtml = renderDashboard(makeDashboardInput({
    selectedLevel: 1,
    learnerLevel: 2,
    nextLevel: 2,
    levelProgress: {
      radicalPassed: 4,
      radicalTotal: 4,
      kanjiPassed: 10,
      kanjiTotal: 10,
      vocabularyPassed: 5,
      vocabularyTotal: 5,
      required: 9,
    },
  }));
  assert.match(completedHtml, /class="level-status-banner completed"/);
  assert.match(completedHtml, /You’ve Guru’d all subjects in Level 1!/);

  const failedNextHtml = renderDashboard(makeDashboardInput({
    selectedLevel: 2,
    learnerLevel: 2,
    nextLevel: 3,
    failedLevels: [3],
  }));
  assert.match(failedNextHtml, /class="level-status-banner in-progress"/);
  assert.match(failedNextHtml, /Its study data could not be loaded yet\./);
});

test('renderDashboard renders 24-hour forecast, consistency milestones, Grammar Pack catalog, SRS tiers, and vocabulary grid class', () => {
  const safeDataUrl = 'data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C/svg%3E';
  const statuses = new Map([
    ['radical:sun', { state: 'srs', stage: 5, stageName: 'Guru I' }],
    ['radical:stick', { state: 'locked', stage: 0, stageName: 'Locked' }],
  ]);

  const radicalHtml = renderDashboard(makeDashboardInput({ filter: 'radical' }), {
    resolveImage: (p) => (p === './data/radicals/stick.svg' ? safeDataUrl : null),
    resolveStatus: (subject) => statuses.get(subject.id),
  });
  assert.match(radicalHtml, /class="subject-grid\s*"/);
  assert.match(radicalHtml, /class="subject-tile radical char-len-1\s+is-guru"/);
  assert.match(radicalHtml, /class="subject-tile radical char-len-1 is-locked\s*"/);
  assert.match(radicalHtml, new RegExp(`<img class="glyph-img" src="${safeDataUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" alt="">`));
  assert.match(radicalHtml, /<div class="forecast">.*<span>1h<\/span>.*<strong>3<\/strong>/s);
  assert.match(radicalHtml, /<div class="days-stat-number">7<\/div>/);
  assert.match(radicalHtml, /Studied today/);
  assert.match(radicalHtml, /Next milestone: <strong>14 days<\/strong>/);
  assert.match(radicalHtml, /7 days to go/);
  assert.match(radicalHtml, /Completed · 5\/6 first try · 1\/1 follow-up/);
  assert.match(radicalHtml, /Open Everyday · Level 2/);
  assert.match(radicalHtml, /<strong>5<\/strong><span>Apprentice<\/span>/);
  assert.match(radicalHtml, /3 \/ 2 subjects Guru’d/);

  const vocabHtml = renderDashboard(makeDashboardInput({
    filter: 'vocabulary',
    subjects: [{ id: 'vocab:hi', type: 'vocabulary', level: 2, character: '火曜日', meaning: 'Tuesday' }],
  }), {
    resolveStatus: () => ({ state: 'srs', stage: 2, stageName: 'Apprentice II' }),
  });
  assert.match(vocabHtml, /class="subject-grid is-vocabulary"/);
  assert.match(vocabHtml, /class="subject-tile vocabulary char-len-3\s*"/);
  assert.match(vocabHtml, /tile-srs-bar is-apprentice/);
  assert.match(vocabHtml, /data-action="prev-dashboard-level" data-level="1"/);
  assert.match(vocabHtml, /data-action="next-dashboard-level" disabled/);
});

test('renderDashboard renders next grammar recommendation, due grammar reviews CTA, and end-of-published-packs message', () => {
  const withNextHtml = renderDashboard(makeDashboardInput({
    grammarStatus: { dueCount: 4, enrolledCount: 6, totalScheduledPatterns: 12, nextReviewAt: null },
    contextCatalog: {
      totalPacks: 10,
      completedCount: 1,
      allPractised: false,
      recommendedPack: {
        id: 'pack:beginner-2',
        title: 'Beginner Pack 2',
        subtitle: 'Questions, Shared Topics & Requests',
        patternsSummary: '…ですか, も, を下さい',
      },
      packs: [],
    },
  }));
  assert.match(withNextHtml, /NEXT GRAMMAR LESSON/);
  assert.match(withNextHtml, /Beginner Pack 2 — Questions, Shared Topics &amp; Requests/);
  assert.match(withNextHtml, /Review 4 due grammar patterns/);

  const caughtUpHtml = renderDashboard(makeDashboardInput({
    grammarStatus: { dueCount: 0, enrolledCount: 3, totalScheduledPatterns: 12, nextReviewAt: 1700000000000 + 86400000 },
    contextCatalog: {
      totalPacks: 10,
      completedCount: 10,
      allPractised: true,
      recommendedPack: null,
      endOfPublishedMessage: 'You’ve practised all currently available packs. Keep reviewing; more lessons are being added.',
      packs: [],
    },
    now: 1700000000000,
  }));
  assert.match(caughtUpHtml, /You’ve practised all currently available packs\. Keep reviewing; more lessons are being added\./);
  assert.match(caughtUpHtml, /Grammar reviews · 3 active/);
  assert.doesNotMatch(caughtUpHtml, /NEXT GRAMMAR LESSON/);
});

function makeLibraryInput(overrides = {}) {
  return {
    page: 0,
    pageSize: 48,
    totalSubjects: 120,
    filteredCount: 2,
    loadedLevelsCount: 2,
    availableLevels: [1, 2, 3],
    failedLevels: [],
    selectedLevel: 1,
    learnerLevel: 1,
    filter: 'all',
    search: '',
    subjects: [
      {
        subject: { id: 'radical:stick', type: 'radical', level: 1, character: '', characterImage: './data/radicals/stick.svg', meaning: 'Stick' },
        status: { state: 'lesson', stage: 0, stageName: 'Lesson' },
      },
      {
        subject: { id: 'kanji:山', type: 'kanji', level: 1, character: '山', meaning: 'Mountain', readings: ['さん', 'やま'] },
        status: { state: 'srs', stage: 5, stageName: 'Guru I' },
      },
    ],
    ...overrides,
  };
}

test('renderStudyLibrary renders type tabs, level options, search escaping, and subject rows with resolved statuses', () => {
  const safeDataUrl = 'data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C/svg%3E';
  const html = renderStudyLibrary(makeLibraryInput({
    filter: 'kanji',
    search: 'yama "<script>"',
    selectedLevel: 1,
    learnerLevel: 2,
    availableLevels: [1, 2, 3, 4],
    failedLevels: [4],
  }), {
    resolveImage: (p) => (p === './data/radicals/stick.svg' ? safeDataUrl : null),
  });

  assert.match(html, /Browse all 120 subjects across 2 levels\./);
  assert.match(html, /<button data-filter="all" class="">All subjects<\/button>/);
  assert.match(html, /<button data-filter="radical" class="">Radicals<\/button>/);
  assert.match(html, /<button data-filter="kanji" class="selected">Kanji<\/button>/);
  assert.match(html, /<button data-filter="vocabulary" class="">Vocabulary<\/button>/);
  assert.match(html, /value="yama &quot;&lt;script&gt;&quot;"/);
  assert.match(html, /<option value="2" >Level 2 · your level<\/option>/);
  assert.match(html, /<option value="3" >Level 3 · locked<\/option>/);
  assert.match(html, /<option value="4" >Level 4 · not loaded<\/option>/);
  assert.match(html, new RegExp(`<img class="glyph-img" src="${safeDataUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" alt="">`));
  assert.match(html, /Radical · building block/);
  assert.match(html, /L1 · Ready to learn/);
  assert.match(html, /さん \/ やま/);
  assert.match(html, /L1 · Guru I/);
});

test('renderStudyLibrary shows browse-only locked-level notice only when browsing above learnerLevel', () => {
  const lockedHtml = renderStudyLibrary(makeLibraryInput({
    selectedLevel: 3,
    learnerLevel: 1,
  }));
  assert.match(lockedHtml, /Level 3 is browse-only for now\. Its lessons open when you reach Level 3\./);

  const allLevelsHtml = renderStudyLibrary(makeLibraryInput({
    selectedLevel: 'all',
    learnerLevel: 1,
  }));
  assert.doesNotMatch(allLevelsHtml, /browse-only for now/);

  const unlockedHtml = renderStudyLibrary(makeLibraryInput({
    selectedLevel: 1,
    learnerLevel: 2,
  }));
  assert.doesNotMatch(unlockedHtml, /browse-only for now/);
});

test('renderStudyLibrary distinguishes failed-level empty state from no-match empty state', () => {
  const failedHtml = renderStudyLibrary(makeLibraryInput({
    selectedLevel: 4,
    learnerLevel: 1,
    availableLevels: [1, 4],
    failedLevels: [4],
    filteredCount: 0,
    subjects: [],
  }));
  assert.match(failedHtml, /Level 4 could not be loaded\. Your saved progress for it is kept\. Reload to try again\./);

  const noMatchHtml = renderStudyLibrary(makeLibraryInput({
    selectedLevel: 1,
    learnerLevel: 1,
    failedLevels: [4],
    filteredCount: 0,
    subjects: [],
  }));
  assert.match(noMatchHtml, /No subjects found\. Try a character, meaning, or reading\./);
});

test('renderStudyLibrary renders pagination buttons with accurate disabled states', () => {
  const pageOneHtml = renderStudyLibrary(makeLibraryInput({
    page: 0,
    prevPage: null,
    nextPage: 1,
    pageSize: 48,
    filteredCount: 100,
  }));
  assert.match(pageOneHtml, /Showing 1–2 of 100/);
  assert.match(pageOneHtml, /<span>Page 1 of 3<\/span>/);
  assert.match(pageOneHtml, /<button class="button secondary" data-page-dir="prev" disabled>/);
  assert.match(pageOneHtml, /<button class="button secondary" data-page-dir="next" data-page="1">/);

  const middlePageHtml = renderStudyLibrary(makeLibraryInput({
    page: 1,
    prevPage: 0,
    nextPage: 2,
    pageSize: 48,
    filteredCount: 100,
  }));
  assert.match(middlePageHtml, /Showing 49–50 of 100/);
  assert.match(middlePageHtml, /<span>Page 2 of 3<\/span>/);
  assert.match(middlePageHtml, /<button class="button secondary" data-page-dir="prev" data-page="0">/);
  assert.match(middlePageHtml, /<button class="button secondary" data-page-dir="next" data-page="2">/);

  const lastPageHtml = renderStudyLibrary(makeLibraryInput({
    page: 2,
    prevPage: 1,
    nextPage: null,
    pageSize: 48,
    filteredCount: 100,
    subjects: [
      { subject: { id: 'radical:97', type: 'radical', level: 1, character: '一', meaning: 'One' }, status: { state: 'locked', stageName: 'Locked' } },
      { subject: { id: 'radical:98', type: 'radical', level: 1, character: '二', meaning: 'Two' }, status: { state: 'locked', stageName: 'Locked' } },
      { subject: { id: 'radical:99', type: 'radical', level: 1, character: '三', meaning: 'Three' }, status: { state: 'locked', stageName: 'Locked' } },
      { subject: { id: 'radical:100', type: 'radical', level: 1, character: '四', meaning: 'Four' }, status: { state: 'locked', stageName: 'Locked' } },
    ],
  }));
  assert.match(lastPageHtml, /Showing 97–100 of 100/);
  assert.match(lastPageHtml, /<span>Page 3 of 3<\/span>/);
  assert.match(lastPageHtml, /<button class="button secondary" data-page-dir="prev" data-page="1">/);
  assert.match(lastPageHtml, /<button class="button secondary" data-page-dir="next" disabled>/);

  const singlePageHtml = renderStudyLibrary(makeLibraryInput({
    page: 0,
    prevPage: null,
    nextPage: null,
    pageSize: 48,
    filteredCount: 2,
  }));
  assert.doesNotMatch(singlePageHtml, /class="pager"/);
});

test('renderGuide renders the four guide sections and SRS review schedule', () => {
  const html = renderGuide();
  assert.match(html, /FAMILIAR RHYTHM, YOUR OWN PACE/);
  assert.match(html, /01<\/span><h2>Learn the little pieces<\/h2>/);
  assert.match(html, /04<\/span><h2>Make it a family habit<\/h2>/);
  assert.match(html, /Levels 1–2/);
  assert.match(html, /Level 3 and up/);
  assert.match(html, /https:\/\/knowledge\.wanikani\.com\/wanikani\/srs-stages\//);
});

test('renderSettings renders escaped profile values, selected batch preferences, cloud/guest state, and unknown subject note', () => {
  const guestHtml = renderSettings({
    profileName: 'Aki<script>',
    daysStudied: 12,
    batchSize: 5,
    dailyLessonTarget: 15,
    reviewBatchSize: 20,
    inCloud: false,
    unknownCount: 1,
    counts: { radical: 100, kanji: 200, vocabulary: 300 },
    loadedLevels: [1, 2],
  });
  assert.match(guestHtml, /value="Aki&lt;script&gt;"/);
  assert.match(guestHtml, /id="days-studied-input"[^>]*value="12"/);
  assert.match(guestHtml, /Manage guest learners/);
  assert.match(guestHtml, /class="selected" data-batch="5" aria-pressed="true"/);
  assert.match(guestHtml, /class="selected" data-daily-target="15" aria-pressed="true"/);
  assert.match(guestHtml, /class="selected" data-review-batch="20" aria-pressed="true"/);
  assert.match(guestHtml, /Sign in to sync progress/);
  assert.match(guestHtml, /1 saved subject belong to levels that aren’t loaded in this version/);
  assert.match(guestHtml, /100 radicals, 200 kanji, and 300 vocabulary words across Levels 1–2/);

  const cloudHtml = renderSettings({
    profileName: 'Sora',
    daysStudied: 30,
    batchSize: 10,
    dailyLessonTarget: 0,
    reviewBatchSize: 0,
    inCloud: true,
    cloudEmail: 'sora@example.com',
    cloudError: true,
    unknownCount: 2,
    counts: { radical: 10, kanji: 20, vocabulary: 30 },
    loadedLevels: [1],
  });
  assert.match(cloudHtml, /Manage account/);
  assert.match(cloudHtml, /sora@example\.com/);
  assert.match(cloudHtml, /Sync needs attention/);
  assert.match(cloudHtml, /data-action="change-password"/);
  assert.match(cloudHtml, /class="selected" data-daily-target="0" aria-pressed="true">Off<small>unlimited<\/small>/);
  assert.match(cloudHtml, /class="selected" data-review-batch="0" aria-pressed="true">All<small>due reviews<\/small>/);
  assert.match(cloudHtml, /2 saved subjects belong to levels that aren’t loaded in this version/);
  assert.match(cloudHtml, /across Level 1\./);
  assert.match(cloudHtml, /after each completed lesson batch or review subject\./);
});

test('renderAccountBanner renders cloud error with retry/export/reload links, guest transfer prompt, and guest preview/configured states', () => {
  const authErrHtml = renderAccountBanner({
    mode: 'cloud',
    cloud: { error: 'Session expired.<bad>', errorCode: 'AUTH_REQUIRED', hasPending: true },
  });
  assert.match(authErrHtml, /class="cloud-banner error" role="alert"/);
  assert.match(authErrHtml, /Session expired\.&lt;bad&gt; Your unsynced progress is kept on this device\./);
  assert.match(authErrHtml, /data-action="retry-cloud">Sign in again<\/button>/);
  assert.match(authErrHtml, /data-action="export">Export backup<\/button>/);
  assert.match(authErrHtml, /data-action="reload-cloud">Load cloud copy<\/button>/);

  const retryErrHtml = renderAccountBanner({
    mode: 'cloud',
    cloud: { error: 'Network error.', errorCode: 'NETWORK', hasPending: false },
  });
  assert.match(retryErrHtml, /data-action="retry-cloud">Retry<\/button>/);
  assert.doesNotMatch(retryErrHtml, /Export backup/);
  assert.doesNotMatch(retryErrHtml, /Load cloud copy/);

  const transferHtml = renderAccountBanner({
    mode: 'cloud',
    cloud: { error: null },
    guest: { activeSubjectCount: 42 },
    capabilities: { canTransferGuest: true },
  });
  assert.match(transferHtml, /You have 42 subjects in your guest profile\. Bring them into this empty account\./);
  assert.match(transferHtml, /data-action="upload-guest"/);

  assert.equal(renderAccountBanner({ mode: 'cloud', cloud: { error: null }, capabilities: { canTransferGuest: false } }), '');

  const guestConfiguredHtml = renderAccountBanner({ mode: 'guest', cloud: { configured: true } });
  assert.match(guestConfiguredHtml, /Guest mode · Sign in to keep your progress in sync across devices\./);
  assert.match(guestConfiguredHtml, /data-action="account">Sign in /);

  const guestPreviewHtml = renderAccountBanner({ mode: 'guest', cloud: { configured: false } });
  assert.match(guestPreviewHtml, /Guest preview · Cloud accounts haven’t been connected yet\./);
  assert.match(guestPreviewHtml, /data-action="account">About accounts /);
});

test('renderDataBanner renders failed-level warning for single or multiple levels and omits when empty', () => {
  assert.equal(renderDataBanner([]), '');
  const singleHtml = renderDataBanner([3]);
  assert.match(singleHtml, /Study data for Level 3 could not be loaded\. Your saved progress for it is kept and nothing has been removed\./);
  assert.match(singleHtml, /data-action="reload-page">Reload<\/button>/);

  const multiHtml = renderDataBanner([4, 5]);
  assert.match(multiHtml, /Study data for Levels 4, 5 could not be loaded\. Your saved progress for them is kept and nothing has been removed\./);
});

test('renderWorkspaceShell renders active navigation, Review badge, breadcrumb across modes/pages, sidebar indicator, and storage warning', () => {
  const libraryHtml = renderWorkspaceShell({
    view: 'library',
    dueReviews: 7,
    level: 3,
    profileName: 'ren<script>',
    account: {
      mode: 'cloud',
      cloud: { configured: true, error: null },
      guest: { storageOK: true },
      capabilities: { canTransferGuest: false },
    },
    failedLevels: [],
    mainContent: '<section id="content">Library body</section>',
  });
  assert.match(libraryHtml, /<button class="nav-link active" data-nav="library" aria-current="page">/);
  assert.match(libraryHtml, /<button class="nav-link " data-nav="dashboard" >/);
  assert.match(libraryHtml, /<span class="nav-count">7<\/span>/);
  assert.match(libraryHtml, /My learning <span>\/<\/span> <strong>Study library<\/strong>/);
  assert.match(libraryHtml, /LEVEL <b>03<\/b>/);
  assert.match(libraryHtml, /<span class="avatar">R<\/span><span class="profile-name">ren&lt;script&gt;<\/span>/);
  assert.match(libraryHtml, /Synced to your account/);
  assert.doesNotMatch(libraryHtml, /Your browser could not load or save progress/);
  assert.match(libraryHtml, /<section id="content">Library body<\/section>/);
  assert.match(libraryHtml, /<footer>/);

  const cloudErrorHtml = renderWorkspaceShell({
    view: 'dashboard',
    studyMode: 'review',
    dueReviews: 0,
    level: 12,
    profileName: 'Kai',
    account: {
      mode: 'cloud',
      cloud: { configured: true, error: 'Offline', errorCode: 'NETWORK', hasPending: true },
      guest: { storageOK: true },
    },
  });
  assert.match(cloudErrorHtml, /My learning <span>\/<\/span> <strong>Reviews<\/strong>/);
  assert.match(cloudErrorHtml, /LEVEL <b>12<\/b>/);
  assert.doesNotMatch(cloudErrorHtml, /class="nav-count"/);
  assert.match(cloudErrorHtml, /Cloud sync needs attention/);
  assert.match(cloudErrorHtml, /class="cloud-banner error"/);

  const storageFailHtml = renderWorkspaceShell({
    view: 'guide',
    contextActive: true,
    account: {
      mode: 'guest',
      cloud: { configured: false },
      guest: { storageOK: false },
    },
    failedLevels: [2],
  });
  assert.match(storageFailHtml, /My learning <span>\/<\/span> <strong>Practice in context<\/strong>/);
  assert.match(storageFailHtml, /Saving unavailable/);
  assert.match(storageFailHtml, /Your browser could not load or save progress\./);
  assert.match(storageFailHtml, /Study data for Level 2 could not be loaded\./);

  const guestOkHtml = renderWorkspaceShell({
    view: 'settings',
    account: {
      mode: 'guest',
      cloud: { configured: true },
      guest: { storageOK: true },
    },
  });
  assert.match(guestOkHtml, /My learning <span>\/<\/span> <strong>Settings<\/strong>/);
  assert.match(guestOkHtml, /Guest progress on this device/);

  assert.match(renderWorkspaceShell({ studyMode: 'lesson' }), /<strong>Lessons<\/strong>/);
  assert.match(renderWorkspaceShell({ studyMode: 'placement' }), /<strong>Placement<\/strong>/);
  assert.match(renderWorkspaceShell({ studyMode: 'practice' }), /<strong>Practice<\/strong>/);
  assert.match(renderWorkspaceShell({ view: 'guide' }), /<strong>How it works<\/strong>/);
});

test('renderGuestProfilesModal lists profiles, marks active profile, renders add form, and escapes untrusted values', () => {
  const html = renderGuestProfilesModal({
    activeId: 'guest-1',
    profiles: [
      { id: 'guest-1', name: 'Aoi', progress: { 'radical:sun': {}, 'kanji:山': {} } },
      { id: 'guest-"2"', name: '<Ken & Co>', progress: {} },
    ],
  });

  assert.match(html, /aria-label="Close profiles"/);
  assert.match(html, /<h2 id="modal-title">Who’s learning today\?<\/h2>/);
  assert.match(html, /data-profile="guest-1"/);
  assert.match(html, /<span class="avatar">A<\/span><span><strong>Aoi<\/strong><small>2 subjects learned<\/small><\/span>/);
  assert.ok(html.includes(icon('check')), 'active profile should show check icon');
  assert.match(html, /data-profile="guest-&quot;2&quot;"/);
  assert.match(html, /<span class="avatar">&lt;<\/span><span><strong>&lt;Ken &amp; Co&gt;<\/strong><small>0 subjects learned<\/small><\/span>/);
  assert.ok(html.includes(icon('chevron')), 'inactive profile should show chevron icon');
  assert.doesNotMatch(html, /<Ken & Co>/);
  assert.match(html, /<form id="add-profile">/);
  assert.match(html, /<input id="new-name"[^>]*required maxlength="40">/);
  assert.match(html, /<button class="button secondary full-width" id="guest-signin">Sign in to your account<\/button>/);
});

test('renderCloudAccountModal renders unconfigured and signed-in overview modes with escaped values', () => {
  const unconfiguredHtml = renderCloudAccountModal({ configured: false });
  assert.match(unconfiguredHtml, /aria-label="Close accounts"/);
  assert.match(unconfiguredHtml, /One account\. Your own journey\./);
  assert.match(unconfiguredHtml, /id="continue-guest"/);

  const signedInHtml = renderCloudAccountModal({
    configured: true,
    signedIn: true,
    mode: 'signin',
    profileName: 'Yuki <admin>',
    email: 'yuki+test@example.com',
    error: 'Sync failed: <500> & retry',
  });
  assert.match(signedInHtml, /aria-label="Close account"/);
  assert.match(signedInHtml, /<h2 id="modal-title">Yuki &lt;admin&gt;<\/h2>/);
  assert.match(signedInHtml, /<p>yuki\+test@example\.com<\/p>/);
  assert.match(signedInHtml, /<div class="auth-note">Sync failed: &lt;500&gt; &amp; retry<\/div>/);
  assert.doesNotMatch(signedInHtml, /<admin>|<500>/);
  assert.match(signedInHtml, /id="refresh-cloud"/);
  assert.match(signedInHtml, /id="cloud-export"/);
  assert.match(signedInHtml, /id="change-password"/);
  assert.match(signedInHtml, /id="signout"/);

  const signedInCleanHtml = renderCloudAccountModal({
    configured: true,
    signedIn: true,
    profileName: 'Yuki',
    email: 'yuki@example.com',
  });
  assert.match(signedInCleanHtml, /Your completed lessons and reviews are saved to this account\./);
});

test('renderCloudAccountModal renders signin, signup, reset, new-password, and recovery modes with escaped values', () => {
  const signinHtml = renderCloudAccountModal({ mode: 'signin', configured: true, signedIn: false });
  assert.match(signinHtml, /<h2 id="modal-title">Welcome back\.<\/h2>/);
  assert.match(signinHtml, /id="auth-email"/);
  assert.match(signinHtml, /id="auth-password"[^>]*autocomplete="current-password"/);
  assert.doesNotMatch(signinHtml, /id="auth-current-password"/);
  assert.doesNotMatch(signinHtml, /id="auth-password-confirm"/);
  assert.match(signinHtml, /id="auth-submit">Sign in /);
  assert.match(signinHtml, /id="toggle-auth">Create an account<\/button>/);
  assert.match(signinHtml, /Forgot your password\?/);

  const signupHtml = renderCloudAccountModal({
    mode: 'signup',
    configured: true,
    signedIn: false,
    minPasswordLength: 10,
    error: 'Invalid <email>',
  });
  assert.match(signupHtml, /<h2 id="modal-title">Start your own journey<\/h2>/);
  assert.match(signupHtml, /id="auth-password"[^>]*autocomplete="new-password" minlength="10"[^>]*placeholder="At least 10 characters"/);
  assert.match(signupHtml, /id="auth-submit">Create account /);
  assert.match(signupHtml, /id="toggle-auth">Back to sign in<\/button>/);
  assert.match(signupHtml, /<p id="auth-error" class="auth-error" role="alert">Invalid &lt;email&gt;<\/p>/);
  assert.doesNotMatch(signupHtml, /Forgot your password\?/);

  const resetHtml = renderCloudAccountModal({ mode: 'reset', configured: true, signedIn: false });
  assert.match(resetHtml, /<h2 id="modal-title">Reset your password<\/h2>/);
  assert.match(resetHtml, /id="auth-email"/);
  assert.doesNotMatch(resetHtml, /id="auth-password"/);
  assert.match(resetHtml, /id="auth-submit">Send reset link /);
  assert.match(resetHtml, /id="toggle-auth">Back to sign in<\/button>/);

  const changeHtml = renderCloudAccountModal({
    mode: 'new-password',
    configured: true,
    signedIn: true,
    email: 'a"b<c>@example.com',
    minPasswordLength: '8"<>',
  });
  assert.match(changeHtml, /<h2 id="modal-title">Change your password<\/h2>/);
  assert.match(changeHtml, /Enter your current password, then choose a new one of at least 8&quot;&lt;&gt; characters for a&quot;b&lt;c&gt;@example\.com\./);
  assert.doesNotMatch(changeHtml, /id="auth-email"/);
  assert.match(changeHtml, /id="auth-current-password"/);
  assert.match(changeHtml, /id="auth-password"[^>]*minlength="8&quot;&lt;&gt;"/);
  assert.match(changeHtml, /id="auth-password-confirm"[^>]*minlength="8&quot;&lt;&gt;"/);
  assert.match(changeHtml, /id="auth-submit">Save new password /);
  assert.doesNotMatch(changeHtml, /id="toggle-auth"/);

  const recoveryHtml = renderCloudAccountModal({
    mode: 'recovery',
    configured: true,
    signedIn: true,
    email: 'rec<user>@example.com',
    minPasswordLength: 12,
  });
  assert.match(recoveryHtml, /<h2 id="modal-title">Set a new password<\/h2>/);
  assert.match(recoveryHtml, /Choose a new password of at least 12 characters for rec&lt;user&gt;@example\.com\./);
  assert.doesNotMatch(recoveryHtml, /id="auth-current-password"/);
  assert.match(recoveryHtml, /id="auth-password-confirm"[^>]*minlength="12"/);
  assert.match(recoveryHtml, /id="auth-submit">Save new password /);
});

test('renderReviewReminderPanel renders unavailable, disabled, enabled, pending, and error states with escaping', () => {
  const emptyHtml = renderReviewReminderPanel();
  assert.doesNotMatch(emptyHtml, /Checking notification support/);
  assert.match(emptyHtml, /<p><\/p>/);

  const unavailableHtml = renderReviewReminderPanel({
    message: 'Sign in to receive reminders <now>.',
    canEnable: false,
    enabled: false,
    pending: false,
    error: null,
  });
  assert.match(unavailableHtml, /id="notification-settings"/);
  assert.match(unavailableHtml, /<p>Sign in to receive reminders &lt;now&gt;\.<\/p>/);
  assert.doesNotMatch(unavailableHtml, /data-action="toggle-reminders"/);
  assert.doesNotMatch(unavailableHtml, /data-action="refresh-reminders"/);

  const disabledHtml = renderReviewReminderPanel({
    message: 'Get a reminder when reviews are due.',
    canEnable: true,
    enabled: false,
    pending: false,
    error: null,
  });
  assert.match(disabledHtml, /data-action="toggle-reminders">Enable on this device<\/button>/);
  assert.doesNotMatch(disabledHtml, /data-action="toggle-reminders" disabled/);

  const enabledHtml = renderReviewReminderPanel({
    message: 'Reminders are on for this device.',
    canEnable: true,
    enabled: true,
    pending: false,
    error: null,
  });
  assert.match(enabledHtml, /data-action="toggle-reminders">Turn off on this device<\/button>/);

  const pendingHtml = renderReviewReminderPanel({
    message: 'Reminders are on for this device.',
    canEnable: true,
    enabled: true,
    pending: true,
    error: null,
  });
  assert.match(pendingHtml, /data-action="toggle-reminders" disabled>Turn off on this device<\/button>/);

  const errorHtml = renderReviewReminderPanel({
    message: 'Account changed <err>.',
    canEnable: false,
    enabled: false,
    pending: false,
    error: 'Account changed <err>.',
  });
  assert.match(errorHtml, /<p role="alert">Account changed &lt;err&gt;\.<\/p>/);
  assert.match(errorHtml, /data-action="refresh-reminders">Back to reminder settings<\/button>/);
  assert.doesNotMatch(errorHtml, /data-action="toggle-reminders"/);

  const settingsHtml = renderSettings({
    reviewReminder: {
      message: 'Reminders are on for this device.',
      canEnable: true,
      enabled: true,
      pending: false,
      error: null,
    },
  });
  assert.match(settingsHtml, /data-action="toggle-reminders">Turn off on this device<\/button>/);
});

test('renderBusyCover renders escaped status overlay if and only if busy is set', () => {
  assert.equal(renderBusyCover(null), '');
  assert.equal(renderBusyCover(undefined), '');
  assert.equal(
    renderBusyCover({ message: 'Saving <progress>…' }),
    '<div class="busy-cover" role="status"><span>Saving &lt;progress&gt;…</span></div>',
  );
});

test('renderPage picks each screen renderer, wraps in workspace chrome, forwards resolvers, and includes busy cover only when busy', () => {
  const baseChrome = {
    view: 'dashboard',
    studyMode: null,
    contextActive: false,
    dueReviews: 3,
    level: 2,
    profileName: 'Aki',
    account: { mode: 'guest', guest: { storageOK: true } },
    failedLevels: [],
  };
  const safeSvg = 'data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C/svg%3E';
  const resolveImage = (path) => (path === './data/radicals/stick.svg' ? safeSvg : null);

  // 1. Dashboard with resolveStatus & resolveImage, not busy
  const dashHtml = renderPage({
    screen: 'dashboard',
    props: {
      selectedLevel: 2,
      learnerLevel: 2,
      availableLevels: [1, 2],
      filter: 'radical',
      subjects: [{ id: 'r1', type: 'radical', level: 2, character: '', characterImage: './data/radicals/stick.svg', meaning: 'Stick' }],
      now: Date.UTC(2026, 11, 23, 12, 0),
    },
    chrome: baseChrome,
    busy: null,
  }, {
    resolveImage,
    resolveStatus: () => ({ state: 'active', stage: 5, stageName: 'Guru I' }),
  });
  assert.match(dashHtml, /class="sidebar"/);
  assert.match(dashHtml, /class="nav-count">3<\/span>/);
  assert.match(dashHtml, /LEVEL <b>02<\/b>/);
  assert.match(dashHtml, /Your Japanese journey/);
  assert.match(dashHtml, /is-guru/);
  assert.match(dashHtml, /data:image\/svg\+xml/);
  assert.doesNotMatch(dashHtml, /class="busy-cover"/);

  // 2. Active Study Session with resolveSubject and busy cover
  const studyHtml = renderPage({
    screen: 'study-session',
    props: {
      studyView: {
        active: true,
        mode: 'review',
        phase: 'done',
        completion: { finishedCount: 2, accuracy: 100 },
      },
      draftAnswer: '',
      canMarkKnown: false,
      nextGrammarPack: { id: 'pack:next', title: 'Pack Next', label: 'L1' },
    },
    chrome: { ...baseChrome, studyMode: 'review' },
    busy: { message: 'Saving your progress…' },
  });
  assert.match(studyHtml, /Nicely remembered\./);
  assert.match(studyHtml, /data-pack="pack:next"/);
  assert.match(studyHtml, /<strong>Reviews<\/strong>/);
  assert.match(studyHtml, /<div class="busy-cover" role="status"><span>Saving your progress…<\/span><\/div>/);

  // 3. Active Practice in Context
  const contextHtml = renderPage({
    screen: 'context-practice',
    props: { contextView: { active: true, phase: 'saving' } },
    chrome: { ...baseChrome, contextActive: true },
    busy: null,
  });
  assert.match(contextHtml, /Saving your practice completion/);
  assert.match(contextHtml, /<strong>Practice in context<\/strong>/);
  assert.doesNotMatch(contextHtml, /class="busy-cover"/);

  // 4. Study Library
  const libraryHtml = renderPage({
    screen: 'library',
    props: { page: 0, pageSize: 48, totalSubjects: 10, filteredCount: 0, availableLevels: [1], selectedLevel: 1, learnerLevel: 1, filter: 'all', search: '', subjects: [] },
    chrome: { ...baseChrome, view: 'library' },
    busy: null,
  });
  assert.match(libraryHtml, /Study library/);

  // 5. Guide
  const guideHtml = renderPage({
    screen: 'guide',
    props: {},
    chrome: { ...baseChrome, view: 'guide' },
    busy: null,
  });
  assert.match(guideHtml, /The review rhythm/);

  // 6. Settings
  const settingsHtml = renderPage({
    screen: 'settings',
    props: {
      profileName: 'Aki',
      daysStudied: 5,
      reviewReminder: { message: 'Ready', canEnable: true, enabled: false, pending: false, error: null },
    },
    chrome: { ...baseChrome, view: 'settings' },
    busy: null,
  });
  assert.match(settingsHtml, /Your study space/);
  assert.match(settingsHtml, /Enable on this device/);
});

test('every data-action rendered across all workspace screens is handled by Workspace Shell dispatch', async () => {
  // Cloud Account (renderCloudAccountModal) and Guest Profile (renderGuestProfilesModal)
  // modal renderers are intentionally excluded here because their flows stay in app.mjs.
  const baseChrome = {
    view: 'dashboard',
    studyMode: null,
    contextActive: false,
    dueReviews: 4,
    level: 2,
    profileName: 'Aki',
    account: { mode: 'guest', cloud: { configured: true }, guest: { storageOK: true } },
    failedLevels: [],
  };

  const sampleSubject = {
    id: 'kanji:山',
    type: 'kanji',
    level: 1,
    character: '山',
    meaning: 'Mountain',
    readings: ['さん', 'やま'],
    components: [{ id: 'radical:mountain', name: 'Mountain', character: '山', fallbackType: 'radical' }],
    meaningMnemonic: 'Three peaks.',
    readingMnemonic: 'San.',
    sentences: [{ japanese: '山です。', english: 'It is a mountain.' }],
  };

  const projections = [
    // Dashboard: regular Review + guest chrome + busy cover (with prev/next level targets)
    {
      screen: 'dashboard',
      props: makeDashboardInput({
        selectedLevel: 2,
        learnerLevel: 3,
        availableLevels: [1, 2, 3],
        prevLevel: 1,
        nextLevel: 3,
        resumableReview: null,
      }),
      chrome: baseChrome,
      busy: { message: 'Saving your progress…' },
    },
    // Dashboard: resumable Review + cloud error chrome with pending changes & failed levels
    {
      screen: 'dashboard',
      props: makeDashboardInput({ resumableReview: { remainingCount: 3 } }),
      chrome: {
        ...baseChrome,
        account: {
          mode: 'cloud',
          cloud: { configured: true, error: 'Offline', errorCode: 'NETWORK', hasPending: true },
          guest: { storageOK: true },
        },
        failedLevels: [3],
      },
      busy: null,
    },
    // Study Library + cloud guest-transfer chrome (multi-page with absolute prev/next targets)
    {
      screen: 'library',
      props: makeLibraryInput({ page: 1, pageSize: 48, filteredCount: 100, prevPage: 0, nextPage: 2 }),
      chrome: {
        ...baseChrome,
        view: 'library',
        account: {
          mode: 'cloud',
          cloud: { configured: true, error: null },
          guest: { storageOK: true, activeSubjectCount: 5 },
          capabilities: { canTransferGuest: true },
        },
      },
      busy: null,
    },
    // Guide
    {
      screen: 'guide',
      props: {},
      chrome: { ...baseChrome, view: 'guide' },
      busy: null,
    },
    // Settings: guest mode + Review Reminder enabled
    {
      screen: 'settings',
      props: {
        profileName: 'Aki',
        daysStudied: 5,
        inCloud: false,
        reviewReminder: { message: 'Reminders are on.', canEnable: true, enabled: true, pending: false, error: null },
      },
      chrome: { ...baseChrome, view: 'settings' },
      busy: null,
    },
    // Settings: cloud mode + Review Reminder error
    {
      screen: 'settings',
      props: {
        profileName: 'Aki',
        daysStudied: 5,
        inCloud: true,
        cloudEmail: 'aki@example.com',
        reviewReminder: { message: 'Error', canEnable: false, enabled: false, pending: false, error: 'Account changed.' },
      },
      chrome: { ...baseChrome, view: 'settings' },
      busy: null,
    },
    // Study Session: learn phase
    {
      screen: 'study-session',
      props: {
        studyView: {
          active: true,
          mode: 'lesson',
          phase: 'learn',
          position: 1,
          progress: { selectedCount: 2, finishedCount: 0 },
          item: sampleSubject,
          tray: [
            { id: 'radical:mountain', type: 'radical', character: '山', meaning: 'Mountain', active: false, completed: true },
            { id: 'kanji:山', type: 'kanji', character: '山', meaning: 'Mountain', active: true, completed: false },
          ],
        },
        draftAnswer: '',
        canMarkKnown: true,
      },
      chrome: { ...baseChrome, studyMode: 'lesson' },
      busy: null,
    },
    // Study Session: active quiz with wrap-up and milestone tooltip
    {
      screen: 'study-session',
      props: {
        studyView: {
          active: true,
          mode: 'review',
          phase: 'quiz',
          item: sampleSubject,
          kind: 'meaning',
          position: 0,
          progress: { selectedCount: 2, finishedCount: 0 },
          subjectKindLabel: 'Kanji · Meaning',
          prompt: 'What does this kanji mean?',
          subtext: 'Enter the primary meaning.',
          inputLabel: 'Kanji · Meaning',
          inputLang: 'en',
          placeholder: 'Your answer…',
          feedback: null,
          infoOpen: false,
          canShowInfo: false,
          hints: [],
          wrapUp: { available: true, active: false },
          milestone: { direction: 'up', stageName: 'Guru I', stageBeforeName: 'Apprentice IV', item: sampleSubject },
        },
        draftAnswer: 'mount',
        canMarkKnown: true,
      },
      chrome: { ...baseChrome, studyMode: 'review' },
      busy: null,
    },
    // Study Session: graded quiz with hints and open Subject Info drawer
    {
      screen: 'study-session',
      props: {
        studyView: {
          active: true,
          mode: 'review',
          phase: 'quiz',
          item: sampleSubject,
          kind: 'meaning',
          position: 0,
          progress: { selectedCount: 2, finishedCount: 0 },
          subjectKindLabel: 'Kanji · Meaning',
          prompt: 'What does this kanji mean?',
          subtext: 'Enter the primary meaning.',
          inputLabel: 'Kanji · Meaning',
          inputLang: 'en',
          placeholder: 'Your answer…',
          feedback: { correct: false, answer: 'river', summary: 'Expected Mountain.' },
          infoOpen: true,
          canShowInfo: true,
          subjectInfo: {
            meaningSection: { meanings: ['Mountain'], mnemonic: 'Three peaks.' },
            components: sampleSubject.components,
            sentences: sampleSubject.sentences,
          },
          hints: ['Look at the three peaks.'],
          wrapUp: { available: true, active: true },
          milestone: null,
        },
        draftAnswer: '',
        canMarkKnown: true,
      },
      chrome: { ...baseChrome, studyMode: 'review' },
      busy: null,
    },
    // Study Session: saving phase
    {
      screen: 'study-session',
      props: {
        studyView: { active: true, mode: 'lesson', phase: 'saving', savingReason: 'lesson' },
      },
      chrome: { ...baseChrome, studyMode: 'lesson' },
      busy: { message: 'Saving your progress…' },
    },
    // Study Session: Review done with next Grammar Pack CTA
    {
      screen: 'study-session',
      props: {
        studyView: {
          active: true,
          mode: 'review',
          phase: 'done',
          completion: { finishedCount: 3, accuracy: 100 },
        },
        nextGrammarPack: { id: 'pack:beginner-1', title: 'Pack 1', label: 'Level 1' },
      },
      chrome: { ...baseChrome, studyMode: 'review' },
      busy: null,
    },
    // Study Session: Placement done with graduate-level CTA
    {
      screen: 'study-session',
      props: {
        studyView: {
          active: true,
          mode: 'placement',
          phase: 'done',
          completion: {
            finishedCount: 5,
            accuracy: 100,
            placementScore: { passed: true, ratio: 1 },
            placementGranted: ['kanji:山'],
            graduateCandidates: ['kanji:川'],
            graduateLevel: 1,
          },
        },
      },
      chrome: { ...baseChrome, studyMode: 'placement' },
      busy: null,
    },
    // Practice in Context: saving phase
    {
      screen: 'context-practice',
      props: { contextView: { active: true, phase: 'saving' } },
      chrome: { ...baseChrome, contextActive: true },
      busy: { message: 'Saving your progress…' },
    },
    // Practice in Context: active question with word help, linked subjects, follow-up, and next
    {
      screen: 'context-practice',
      props: {
        contextView: {
          active: true,
          phase: 'question',
          eyebrow: 'PRACTICE IN CONTEXT',
          position: 0,
          totalQuestions: 2,
          resolvedCount: 0,
          progressPct: 0,
          inFollowUp: false,
          showReading: false,
          canStartFollowUp: true,
          canAdvance: true,
          nextActionLabel: 'Next question',
          pack: { id: 'pack:beginner-1', title: 'Basics', label: 'Level 1', sources: [] },
          pattern: {
            index: 0,
            total: 1,
            pattern: 'は',
            gloss: 'topic marker',
            summary: 'Marks the topic.',
            examples: [],
            linkedSubjects: [sampleSubject],
          },
          activeQuestion: { prompt: 'Choose the particle.', japanese: '山は高いです。' },
          tokens: [{ kind: 'word', wordIndex: 0, text: '山', active: true, trailingPunct: '' }],
          wordHelp: {
            available: true,
            activeWord: { text: '山', kana: 'やま', romaji: 'yama', meaning: 'mountain' },
          },
          choices: [{ id: 'A', text: 'は', lang: 'ja', stateClass: '', disabled: false, isSelected: false }],
          feedback: null,
        },
      },
      chrome: { ...baseChrome, contextActive: true },
      busy: null,
    },
    // Practice in Context: done phase with next pack
    {
      screen: 'context-practice',
      props: {
        contextView: {
          active: true,
          phase: 'done',
          eyebrow: 'PRACTICE IN CONTEXT',
          saveFailed: false,
          score: { correct: 2, total: 2, followUp: { attempted: 0, correct: 0, workedExamplesShown: 0 } },
          pack: { id: 'pack:beginner-1', patterns: [{}], sources: [] },
          nextPack: { id: 'pack:beginner-2', title: 'Pack 2', label: 'Level 2' },
          recap: [],
        },
      },
      chrome: { ...baseChrome, contextActive: true },
      busy: null,
    },
  ];

  const parseDataset = (attrs) => {
    const data = {};
    for (const m of attrs.matchAll(/\bdata-([a-z0-9-]+)="([^"]*)"/g)) {
      const key = m[1].replace(/-([a-z0-9])/g, (_, ch) => ch.toUpperCase());
      data[key] = m[2];
    }
    return data;
  };

  const actions = new Map();
  const pagedDatasets = [];
  for (const projection of projections) {
    const html = renderPage(projection);
    for (const tag of html.matchAll(/<[^>]+>/g)) {
      const attrs = tag[0];
      if (/\bdata-action="/.test(attrs)) {
        const dataset = parseDataset(attrs);
        if (dataset.action && !actions.has(dataset.action)) {
          actions.set(dataset.action, dataset);
        }
      } else if (/\bdata-page="/.test(attrs)) {
        pagedDatasets.push(parseDataset(attrs));
      }
    }
  }

  assert.ok(actions.size >= 30, `Expected to collect all workspace actions, got ${actions.size}`);
  assert.ok(pagedDatasets.length >= 2, 'Expected rendered library pager buttons with absolute data-page targets');
  assert.equal(actions.get('prev-dashboard-level')?.level, '1');
  assert.equal(actions.get('next-dashboard-level')?.level, '3');

  const noopAsync = async () => ({ ok: true });
  const noopSync = () => ({ ok: true });
  const shell = createWorkspaceShell({
    profileStore: {
      view: () => ({
        mode: 'guest',
        profile: { name: 'Aki', progress: {}, settings: {} },
        cloud: { configured: false, error: null, hasPending: false },
        guest: { storageOK: true },
        capabilities: { canSave: true },
        busy: false,
      }),
      save: noopAsync,
      retry: noopAsync,
      reload: noopAsync,
      transferGuestToCloud: noopAsync,
    },
    studySession: {
      view: () => ({ active: false, busy: false }),
      start: noopSync,
      leave: noopSync,
      stepLesson: noopSync,
      toggleWrapUp: noopSync,
      toggleInfo: noopSync,
      submitAnswer: noopAsync,
      continueAnswer: noopAsync,
      dismissMilestone: noopSync,
      markKnown: noopAsync,
      graduatePlacement: noopAsync,
    },
    contextPractice: {
      view: () => ({ active: false, busy: false }),
      open: noopAsync,
      leave: noopSync,
      choose: noopSync,
      startFollowUp: noopSync,
      toggleReading: noopSync,
      setWordHelp: noopSync,
      next: noopAsync,
    },
    reviewReminder: {
      view: () => ({ message: '', canEnable: true, enabled: false, pending: false, error: null }),
      refresh: noopAsync,
      toggle: noopAsync,
    },
    curriculum: {
      subjects: [sampleSubject],
      availableLevels: [1, 2],
      get: (id) => (id === sampleSubject.id ? sampleSubject : null),
      learnerLevel: () => 2,
      statusOf: () => ({ state: 'lesson', passed: false }),
    },
    ports: {
      toast: () => {},
      confirm: () => true,
      focus: () => {},
      showRetry: () => {},
      dismissRetry: () => {},
      scrollTop: () => {},
      openModal: () => {},
      closeModal: () => {},
      download: () => {},
      reloadPage: () => {},
      clock: { now: () => 0, setTimeout: () => 1, clearTimeout: () => {} },
    },
  });

  for (const [action, dataset] of actions) {
    const result = await shell.dispatch(action, dataset);
    assert.deepEqual(result, { handled: true }, `Markup action "${action}" must be handled by dispatch`);
  }

  for (const dataset of pagedDatasets) {
    const result = await shell.dispatch('library-page', dataset);
    assert.deepEqual(result, { handled: true }, `Library pager payload ${JSON.stringify(dataset)} must be handled by dispatch`);
  }

  assert.deepEqual(await shell.dispatch('nonexistent-orphan-action'), { handled: false });
});
