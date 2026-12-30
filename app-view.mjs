/**
 * Pure, DOM-free application view renderer.
 * Exports the SVG icon catalog, pure Subject glyph helper, and pure HTML
 * renderers with zero controller imports or browser global reads.
 */

import { isSafeImagePath } from './curriculum.mjs';
import { readingsOf } from './engine.mjs';
import {
  esc,
  charLenClass,
  glyphLength,
  renderSubjectChip,
  renderSubjectDetails,
  renderSubjectInfoDrawer,
} from './subject-view.mjs';

const ICONS = {
  home: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  book: '<path d="M12 5C8 2 4 3 2 4v15c4-2 7-1 10 1 3-2 6-3 10-1V4c-2-1-6-2-10 1Zm0 0v15"/>',
  leaf: '<path d="M19 3C7 1 2 8 5 15s16 7 14-12ZM5 21 16 8M9 16l-1-6m5 2 5 1"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  chevron: '<path d="m8 5 7 7-7 7"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  spark: '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/>',
  back: '<path d="M20 12H4m6-6-6 6 6 6"/>',
  play: '<path d="m8 4 12 8-12 8Z"/>',
  people: '<circle cx="9" cy="7" r="3"/><path d="M3 21v-4a6 6 0 0 1 12 0v4M17 4a3 3 0 0 1 0 6m2 11v-4a6 6 0 0 0-2-4"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  homeDoor: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/>',
  thumbsUp: '<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
};

/** Render an inline SVG icon from the catalog, falling back to the leaf icon. */
export const icon = (name, extra = '') => (
  `<svg class="icon ${extra}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.leaf}</svg>`
);

/**
 * Render a Subject glyph: the real character, or a sanitized SVG data URL
 * resolved via the injected adapter for image-only radicals.
 */
export function glyph(subject, alt = 'radical image', { resolveImage } = {}) {
  if (subject?.character) return `<span lang="ja">${esc(subject.character)}</span>`;
  const url = isSafeImagePath(subject?.characterImage) ? resolveImage?.(subject.characterImage) : null;
  if (typeof url === 'string' && url.startsWith('data:image/svg+xml')) {
    return `<img class="glyph-img" src="${esc(url)}" alt="${esc(alt)}">`;
  }
  return `<span class="glyph-missing">${esc(alt === '' ? '' : 'image unavailable')}</span>`;
}

function renderContextTokens(tokenList) {
  return tokenList.map((tok) => {
    if (tok.kind === 'punct') {
      return `<span class="context-word-punct">${esc(tok.text)}</span>`;
    }
    const tokenHtml = tok.kind === 'blank'
      ? '<span class="context-word-blank" aria-label="blank">（　）</span>'
      : `<button type="button" class="context-word-btn ${tok.active ? 'is-active' : ''}" data-action="context-word-help" data-word-index="${tok.wordIndex}" aria-expanded="${tok.active}" aria-controls="context-word-help-tray" title="Tap or click for reading and meaning">${esc(tok.text)}</button>`;
    return tok.trailingPunct
      ? `<span class="context-word-cluster">${tokenHtml}<span class="context-word-punct">${esc(tok.trailingPunct)}</span></span>`
      : tokenHtml;
  }).join('');
}

function renderContextSources(sources) {
  if (!sources?.length) return '';
  return `<details class="context-sources"><summary>Optional lesson sources &amp; notes</summary><ul>${sources.map((src) => `<li>${esc(src)}</li>`).join('')}</ul></details>`;
}

/** Render the Practice in Context session view (saving, done summary, or active question). */
export function renderContextSession(contextView, { resolveImage } = {}) {
  if (contextView.phase === 'saving') {
    return `<section class="session-done session-saving" aria-busy="true"><div class="done-icon">${icon('clock')}</div><span class="eyebrow">PRACTICE IN CONTEXT</span><h1>Saving your practice completion…</h1><p role="status">Please keep this page open. Your summary appears as soon as it is saved.</p></section>`;
  }

  if (contextView.phase === 'done') {
    const score = contextView.score;
    const followUp = score.followUp || { attempted: 0, correct: 0, workedExamplesShown: 0, items: {} };
    const followUpSentence = followUp.attempted > 0
      ? ` On the follow-up questions for the ${followUp.attempted} missed question${followUp.attempted === 1 ? '' : 's'}, you understood ${followUp.correct} of ${followUp.attempted}${followUp.workedExamplesShown ? ` and reviewed ${followUp.workedExamplesShown} worked example${followUp.workedExamplesShown === 1 ? '' : 's'}` : ''}.`
      : '';
    const recapRows = contextView.recap.map((recapItem) => {
      const statusBadge = recapItem.firstCorrect
        ? '<span class="context-recap-badge is-correct">First try: Correct</span>'
        : '<span class="context-recap-badge is-missed">First try: Missed</span>';
      const followUpBadge = !recapItem.firstCorrect && recapItem.followUpResult
        ? (recapItem.followUpResult.correct
          ? '<span class="context-recap-badge is-followup-ok">Follow-up: Understood</span>'
          : '<span class="context-recap-badge is-worked">Follow-up: Missed · Worked example reviewed</span>')
        : '';
      return `<li class="context-recap-item"><div class="context-recap-main"><strong>Q${recapItem.index + 1} · <span lang="ja">${esc(recapItem.pattern)}</span></strong><span class="context-recap-jp" lang="ja">${esc(recapItem.japanese)}</span></div><div class="context-recap-badges">${statusBadge}${followUpBadge}</div></li>`;
    }).join('');
    const sourcesHtml = renderContextSources(contextView.pack.sources);
    const nextPackMeta = contextView.nextPack;
    return `<section class="session-done context-done"><div class="done-icon">${icon('check')}</div><span class="eyebrow">${esc(contextView.eyebrow)}</span><h1>Practice complete.</h1><p>${score.correct} of ${score.total} answered right on the first attempt.${followUpSentence}${contextView.saveFailed ? ' Your completion could not be saved right now, so your profile is unchanged.' : ' Saved to your learner profile under Practice in context. Your kanji stages and review dates are unchanged.'}</p><div class="result-cards"><div><strong>${score.correct}/${score.total}</strong><span>correct on first attempt</span></div><div><strong>${followUp.attempted ? `${followUp.correct}/${followUp.attempted}` : 'None needed'}</strong><span>${followUp.attempted ? 'understood on follow-up' : 'all right on first try'}</span></div><div><strong>${contextView.pack.patterns.length}</strong><span>grammar patterns practiced</span></div></div><div class="context-recap-box" aria-label="Question breakdown"><span class="info-eyebrow">FIRST ATTEMPT &amp; FOLLOW-UP BREAKDOWN</span><ul class="context-recap-list">${recapRows}</ul></div><div class="context-done-actions"><button class="button primary" type="button" data-action="finish">Back to your dashboard ${icon('arrow')}</button>${nextPackMeta ? `<button class="button secondary" type="button" data-action="context-practice" data-pack="${esc(nextPackMeta.id)}">Open ${esc(nextPackMeta.title)} · ${esc(nextPackMeta.label)} ${icon('arrow')}</button>` : ''}<button class="button secondary" type="button" data-action="context-practice" data-pack="${esc(contextView.pack.id)}">Practice again</button></div>${sourcesHtml}</section>`;
  }

  const pattern = contextView.pattern;
  const activeQ = contextView.activeQuestion;
  const sourcesHtml = renderContextSources(contextView.pack.sources);
  const workedExample = contextView.feedback?.workedExample;
  const workedExampleHtml = workedExample
    ? `<div class="context-worked-example" role="region" aria-label="Worked example"><span class="info-eyebrow">WORKED EXAMPLE · <span lang="ja">${esc(pattern.pattern)}</span></span><p class="context-worked-jp" lang="ja">${esc(workedExample.japanese)}</p>${workedExample.reading ? `<p class="context-reading" lang="ja">${esc(workedExample.reading)}</p>` : ''}<p class="context-worked-en">${esc(workedExample.englishText)}</p><p class="context-worked-breakdown">${esc(workedExample.breakdown)}</p></div>`
    : '';

  const promptBodyHtml = contextView.dialogue
    ? `<div class="context-dialogue" lang="ja" role="group" aria-label="${esc(activeQ.japanese)}">${contextView.dialogue.map((turn) => {
        const tokensHtml = turn.tokens.length ? renderContextTokens(turn.tokens) : esc(turn.japanese);
        const turnReadingHtml = turn.reading
          ? `<p class="context-reading context-dialogue-reading" lang="ja">${esc(turn.reading)}</p>`
          : '';
        return `<div class="context-dialogue-turn" data-speaker="${esc(turn.speaker)}"><span class="context-speaker-label" aria-label="Speaker ${esc(turn.speaker)}">${esc(turn.speaker)}:</span><div class="context-dialogue-content"><div class="context-sentence-jp context-dialogue-jp">${tokensHtml}</div>${turnReadingHtml}</div></div>`;
      }).join('')}</div>`
    : `<p class="context-sentence-jp" lang="ja" aria-label="${esc(activeQ.japanese)}">${contextView.tokens ? renderContextTokens(contextView.tokens) : esc(activeQ.japanese)}</p>`;

  const activeWord = contextView.wordHelp?.activeWord;
  const wordHelpTrayHtml = contextView.wordHelp?.available
    ? `<div class="context-word-help-tray ${activeWord ? 'has-word' : 'is-idle'}" id="context-word-help-tray" role="region" aria-live="polite">` +
      (activeWord
        ? '<div class="context-word-help-card">' +
            '<div class="context-word-help-main">' +
              `<strong class="context-word-help-text" lang="ja">${esc(activeWord.text)}</strong>` +
              `<span class="context-word-help-kana" lang="ja">${esc(activeWord.kana)}</span>` +
              `<span class="context-word-help-romaji">${esc(activeWord.romaji)}</span>` +
              '<span class="context-word-help-sep" aria-hidden="true">·</span>' +
              `<span class="context-word-help-meaning">${esc(activeWord.meaning)}</span>` +
            '</div>' +
            '<button type="button" class="context-word-help-close" data-action="close-context-word-help" aria-label="Close word help">✕</button>' +
          '</div>'
        : '<div class="context-word-help-idle">' +
            '<span class="context-word-help-hint">💡 Tap or click a word for reading &amp; meaning</span>' +
          '</div>') +
      '</div>'
    : '';

  const boundGlyph = (subject, alt = '') => glyph(subject, alt, { resolveImage });
  const linkedSubjectsHtml = pattern.linkedSubjects.length
    ? `<div class="context-subjects-row"><span class="info-eyebrow">FAMILIAR LEVEL 1 SUBJECTS</span><div class="component-list">${pattern.linkedSubjects.map((subj) => renderSubjectChip(subj, { glyph: boundGlyph })).join('')}</div></div>`
    : '';

  return `<section class="session-header"><div class="session-header-left"><button class="text-button" type="button" data-action="exit-session">${icon('back')} Dashboard</button></div><span>Practice in context <b>·</b> ${esc(contextView.pack.label)} <b>·</b> Question ${contextView.position + 1} of ${contextView.totalQuestions}${contextView.inFollowUp ? ' (Follow-up)' : ''}</span></section><div class="session-progress" role="progressbar" aria-label="Practice progress" aria-valuenow="${contextView.resolvedCount}" aria-valuemin="0" aria-valuemax="${contextView.totalQuestions}"><span style="width:${contextView.progressPct}%"></span></div><div class="context-card"><section class="context-pattern-box" aria-labelledby="context-pattern-heading"><div class="context-pattern-head"><span class="eyebrow">PATTERN ${pattern.index + 1} OF ${pattern.total} · ${esc(contextView.pack.title.toUpperCase())}</span><span class="context-pack-badge">${esc(contextView.pack.label)}</span></div><h2 id="context-pattern-heading" class="context-pattern-title"><span lang="ja">${esc(pattern.pattern)}</span> <small>— ${esc(pattern.gloss)}</small></h2><p class="context-pattern-summary">${esc(pattern.summary)}${pattern.readingNote ? ` <span class="context-reading-note">${esc(pattern.readingNote)}</span>` : ''}</p><div class="context-examples" aria-label="Pattern examples">${pattern.examples.map((ex, idx) => `<div class="context-example-item"><span class="context-example-num">Ex ${idx + 1}</span><div class="context-example-body"><p class="context-example-jp" lang="ja">${esc(ex.japanese)}</p>${ex.reading ? `<p class="context-reading" lang="ja">${esc(ex.reading)}</p>` : ''}<p class="context-example-en">${esc(ex.english)}</p>${ex.gloss ? `<small class="context-gloss">Glosses: ${esc(ex.gloss)}</small>` : ''}</div></div>`).join('')}</div>${linkedSubjectsHtml}</section><section class="context-question-box ${contextView.inFollowUp ? 'is-followup' : ''}" aria-labelledby="context-question-heading"><div class="context-question-top"><span class="eyebrow">${contextView.eyebrow}</span><button type="button" class="button secondary context-reading-btn" data-action="toggle-context-reading" aria-pressed="${Boolean(contextView.showReading)}">${icon(contextView.showReading ? 'eyeOff' : 'eye')} <span>${contextView.showReading ? 'Hide reading' : 'Show reading'}</span></button></div><h1 id="context-question-heading">${esc(activeQ.prompt)}</h1><div class="context-prompt-sentence">${promptBodyHtml}${wordHelpTrayHtml}${contextView.targetMeaningText ? `<p class="context-target-meaning">${esc(contextView.targetMeaningText)}</p>` : ''}${contextView.reading ? `<p class="context-reading" lang="ja">${esc(contextView.reading)}</p>` : ''}${activeQ.gloss ? `<p class="context-gloss">Glosses: ${esc(activeQ.gloss)}</p>` : ''}</div><div class="context-choices" role="group" aria-labelledby="context-question-heading">${contextView.choices.map((c) => `<button type="button" class="context-choice ${c.stateClass}" data-context-choice="${esc(c.id)}" ${c.disabled ? 'disabled' : ''} aria-pressed="${c.isSelected}"><span class="context-choice-letter">${esc(c.id)}</span><span class="context-choice-text" ${c.lang === 'ja' ? 'lang="ja"' : ''}>${esc(c.text)}</span></button>`).join('')}</div>${contextView.feedback ? `<div class="answer-feedback context-feedback ${contextView.feedback.correct ? 'correct' : 'incorrect'}" role="status"><strong>${contextView.feedback.correct ? `Choice ${esc(contextView.feedback.choiceId)} is correct` : `Why Choice ${esc(contextView.feedback.choiceId)} doesn’t work`}</strong><span>${esc(contextView.feedback.explanation)}</span></div>` : ''}${workedExampleHtml}${contextView.canStartFollowUp ? `<button type="button" class="button primary full-width context-next-btn" data-action="start-context-followup">Try follow-up question ${icon('arrow')}</button>` : ''}${contextView.canAdvance ? `<button type="button" class="button primary full-width context-next-btn" data-action="next-context-question">${esc(contextView.nextActionLabel)} ${icon('arrow')}</button>` : ''}${sourcesHtml}</section></div><p class="session-footnote">First-attempt answers and follow-up questions are recorded separately so you can see both what you missed and what you understood afterward. Completing, missing, or leaving a question never changes your kanji stages or review dates.</p>`;
}

