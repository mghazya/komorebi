/**
 * Pure, DOM-free application view renderer.
 * Exports the SVG icon catalog, pure Subject glyph helper, and pure HTML
 * renderers with zero controller imports or browser global reads.
 */

import { isSafeImagePath } from './curriculum.mjs';
import { esc } from './subject-view.mjs';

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
    if (tok.kind === 'blank') {
      const blankHtml = '<span class="context-word-blank" aria-label="blank">（　）</span>';
      return tok.trailingPunct
        ? `<span class="context-word-cluster">${blankHtml}<span class="context-word-punct">${esc(tok.trailingPunct)}</span></span>`
        : blankHtml;
    }
    const btnHtml = `<button type="button" class="context-word-btn ${tok.active ? 'is-active' : ''}" data-action="context-word-help" data-word-index="${tok.wordIndex}" aria-expanded="${tok.active}" aria-controls="context-word-help-tray" title="Tap or click for reading and meaning">${esc(tok.text)}</button>`;
    return tok.trailingPunct
      ? `<span class="context-word-cluster">${btnHtml}<span class="context-word-punct">${esc(tok.trailingPunct)}</span></span>`
      : btnHtml;
  }).join('');
}

function renderContextSources(sources) {
  if (!sources?.length) return '';
  return `<details class="context-sources"><summary>Optional lesson sources &amp; notes</summary><ul>${sources.map((src) => `<li>${esc(src)}</li>`).join('')}</ul></details>`;
}

