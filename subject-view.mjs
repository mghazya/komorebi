/**
 * Pure, DOM-free Subject View renderer.
 * Formats the Learning Engine's subjectInfo projection and explicit adapters
 * into HTML strings for Subject detail/Lesson views and the quiz "Item Info" drawer.
 */

import { subjectInfo } from './engine.mjs';

/** Escape HTML special characters for safe template interpolation. */
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[c]));

const READING_COLUMNS = [
  ['onyomi', 'On’yomi'],
  ['kunyomi', 'Kun’yomi'],
  ['nanori', 'Nanori'],
];

/** Render the 3-column kanji reading grid with the primary Reading Category highlighted. */
export function renderKanjiReadings(kanjiReadings, { esc: escFn = esc } = {}) {
  if (!kanjiReadings) return '';
  const { primaryType } = kanjiReadings;

  const columns = READING_COLUMNS.map(([key, title]) => {
    const list = kanjiReadings[key] || [];
    return `
    <div class="reading-column ${primaryType === key ? 'is-primary' : ''}">
      <span class="reading-column-title">${title}</span>
      <p class="reading-column-items ${!list.length ? 'is-none' : ''}" lang="ja">${list.length ? escFn(list.join(', ')) : 'None'}</p>
    </div>`;
  }).join('');

  return `<div class="kanji-readings-grid">${columns}
  </div>`;
}

const defaultGlyph = (subject) => (subject?.character ? `<span lang="ja">${esc(subject.character)}</span>` : '');

export function renderSubjectChip(subject, { glyph = defaultGlyph, esc: escFn = esc } = {}) {
  const chipType = escFn(subject.type);
  const chipName = escFn(subject.meaning || '');
  const chipGlyph = glyph(subject, '');
  return `<button type="button" class="component-chip ${chipType}" data-action="view-subject" data-item="${escFn(subject.id)}" title="${chipName} (${chipType})">
          <b>${chipGlyph}</b>
          <span class="component-name">
            <strong>${chipName}</strong>
            <small>${chipType}</small>
          </span>
        </button>`;
}

/** Render clickable building-block chips, falling back cleanly for unresolved Subjects. */
export function renderBuildingBlocks(components, { resolveSubject, glyph = defaultGlyph, esc: escFn = esc } = {}) {
  if (!components?.length) return '';

  const chips = components.map((c) => {
    const comp = resolveSubject?.(c.id);
    const compType = comp?.type || c.fallbackType || (c.id?.startsWith('radical:') ? 'radical' : 'kanji');
    const chipSubject = comp
      ? { ...comp, type: compType }
      : { id: c.id, type: compType, meaning: c.name || '', character: c.character };
    const chipGlyph = comp ? glyph : (s) => (s.character ? `<span lang="ja">${escFn(s.character)}</span>` : '');
    return renderSubjectChip(chipSubject, { glyph: chipGlyph, esc: escFn });
  }).join('');

  return `<section class="info-section">
    <span class="eyebrow info-eyebrow">BUILDING BLOCKS</span>
    <div class="component-list">
      ${chips}
    </div>
  </section>`;
}

/** Validate and normalize an external http/https URL without requiring a browser window global. */
export const safeHref = (url) => {
  if (!url || typeof url !== 'string') return '';
  try {
    const parsed = new URL(url);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') ? parsed.href : '';
  } catch {
    return '';
  }
};

function renderMeaningSection(meaningSection, isDrawer, esc) {
  if (!meaningSection) return '';
  const { meanings, mnemonic } = meaningSection;
  if (isDrawer) {
    return `<section class="info-section">
      <span class="info-eyebrow">MEANINGS</span>
      <div class="info-text">${esc(meanings.join(', '))}</div>
      ${mnemonic ? `<p class="info-mnemonic"><strong>Mnemonic:</strong> ${esc(mnemonic)}</p>` : ''}
    </section>`;
  }
  return `<section><span class="eyebrow">MEANING</span><h3>${esc(meanings.join(' · '))}</h3><p>${esc(mnemonic)}</p></section>`;
}

