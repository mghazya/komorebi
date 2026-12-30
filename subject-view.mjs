/**
 * Pure, DOM-free Subject View renderer.
 * Formats the Learning Engine's subjectInfo projection and explicit adapters
 * into HTML strings for Subject detail/Lesson views and the quiz "Item Info" drawer.
 */

import { readingsOf, subjectInfo } from './engine.mjs';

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

/** Render the dedicated Radical Combination component for Kanji (`[一] Ground + [勹] Prison`). */
export function renderRadicalCombination(components, { resolveSubject, glyph = defaultGlyph, esc: escFn = esc } = {}) {
  if (!components?.length) return '';

  const items = components.map((c) => {
    const comp = resolveSubject?.(c.id);
    const chipSubject = comp
      ? { ...comp, type: 'radical' }
      : { id: c.id, type: 'radical', meaning: c.name || '', character: c.character };
    const chipName = escFn(chipSubject.meaning || '');
    const chipGlyph = comp
      ? glyph(chipSubject, '')
      : (chipSubject.character ? `<span lang="ja">${escFn(chipSubject.character)}</span>` : '');
    return `<button type="button" class="radical-combo-item" data-action="view-subject" data-item="${escFn(chipSubject.id)}" title="${chipName} (radical)">
      <span class="radical-combo-badge radical">${chipGlyph}</span>
      <span class="radical-combo-name">${chipName}</span>
    </button>`;
  }).join('<span class="radical-combo-plus" aria-hidden="true">+</span>');

  return `<section class="info-section radical-combination-section">
    <span class="eyebrow info-eyebrow">RADICAL COMBINATION</span>
    <div class="radical-combination-list">
      ${items}
    </div>
  </section>`;
}