const hoursText = (ms) => (ms >= 864e5 ? `${ms / 864e5} day${ms === 864e5 ? '' : 's'}` : `${ms / 36e5} hours`);

/** Render a stage-change milestone tooltip (Level Up / Level Down) for a Study Session. */
export function renderLevelUpTooltip(milestone, { resolveImage } = {}) {
  if (!milestone) return '';
  const isUp = milestone.direction === 'up';
  return `<div class="levelup-tooltip ${isUp ? 'is-up' : 'is-down'}" role="status" aria-live="polite">
    <div class="levelup-tooltip-content">
      <span class="levelup-tooltip-badge">${isUp ? 'Level Up' : 'Level Down'}</span>
      <strong class="levelup-tooltip-stage">${esc(milestone.stageName)}</strong>
      <span class="levelup-tooltip-item">${glyph(milestone.item, '', { resolveImage })} ${esc(milestone.item.meaning)}</span>
      <span class="levelup-tooltip-desc">${isUp ? `Advanced from ${esc(milestone.stageBeforeName)}` : `Demoted from ${esc(milestone.stageBeforeName)}`}</span>
    </div>
    <button type="button" class="levelup-tooltip-close" data-action="dismiss-levelup" aria-label="Dismiss">×</button>
  </div>`;
}

const STUDY_MODE_COPY = {
  lesson: {
    header: 'New lessons',
    doneTitle: () => 'A new beginning.',
    doneSummary: (studyView, completion) =>
      `${studyView.selected.length} subjects planted in your memory. Your first reviews arrive in ${hoursText(completion.firstReviewIntervalMs)}.`,
    footnote: '',
  },
  review: {
    header: 'Spaced reviews',
    doneTitle: () => 'Nicely remembered.',
    doneSummary: (_studyView, completion) =>
      `${completion.finishedCount} subjects reviewed. Your next review times are saved.`,
    footnote: '',
  },
  placement: {
    header: 'Placement check',
    doneTitle: (_studyView, completion) =>
      (completion.placementScore?.passed ? 'Placement cleared.' : 'Keep studying—almost there.'),
    doneSummary: (_studyView, completion) => (
      `${completion.placementScore ? Math.round(completion.placementScore.ratio * 100) : 0}% correct`
      + `${completion.placementScore?.passed ? ` · ${completion.placementGranted?.length || 0} subject${(completion.placementGranted?.length || 0) === 1 ? '' : 's'} marked Guru I.` : '. Score ≥90% or an 8-answer streak to place.'}`
      + `${completion.placementScore?.passed && completion.graduateCandidates?.length ? ` <button class="button secondary" data-action="graduate-level" type="button">Also mark ${completion.graduateCandidates.length} unlocked on Level ${esc(completion.graduateLevel)}</button>` : ''}`
      + `${completion.extraGraduated ? ` (+${completion.extraGraduated} more)` : ''}`
    ),
    footnote: '<p class="session-footnote">Placement only marks Guru when you pass (≥90% or an 8-answer streak). Nothing is demoted.</p>',
  },
  practice: {
    header: 'Free practice',
    doneTitle: () => 'Practice makes progress.',
    doneSummary: () => 'A little extra practice, with your review schedule unchanged.',
    footnote: '<p class="session-footnote">Just practice. Your spaced review progress will stay the same.</p>',
  },
};