/** Render the Practice in Context session view (saving, done summary, or active question). */
export function renderContextSession(cv, { resolveImage } = {}) {
  if (cv.phase === 'saving') {
    return `<section class="session-done session-saving" aria-busy="true"><div class="done-icon">${icon('clock')}</div><span class="eyebrow">PRACTICE IN CONTEXT</span><h1>Saving your practice completion…</h1><p role="status">Please keep this page open. Your summary appears as soon as it is saved.</p></section>`;
  }

  if (cv.phase === 'done') {
    const score = cv.score;
    const fu = score.followUp || { attempted: 0, correct: 0, workedExamplesShown: 0, items: {} };
    const followUpSentence = fu.attempted > 0
      ? ` On the follow-up questions for the ${fu.attempted} missed item${fu.attempted === 1 ? '' : 's'}, you understood ${fu.correct} of ${fu.attempted}${fu.workedExamplesShown ? ` and reviewed ${fu.workedExamplesShown} worked example${fu.workedExamplesShown === 1 ? '' : 's'}` : ''}.`
      : '';
    const recapRows = cv.recap.map((r) => {
      const statusBadge = r.firstCorrect
        ? '<span class="context-recap-badge is-correct">First try: Correct</span>'
        : '<span class="context-recap-badge is-missed">First try: Missed</span>';
      const followUpBadge = !r.firstCorrect && r.followUpResult
        ? (r.followUpResult.correct
          ? '<span class="context-recap-badge is-followup-ok">Follow-up: Understood</span>'
          : '<span class="context-recap-badge is-worked">Follow-up: Missed · Worked example reviewed</span>')
        : '';
      return `<li class="context-recap-item"><div class="context-recap-main"><strong>Q${r.index + 1} · <span lang="ja">${esc(r.pattern)}</span></strong><span class="context-recap-jp" lang="ja">${esc(r.japanese)}</span></div><div class="context-recap-badges">${statusBadge}${followUpBadge}</div></li>`;
    }).join('');
    const sourcesHtml = renderContextSources(cv.pack.sources);
    const nextPackMeta = cv.nextPack;
    return `<section class="session-done context-done"><div class="done-icon">${icon('check')}</div><span class="eyebrow">${esc(cv.eyebrow)}</span><h1>Practice complete.</h1><p>${score.correct} of ${score.total} answered right on the first attempt.${followUpSentence}${cv.saveFailed ? ' Your completion could not be saved right now, so your profile is unchanged.' : ' Saved to your learner profile under Practice in context. Your kanji stages and review dates are unchanged.'}</p><div class="result-cards"><div><strong>${score.correct}/${score.total}</strong><span>correct on first attempt</span></div><div><strong>${fu.attempted ? `${fu.correct}/${fu.attempted}` : 'None needed'}</strong><span>${fu.attempted ? 'understood on follow-up' : 'all right on first try'}</span></div><div><strong>${cv.pack.patterns.length}</strong><span>grammar patterns practiced</span></div></div><div class="context-recap-box" aria-label="Question breakdown"><span class="info-eyebrow">FIRST ATTEMPT &amp; FOLLOW-UP BREAKDOWN</span><ul class="context-recap-list">${recapRows}</ul></div><div class="context-done-actions"><button class="button primary" type="button" data-action="finish">Back to your dashboard ${icon('arrow')}</button>${nextPackMeta ? `<button class="button secondary" type="button" data-action="context-practice" data-pack="${esc(nextPackMeta.id)}">Open ${esc(nextPackMeta.title)} · ${esc(nextPackMeta.label)} ${icon('arrow')}</button>` : ''}<button class="button secondary" type="button" data-action="context-practice" data-pack="${esc(cv.pack.id)}">Practice again</button></div>${sourcesHtml}</section>`;
  }

  const pattern = cv.pattern;
  const activeQ = cv.activeQuestion;
  const sourcesHtml = renderContextSources(cv.pack.sources);
  const workedExample = cv.feedback?.workedExample;
  const workedExampleHtml = workedExample
    ? `<div class="context-worked-example" role="region" aria-label="Worked example"><span class="info-eyebrow">WORKED EXAMPLE · <span lang="ja">${esc(pattern.pattern)}</span></span><p class="context-worked-jp" lang="ja">${esc(workedExample.japanese)}</p>${workedExample.reading ? `<p class="context-reading" lang="ja">${esc(workedExample.reading)}</p>` : ''}<p class="context-worked-en">${esc(workedExample.englishText)}</p><p class="context-worked-breakdown">${esc(workedExample.breakdown)}</p></div>`
    : '';

  const promptBodyHtml = cv.dialogue
    ? `<div class="context-dialogue" lang="ja" role="group" aria-label="${esc(activeQ.japanese)}">${cv.dialogue.map((turn) => {
        const tokensHtml = turn.tokens.length ? renderContextTokens(turn.tokens) : esc(turn.japanese);
        const turnReadingHtml = turn.reading
          ? `<p class="context-reading context-dialogue-reading" lang="ja">${esc(turn.reading)}</p>`
          : '';
        return `<div class="context-dialogue-turn" data-speaker="${esc(turn.speaker)}"><span class="context-speaker-label" aria-label="Speaker ${esc(turn.speaker)}">${esc(turn.speaker)}:</span><div class="context-dialogue-content"><div class="context-sentence-jp context-dialogue-jp">${tokensHtml}</div>${turnReadingHtml}</div></div>`;
      }).join('')}</div>`
    : `<p class="context-sentence-jp" lang="ja" aria-label="${esc(activeQ.japanese)}">${cv.tokens ? renderContextTokens(cv.tokens) : esc(activeQ.japanese)}</p>`;

  const activeWord = cv.wordHelp?.activeWord;
  const wordHelpTrayHtml = cv.wordHelp?.available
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

  const linkedSubjectsHtml = pattern.linkedSubjects.length
    ? `<div class="context-subjects-row"><span class="info-eyebrow">FAMILIAR LEVEL 1 SUBJECTS</span><div class="component-list">${pattern.linkedSubjects.map((subj) => `<button type="button" class="component-chip ${subj.type}" data-action="view-subject" data-item="${esc(subj.id)}" title="${esc(subj.meaning)} (${subj.type})"><b>${glyph(subj, '', { resolveImage })}</b><span class="component-name"><strong>${esc(subj.meaning)}</strong><small>${subj.type}</small></span></button>`).join('')}</div></div>`
    : '';

  return `<section class="session-header"><div class="session-header-left"><button class="text-button" type="button" data-action="exit-session">${icon('back')} Dashboard</button></div><span>Practice in context <b>·</b> ${esc(cv.pack.label)} <b>·</b> Question ${cv.position + 1} of ${cv.totalQuestions}${cv.inFollowUp ? ' (Follow-up)' : ''}</span></section><div class="session-progress" role="progressbar" aria-label="Practice progress" aria-valuenow="${cv.resolvedCount}" aria-valuemin="0" aria-valuemax="${cv.totalQuestions}"><span style="width:${cv.progressPct}%"></span></div><div class="context-card"><section class="context-pattern-box" aria-labelledby="context-pattern-heading"><div class="context-pattern-head"><span class="eyebrow">PATTERN ${pattern.index + 1} OF ${pattern.total} · ${esc(cv.pack.title.toUpperCase())}</span><span class="context-pack-badge">${esc(cv.pack.label)}</span></div><h2 id="context-pattern-heading" class="context-pattern-title"><span lang="ja">${esc(pattern.pattern)}</span> <small>— ${esc(pattern.gloss)}</small></h2><p class="context-pattern-summary">${esc(pattern.summary)}${pattern.readingNote ? ` <span class="context-reading-note">${esc(pattern.readingNote)}</span>` : ''}</p><div class="context-examples" aria-label="Pattern examples">${pattern.examples.map((ex, idx) => `<div class="context-example-item"><span class="context-example-num">Ex ${idx + 1}</span><div class="context-example-body"><p class="context-example-jp" lang="ja">${esc(ex.japanese)}</p>${ex.reading ? `<p class="context-reading" lang="ja">${esc(ex.reading)}</p>` : ''}<p class="context-example-en">${esc(ex.english)}</p>${ex.gloss ? `<small class="context-gloss">Glosses: ${esc(ex.gloss)}</small>` : ''}</div></div>`).join('')}</div>${linkedSubjectsHtml}</section><section class="context-question-box ${cv.inFollowUp ? 'is-followup' : ''}" aria-labelledby="context-question-heading"><div class="context-question-top"><span class="eyebrow">${cv.eyebrow}</span><button type="button" class="button secondary context-reading-btn" data-action="toggle-context-reading" aria-pressed="${Boolean(cv.showReading)}">${icon(cv.showReading ? 'eyeOff' : 'eye')} <span>${cv.showReading ? 'Hide reading' : 'Show reading'}</span></button></div><h1 id="context-question-heading">${esc(activeQ.prompt)}</h1><div class="context-prompt-sentence">${promptBodyHtml}${wordHelpTrayHtml}${cv.targetMeaningText ? `<p class="context-target-meaning">${esc(cv.targetMeaningText)}</p>` : ''}${cv.reading ? `<p class="context-reading" lang="ja">${esc(cv.reading)}</p>` : ''}${activeQ.gloss ? `<p class="context-gloss">Glosses: ${esc(activeQ.gloss)}</p>` : ''}</div><div class="context-choices" role="group" aria-labelledby="context-question-heading">${cv.choices.map((c) => `<button type="button" class="context-choice ${c.stateClass}" data-context-choice="${esc(c.id)}" ${c.disabled ? 'disabled' : ''} aria-pressed="${c.isSelected}"><span class="context-choice-letter">${esc(c.id)}</span><span class="context-choice-text" ${c.lang === 'ja' ? 'lang="ja"' : ''}>${esc(c.text)}</span></button>`).join('')}</div>${cv.feedback ? `<div class="answer-feedback context-feedback ${cv.feedback.correct ? 'correct' : 'incorrect'}" role="status"><strong>${cv.feedback.correct ? `Choice ${esc(cv.feedback.choiceId)} is correct` : `Why Choice ${esc(cv.feedback.choiceId)} doesn’t work`}</strong><span>${esc(cv.feedback.explanation)}</span></div>` : ''}${workedExampleHtml}${cv.canStartFollowUp ? `<button type="button" class="button primary full-width context-next-btn" data-action="start-context-followup">Try follow-up question ${icon('arrow')}</button>` : ''}${cv.canAdvance ? `<button type="button" class="button primary full-width context-next-btn" data-action="next-context-question">${esc(cv.nextActionLabel)} ${icon('arrow')}</button>` : ''}${sourcesHtml}</section></div><p class="session-footnote">First-attempt answers and follow-up questions are recorded separately so you can see both what you missed and what you understood afterward. Completing, missing, or leaving a question never changes your kanji stages or review dates.</p>`;
}
