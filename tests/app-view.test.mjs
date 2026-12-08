import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { icon, glyph, renderContextSession } from '../app-view.mjs';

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