/** Render the Study Session view (done, saving, learn, or quiz phase) from pure state and explicit inputs. */
export function renderStudySession(studyView, {
  draftAnswer = '',
  nextGrammarPack = null,
  resolveSubject,
  resolveVocabulary,
  resolveStatus,
  resolveImage,
  canMarkKnown = true,
} = {}) {
  const boundGlyph = (subject, alt = 'radical image') => glyph(subject, alt, { resolveImage });
  const modeCopy = STUDY_MODE_COPY[studyView.mode] || STUDY_MODE_COPY.review;

  if (studyView.phase === 'done') {
    const completion = studyView.completion;
    const packArg = studyView.mode === 'review' ? nextGrammarPack : null;
    return `<section class="session-done"><div class="done-icon">${icon('check')}</div><span class="eyebrow">A LITTLE MORE THAN YESTERDAY</span><h1>${modeCopy.doneTitle(studyView, completion)}</h1><p>${modeCopy.doneSummary(studyView, completion)}</p><div class="result-cards"><div><strong>${studyView.mode === 'lesson' ? studyView.selected.length : completion.finishedCount}</strong><span>subjects ${studyView.mode === 'lesson' ? 'learned' : 'completed'}</span></div><div><strong>${completion.accuracy}%</strong><span>answer accuracy</span></div></div><div class="session-done-actions"><button class="button primary" data-action="finish">Back to your dashboard ${icon('arrow')}</button>${studyView.mode === 'review' ? `<button class="button secondary" type="button" data-action="context-practice"${packArg ? ` data-pack="${esc(packArg.id)}"` : ''}>${packArg ? `Practice in context · ${esc(packArg.title)} · ${esc(packArg.label)}` : 'Practice in context · 3 patterns · 6 questions'}</button>` : ''}</div></section>`;
  }

  if (studyView.phase === 'saving') {
    return `<section class="session-done session-saving" aria-busy="true"><div class="done-icon">${icon('clock')}</div><span class="eyebrow">${studyView.savingReason === 'lesson' ? 'NEW LESSONS' : 'PLACEMENT CHECK'}</span><h1>Saving your results…</h1><p role="status">Please keep this page open. Your results appear as soon as they are saved.</p></section>`;
  }

  const item = studyView.item;
  if (studyView.phase === 'learn') {
    const pct = studyView.progress.selectedCount ? (studyView.position / studyView.progress.selectedCount) * 100 : 0;
    const lessonDetailsHtml = renderSubjectDetails(item, {
      context: 'lesson',
      canMarkKnown,
      resolveSubject,
      resolveVocabulary,
      resolveStatus,
      glyph: boundGlyph,
    });
    return `<section class="session-header"><div class="session-header-left"><button class="text-button" data-action="exit-session">${icon('back')} Dashboard</button></div><span>New lessons <b>·</b> ${studyView.position + 1} of ${studyView.progress.selectedCount}</span></section><div class="session-progress"><span style="width:${pct}%"></span></div><section class="lesson-card">${lessonDetailsHtml}<div class="lesson-controls"><button class="button secondary" data-action="previous-lesson" ${studyView.position === 0 ? 'disabled' : ''}>${icon('back')} Previous</button><span>${studyView.position + 1} / ${studyView.progress.selectedCount}</span><button class="button primary" data-action="next-lesson">${studyView.position === studyView.progress.selectedCount - 1 ? 'Start the quiz' : 'Next subject'} ${icon('arrow')}</button></div></section><footer class="lesson-tray-footer" aria-label="Lesson batch queue"><div class="lesson-tray-scroll">${studyView.tray.map((traySubject, idx) => { const lenClass = charLenClass(traySubject); return `<button type="button" class="lesson-tray-item ${traySubject.type} ${lenClass} ${traySubject.active ? 'active' : ''} ${traySubject.completed ? 'completed' : ''}" data-lesson-jump="${idx}" aria-label="${esc(traySubject.meaning)} (${traySubject.type})"><span class="lesson-tray-glyph ${lenClass}">${boundGlyph(traySubject, '')}</span><span class="lesson-tray-name">${esc(traySubject.meaning)}</span></button>`; }).join('')}</div></footer>`;
  }

  const kind = studyView.kind;
  const showFeedback = Boolean(studyView.feedback && !studyView.feedback.retry);
  const preservedInputVal = showFeedback ? '' : String(draftAnswer ?? '');
  const hints = studyView.hints || [];
  const hintHtml = hints.length ? `<div class="hint-banners-list">${hints.map((h) => `<button type="button" class="hint-banner" data-action="toggle-info" role="button" aria-expanded="${Boolean(studyView.infoOpen)}" title="Click to view subject details">${esc(h)}</button>`).join('')}</div>` : '';
  const infoDrawerHtml = renderSubjectInfoDrawer(studyView, {
    resolveSubject,
    resolveVocabulary,
    resolveStatus,
    glyph: boundGlyph,
    icon,
  });
  const wrapUpBtn = studyView.wrapUp?.available
    ? `<button type="button" class="quiz-icon-btn wrapup-btn ${studyView.wrapUp.active ? 'active' : ''}" data-action="toggle-wrapup" aria-label="${studyView.wrapUp.active ? 'Cancel wrap up' : 'Wrap up session'}" aria-pressed="${Boolean(studyView.wrapUp.active)}" title="${studyView.wrapUp.active ? 'Cancel wrap up' : 'Finish current active subjects without adding more'}">${icon('clock')}</button>`
    : '';
  const selectedCount = studyView.progress?.selectedCount ?? 0;
  const finishedCount = studyView.progress?.finishedCount ?? 0;
  const remainingCount = Math.max(0, selectedCount - finishedCount);
  const accuracy = studyView.progress?.accuracy ?? 100;
  const pct = selectedCount ? (finishedCount / selectedCount) * 100 : 0;
  return `<section class="quiz-card"><div class="quiz-progress" role="progressbar" aria-label="Session progress" aria-valuenow="${finishedCount}" aria-valuemin="0" aria-valuemax="${selectedCount}"><span style="width:${pct}%"></span></div><div class="quiz-prompt ${item.type} ${charLenClass(item)}"><div class="quiz-topbar"><div class="quiz-topbar-left"><button type="button" class="quiz-icon-btn" data-action="exit-session" aria-label="Back to dashboard" title="Back to dashboard">${icon('homeDoor')}</button>${wrapUpBtn}</div><div class="quiz-topbar-stats" aria-label="${accuracy}% accuracy, ${finishedCount} completed, ${remainingCount} remaining"><span class="quiz-stat" title="Accuracy">${icon('thumbsUp')}<span>${accuracy}%</span></span><span class="quiz-stat" title="Completed">${icon('check')}<span>${finishedCount}</span></span><span class="quiz-stat" title="Remaining">${icon('inbox')}<span>${remainingCount}</span></span></div></div><div class="quiz-character ${charLenClass(item)}">${boundGlyph(item, 'radical image')}</div></div><div class="quiz-body"><h1>${esc(studyView.prompt)}</h1><form id="answer-form"><label class="sr-only" for="answer">${esc(studyView.inputLabel)}</label><input id="answer" data-qid="${esc(item.id)}" data-qkind="${esc(kind)}" class="answer-input ${showFeedback ? (studyView.feedback.correct ? 'correct' : 'incorrect') : ''}" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" lang="${esc(studyView.inputLang)}" enterkeyhint="done" placeholder="${esc(studyView.placeholder)}" ${showFeedback ? 'disabled' : ''} value="${esc(showFeedback ? studyView.feedback.answer : preservedInputVal)}">${studyView.milestone ? renderLevelUpTooltip(studyView.milestone, { resolveImage }) : ''}${showFeedback ? `<div class="answer-feedback ${studyView.feedback.correct ? 'correct' : 'incorrect'}" role="status"><strong>${studyView.feedback.correct ? (studyView.feedback.typo ? 'Your answer had a slight typo' : 'That’s right!') : 'Not quite. Let’s try it again.'}</strong><span>${esc(studyView.feedback.summary)}</span></div>${hintHtml}${infoDrawerHtml}<button type="button" class="button primary full-width" data-action="continue-answer">Continue ${icon('arrow')}</button>${studyView.feedback.explanationMnemonic ? `<details class="answer-explanation"><summary>Revisit the memory story</summary><p>${esc(studyView.feedback.explanationMnemonic)}</p></details>` : ''}` : `<button class="button primary full-width" type="submit">Check answer ${icon('arrow')}</button><button class="text-button dont-know" type="button" data-action="dont-know">I don’t remember yet</button>`}</form></div></section>`;
}

const SUBJECT_TYPE_LABELS = { radical: 'Radicals', kanji: 'Kanji', vocabulary: 'Vocabulary' };
const glyphLabel = (subject) => subject?.character || 'image radical';

function timeUntil(timestamp, now = Date.now()) {
  if (!timestamp) return 'After your first lesson';
  const mins = Math.ceil((timestamp - now) / 60000);
  if (mins <= 0) return 'Ready now';
  if (mins < 60) return `in ${mins} min`;
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  if (hours < 24) return `in ${hours}h${rest ? ` ${rest}m` : ''}`;
  return `in ${Math.ceil(hours / 24)} days`;
}