function renderReadingSection(readingSection, isDrawer, esc) {
  if (!readingSection) return '';
  const { isKanji, kanjiReadings, readings, mnemonic, otherReadings } = readingSection;
  const heading = isKanji ? 'READINGS' : 'READING';
  const primaryHtml = isKanji && kanjiReadings
    ? renderKanjiReadings(kanjiReadings, { esc })
    : (isDrawer
      ? `<div class="info-text" lang="ja">${esc(readings.join(' ・ '))}</div>`
      : `<h3 lang="ja">${esc(readings.join(' ・ '))}</h3>`);
  const otherReadingsHtml = !isKanji && otherReadings?.length
    ? `<p class="${isDrawer ? 'info-small' : 'small-note'}">Other readings: <span lang="ja">${esc(otherReadings.join(' ・ '))}</span>${isDrawer ? '' : '.'}</p>`
    : '';

  if (isDrawer) {
    return `<section class="info-section">
      <span class="info-eyebrow">${heading}</span>
      ${primaryHtml}
      ${mnemonic ? `<p class="info-mnemonic"><strong>Mnemonic:</strong> ${esc(mnemonic)}</p>` : ''}
      ${otherReadingsHtml}
    </section>`;
  }

  return `<section><span class="eyebrow">${heading}</span>${primaryHtml}<p>${esc(mnemonic)}</p>${otherReadingsHtml}</section>`;
}

function renderSentencesSection(sentences, isDrawer, esc) {
  if (!sentences?.length) return '';
  const itemClass = isDrawer ? 'info-sentence' : 'sentence';
  const sentenceItems = sentences
    .map((s) => `<div class="${itemClass}"><p lang="ja">${esc(s.japanese)}</p><small>${esc(s.english)}</small></div>`)
    .join('');

  if (isDrawer) {
    return `<section class="info-section">
      <span class="info-eyebrow">CONTEXT</span>
      <div class="info-sentences-list">
        ${sentenceItems}
      </div>
    </section>`;
  }
  return `<section><span class="eyebrow">IN CONTEXT</span>${sentenceItems}</section>`;
}

function renderSourceLink(sourceUrl, isDrawer, safeHref, esc) {
  const href = sourceUrl ? safeHref(sourceUrl) : '';
  if (!href) return '';
  const anchor = `<a class="source-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">View the original on WaniKani ↗</a>`;
  return isDrawer ? `<div class="info-section info-source-section">${anchor}</div>` : anchor;
}

/**
 * Render shared Subject sections (Meaning, Readings, Building Blocks, Context Sentences, Source Link).
 * Supports both 'detail' (modal / Lesson card) and 'drawer' (quiz Item Info) CSS modes.
 */
export function renderSubjectSections(info, {
  mode = 'detail',
  resolveSubject,
  glyph = defaultGlyph,
  esc: escFn = esc,
  safeHref: safeHrefFn = safeHref,
  trailingHtml = '',
} = {}) {
  if (!info) return '';
  const isDrawer = mode === 'drawer';

  return [
    renderMeaningSection(info.meaningSection, isDrawer, escFn),
    renderReadingSection(info.readingSection, isDrawer, escFn),
    renderBuildingBlocks(info.components, { resolveSubject, glyph, esc: escFn }),
    renderSentencesSection(info.sentences, isDrawer, escFn),
    trailingHtml,
    renderSourceLink(info.sourceUrl, isDrawer, safeHrefFn, escFn),
  ].join('');
}

/** Return the clamped 1–4 glyph character count for a Subject. */
export const glyphLength = (subject) => Math.min(4, Math.max(1, Array.from(subject?.character || '').length || 1));

/** Return the CSS character-length class for a Subject's glyph. */
export const charLenClass = (subject) => `char-len-${glyphLength(subject)}`;
const defaultFormatDate = (ts) => new Date(ts).toISOString();

