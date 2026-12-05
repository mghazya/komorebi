import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  renderKanjiReadings,
  renderBuildingBlocks,
  renderSubjectSections,
  renderSubjectDetails,
  renderSubjectInfoDrawer,
} from '../subject-view.mjs';
import { subjectInfo } from '../engine.mjs';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[c]));

test('renderKanjiReadings renders 3-column grid with primaryType highlight and None for empty columns', () => {
  const onHtml = renderKanjiReadings({
    onyomi: ['いち', 'いつ'],
    kunyomi: ['ひと'],
    nanori: [],
    primaryType: 'onyomi',
  }, { esc });

  assert.match(onHtml, /<div class="kanji-readings-grid">/);
  assert.match(onHtml, /<div class="reading-column is-primary">\s*<span class="reading-column-title">On’yomi<\/span>\s*<p class="reading-column-items " lang="ja">いち, いつ<\/p>/);
  assert.match(onHtml, /<div class="reading-column ">\s*<span class="reading-column-title">Kun’yomi<\/span>\s*<p class="reading-column-items " lang="ja">ひと<\/p>/);
  assert.match(onHtml, /<div class="reading-column ">\s*<span class="reading-column-title">Nanori<\/span>\s*<p class="reading-column-items is-none" lang="ja">None<\/p>/);

  const kunHtml = renderKanjiReadings({
    onyomi: [],
    kunyomi: ['かわ'],
    nanori: [],
    primaryType: 'kunyomi',
  }, { esc });
  assert.match(kunHtml, /reading-column is-primary[\s\S]*Kun’yomi/);

  const nanoriHtml = renderKanjiReadings({
    onyomi: ['き'],
    kunyomi: [],
    nanori: ['のぞみ', 'まれ'],
    primaryType: 'nanori',
  }, { esc });
  assert.match(nanoriHtml, /reading-column is-primary[\s\S]*Nanori/);
  assert.match(nanoriHtml, /のぞみ, まれ/);

  assert.equal(renderKanjiReadings(null, { esc }), '');
});

test('renderBuildingBlocks renders resolved and unresolved component chips', () => {
  const ground = { id: 'radical:ground', type: 'radical', character: '一', meaning: 'Ground' };
  const resolveSubject = (id) => (id === 'radical:ground' ? ground : null);
  const glyph = (item) => (item.character ? `<span class="custom-glyph">${esc(item.character)}</span>` : '');

  const html = renderBuildingBlocks([
    { id: 'radical:ground', name: 'Fallback Ground', character: '一', fallbackType: 'radical' },
    { id: 'kanji:unloaded', name: 'Mountain', character: '山', fallbackType: 'kanji' },
  ], { resolveSubject, glyph, esc });

  assert.match(html, /<section class="info-section">/);
  assert.match(html, /<span class="eyebrow info-eyebrow">BUILDING BLOCKS<\/span>/);
  assert.match(html, /class="component-chip radical" data-action="view-subject" data-item="radical:ground" title="Ground \(radical\)"/);
  assert.match(html, /<b><span class="custom-glyph">一<\/span><\/b>/);
  assert.match(html, /<strong>Ground<\/strong>\s*<small>radical<\/small>/);

  assert.match(html, /class="component-chip kanji" data-action="view-subject" data-item="kanji:unloaded" title="Mountain \(kanji\)"/);
  assert.match(html, /<b><span lang="ja">山<\/span><\/b>/);
  assert.match(html, /<strong>Mountain<\/strong>\s*<small>kanji<\/small>/);

  assert.equal(renderBuildingBlocks([], { resolveSubject, glyph, esc }), '');
  assert.equal(renderBuildingBlocks(null, { resolveSubject, glyph, esc }), '');
});

const safeHref = (url) => {
  if (!url || typeof url !== 'string') return '';
  try {
    const p = new URL(url, 'https://komorebi.example');
    return (p.protocol === 'http:' || p.protocol === 'https:') ? p.href : '';
  } catch {
    return '';
  }
};