function renderSubjectTile(subjectRecord, { resolveImage, resolveStatus } = {}) {
  const subject = subjectRecord?.subject || subjectRecord;
  const status = subjectRecord?.status || resolveStatus?.(subject) || { state: 'locked', stage: 0, stageName: 'Locked' };
  const lenClass = charLenClass(subject);
  const srsIndicator = status.stage >= 5
    ? `<span class="tile-srs-bar is-guru" title="${esc(status.stageName)}"></span>`
    : status.stage > 0
      ? `<span class="tile-srs-bar is-apprentice" title="${esc(status.stageName)}"><i class="${status.stage >= 1 ? 'on' : ''}"></i><i class="${status.stage >= 2 ? 'on' : ''}"></i><i class="${status.stage >= 3 ? 'on' : ''}"></i><i class="${status.stage >= 4 ? 'on' : ''}"></i></span>`
      : '';
  const statusLabel = status.state === 'locked' ? 'Locked' : status.stageName;
  const ariaStatus = status.state === 'locked' ? 'locked' : status.stageName;
  return `<button class="subject-tile ${esc(subject.type)} ${lenClass} ${status.state === 'locked' ? 'is-locked' : ''} ${status.stage >= 5 ? 'is-guru' : ''}" data-char-len="${glyphLength(subject)}" data-item="${esc(subject.id)}" title="${esc(subject.meaning)} · ${esc(statusLabel)}" aria-label="${esc(glyphLabel(subject))}, ${esc(subject.meaning)}, ${esc(ariaStatus)}"><span class="tile-glyph">${glyph(subject, '', { resolveImage })}</span>${status.state === 'locked' ? icon('lock') : ''}${srsIndicator}</button>`;
}

function renderForecast(forecast) {
  const active = forecast?.active || 0;
  const buckets = forecast?.buckets || [];
  const scale = active || 1;
  return `<div class="forecast">${buckets.map(({ label, count }) => `<div class="forecast-row"><span>${esc(label)}</span><div class="forecast-track"><span style="width:${count ? Math.max(12, count / scale * 100) : 0}%"></span></div><strong>${count}</strong></div>`).join('')}</div>`;
}

function renderConsistencyCard(milestones) {
  const { count = 0, studiedToday = false, nextMilestone = 1, milestonePct = 0, daysLeft = 1 } = milestones || {};
  return `<section class="panel days-card"><div class="panel-heading"><div><span class="eyebrow">STUDY HABIT</span><h2>Consistency</h2></div>${icon('leaf')}</div><div class="days-stat-container"><div class="days-stat-number">${count}</div><div class="days-stat-meta"><span class="days-stat-label">total days studied</span><span class="days-badge ${studiedToday ? 'is-today' : ''}">${studiedToday ? `${icon('check')} Studied today` : 'Ready for today'}</span></div></div><div class="days-milestone"><div class="days-milestone-header"><span>Next milestone: <strong>${nextMilestone} days</strong></span><small>${daysLeft} day${daysLeft === 1 ? '' : 's'} to go</small></div><div class="progress-track" aria-label="Progress towards ${nextMilestone} days"><span style="width:${milestonePct}%"></span></div></div><p class="days-card-quote">“Small steps every day build lasting knowledge.”</p><button class="text-button" data-nav="guide">How spaced practice works ${icon('arrow')}</button></section>`;
}

function renderLevelStatusBanner({ selectedLevel, learnerLevel, nextLevel, failedLevels = [], levelProgress: lp }) {
  const totalSubjectsInLevel = lp.radicalTotal + lp.kanjiTotal + lp.vocabularyTotal;
  const totalPassedInLevel = lp.radicalPassed + lp.kanjiPassed + lp.vocabularyPassed;
  const subjectsLeftInLevel = totalSubjectsInLevel - totalPassedInLevel;
  const nextFailed = nextLevel != null && failedLevels.includes(nextLevel);

  let statusIcon = 'check';
  let statusText = '';
  let statusClass = 'passed-incomplete';

  if (selectedLevel < learnerLevel) {
    if (subjectsLeftInLevel === 0) {
      statusClass = 'completed';
      statusText = `You’ve Guru’d all subjects in Level ${selectedLevel}!`;
    } else {
      statusClass = 'passed-incomplete';
      statusText = `You've passed this level, but there are subjects you haven't Guru'd yet.`;
    }
  } else if (selectedLevel === learnerLevel) {
    if (nextLevel == null) {
      statusClass = 'final-level';
      statusIcon = 'spark';
      statusText = 'You’ve reached the last level available in this app. Keep reviewing to grow every subject to Burned.';
    } else if (lp.kanjiPassed >= lp.required) {
      statusClass = 'unlocked';
      statusText = `Level ${nextLevel} is unlocked! (${lp.kanjiPassed} of ${lp.kanjiTotal} kanji Guru’d). Keep reviewing to finish remaining subjects.`;
    } else {
      statusClass = 'in-progress';
      statusIcon = 'leaf';
      statusText = `${lp.required - lp.kanjiPassed} more kanji at Guru unlock Level ${nextLevel} (${lp.required} of ${lp.kanjiTotal} needed).${nextFailed ? ' Its study data could not be loaded yet.' : ''}`;
    }
  }

  return `<div class="level-status-banner ${statusClass}">
   <span class="status-banner-icon">${icon(statusIcon)}</span>
   <p>${esc(statusText)}</p>
  </div>`;
}

const PROGRESS_CARD_TYPES = [
  ['radical', '部', 'radicalPassed', 'radicalTotal'],
  ['kanji', '字', 'kanjiPassed', 'kanjiTotal'],
  ['vocabulary', '語', 'vocabularyPassed', 'vocabularyTotal'],
];

/**
 * Render the complete Dashboard view purely from pre-clamped level selection,
 * Learning Engine projections, and explicit Subject/catalog inputs.
 */