function renderStatusSection(info, status, resolveSubject, formatDate, esc) {
  if (!status) return '';
  const heading = status.state === 'locked'
    ? 'Not unlocked yet'
    : status.state === 'lesson'
      ? 'Ready for your lessons'
      : esc(status.stageName);

  let body;
  if (status.state === 'locked') {
    body = status.unmetDependencies?.length
      ? `First reach Guru with: ${status.unmetDependencies.map((id) => {
          const dep = resolveSubject?.(id);
          return esc(dep ? `${dep.meaning} (Level ${dep.level})` : id);
        }).join(', ')}.`
      : `Opens when you reach Level ${esc(info.level)}.`;
  } else {
    body = status.availableAt
      ? `Next review: ${esc(formatDate(status.availableAt))}`
      : 'Every small step counts.';
  }

  return `<section class="subject-status"><strong>${heading}</strong><p>${body}</p></section>`;
}

function renderKnowActions(info, context, canMarkKnown, esc) {
  if (!canMarkKnown) return '';
  const note = context === 'lesson'
    ? ''
    : '<p class="small-note">Skips early Apprentice waits. Sets Guru I so dependents unlock; light reviews stay on the schedule.</p>';
  return `<div class="know-actions"><button class="button secondary full-width" type="button" data-action="mark-known" data-item="${esc(info.id)}">Already know this · mark Guru</button>${note}</div>`;
}

/** Render the full Subject banner and detail sections for modal or Lesson views. */
export function renderSubjectDetails(subject, {
  context = 'detail',
  status = null,
  canMarkKnown = false,
  resolveSubject,
  glyph = defaultGlyph,
  esc: escFn = esc,
  safeHref: safeHrefFn = safeHref,
  formatDate = defaultFormatDate,
} = {}) {
  const info = subjectInfo(subject);
  if (!info) return '';
  const charLengthClass = charLenClass(subject);

  const banner = `<div class="subject-banner ${escFn(info.type)} ${charLengthClass}"><span class="subject-kind">${escFn(info.type)} <span>•</span> LEVEL ${escFn(info.level)}</span><div class="big-character ${charLengthClass}">${glyph(subject, `${subject.meaning} radical`)}</div><h2>${escFn(info.meaning)}</h2>${info.readings.length ? `<p class="banner-reading" lang="ja">${escFn(info.readings.join(' ・ '))}</p>` : ''}</div>`;

  const trailingHtml = [
    context === 'detail' ? renderStatusSection(info, status, resolveSubject, formatDate, escFn) : '',
    renderKnowActions(info, context, canMarkKnown, escFn),
  ].join('');

  const content = renderSubjectSections(info, {
    mode: 'detail',
    resolveSubject,
    glyph,
    esc: escFn,
    safeHref: safeHrefFn,
    trailingHtml,
  });

  return `${banner}<div class="subject-content">${content}</div>`;
}

const defaultIcon = () => '';

/** Render the collapsible quiz "Item Info" toggle button and drawer from studyView.subjectInfo. */
export function renderSubjectInfoDrawer(studyView, {
  resolveSubject,
  glyph = defaultGlyph,
  esc: escFn = esc,
  safeHref: safeHrefFn = safeHref,
  icon = defaultIcon,
} = {}) {
  if (!studyView?.canShowInfo || !studyView?.subjectInfo) return '';
  const open = Boolean(studyView.infoOpen);

  return `
  <div class="info-toggle-row">
    <button type="button" class="info-toggle-btn" data-action="toggle-info">
      ${icon(open ? 'eyeOff' : 'eye')}
      <span>${open ? 'Hide Item Info' : 'Item Info'}</span>
      <span class="info-toggle-chevron">${open ? '▲' : '▼'}</span>
    </button>
  </div>
  ${open ? `<div class="collapsed-item-info">${renderSubjectSections(studyView.subjectInfo, {
    mode: 'drawer',
    resolveSubject,
    glyph,
    esc: escFn,
    safeHref: safeHrefFn,
  })}</div>` : ''}
 `;
}