test('renderSubjectSections supports detail and drawer modes, unmapped kanji fallback, non-kanji otherReadings, and safeHref filtering', () => {
  const unmappedKanji = {
    id: 'kanji:unmapped',
    type: 'kanji',
    level: 50,
    character: '𠀋',
    meaning: 'Dragon',
    meanings: ['Dragon', 'Imperial'],
    meaningMnemonic: 'A mythical dragon.',
    readings: ['りゅう'],
    readingMnemonic: 'Ryu the dragon.',
    components: [{ id: 'radical:dragon', name: 'Dragon', character: '龍' }],
    sentences: [{ japanese: '龍が空を飛ぶ。', english: 'A dragon flies in the sky.' }],
    sourceUrl: 'https://www.wanikani.com/kanji/%E9%BE%8D',
  };
  const info = subjectInfo(unmappedKanji);
  assert.equal(info.readingSection.kanjiReadings, null);

  const detailHtml = renderSubjectSections(info, {
    mode: 'detail',
    resolveSubject: () => null,
    glyph: (item) => `<span>${esc(item.character)}</span>`,
    esc,
    safeHref,
  });
  assert.match(detailHtml, /<section><span class="eyebrow">MEANING<\/span><h3>Dragon · Imperial<\/h3><p>A mythical dragon\.<\/p><\/section>/);
  assert.match(detailHtml, /<section><span class="eyebrow">READINGS<\/span><h3 lang="ja">りゅう<\/h3><p>Ryu the dragon\.<\/p><\/section>/);
  assert.doesNotMatch(detailHtml, /kanji-readings-grid/);
  assert.match(detailHtml, /class="component-chip radical"/);
  assert.match(detailHtml, /<section><span class="eyebrow">IN CONTEXT<\/span><div class="sentence"><p lang="ja">龍が空を飛ぶ。<\/p><small>A dragon flies in the sky\.<\/small><\/div><\/section>/);
  assert.match(detailHtml, /^[\s\S]*<a class="source-link" href="https:\/\/www\.wanikani\.com\/kanji\/%E9%BE%8D"/);
  assert.doesNotMatch(detailHtml, /info-source-section/);

  const drawerHtml = renderSubjectSections(info, {
    mode: 'drawer',
    resolveSubject: () => null,
    glyph: (item) => `<span>${esc(item.character)}</span>`,
    esc,
    safeHref,
  });
  assert.match(drawerHtml, /<section class="info-section">\s*<span class="info-eyebrow">MEANINGS<\/span>\s*<div class="info-text">Dragon, Imperial<\/div>\s*<p class="info-mnemonic"><strong>Mnemonic:<\/strong> A mythical dragon\.<\/p>/);
  assert.match(drawerHtml, /<span class="info-eyebrow">READINGS<\/span>\s*<div class="info-text" lang="ja">りゅう<\/div>\s*<p class="info-mnemonic"><strong>Mnemonic:<\/strong> Ryu the dragon\.<\/p>/);
  assert.match(drawerHtml, /<span class="info-eyebrow">CONTEXT<\/span>\s*<div class="info-sentences-list">\s*<div class="info-sentence">/);
  assert.match(drawerHtml, /<div class="info-section info-source-section">\s*<a class="source-link"/);

  // Non-kanji otherReadings & unsafe sourceUrl filtering
  const vocabInfo = subjectInfo({
    id: 'vocab:大人',
    type: 'vocabulary',
    level: 1,
    character: '大人',
    meaning: 'Adult',
    readings: ['おとな'],
    otherReadings: ['たいじん'],
    readingMnemonic: 'Otona.',
    sourceUrl: 'javascript:alert(1)',
  });
  const vocabDetail = renderSubjectSections(vocabInfo, { mode: 'detail', esc, safeHref });
  assert.match(vocabDetail, /<p class="small-note">Other readings: <span lang="ja">たいじん<\/span>\.<\/p>/);
  assert.doesNotMatch(vocabDetail, /source-link/);
  assert.doesNotMatch(vocabDetail, /javascript:/);

  const vocabDrawer = renderSubjectSections(vocabInfo, { mode: 'drawer', esc, safeHref });
  assert.match(vocabDrawer, /<p class="info-small">Other readings: <span lang="ja">たいじん<\/span><\/p>/);
  assert.doesNotMatch(vocabDrawer, /source-link/);
});