export function renderDashboard({
  selectedLevel,
  learnerLevel,
  availableLevels = [],
  prevDashboardLevel,
  nextDashboardLevel,
  nextLevel = null,
  failedLevels = [],
  filter = 'radical',
  stats = {},
  levelProgress: lp = { radicalPassed: 0, radicalTotal: 0, kanjiPassed: 0, kanjiTotal: 0, vocabularyPassed: 0, vocabularyTotal: 0, required: 0 },
  dailyPacing = {},
  srsTiers: tiers = [],
  forecast = { active: 0, buckets: [] },
  milestones = {},
  subjects = [],
  resumableReview = null,
  contextCatalog = { totalPacks: 0, completedCount: 0, packs: [] },
  grammarStatus = null,
  now = Date.now(),
}, { resolveImage, resolveStatus } = {}) {
  const minLevel = availableLevels[0] || 1;
  const prevTarget = prevDashboardLevel !== undefined
    ? prevDashboardLevel
    : (selectedLevel > minLevel ? selectedLevel - 1 : null);
  const nextTarget = nextDashboardLevel !== undefined
    ? nextDashboardLevel
    : (selectedLevel < learnerLevel ? selectedLevel + 1 : null);

  const passedInFilter = filter === 'radical' ? lp.radicalPassed : filter === 'kanji' ? lp.kanjiPassed : lp.vocabularyPassed;
  const next = stats.nextReviewAt;
  const { dailyTarget = 0, doneToday = 0, targetMet = false, remainingToday = 0, displayLessons = 0, batchSize = 5, reserveCount = stats.lessons || 0 } = dailyPacing;
  const heroBtnText = targetMet
    ? 'Study extra lessons'
    : (stats.learned ? 'Continue learning' : 'Let’s learn something');
  const heroCaptionText = stats.lessons === 0
    ? 'Your next lessons unlock as you review.'
    : targetMet
      ? `Daily target reached (${doneToday}/${dailyTarget}). ${reserveCount} more in reserve.`
      : dailyTarget > 0
        ? `${Math.min(batchSize, displayLessons)} small lessons now. ${remainingToday} left of daily goal (${reserveCount} in reserve).`
        : `${Math.min(batchSize, stats.lessons)} small lessons. A little progress.`;

  const savedRemaining = resumableReview?.remainingCount || 0;
  const reviewCardHtml = savedRemaining > 0
    ? `<button class="action-card reviews-card is-resume" data-action="resume-reviews"><div class="action-icon">${icon('clock')}</div><div class="action-text"><span>In-progress review</span><strong>${savedRemaining}<small>subjects left · tap to resume</small></strong></div><span class="round-arrow">${icon('arrow')}</span></button>`
    : `<button class="action-card reviews-card" data-action="reviews" ${stats.reviews ? '' : 'disabled'}><div class="action-icon">${icon('clock')}</div><div class="action-text"><span>Your reviews</span><strong>${stats.reviews || 0}<small>${stats.reviews ? 'ready to remember' : next ? `next ${timeUntil(next, now)}` : 'start with a lesson'}</small></strong></div><span class="round-arrow">${icon('arrow')}</span></button>`;

  const packs = contextCatalog.packs || [];
  const recommendedPack = contextCatalog.recommendedPack || null;
  const endOfPublishedMessage = contextCatalog.allPractised
    ? (contextCatalog.endOfPublishedMessage || 'You’ve practised all currently available packs. Keep reviewing; more lessons are being added.')
    : null;
  const grammarDue = grammarStatus?.dueCount || 0;
  const grammarEnrolled = grammarStatus?.enrolledCount || 0;
  const grammarNext = grammarStatus?.nextReviewAt || null;
  const grammarReviewCta = grammarDue > 0
    ? `Review ${grammarDue} due grammar pattern${grammarDue === 1 ? '' : 's'}`
    : grammarEnrolled > 0
      ? `Grammar reviews · ${grammarEnrolled} active${grammarNext ? ` · next ${timeUntil(grammarNext, now)}` : ''}`
      : 'Scheduled grammar reviews · Packs 1–7';
  const nextGrammarHtml = recommendedPack
    ? `<div class="context-next-card"><div><span class="eyebrow">NEXT GRAMMAR LESSON</span><strong>${esc(recommendedPack.title)} — ${esc(recommendedPack.subtitle)}</strong>${recommendedPack.patternsSummary ? `<p class="context-pack-patterns" lang="ja">${esc(recommendedPack.patternsSummary)}</p>` : ''}</div><button class="button primary" type="button" data-action="context-practice" data-pack="${esc(recommendedPack.id)}">Start ${esc(recommendedPack.title)} ${icon('arrow')}</button></div>`
    : endOfPublishedMessage
      ? `<div class="context-next-card is-caught-up" role="status"><p>${esc(endOfPublishedMessage)}</p></div>`
      : '';
  const contextCardsHtml = packs.map((meta) => {
    const rec = meta.record || null;
    return `<div class="context-pack-card ${rec ? 'is-completed' : ''}"><div class="context-pack-card-head"><div><strong>${esc(meta.title)}</strong>${meta.subtitle ? `<small>${esc(meta.subtitle)}</small>` : ''}</div><span class="context-pack-badge">${esc(meta.label)}</span></div>${meta.patternsSummary ? `<p class="context-pack-patterns" lang="ja">${esc(meta.patternsSummary)}</p>` : ''}${rec ? `<div class="context-pack-status"><span class="context-status-pill is-done">${icon('check')} Completed · ${rec.lastScore.correct}/${rec.lastScore.total} first try${rec.followUp?.attempted ? ` · ${rec.followUp.correct}/${rec.followUp.attempted} follow-up` : ''}</span></div>` : ''}<button class="button secondary full-width" type="button" data-action="context-practice" data-pack="${esc(meta.id)}">${rec ? `Practice ${esc(meta.title)} again` : `Open ${esc(meta.title)}`} · ${esc(meta.label)} ${icon('arrow')}</button></div>`;
  }).join('');

  const dateLabel = new Date(now).toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric' });
  const levelBannerHtml = renderLevelStatusBanner({ selectedLevel, learnerLevel, nextLevel, failedLevels, levelProgress: lp });
  const progressCardsHtml = PROGRESS_CARD_TYPES.map(([type, badge, passedKey, totalKey]) => {
    const passed = lp[passedKey];
    const total = lp[totalKey];
    const pct = total ? Math.min(100, Math.round((passed / total) * 100)) : 0;
    const unlockMark = type === 'kanji' && selectedLevel === learnerLevel && nextLevel != null && total
      ? `<i class="unlock-mark" style="left:${lp.required / total * 100}%" title="90% threshold to unlock Level ${nextLevel}"></i>`
      : '';
    return `<button type="button" class="progress-card ${type} ${filter === type ? 'selected' : ''}" data-filter="${type}" role="tab" aria-selected="${filter === type}">
    <div class="progress-card-head">
     <span class="progress-card-badge ${type}">${badge}</span>
     <span class="progress-card-name">${SUBJECT_TYPE_LABELS[type]}</span>
    </div>
    <div class="progress-card-track" role="progressbar" aria-valuenow="${passed}" aria-valuemin="0" aria-valuemax="${total}">
     <span class="progress-card-fill ${type}" style="width:${pct}%"></span>${unlockMark}
    </div>
    <div class="progress-card-foot">
     <strong>${passed}/${total}</strong>
     <span class="see-all">See All <i>›</i></span>
    </div>
   </button>`;
  }).join('');
  const tilesHtml = subjects.map((subjectRecord) => renderSubjectTile(subjectRecord, { resolveImage, resolveStatus })).join('');

  return `<section class="page-intro"><div><div class="eyebrow">THE EVERYDAY PRACTICE</div><h1>Your Japanese journey</h1><p>One character at a time. One step closer.</p></div><span class="date-label">${esc(dateLabel)}</span></section>
 <section class="hero"><div class="hero-copy"><span class="hero-tag"><span></span> A GOOD DAY TO BEGIN</span><h2>Small steps.<br><em>Lasting knowledge.</em></h2><p>Build your foundation with radicals, bring kanji<br class="desktop-br"> to life, and make new words your own.</p><button class="button primary" data-action="lessons" ${stats.lessons ? '' : 'disabled'}>${heroBtnText} ${icon('arrow')}</button><span class="hero-caption">${heroCaptionText}</span></div><div class="hero-art" aria-hidden="true"><div class="orbit orbit-one"></div><div class="orbit orbit-two"></div><div class="orbit orbit-three"></div><span class="art-word word-one">日</span><span class="art-word word-two">山</span><span class="art-word word-three">人</span><span class="tree-tile">木</span><svg class="botanical" viewBox="0 0 180 220"><path d="M88 215C111 161 78 92 114 19"/><path d="M96 172C34 168 37 124 88 130C103 151 96 172 96 172Z"/><path d="M98 130C162 128 158 84 114 91C97 110 98 130 98 130Z"/><path d="M97 85C58 77 65 40 102 54C109 71 97 85 97 85Z"/><path d="M113 41C155 36 146 9 122 15C113 26 113 41 113 41Z"/></svg><span class="vertical-japanese">毎日、少しずつ。</span><span class="art-note">a little growth, every day</span></div></section>
 <section class="action-grid" aria-label="Study actions"><button class="action-card lessons-card" data-action="lessons" ${stats.lessons ? '' : 'disabled'}><div class="action-icon">${icon('book')}</div><div class="action-text"><span>Today’s lessons</span><strong>${dailyTarget > 0 ? (targetMet ? `${doneToday}/${dailyTarget}` : `${displayLessons}`) : stats.lessons}<small>${dailyTarget > 0 ? (targetMet ? 'goal met · study more' : `left today · ${reserveCount} in reserve`) : 'ready to discover'}</small></strong></div><span class="round-arrow">${icon('arrow')}</span></button>${reviewCardHtml}</section>
 <section class="panel context-panel"><div class="panel-heading"><div><span class="eyebrow">PRACTICE IN CONTEXT · GRAMMAR</span><h2>Beginner Grammar Packs</h2></div><div class="context-panel-badges"><span class="context-pack-badge">${contextCatalog.totalPacks} packs</span>${contextCatalog.completedCount > 0 ? `<span class="context-status-pill is-done">${icon('check')} ${contextCatalog.completedCount}/${contextCatalog.totalPacks} practised</span>` : ''}</div></div><p>Use familiar words in everyday sentences across ${contextCatalog.totalPacks} progressive packs, with full kana support and word help. Loaded on demand and separate from spaced reviews—never changes your kanji stages or review dates.</p>${nextGrammarHtml}<p class="context-review-link"><a class="button ${grammarDue > 0 ? 'primary' : 'secondary'}" href="./grammar.html">${esc(grammarReviewCta)} ${icon('arrow')}</a></p><div class="context-pack-grid">${contextCardsHtml}</div></section>
 <section class="panel placement-panel"><div class="panel-heading"><div><span class="eyebrow">ALREADY KNOW JAPANESE?</span><h2>Placement check</h2></div></div><p>A short meaning (and reading) quiz. Score ≥90% or a strong streak marks those subjects Guru I so you skip the early waits—without burning them.</p><button class="button secondary" data-action="placement">Start placement ${icon('arrow')}</button></section>
 <div class="dashboard-grid"><div class="dashboard-primary"><section class="panel level-panel">
  <div class="panel-heading">
   <div>
    <span class="eyebrow">BUILDING YOUR FOUNDATION</span>
    <h2>Level Progress</h2>
   </div>
   <div class="level-nav" role="navigation" aria-label="Select level">
    <button type="button" class="level-nav-arrow" data-action="prev-dashboard-level"${prevTarget == null ? ' disabled' : ` data-level="${prevTarget}"`} aria-label="Previous level">
     ${icon('back')}
    </button>
    <label class="level-nav-label" title="Jump to level">
     <select class="level-nav-select" id="dashboard-level-select" aria-label="Current viewed level">
      ${availableLevels.map((l) => `<option value="${l}" ${l === selectedLevel ? 'selected' : ''}>Level ${l}${l === learnerLevel ? ' · Current' : ''}</option>`).join('')}
     </select>
     <span class="level-nav-text">Level ${selectedLevel} <span class="nav-caret">▾</span></span>
    </label>
    <button type="button" class="level-nav-arrow" data-action="next-dashboard-level"${nextTarget == null ? ' disabled' : ` data-level="${nextTarget}"`} aria-label="Next level">
     ${icon('arrow')}
    </button>
   </div>
  </div>
  <p class="level-progress-sub">Number of subjects <strong>Guru’d</strong> in this level.</p>

  <div class="level-progress-cards" role="tablist" aria-label="Subject progress by category">
   ${progressCardsHtml}
  </div>

  ${levelBannerHtml}

  <div class="level-grid-head">
   <span class="level-grid-title">${SUBJECT_TYPE_LABELS[filter] || ''} <small>· Level ${selectedLevel}</small></span>
   <span class="level-grid-count">${passedInFilter} / ${subjects.length} subjects Guru’d</span>
  </div>

  <div class="subject-grid ${filter === 'vocabulary' ? 'is-vocabulary' : ''}">
   ${tilesHtml}
  </div>

  <div class="panel-foot">
   <div class="legend">
    <span class="legend-srs-item"><i class="legend-srs-guru"></i> Guru+</span>
    <span class="legend-srs-item"><i class="legend-srs-apprentice"></i> Apprentice</span>
    <span class="legend-dot locked"></span> Locked
   </div>
   <button class="text-button" data-nav="library">Explore all subjects ${icon('arrow')}</button>
  </div>
 </section>
 <section class="panel growth-panel"><div class="panel-heading"><h2>Your growing knowledge</h2>${icon('leaf')}</div><div class="srs-grid">${tiers.map((tier, n) => `<div class="srs-stat srs-${n}"><span class="srs-dot"></span><strong>${tier.count}</strong><span>${esc(tier.name)}</span></div>`).join('')}</div></section></div>
 <aside class="dashboard-secondary"><section class="panel upcoming-panel"><div class="panel-heading"><h2>Coming up</h2>${icon('clock')}</div><span class="eyebrow">NEXT 24 HOURS</span>${renderForecast(forecast)}<div class="quiet-note">${icon('leaf')}<span>${next ? 'A little space helps a memory take root.' : 'Finish your first lessons and your review schedule will grow here.'}</span></div></section>${renderConsistencyCard(milestones)}</aside></div>`;
}