/** Render the dedicated Kanji Composition cards for Vocabulary (kanji tile + primary reading + meaning). */
export function renderKanjiComposition(components, { resolveSubject, glyph = defaultGlyph, esc: escFn = esc } = {}) {
  if (!components?.length) return '';

  const cards = components.map((c) => {
    const comp = resolveSubject?.(c.id);
    const chipSubject = comp
      ? { ...comp, type: 'kanji' }
      : { id: c.id, type: 'kanji', meaning: c.name || '', character: c.character };
    const chipName = escFn(chipSubject.meaning || '');
    const chipGlyph = comp
      ? glyph(chipSubject, '')
      : (chipSubject.character ? `<span lang="ja">${escFn(chipSubject.character)}</span>` : '');
    const primaryReading = comp ? (readingsOf(comp)[0] || '') : '';
    return `<button type="button" class="kanji-comp-card" data-action="view-subject" data-item="${escFn(chipSubject.id)}" title="${chipName} (kanji)">
      <span class="kanji-comp-badge kanji">${chipGlyph}</span>
      ${primaryReading ? `<span class="kanji-comp-reading" lang="ja">${escFn(primaryReading)}</span>` : ''}
      <span class="kanji-comp-meaning">${chipName}</span>
    </button>`;
  }).join('');

  return `<section class="info-section kanji-composition-section">
    <span class="eyebrow info-eyebrow">KANJI COMPOSITION</span>
    <div class="kanji-composition-grid">
      ${cards}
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

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function normalizeMnemonicSpacing(text) {
  return String(text ?? '')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')');
}

/**
 * Safely format a mnemonic string with inline color-coded highlight chips.
 * - Meaning mnemonics highlight Primary/Alternative meanings and Component names.
 * - Reading mnemonics highlight taught kana readings.
 * Always HTML-escapes every text segment before inserting markup.
 */
export function highlightMnemonic(text, {
  kind = 'meaning',
  subjectType = 'kanji',
  meanings = [],
  components = [],
  readings = [],
  resolveSubject,
  esc: escFn = esc,
} = {}) {
  const cleaned = normalizeMnemonicSpacing(text);
  if (!cleaned) return '';

  if (kind === 'reading') {
    const uniqueReadings = [...new Set(
      (readings || []).map((r) => String(r || '').trim()).filter(Boolean)
    )].sort((a, b) => b.length - a.length);
    if (!uniqueReadings.length) return escFn(cleaned);

    const re = new RegExp(`(?:${uniqueReadings.map(escapeRegex).join('|')})`, 'g');
    let out = '';
    let last = 0;
    for (const m of cleaned.matchAll(re)) {
      if (m.index > last) out += escFn(cleaned.slice(last, m.index));
      out += `<mark class="hl-chip hl-reading" lang="ja">${escFn(m[0])}</mark>`;
      last = m.index + m[0].length;
    }
    if (last < cleaned.length) out += escFn(cleaned.slice(last));
    return out;
  }

  const termToClass = new Map();
  for (const c of components || []) {
    const resolved = resolveSubject?.(c.id);
    const name = String(resolved?.meaning || c?.name || '').trim();
    if (!name) continue;
    const compType = resolved?.type || c?.fallbackType || (c?.id?.startsWith('radical:') ? 'radical' : 'kanji');
    termToClass.set(name.toLowerCase(), `hl-${compType}`);
  }
  const selfClass = `hl-${subjectType || 'kanji'}`;
  for (const m of meanings || []) {
    const term = String(m || '').trim();
    if (term) termToClass.set(term.toLowerCase(), selfClass);
  }

  const terms = [...termToClass.keys()].sort((a, b) => b.length - a.length);
  if (!terms.length) return escFn(cleaned);

  const re = new RegExp(`\\b(?:${terms.map(escapeRegex).join('|')})\\b`, 'gi');
  let out = '';
  let last = 0;
  for (const m of cleaned.matchAll(re)) {
    if (m.index > last) out += escFn(cleaned.slice(last, m.index));
    const cls = termToClass.get(m[0].toLowerCase()) || selfClass;
    out += `<mark class="hl-chip ${cls}">${escFn(m[0])}</mark>`;
    last = m.index + m[0].length;
  }
  if (last < cleaned.length) out += escFn(cleaned.slice(last));
  return out;
}

function renderFoldableDrawerSection(sectionKey, heading, bodyHtml, open) {
  return `<details class="info-section info-fold" data-info-section="${sectionKey}"${open ? ' open' : ''}>
    <summary class="info-fold-summary">
      <span class="info-eyebrow">${heading}</span>
      <span class="info-fold-chevron" aria-hidden="true"></span>
    </summary>
    <div class="info-fold-body">${bodyHtml}</div>
  </details>`;
}

function renderMeaningSection(meaningSection, isDrawer, escFn, { open = true, info = null, resolveSubject } = {}) {
  if (!meaningSection) return '';
  const { meanings = [], mnemonic } = meaningSection;
  const primary = meanings[0] || '';
  const alternatives = meanings.slice(1);
  const metaRows = `<div class="meaning-meta-rows">
    ${primary ? `<div class="meaning-meta-row"><span class="meaning-meta-label">Primary</span><strong class="meaning-meta-value">${escFn(primary)}</strong></div>` : ''}
    ${alternatives.length ? `<div class="meaning-meta-row"><span class="meaning-meta-label">Alternative</span><span class="meaning-meta-value">${escFn(alternatives.join(', '))}</span></div>` : ''}
  </div>`;

  const highlightedMnemonic = mnemonic
    ? highlightMnemonic(mnemonic, {
        kind: 'meaning',
        subjectType: info?.type || 'kanji',
        meanings,
        components: info?.components || [],
        resolveSubject,
        esc: escFn,
      })
    : '';

  if (isDrawer) {
    const body = `${metaRows}${highlightedMnemonic ? `<p class="info-mnemonic">${highlightedMnemonic}</p>` : ''}`;
    return renderFoldableDrawerSection('meaning', 'MEANINGS', body, open);
  }
  return `<section class="detail-section"><span class="eyebrow">MEANING</span>${metaRows}${highlightedMnemonic ? `<p class="detail-mnemonic">${highlightedMnemonic}</p>` : ''}</section>`;
}

function renderReadingSection(readingSection, isDrawer, escFn, { open = true } = {}) {
  if (!readingSection) return '';
  const { isKanji, kanjiReadings, readings, mnemonic, otherReadings } = readingSection;
  const heading = isKanji ? 'READINGS' : 'READING';
  const primaryHtml = isKanji && kanjiReadings
    ? renderKanjiReadings(kanjiReadings, { esc: escFn })
    : (isDrawer
      ? `<div class="info-text" lang="ja">${escFn(readings.join(' ・ '))}</div>`
      : `<h3 lang="ja">${escFn(readings.join(' ・ '))}</h3>`);
  const otherReadingsHtml = !isKanji && otherReadings?.length
    ? `<p class="${isDrawer ? 'info-small' : 'small-note'}">Other readings: <span lang="ja">${escFn(otherReadings.join(' ・ '))}</span>${isDrawer ? '' : '.'}</p>`
    : '';
  const highlightedMnemonic = mnemonic
    ? highlightMnemonic(mnemonic, { kind: 'reading', readings, esc: escFn })
    : '';

  if (isDrawer) {
    const body = `${primaryHtml}${highlightedMnemonic ? `<p class="info-mnemonic">${highlightedMnemonic}</p>` : ''}${otherReadingsHtml}`;
    return renderFoldableDrawerSection('reading', heading, body, open);
  }

  return `<section class="detail-section"><span class="eyebrow">${heading}</span>${primaryHtml}${highlightedMnemonic ? `<p class="detail-mnemonic">${highlightedMnemonic}</p>` : ''}${otherReadingsHtml}</section>`;
}

function renderContextSection(info, isDrawer, escFn, { open = true } = {}) {
  const ctx = info.context || (info.sentences?.length ? { patterns: [], sentences: info.sentences } : null);
  const patterns = ctx?.patterns || [];
  const sentences = ctx?.sentences || [];
  if (!patterns.length && !sentences.length) return '';

  const patternsHtml = patterns.length
    ? `<div class="vocab-patterns">
        <div class="vocab-patterns-nav">
          <span class="vocab-subhead">Patterns of Use</span>
          <div class="vocab-pattern-tabs" role="tablist" aria-label="Patterns of use">
            ${patterns.map((p, idx) => `<button type="button" role="tab" class="vocab-pattern-tab${idx === 0 ? ' is-active' : ''}" data-pattern-tab="${idx}" aria-selected="${idx === 0 ? 'true' : 'false'}" lang="ja">${escFn(p.pattern)}</button>`).join('')}
          </div>
        </div>
        <div class="vocab-patterns-content">
          <span class="vocab-subhead">Common Word Combinations</span>
          ${patterns.map((p, idx) => `<div class="vocab-pattern-panel" role="tabpanel" data-pattern-panel="${idx}"${idx === 0 ? '' : ' hidden'}>
            ${p.items.map((item) => `<div class="vocab-combo-item"><p lang="ja">${escFn(item.japanese)}</p><small>${escFn(item.english)}</small></div>`).join('')}
          </div>`).join('')}
        </div>
      </div>`
    : '';

  const sentencesHtml = sentences.length
    ? `<div class="vocab-sentences-block">
        ${patterns.length || !isDrawer ? '<span class="vocab-subhead">Context Sentences</span>' : ''}
        <div class="vocab-sentences-list">
          ${sentences.map((s) => `<div class="vocab-sentence-item"><p lang="ja">${escFn(s.japanese)}</p><small>${escFn(s.english)}</small></div>`).join('')}
        </div>
      </div>`
    : '';

  const body = `${patternsHtml}${sentencesHtml}`;
  if (isDrawer) {
    return renderFoldableDrawerSection('context', 'CONTEXT', body, open);
  }
  return `<section class="detail-section vocab-context-section"><span class="eyebrow">CONTEXT</span>${body}</section>`;
}

function renderSourceLink(sourceUrl, isDrawer, safeHrefFn, escFn) {
  const href = sourceUrl ? safeHrefFn(sourceUrl) : '';
  if (!href) return '';
  const anchor = `<a class="source-link" href="${escFn(href)}" target="_blank" rel="noopener noreferrer">View the original on WaniKani ↗</a>`;
  return isDrawer ? `<div class="info-section info-source-section">${anchor}</div>` : anchor;
}

/**
 * Render shared Subject sections with subject-specific composition placement:
 * - Kanji: Radical Combination (top) -> Meaning -> Readings
 * - Vocabulary: Meaning -> Reading -> Context -> Kanji Composition (bottom)
 * - Radical: Meaning
 * Supports both 'detail' (modal / Lesson card) and 'drawer' (foldable quiz Item Info) CSS modes.
 */
export function renderSubjectSections(info, {
  mode = 'detail',
  resolveSubject,
  glyph = defaultGlyph,
  esc: escFn = esc,
  safeHref: safeHrefFn = safeHref,
  trailingHtml = '',
  expanded = null,
} = {}) {
  if (!info) return '';
  const isDrawer = mode === 'drawer';
  const meaningOpen = expanded?.meaning ?? true;
  const readingOpen = expanded?.reading ?? true;
  const contextOpen = expanded?.context ?? meaningOpen;

  const topComposition = info.type === 'kanji'
    ? renderRadicalCombination(info.components, { resolveSubject, glyph, esc: escFn })
    : '';
  const bottomComposition = info.type === 'vocabulary'
    ? renderKanjiComposition(info.components, { resolveSubject, glyph, esc: escFn })
    : (info.type !== 'kanji' && info.components?.length
      ? renderBuildingBlocks(info.components, { resolveSubject, glyph, esc: escFn })
      : '');

  return [
    topComposition,
    renderMeaningSection(info.meaningSection, isDrawer, escFn, { open: meaningOpen, info, resolveSubject }),
    renderReadingSection(info.readingSection, isDrawer, escFn, { open: readingOpen }),
    renderContextSection(info, isDrawer, escFn, { open: contextOpen }),
    bottomComposition,
    trailingHtml,
    renderSourceLink(info.sourceUrl, isDrawer, safeHrefFn, escFn),
  ].join('');
}

/** Return the clamped 1–4 glyph character count for a Subject. */
export const glyphLength = (subject) => Math.min(4, Math.max(1, Array.from(subject?.character || '').length || 1));

/** Return the CSS character-length class for a Subject's glyph. */
export const charLenClass = (subject) => `char-len-${glyphLength(subject)}`;
const defaultFormatDate = (ts) => new Date(ts).toISOString();

function renderStatusSection(info, status, resolveSubject, formatDate, escFn) {
  if (!status) return '';
  const heading = status.state === 'locked'
    ? 'Not unlocked yet'
    : status.state === 'lesson'
      ? 'Ready for your lessons'
      : escFn(status.stageName);

  let body;
  if (status.state === 'locked') {
    body = status.unmetDependencies?.length
      ? `First reach Guru with: ${status.unmetDependencies.map((id) => {
          const dep = resolveSubject?.(id);
          return escFn(dep ? `${dep.meaning} (Level ${dep.level})` : id);
        }).join(', ')}.`
      : `Opens when you reach Level ${escFn(info.level)}.`;
  } else {
    body = status.availableAt
      ? `Next review: ${escFn(formatDate(status.availableAt))}`
      : 'Every small step counts.';
  }

  return `<section class="subject-status"><strong>${heading}</strong><p>${body}</p></section>`;
}

function renderKnowActions(info, context, canMarkKnown, escFn) {
  if (!canMarkKnown) return '';
  const note = context === 'lesson'
    ? ''
    : '<p class="small-note">Skips early Apprentice waits. Sets Guru I so dependents unlock; light reviews stay on the schedule.</p>';
  return `<div class="know-actions"><button class="button secondary full-width" type="button" data-action="mark-known" data-item="${escFn(info.id)}">Already know this · mark Guru</button>${note}</div>`;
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
  const expanded = studyView.revealable
    ? {
        meaning: Boolean(studyView.revealable.meaning),
        reading: Boolean(studyView.revealable.reading),
        context: Boolean(studyView.revealable.meaning),
      }
    : null;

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
    expanded,
  })}</div>` : ''}
 `;
}