test('renderSubjectDetails renders banner, kanji readings, status in detail context, mark-known action, and lesson context', () => {
  const mountain = {
    id: 'kanji:山',
    type: 'kanji',
    level: 1,
    character: '山',
    meaning: 'Mountain',
    meanings: ['Mountain'],
    meaningMnemonic: 'Three peaks.',
    readings: ['さん'],
    readingMnemonic: 'Mount San.',
    components: [{ id: 'radical:mountain', name: 'Mountain', character: '山' }],
    sentences: [{ japanese: '山が高い。', english: 'The mountain is tall.' }],
    sourceUrl: 'https://www.wanikani.com/kanji/%E5%B1%B1',
  };

  const detailHtml = renderSubjectDetails(mountain, {
    context: 'detail',
    status: {
      state: 'locked',
      stageName: 'Locked',
      unmetDependencies: ['radical:mountain'],
      availableAt: null,
    },
    canMarkKnown: true,
    resolveSubject: (id) => (id === 'radical:mountain' ? { id, type: 'radical', level: 1, character: '山', meaning: 'Mountain' } : null),
    glyph: (item, alt) => `<span alt="${esc(alt)}">${esc(item.character)}</span>`,
    esc,
    safeHref,
    formatDate: (ts) => `DATE(${ts})`,
  });

  assert.match(detailHtml, /<div class="subject-banner kanji char-len-1">/);
  assert.match(detailHtml, /<span class="subject-kind">kanji <span>•<\/span> LEVEL 1<\/span>/);
  assert.match(detailHtml, /<h2>Mountain<\/h2>/);
  assert.match(detailHtml, /<p class="banner-reading" lang="ja">さん<\/p>/);
  assert.match(detailHtml, /<div class="subject-content">/);
  assert.match(detailHtml, /kanji-readings-grid/);
  assert.match(detailHtml, /<section class="subject-status"><strong>Not unlocked yet<\/strong><p>First reach Guru with: Mountain \(Level 1\)\.<\/p><\/section>/);
  assert.match(detailHtml, /data-action="mark-known" data-item="kanji:山">Already know this · mark Guru<\/button>/);
  assert.match(detailHtml, /Skips early Apprentice waits\./);
  assert.match(detailHtml, /<a class="source-link" href="https:\/\/www\.wanikani\.com\/kanji\/%E5%B1%B1"/);

  const lessonHtml = renderSubjectDetails(mountain, {
    context: 'lesson',
    status: { state: 'lesson', stageName: 'Lesson', unmetDependencies: [], availableAt: null },
    canMarkKnown: true,
    esc,
    safeHref,
  });
  assert.doesNotMatch(lessonHtml, /subject-status/);
  assert.match(lessonHtml, /data-action="mark-known"/);
  assert.doesNotMatch(lessonHtml, /Skips early Apprentice waits\./);
});

test('renderSubjectInfoDrawer gates on canShowInfo, toggles infoOpen, respects partial revealability, and filters safeHref', () => {
  const mountain = {
    id: 'kanji:山',
    type: 'kanji',
    level: 1,
    character: '山',
    meaning: 'Mountain',
    meanings: ['Mountain'],
    meaningMnemonic: 'Three peaks.',
    readings: ['さん'],
    readingMnemonic: 'Mount San.',
    components: [{ id: 'radical:mountain', name: 'Mountain', character: '山' }],
    sentences: [{ japanese: '山が高い。', english: 'The mountain is tall.' }],
    sourceUrl: 'https://www.wanikani.com/kanji/%E5%B1%B1',
  };

  const adapters = {
    resolveSubject: () => null,
    glyph: (i) => `<span>${esc(i.character)}</span>`,
    esc,
    safeHref,
    icon: (name) => `<svg data-icon="${name}"></svg>`,
  };

  assert.equal(renderSubjectInfoDrawer({ canShowInfo: false, infoOpen: true, subjectInfo: subjectInfo(mountain) }, adapters), '');
  assert.equal(renderSubjectInfoDrawer({ canShowInfo: true, infoOpen: true, subjectInfo: null }, adapters), '');

  const closedHtml = renderSubjectInfoDrawer({
    canShowInfo: true,
    infoOpen: false,
    subjectInfo: subjectInfo(mountain, { revealMeaning: true, revealReading: false }),
  }, adapters);
  assert.match(closedHtml, /class="info-toggle-btn" data-action="toggle-info"/);
  assert.match(closedHtml, /data-icon="eye"/);
  assert.match(closedHtml, /<span>Item Info<\/span>/);
  assert.doesNotMatch(closedHtml, /collapsed-item-info/);

  const partialOpenHtml = renderSubjectInfoDrawer({
    canShowInfo: true,
    infoOpen: true,
    subjectInfo: subjectInfo(mountain, { revealMeaning: true, revealReading: false }),
  }, adapters);
  assert.match(partialOpenHtml, /data-icon="eyeOff"/);
  assert.match(partialOpenHtml, /<span>Hide Item Info<\/span>/);
  assert.match(partialOpenHtml, /<div class="collapsed-item-info">/);
  assert.match(partialOpenHtml, /MEANINGS/);
  assert.match(partialOpenHtml, /BUILDING BLOCKS/);
  assert.doesNotMatch(partialOpenHtml, /READINGS/);
  assert.doesNotMatch(partialOpenHtml, /CONTEXT/);

  const fullOpenUnsafeHtml = renderSubjectInfoDrawer({
    canShowInfo: true,
    infoOpen: true,
    subjectInfo: subjectInfo({ ...mountain, sourceUrl: 'data:text/html,evil' }, { revealMeaning: true, revealReading: true }),
  }, adapters);
  assert.match(fullOpenUnsafeHtml, /MEANINGS/);
  assert.match(fullOpenUnsafeHtml, /READINGS/);
  assert.match(fullOpenUnsafeHtml, /kanji-readings-grid/);
  assert.match(fullOpenUnsafeHtml, /CONTEXT/);
  assert.match(fullOpenUnsafeHtml, /info-sentences-list/);
  assert.doesNotMatch(fullOpenUnsafeHtml, /source-link/);
  assert.doesNotMatch(fullOpenUnsafeHtml, /data:text\/html/);
});