function libraryStatusLabel(status) {
  if (status.state === 'locked') return 'Locked';
  if (status.state === 'lesson') return 'Ready to learn';
  return status.stageName;
}

/** Render the Study Library view from pre-clamped page state and resolved Subject statuses. */
export function renderStudyLibrary({
  page = 0,
  prevPage,
  nextPage,
  pageSize = 48,
  totalSubjects = 0,
  filteredCount,
  loadedLevelsCount = 1,
  availableLevels = [],
  failedLevels = [],
  selectedLevel = 1,
  learnerLevel = 1,
  filter = 'radical',
  search = '',
  subjects = [],
} = {}, { resolveImage } = {}) {
  const matchCount = filteredCount ?? subjects.length;
  const pages = Math.max(1, Math.ceil(matchCount / pageSize));
  const prevTarget = prevPage !== undefined ? prevPage : (page > 0 ? page - 1 : null);
  const nextTarget = nextPage !== undefined ? nextPage : (page < pages - 1 ? page + 1 : null);
  const start = page * pageSize;
  const failed = selectedLevel !== 'all' && failedLevels.includes(selectedLevel);
  const levelChoices = availableLevels.map((lvl) => `<option value="${esc(lvl)}" ${selectedLevel === lvl ? 'selected' : ''}>Level ${esc(lvl)}${failedLevels.includes(lvl) ? ' · not loaded' : lvl > learnerLevel ? ' · locked' : lvl === learnerLevel ? ' · your level' : ''}</option>`).join('');
  const typeTabsHtml = [['all', 'All subjects'], ...Object.entries(SUBJECT_TYPE_LABELS)].map(([typeKey, label]) => `<button data-filter="${typeKey}" class="${filter === typeKey ? 'selected' : ''}">${label}</button>`).join('');
  const rowsHtml = subjects.map(({ subject, status }) => {
    const statusText = libraryStatusLabel(status);
    const lenClass = charLenClass(subject);
    const typeClass = esc(subject.type);
    return `<button class="library-row" data-item="${esc(subject.id)}" aria-label="${esc(glyphLabel(subject))}, ${esc(subject.meaning)}, Level ${esc(subject.level)}, ${esc(statusText)}"><span class="library-character ${typeClass} ${lenClass}">${glyph(subject, '', { resolveImage })}</span><span class="library-meaning"><strong>${esc(subject.meaning)}</strong><small>${subject.type === 'radical' ? 'Radical · building block' : esc(readingsOf(subject).join(' / '))}</small></span><span class="subject-label ${typeClass}">${typeClass}</span><span class="status-label">L${esc(subject.level)} · ${esc(statusText)}</span>${icon('chevron')}</button>`;
  }).join('') || `<div class="empty-state">${failed ? `Level ${esc(selectedLevel)} could not be loaded. Your saved progress for it is kept. Reload to try again.` : 'No subjects found. Try a character, meaning, or reading.'}</div>`;
  const pagerHtml = pages > 1
    ? `<nav class="pager" aria-label="Library pages"><button class="button secondary" data-page-dir="prev"${prevTarget == null ? ' disabled' : ` data-page="${prevTarget}"`}>${icon('back')} Previous</button><span>Page ${page + 1} of ${pages}</span><button class="button secondary" data-page-dir="next"${nextTarget == null ? ' disabled' : ` data-page="${nextTarget}"`}>Next ${icon('arrow')}</button></nav>`
    : '';
  return `<section class="page-intro"><div><div class="eyebrow">A PLACE TO EXPLORE</div><h1>Study library</h1><p>Browse all ${totalSubjects.toLocaleString('en')} subjects across ${loadedLevelsCount} level${loadedLevelsCount === 1 ? '' : 's'}. Browsing never unlocks lessons.</p></div><button class="button secondary" data-action="practice">${icon('play')} Free practice</button></section><section class="panel library-panel"><div class="library-toolbar"><label class="level-select"><span>Level</span><select id="library-level" aria-label="Browse level"><option value="all" ${selectedLevel === 'all' ? 'selected' : ''}>All levels</option>${levelChoices}</select></label><div class="type-tabs">${typeTabsHtml}</div><label class="search-box"><span class="sr-only">Search subjects</span><input id="search" type="search" placeholder="Search characters, meanings or readings…" value="${esc(search)}"></label></div>${selectedLevel !== 'all' && selectedLevel > learnerLevel ? `<p class="small-note library-note">Level ${esc(selectedLevel)} is browse-only for now. Its lessons open when you reach Level ${esc(selectedLevel)}.</p>` : ''}<p class="library-count" aria-live="polite">${matchCount ? `Showing ${start + 1}–${start + subjects.length} of ${matchCount.toLocaleString('en')}` : ''}</p><div class="library-list">${rowsHtml}</div>${pagerHtml}</section><p class="page-note">Free practice explores the visible list without changing your review schedule.</p>`;
}

/** Render the How It Works guide view. */
export function renderGuide() {
  const laterStages = [
    ['Guru 1', '6 days 23 hours'],
    ['Guru 2', '13 days 23 hours'],
    ['Master', '29 days 23 hours'],
    ['Enlightened', '119 days 23 hours'],
    ['Burned', 'Remembered'],
  ];
  const schedules = [
    ['Levels 1–2', ['2 hours', '4 hours', '8 hours', '23 hours']],
    ['Level 3 and up', ['4 hours', '8 hours', '23 hours', '47 hours']],
  ];
  return `<section class="page-intro"><div><div class="eyebrow">FAMILIAR RHYTHM, YOUR OWN PACE</div><h1>A little practice goes a long way.</h1><p>A learning loop inspired by the WaniKani process you know.</p></div></section><div class="guide-grid"><section class="panel guide-section"><span class="number-label">01</span><h2>Learn the little pieces</h2><p>Start with a small batch of radicals. Read the memory story, then prove you remember with a short quiz. Radicals only need a meaning; kanji and vocabulary need both a meaning and a reading.</p></section><section class="panel guide-section"><span class="number-label">02</span><h2>Give your memory some space</h2><p>After you finish a lesson quiz, the subject enters Apprentice. Your first review appears in 2 hours on Levels 1–2 and in 4 hours from Level 3. Correct reviews gradually increase the time before you see it again. Misses lower the stage and bring it back sooner.</p></section><section class="panel guide-section"><span class="number-label">03</span><h2>Build on what you remember</h2><p>When a radical reaches Guru, it can unlock kanji that use it. Guru kanji unlock vocabulary. When 90% of a level’s kanji have reached Guru, the next level opens. Earned unlocks stay earned even if a stage later drops.</p></section><section class="panel guide-section"><span class="number-label">04</span><h2>Make it a family habit</h2><p>Each learner has separate progress. Sign in with your email and password to save progress to your account and continue on another device. Guest profiles stay in this browser. Export a backup from Settings whenever you want an extra copy.</p></section></div><section class="panel schedule-panel"><h2>The review rhythm</h2><p>Each label shows the wait at that stage. Levels 1–2 use WaniKani’s faster Apprentice timing; Level 3 onward uses the standard timing.</p>${schedules.map(([label, early]) => `<h3 class="schedule-label">${label}</h3><div class="schedule-flow">${[...early.map((duration, index) => [`Apprentice ${index + 1}`, duration]), ...laterStages].map(([stage, duration]) => `<div><strong>${stage}</strong><span>${duration}</span></div>`).join('')}</div>`).join('')}<p class="page-note">This is an independent study app, not an official WaniKani client. Review times are kept exactly as scheduled when the app is updated.</p><a class="text-button" href="https://knowledge.wanikani.com/wanikani/srs-stages/" target="_blank" rel="noopener noreferrer">WaniKani’s SRS stages ${icon('arrow')}</a></section>`;
}

/** Render the Review Reminder status panel for Settings. */
export function renderReviewReminderPanel(state) {
  const {
    message = '',
    canEnable = false,
    enabled = false,
    pending = false,
    error = null,
  } = state || {};
  if (error) {
    return `<div id="notification-settings" aria-live="polite"><p role="alert">${esc(error)}</p><button type="button" class="text-button" data-action="refresh-reminders">Back to reminder settings</button></div>`;
  }
  const toggleBtn = canEnable
    ? `<button type="button" class="button secondary full-width" data-action="toggle-reminders"${pending ? ' disabled' : ''}>${enabled ? 'Turn off on this device' : 'Enable on this device'}</button>`
    : '';
  return `<div id="notification-settings" aria-live="polite"><p>${esc(message)}</p>${toggleBtn}</div>`;
}

/** Render the Settings view from pre-resolved learner preferences and curriculum counts. */
export function renderSettings({
  profileName = '',
  daysStudied = 0,
  batchSize = 5,
  dailyLessonTarget = 15,
  reviewBatchSize = 0,
  inCloud = false,
  cloudEmail = '',
  cloudError = false,
  unknownCount = 0,
  counts = { radical: 0, kanji: 0, vocabulary: 0 },
  loadedLevels = [],
  reviewReminder,
} = {}) {
  const subjectCounts = counts || { radical: 0, kanji: 0, vocabulary: 0 };
  const levels = loadedLevels || [];
  return `<section class="page-intro"><div><div class="eyebrow">MAKE YOURSELF AT HOME</div><h1>Your study space</h1><p>A pace that fits you, and progress that stays yours.</p></div></section><div class="settings-grid"><section class="panel settings-section"><h2>Learner profile</h2><p>${inCloud ? 'Your account keeps your lessons and reviews in sync.' : 'Guest profiles have separate progress on this browser.'}</p><label class="field-label" for="profile-name">Your name</label><form id="rename-form" class="inline-form"><input id="profile-name" required maxlength="40" value="${esc(profileName)}"><button class="button secondary">Save name</button></form><label class="field-label" for="days-studied-input">Total days studied</label><form id="days-studied-form" class="inline-form"><input id="days-studied-input" type="number" min="0" max="99999" value="${esc(daysStudied)}" required><button class="button secondary">Save days</button></form><button class="text-button" data-action="profiles">${icon('people')} ${inCloud ? 'Manage account' : 'Manage guest learners'}</button><hr><h2>Lesson size</h2><p>Choose how many new subjects to learn in one sitting.</p><div class="batch-options">${[3, 5, 10].map((n) => `<button class="${batchSize === n ? 'selected' : ''}" data-batch="${n}" aria-pressed="${batchSize === n}">${n}<small>subjects</small></button>`).join('')}</div><hr><h2>Daily lesson target</h2><p>Pace your new lessons per day like WaniKani to prevent review avalanches.</p><div class="batch-options">${[5, 10, 15, 20, 0].map((n) => `<button class="${dailyLessonTarget === n ? 'selected' : ''}" data-daily-target="${n}" aria-pressed="${dailyLessonTarget === n}">${n === 0 ? 'Off' : n}<small>${n === 0 ? 'unlimited' : 'per day'}</small></button>`).join('')}</div><hr><h2>Review batch size</h2><p>Choose how many due reviews to tackle in one sitting.</p><div class="batch-options">${[10, 20, 50, 0].map((n) => `<button class="${reviewBatchSize === n ? 'selected' : ''}" data-review-batch="${n}" aria-pressed="${reviewBatchSize === n}">${n === 0 ? 'All' : n}<small>${n === 0 ? 'due reviews' : 'subjects'}</small></button>`).join('')}</div></section><section class="panel settings-section"><h2>Keep your progress safe</h2><p>${inCloud ? 'Your progress is saved to your cloud account after each completed lesson batch or review subject. A backup gives you an extra copy.' : 'You’re using a guest profile. Progress lives in this browser until you sign in and transfer it to an empty account.'}</p>${inCloud ? `<div class="cloud-account">${icon('check')}<span><strong>${esc(cloudEmail || 'Your account')}</strong><small>${cloudError ? 'Sync needs attention' : 'Cloud progress connected'}</small></span></div><button class="text-button" data-action="change-password">${icon('lock')} Change password</button>` : `<button class="button secondary full-width" data-action="account">${icon('people')} Sign in to sync progress</button>`}<button class="button primary full-width" data-action="export">${icon('download')} Export my progress</button><label class="button secondary full-width import-label">Import a backup<input id="import-file" type="file" accept=".json,application/json" class="sr-only"></label>${unknownCount ? `<p class="small-note">${unknownCount} saved subject${unknownCount === 1 ? '' : 's'} belong to levels that aren’t loaded in this version. They are kept safely in your progress and backups.</p>` : ''}<p class="small-note">${inCloud ? 'Import is available for an empty cloud account. Existing cloud progress is never replaced by an import.' : 'Importing adds a new guest profile. Sign in to an empty account to transfer your guest progress to the cloud.'}</p><hr><h2>Review reminders</h2>${renderReviewReminderPanel(reviewReminder)}<hr><h2>Already know Japanese?</h2><p>Run a placement check on your current level (and earlier ones). Strong scores mark subjects Guru I—dependents unlock, early 2-hour waits are skipped, and later reviews stay light.</p><button class="button secondary full-width" data-action="placement">Start placement check</button><hr><h2>About this little space</h2><p>Komorebi (木漏れ日) means sunlight filtering through leaves. This version includes ${subjectCounts.radical.toLocaleString('en')} radicals, ${subjectCounts.kanji.toLocaleString('en')} kanji, and ${subjectCounts.vocabulary.toLocaleString('en')} vocabulary words${levels.length ? ` across Level${levels.length === 1 ? ` ${levels[0]}` : `s ${levels[0]}–${levels[levels.length - 1]}`}` : ''}.</p><p class="small-note">Study explanations are from your supplied WaniKani export. WaniKani is a trademark of Tofugu LLC. This app is independent and unaffiliated.</p></section></div>`;
}

/** Render the Cloud Account / Guest Profile status banner. */
export function renderAccountBanner(account = {}) {
  const {
    mode = 'guest',
    cloud = {},
    guest = {},
    capabilities = {},
  } = account || {};
  if (mode === 'cloud' && cloud.error) {
    return `<div class="cloud-banner error" role="alert"><span>${esc(cloud.error)} ${cloud.hasPending ? 'Your unsynced progress is kept on this device.' : ''}</span><div class="auth-links"><button class="text-button" data-action="retry-cloud">${cloud.errorCode === 'AUTH_REQUIRED' ? 'Sign in again' : 'Retry'}</button>${cloud.hasPending ? '<button class="text-button" data-action="export">Export backup</button><button class="text-button" data-action="reload-cloud">Load cloud copy</button>' : ''}</div></div>`;
  }
  if (mode === 'cloud') {
    return capabilities.canTransferGuest
      ? `<div class="cloud-banner"><span>You have ${guest.activeSubjectCount ?? 0} subjects in your guest profile. Bring them into this empty account.</span><button class="text-button" data-action="upload-guest">Transfer guest progress ${icon('arrow')}</button></div>`
      : '';
  }
  return `<div class="cloud-banner"><span>${cloud.configured ? 'Guest mode · Sign in to keep your progress in sync across devices.' : 'Guest preview · Cloud accounts haven’t been connected yet.'}</span><button class="text-button" data-action="account">${cloud.configured ? 'Sign in' : 'About accounts'} ${icon('arrow')}</button></div>`;
}

/** Render the failed-level curriculum data warning banner, if any levels failed to load. */
export function renderDataBanner(failedLevels = []) {
  if (!failedLevels?.length) return '';
  return `<div class="storage-warning" role="status">Study data for Level${failedLevels.length === 1 ? '' : 's'} ${esc(failedLevels.join(', '))} could not be loaded. Your saved progress for ${failedLevels.length === 1 ? 'it' : 'them'} is kept and nothing has been removed. <button class="text-button" data-action="reload-page">Reload</button></div>`;
}

const pad2 = (n) => String(n).padStart(2, '0');

const NAV_ITEMS = [
  ['dashboard', 'home', 'Dashboard'],
  ['library', 'book', 'Study library'],
  ['guide', 'leaf', 'How it works'],
  ['settings', 'settings', 'Settings'],
];

const STUDY_BREADCRUMBS = {
  lesson: 'Lessons',
  review: 'Reviews',
  placement: 'Placement',
};

const VIEW_BREADCRUMBS = Object.fromEntries(NAV_ITEMS.map(([id, , label]) => [id, label]));

/** Render the outer workspace shell (sidebar, topbar, status banners, main container, and footer). */
export function renderWorkspaceShell({
  view = 'dashboard',
  studyMode = null,
  contextActive = false,
  dueReviews = 0,
  level = 1,
  profileName = '',
  account = {},
  failedLevels = [],
  mainContent = '',
} = {}) {
  const { mode = 'guest', cloud = {}, guest = {} } = account || {};
  const storageOK = guest?.storageOK !== false;
  const navHtml = NAV_ITEMS.map(([id, iconName, label]) => (
    `<button class="nav-link ${view === id ? 'active' : ''}" data-nav="${id}" ${view === id ? 'aria-current="page"' : ''}>${icon(iconName)}<span>${label}</span>${id === 'dashboard' && dueReviews ? `<span class="nav-count">${dueReviews}</span>` : ''}</button>`
  )).join('');
  const syncStatus = mode === 'cloud'
    ? (cloud?.error ? 'Cloud sync needs attention' : 'Synced to your account')
    : storageOK
      ? 'Guest progress on this device'
      : 'Saving unavailable';
  const breadcrumb = studyMode
    ? (STUDY_BREADCRUMBS[studyMode] || 'Practice')
    : contextActive
      ? 'Practice in context'
      : (VIEW_BREADCRUMBS[view] || 'Dashboard');
  const avatarInitial = Array.from(String(profileName || ''))[0]?.toUpperCase() || '';
  const storageWarning = storageOK
    ? ''
    : '<div class="storage-warning">Your browser could not load or save progress. You can study, but export a backup before closing. Existing saved data has not been overwritten.</div>';
  return `<a class="skip-link" href="#main">Skip to main content</a>
 <aside class="sidebar">
  <a class="brand" href="#dashboard" aria-label="Komorebi dashboard"><span class="brand-mark">木</span><span>komorebi<small>YOUR DAILY JAPANESE</small></span></a>
  <div class="workspace-label">YOUR STUDY SPACE</div>
  <nav aria-label="Main navigation">
   ${navHtml}
  </nav>
  <div class="sidebar-bottom"><div class="small-sprout">${icon('leaf')}</div><h3>A little, every day.</h3><p>A few quiet minutes can take you a long way.</p><div class="sidebar-line"></div><span class="local-indicator"></span> ${syncStatus}</div>
 </aside>
 <div class="main-shell">
  <header class="topbar"><span class="breadcrumb">My learning <span>/</span> <strong>${breadcrumb}</strong></span><div class="header-actions"><span class="level-pill" aria-label="Your level: ${esc(level)}">LEVEL <b>${pad2(level)}</b></span><button class="profile-button" data-action="profiles" aria-label="Your learner account"><span class="avatar">${esc(avatarInitial)}</span><span class="profile-name">${esc(profileName)}</span><span class="down-chevron">⌄</span></button></div></header>
  <main id="main" tabindex="-1">${renderAccountBanner(account)}${renderDataBanner(failedLevels)}${storageWarning}${mainContent}</main>
  <footer><span>木漏れ日 <span class="footer-dot">·</span> Sunlight through the leaves.</span><span>Inspired by WaniKani <span class="footer-dot">·</span> Made for a little daily growth</span></footer>
 </div>`;
}

/** Render the full-screen busy overlay when an async operation is in flight. */
export function renderBusyCover(busy) {
  if (!busy) return '';
  return `<div class="busy-cover" role="status"><span>${esc(busy.message ?? '')}</span></div>`;
}

const SCREEN_RENDERERS = {
  'study-session': (props, { resolveImage, resolveSubject, resolveVocabulary, resolveStatus }) => renderStudySession(props.studyView, {
    draftAnswer: props.draftAnswer,
    nextGrammarPack: props.nextGrammarPack,
    canMarkKnown: props.canMarkKnown,
    resolveSubject,
    resolveVocabulary,
    resolveStatus,
    resolveImage,
  }),
  'context-practice': (props, { resolveImage }) => renderContextSession(props.contextView, { resolveImage }),
  dashboard: (props, { resolveImage, resolveStatus }) => renderDashboard(props, { resolveImage, resolveStatus }),
  library: (props, { resolveImage }) => renderStudyLibrary(props, { resolveImage }),
  guide: () => renderGuide(),
  settings: (props) => renderSettings(props),
};

/** Render the entire workspace page (chrome + active screen + optional busy cover) from a Workspace Projection. */
export function renderPage(projection, { resolveImage, resolveSubject, resolveVocabulary, resolveStatus } = {}) {
  const { screen, props, chrome, busy } = projection || {};
  const renderScreen = SCREEN_RENDERERS[screen] || SCREEN_RENDERERS.settings;
  const mainContent = renderScreen(props, { resolveImage, resolveSubject, resolveVocabulary, resolveStatus });
  return `${renderWorkspaceShell({ ...chrome, mainContent })}${renderBusyCover(busy)}`;
}

/** Render the Guest Profile switcher modal dialog content. */
export function renderGuestProfilesModal({ profiles = [], activeId = null } = {}) {
  const profileButtons = profiles.map((p) => {
    const initial = Array.from(String(p?.name || ''))[0]?.toUpperCase() || '';
    const learnedCount = Object.keys(p?.progress || {}).length;
    return `<button data-profile="${esc(p?.id)}"><span class="avatar">${esc(initial)}</span><span><strong>${esc(p?.name)}</strong><small>${learnedCount} subjects learned</small></span>${p?.id === activeId ? icon('check') : icon('chevron')}</button>`;
  }).join('');
  return `<button class="modal-close" data-close aria-label="Close profiles">${icon('close')}</button><span class="eyebrow">YOUR FAMILY’S STUDY SPACE</span><h2 id="modal-title">Who’s learning today?</h2><p>Separate progress for every learner on this browser.</p><div class="profile-list">${profileButtons}</div><form id="add-profile"><label class="field-label" for="new-name">Add a learner</label><div class="inline-form"><input id="new-name" placeholder="Your brother’s name" required maxlength="40"><button class="button primary">${icon('plus')} Add</button></div></form><p class="small-note">These are guest profiles on this browser. For accounts that sync across devices, sign in.</p><button class="button secondary full-width" id="guest-signin">Sign in to your account</button>`;
}

/** Render the Cloud Account modal dialog content across all account/auth modes. */
export function renderCloudAccountModal({
  mode = 'signin',
  configured = true,
  signedIn = false,
  profileName = '',
  email = '',
  error = '',
  minPasswordLength = 8,
} = {}) {
  if (!configured) {
    return `<button class="modal-close" data-close aria-label="Close accounts">${icon('close')}</button><span class="eyebrow">YOUR PROGRESS, WHEREVER YOU ARE</span><h2 id="modal-title">One account. Your own journey.</h2><p>Email/password accounts will keep each learner’s progress separate and let you continue on another device.</p><div class="auth-note">Cloud accounts are waiting for the app owner to connect the backend. You can try the full learning flow with a guest profile today.</div><button class="button primary full-width" id="continue-guest">Continue as a guest ${icon('arrow')}</button>`;
  }
  if (signedIn && mode !== 'new-password' && mode !== 'recovery') {
    return `<button class="modal-close" data-close aria-label="Close account">${icon('close')}</button><span class="eyebrow">YOUR OWN STUDY SPACE</span><h2 id="modal-title">${esc(profileName)}</h2><p>${esc(email || '')}</p><div class="auth-note">${error ? esc(error) : 'Your completed lessons and reviews are saved to this account. Sign in with the same email on another device to continue.'}</div><button class="button secondary full-width" id="refresh-cloud">Refresh from cloud</button><button class="button secondary full-width" id="cloud-export">Export progress backup</button><button class="button secondary full-width" id="change-password">${icon('lock')} Change password</button><button class="button primary full-width" id="signout">Sign out on this device</button><p id="auth-error" class="auth-error" role="alert"></p>`;
  }
  const safeMinLen = esc(minPasswordLength);
  const targetEmail = esc(email || 'your account');
  const modes = {
    recovery: {
      title: 'Set a new password',
      intro: `Choose a new password of at least ${safeMinLen} characters for ${targetEmail}.`,
      submitLabel: 'Save new password',
      showEmail: false,
      showCurrentPassword: false,
      showPassword: true,
      isNewPassword: true,
      showConfirm: true,
      authLinkLabel: null,
      showForgotNote: false,
    },
    'new-password': {
      title: 'Change your password',
      intro: `Enter your current password, then choose a new one of at least ${safeMinLen} characters for ${targetEmail}.`,
      submitLabel: 'Save new password',
      showEmail: false,
      showCurrentPassword: true,
      showPassword: true,
      isNewPassword: true,
      showConfirm: true,
      authLinkLabel: null,
      showForgotNote: false,
    },
    reset: {
      title: 'Reset your password',
      intro: 'We’ll send a password reset link to your email.',
      submitLabel: 'Send reset link',
      showEmail: true,
      showCurrentPassword: false,
      showPassword: false,
      isNewPassword: false,
      showConfirm: false,
      authLinkLabel: 'Back to sign in',
      showForgotNote: false,
    },
    signup: {
      title: 'Start your own journey',
      intro: 'Keep your lessons and reviews in sync on every device.',
      submitLabel: 'Create account',
      showEmail: true,
      showCurrentPassword: false,
      showPassword: true,
      isNewPassword: true,
      showConfirm: false,
      authLinkLabel: 'Back to sign in',
      showForgotNote: false,
    },
    signin: {
      title: 'Welcome back.',
      intro: 'Keep your lessons and reviews in sync on every device.',
      submitLabel: 'Sign in',
      showEmail: true,
      showCurrentPassword: false,
      showPassword: true,
      isNewPassword: false,
      showConfirm: false,
      authLinkLabel: 'Create an account',
      showForgotNote: true,
    },
  };
  const cfg = modes[mode] || modes.signin;
  const emailField = cfg.showEmail
    ? '<label class="field-label" for="auth-email">Email address</label><input id="auth-email" type="email" autocomplete="email" required placeholder="you@example.com">'
    : '';
  const currentPasswordField = cfg.showCurrentPassword
    ? '<label class="field-label" for="auth-current-password">Current password</label><input id="auth-current-password" type="password" autocomplete="current-password" required placeholder="Your current password">'
    : '';
  const passwordField = cfg.showPassword
    ? `<label class="field-label" for="auth-password">${cfg.showConfirm ? 'New password' : 'Password'}</label><input id="auth-password" type="password" autocomplete="${cfg.isNewPassword ? 'new-password' : 'current-password'}" ${cfg.isNewPassword ? `minlength="${safeMinLen}"` : ''} required placeholder="${cfg.isNewPassword ? `At least ${safeMinLen} characters` : 'Your password'}">${cfg.showConfirm ? `<label class="field-label" for="auth-password-confirm">Confirm new password</label><input id="auth-password-confirm" type="password" autocomplete="new-password" minlength="${safeMinLen}" required placeholder="Type it again">` : ''}`
    : '';
  const authLinks = cfg.authLinkLabel
    ? `<button class="text-button" id="toggle-auth">${cfg.authLinkLabel}</button>`
    : '';
  const forgotNote = cfg.showForgotNote
    ? '<p class="small-note forgot-note">Forgot your password? Ask the family admin to reset it.</p>'
    : '';
  return `<button class="modal-close" data-close aria-label="Close sign in">${icon('close')}</button><span class="eyebrow">A LITTLE GROWTH, EVERYWHERE</span><h2 id="modal-title">${cfg.title}</h2><p>${cfg.intro}</p><form class="auth-form" id="auth-form">${emailField}${currentPasswordField}${passwordField}<p id="auth-error" class="auth-error" role="alert">${error ? esc(error) : ''}</p><button class="button primary full-width" id="auth-submit">${cfg.submitLabel} ${icon('arrow')}</button></form><div class="auth-links">${authLinks}</div>${forgotNote}`;
}
