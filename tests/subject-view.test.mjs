import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  esc,
  safeHref,
  charLenClass,
  renderKanjiReadings,
  renderBuildingBlocks,
  renderRadicalCombination,
  renderKanjiComposition,
  renderFoundInVocabulary,
  highlightMnemonic,
  renderSubjectSections,
  renderSubjectDetails,
  renderSubjectInfoDrawer,
} from '../subject-view.mjs';
import { subjectInfo } from '../engine.mjs';

test('esc escapes HTML special characters and coerces nullish values safely', () => {
  assert.equal(esc('<script>"a" & \'b\'</script>'), '&lt;script&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/script&gt;');
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(42), '42');
});

test('charLenClass computes clamped 1..4 character length class for Subjects', () => {
  assert.equal(charLenClass({ character: '山' }), 'char-len-1');
  assert.equal(charLenClass({ character: '大人' }), 'char-len-2');
  assert.equal(charLenClass({ character: '大丈夫' }), 'char-len-3');
  assert.equal(charLenClass({ character: '一日中だ' }), 'char-len-4');
  assert.equal(charLenClass({ character: 'あいうえお' }), 'char-len-4');
  assert.equal(charLenClass({ character: '𠀋' }), 'char-len-1');
  assert.equal(charLenClass({ character: '' }), 'char-len-1');
  assert.equal(charLenClass(null), 'char-len-1');
});

test('renderKanjiReadings renders 3-column grid with primaryType highlight and None for empty columns', () => {
  const onHtml = renderKanjiReadings({
    onyomi: ['いち', 'いつ'],
    kunyomi: ['ひと'],
    nanori: [],
    primaryType: 'onyomi',
  });

  assert.match(onHtml, /<div class="kanji-readings-grid">/);
  assert.match(onHtml, /<div class="reading-column is-primary">\s*<span class="reading-column-title">On’yomi<\/span>\s*<p class="reading-column-items " lang="ja">いち, いつ<\/p>/);
  assert.match(onHtml, /<div class="reading-column ">\s*<span class="reading-column-title">Kun’yomi<\/span>\s*<p class="reading-column-items " lang="ja">ひと<\/p>/);
  assert.match(onHtml, /<div class="reading-column ">\s*<span class="reading-column-title">Nanori<\/span>\s*<p class="reading-column-items is-none" lang="ja">None<\/p>/);

  const kunHtml = renderKanjiReadings({
    onyomi: [],
    kunyomi: ['かわ'],
    nanori: [],
    primaryType: 'kunyomi',
  });
  assert.match(kunHtml, /reading-column is-primary[\s\S]*Kun’yomi/);

  const nanoriHtml = renderKanjiReadings({
    onyomi: ['き'],
    kunyomi: [],
    nanori: ['のぞみ', 'まれ'],
    primaryType: 'nanori',
  });
  assert.match(nanoriHtml, /reading-column is-primary[\s\S]*Nanori/);
  assert.match(nanoriHtml, /のぞみ, まれ/);

  assert.equal(renderKanjiReadings(null), '');
});

test('renderBuildingBlocks renders resolved and unresolved component chips', () => {
  const ground = { id: 'radical:ground', type: 'radical', character: '一', meaning: 'Ground' };
  const resolveSubject = (id) => (id === 'radical:ground' ? ground : null);
  const glyph = (subject) => (subject.character ? `<span class="custom-glyph">${subject.character}</span>` : '');

  const html = renderBuildingBlocks([
    { id: 'radical:ground', name: 'Fallback Ground', character: '一', fallbackType: 'radical' },
    { id: 'kanji:unloaded', name: 'Mountain', character: '山', fallbackType: 'kanji' },
  ], { resolveSubject, glyph });

  assert.match(html, /<section class="info-section">/);
  assert.match(html, /<span class="eyebrow info-eyebrow">BUILDING BLOCKS<\/span>/);
  assert.match(html, /class="component-chip radical" data-action="view-subject" data-item="radical:ground" title="Ground \(radical\)"/);
  assert.match(html, /<b><span class="custom-glyph">一<\/span><\/b>/);
  assert.match(html, /<strong>Ground<\/strong>\s*<small>radical<\/small>/);

  assert.match(html, /class="component-chip kanji" data-action="view-subject" data-item="kanji:unloaded" title="Mountain \(kanji\)"/);
  assert.match(html, /<b><span lang="ja">山<\/span><\/b>/);
  assert.match(html, /<strong>Mountain<\/strong>\s*<small>kanji<\/small>/);

  assert.equal(renderBuildingBlocks([], { resolveSubject, glyph }), '');
  assert.equal(renderBuildingBlocks(null, { resolveSubject, glyph }), '');
});

test('safeHref validates http/https URLs without window and rejects unsafe or malformed URLs', () => {
  assert.equal(safeHref('https://www.wanikani.com/kanji/%E5%8E%BB'), 'https://www.wanikani.com/kanji/%E5%8E%BB');
  assert.equal(safeHref('http://example.com/test'), 'http://example.com/test');
  assert.equal(safeHref('javascript:alert(document.cookie)'), '');
  assert.equal(safeHref('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(safeHref('vbscript:msgbox(1)'), '');
  assert.equal(safeHref('not a url'), '');
  assert.equal(safeHref('/relative/path'), '');
  assert.equal(safeHref(''), '');
  assert.equal(safeHref(null), '');
  assert.equal(safeHref(undefined), '');
});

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
    glyph: (subject) => `<span>${subject.character}</span>`,
    safeHref,
  });
  assert.match(detailHtml, /RADICAL COMBINATION/);
  assert.ok(detailHtml.indexOf('RADICAL COMBINATION') < detailHtml.indexOf('MEANING'));
  assert.match(detailHtml, /<span class="meaning-meta-label">Primary<\/span><strong class="meaning-meta-value">Dragon<\/strong>/);
  assert.match(detailHtml, /<span class="meaning-meta-label">Alternative<\/span><span class="meaning-meta-value">Imperial<\/span>/);
  assert.match(detailHtml, /<mark class="hl-chip hl-kanji">dragon<\/mark>/);
  assert.match(detailHtml, /<span class="eyebrow">READINGS<\/span><h3 lang="ja">りゅう<\/h3>/);
  assert.doesNotMatch(detailHtml, /kanji-readings-grid/);
  assert.match(detailHtml, /class="radical-combo-item"/);
  assert.match(detailHtml, /<span class="eyebrow">CONTEXT<\/span>[\s\S]*<span class="vocab-subhead">Context Sentences<\/span>[\s\S]*<p lang="ja">龍が空を飛ぶ。<\/p><small>A dragon flies in the sky\.<\/small>/);
  assert.match(detailHtml, /^[\s\S]*<a class="source-link" href="https:\/\/www\.wanikani\.com\/kanji\/%E9%BE%8D"/);
  assert.doesNotMatch(detailHtml, /info-source-section/);

  const drawerHtml = renderSubjectSections(info, {
    mode: 'drawer',
    resolveSubject: () => null,
    glyph: (subject) => `<span>${subject.character}</span>`,
    safeHref,
  });
  assert.ok(drawerHtml.indexOf('RADICAL COMBINATION') < drawerHtml.indexOf('MEANINGS'));
  assert.match(drawerHtml, /<details class="info-section info-fold" data-info-section="meaning" open>/);
  assert.match(drawerHtml, /<span class="info-eyebrow">MEANINGS<\/span>/);
  assert.match(drawerHtml, /<details class="info-section info-fold" data-info-section="reading" open>/);
  assert.match(drawerHtml, /<span class="info-eyebrow">READINGS<\/span>[\s\S]*<div class="info-text" lang="ja">りゅう<\/div>/);
  assert.match(drawerHtml, /<details class="info-section info-fold" data-info-section="context" open>/);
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
  const vocabDetail = renderSubjectSections(vocabInfo, { mode: 'detail', safeHref });
  assert.match(vocabDetail, /<p class="small-note">Other readings: <span lang="ja">たいじん<\/span>\.<\/p>/);
  assert.doesNotMatch(vocabDetail, /source-link/);
  assert.doesNotMatch(vocabDetail, /javascript:/);

  const vocabDrawer = renderSubjectSections(vocabInfo, { mode: 'drawer', safeHref });
  assert.match(vocabDrawer, /<p class="info-small">Other readings: <span lang="ja">たいじん<\/span><\/p>/);
  assert.doesNotMatch(vocabDrawer, /source-link/);

  // Default safeHref works without passing an explicit adapter, and explicit overrides are respected
  const defaultSectionsHtml = renderSubjectSections(info, { mode: 'detail' });
  assert.match(defaultSectionsHtml, /<a class="source-link" href="https:\/\/www\.wanikani\.com\/kanji\/%E9%BE%8D"/);
  const overriddenSectionsHtml = renderSubjectSections(info, { mode: 'detail', safeHref: () => '' });
  assert.doesNotMatch(overriddenSectionsHtml, /source-link/);
});

const MOUNTAIN_SUBJECT = {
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

test('renderSubjectDetails renders banner, kanji readings, status in detail context, mark-known action, and lesson context', () => {
  const detailHtml = renderSubjectDetails(MOUNTAIN_SUBJECT, {
    context: 'detail',
    status: {
      state: 'locked',
      stageName: 'Locked',
      unmetDependencies: ['radical:mountain'],
      availableAt: null,
    },
    canMarkKnown: true,
    resolveSubject: (id) => (id === 'radical:mountain' ? { id, type: 'radical', level: 1, character: '山', meaning: 'Mountain' } : null),
    glyph: (subject, alt) => `<span alt="${alt}">${subject.character}</span>`,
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

  const lessonHtml = renderSubjectDetails(MOUNTAIN_SUBJECT, {
    context: 'lesson',
    status: { state: 'lesson', stageName: 'Lesson', unmetDependencies: [], availableAt: null },
    canMarkKnown: true,
    safeHref,
  });
  assert.doesNotMatch(lessonHtml, /subject-status/);
  assert.match(lessonHtml, /data-action="mark-known"/);
  assert.doesNotMatch(lessonHtml, /Skips early Apprentice waits\./);
});

test('renderSubjectInfoDrawer gates on canShowInfo, toggles infoOpen, respects partial revealability, and filters safeHref', () => {
  const adapters = {
    resolveSubject: () => null,
    glyph: (subject) => `<span>${subject.character}</span>`,
    safeHref,
    icon: (name) => `<svg data-icon="${name}"></svg>`,
  };

  assert.equal(renderSubjectInfoDrawer({ canShowInfo: false, infoOpen: true, subjectInfo: subjectInfo(MOUNTAIN_SUBJECT) }, adapters), '');
  assert.equal(renderSubjectInfoDrawer({ canShowInfo: true, infoOpen: true, subjectInfo: null }, adapters), '');

  const closedHtml = renderSubjectInfoDrawer({
    canShowInfo: true,
    infoOpen: false,
    subjectInfo: subjectInfo(MOUNTAIN_SUBJECT, { revealMeaning: true, revealReading: false }),
  }, adapters);
  assert.match(closedHtml, /class="info-toggle-btn" data-action="toggle-info"/);
  assert.match(closedHtml, /data-icon="eye"/);
  assert.match(closedHtml, /<span>Item Info<\/span>/);
  assert.doesNotMatch(closedHtml, /collapsed-item-info/);

  const partialOpenHtml = renderSubjectInfoDrawer({
    canShowInfo: true,
    infoOpen: true,
    revealable: { meaning: true, reading: false },
    subjectInfo: subjectInfo(MOUNTAIN_SUBJECT, { revealMeaning: true, revealReading: true }),
  }, adapters);
  assert.match(partialOpenHtml, /data-icon="eyeOff"/);
  assert.match(partialOpenHtml, /<span>Hide Item Info<\/span>/);
  assert.match(partialOpenHtml, /<div class="collapsed-item-info">/);
  assert.match(partialOpenHtml, /RADICAL COMBINATION/);
  assert.ok(partialOpenHtml.indexOf('RADICAL COMBINATION') < partialOpenHtml.indexOf('MEANINGS'));
  assert.match(partialOpenHtml, /data-info-section="meaning" open/);
  assert.match(partialOpenHtml, /data-info-section="context" open/);
  assert.match(partialOpenHtml, /data-info-section="reading">/);

  const readingOnlyOpenHtml = renderSubjectInfoDrawer({
    canShowInfo: true,
    infoOpen: true,
    revealable: { meaning: false, reading: true },
    subjectInfo: subjectInfo(MOUNTAIN_SUBJECT, { revealMeaning: true, revealReading: true }),
  }, adapters);
  assert.match(readingOnlyOpenHtml, /data-info-section="reading" open/);
  assert.match(readingOnlyOpenHtml, /data-info-section="meaning">/);
  assert.match(readingOnlyOpenHtml, /data-info-section="context">/);

  const fullOpenUnsafeHtml = renderSubjectInfoDrawer({
    canShowInfo: true,
    infoOpen: true,
    revealable: { meaning: true, reading: true },
    subjectInfo: subjectInfo({ ...MOUNTAIN_SUBJECT, sourceUrl: 'data:text/html,evil' }, { revealMeaning: true, revealReading: true }),
  }, adapters);
  assert.match(fullOpenUnsafeHtml, /data-info-section="meaning" open/);
  assert.match(fullOpenUnsafeHtml, /data-info-section="reading" open/);
  assert.match(fullOpenUnsafeHtml, /kanji-readings-grid/);
  assert.match(fullOpenUnsafeHtml, /data-info-section="context" open/);
  assert.match(fullOpenUnsafeHtml, /vocab-sentences-list/);
  assert.doesNotMatch(fullOpenUnsafeHtml, /source-link/);
  assert.doesNotMatch(fullOpenUnsafeHtml, /data:text\/html/);
});

test('renderRadicalCombination, renderKanjiComposition, highlightMnemonic, and Vocabulary Patterns of Use', () => {
  // Radical Combination is foldable and open by default, with + separator
  const radHtml = renderRadicalCombination([
    { id: 'radical:ground', name: 'Ground', character: '一' },
    { id: 'radical:prison', name: 'Prison', character: '勹' },
  ]);
  assert.match(radHtml, /<details class="info-section info-fold radical-combination-section" data-info-section="radical-combination" open>/);
  assert.match(radHtml, /RADICAL COMBINATION/);
  assert.match(radHtml, /radical-combo-plus[^>]*>\+<\/span>/);
  assert.match(radHtml, /data-item="radical:ground"/);
  assert.match(radHtml, /data-item="radical:prison"/);

  // Kanji Composition card with tile, primary reading, and meaning
  const kanjiPerson = { id: 'kanji:人', type: 'kanji', character: '人', meaning: 'Person', readings: ['にん', 'じん'] };
  const compHtml = renderKanjiComposition(
    [{ id: 'kanji:人', name: 'Person', character: '人' }],
    { resolveSubject: (id) => (id === 'kanji:人' ? kanjiPerson : null) },
  );
  assert.match(compHtml, /<details class="info-section info-fold kanji-composition-section" data-info-section="kanji-composition">/);
  assert.match(compHtml, /KANJI COMPOSITION/);
  assert.match(compHtml, /class="kanji-comp-card" data-action="view-subject" data-item="kanji:人"/);
  assert.match(compHtml, /<span class="kanji-comp-reading" lang="ja">にん<\/span>/);
  assert.match(compHtml, /<span class="kanji-comp-meaning">Person<\/span>/);

  // Inline mnemonic highlighting: longest-first, punctuation cleanup, XSS-safe
  const highlightedMeaning = highlightMnemonic(
    'The kanji means heaven , but this word is <heavens> . Also call it firmament !',
    {
      kind: 'meaning',
      subjectType: 'vocabulary',
      meanings: ['Heavens', 'Firmament'],
      components: [{ id: 'kanji:天', name: 'Heaven', fallbackType: 'kanji' }],
    },
  );
  assert.match(highlightedMeaning, /<mark class="hl-chip hl-kanji">heaven<\/mark>,/);
  assert.match(highlightedMeaning, /&lt;<mark class="hl-chip hl-vocabulary">heavens<\/mark>&gt;\./);
  assert.match(highlightedMeaning, /<mark class="hl-chip hl-vocabulary">firmament<\/mark>!/);

  const highlightedReading = highlightMnemonic(
    'Stocked with man ga ( まん ). Say まん again. Hints Picture まん volumes.',
    { kind: 'reading', readings: ['まん'] },
  );
  assert.match(highlightedReading, /\(<mark class="hl-chip hl-reading" lang="ja">まん<\/mark>\)\./);
  assert.equal((highlightedReading.match(/<mark /g) || []).length, 1);
  assert.match(highlightedReading, /<span class="mnemonic-hint"><span class="mnemonic-hint-label">Hints<\/span> Picture まん volumes\.<\/span>/);

  // First-occurrence-only highlighting + suffix spacing fix ("stand s" -> "[stand]s") + unhighlighted Hints
  const municipalHighlighted = highlightMnemonic(
    'When the city stand s something up, that thing becomes municipal . Like a city-run library or a city-run gym. The city is what keeps it standing. Hints Remember city and municipal.',
    {
      kind: 'meaning',
      subjectType: 'vocabulary',
      meanings: ['Municipal', 'City-Run'],
      components: [
        { id: 'kanji:市', name: 'City', fallbackType: 'kanji' },
        { id: 'kanji:立', name: 'Stand', fallbackType: 'kanji' },
      ],
    },
  );
  assert.match(municipalHighlighted, /<mark class="hl-chip hl-kanji">city<\/mark> <mark class="hl-chip hl-kanji">stand<\/mark>s something/);
  assert.match(municipalHighlighted, /<mark class="hl-chip hl-vocabulary">municipal<\/mark>\./);
  assert.match(municipalHighlighted, /<mark class="hl-chip hl-vocabulary">city-run<\/mark> library or a city-run gym\./);
  assert.match(municipalHighlighted, /The city is what keeps it standing\./);
  assert.equal((municipalHighlighted.match(/<mark /g) || []).length, 4);
  assert.match(municipalHighlighted, /<span class="mnemonic-hint"><span class="mnemonic-hint-label">Hints<\/span> Remember city and municipal\.<\/span>/);

  // Vocabulary sections order: Meaning -> Reading -> Context (with Patterns of Use tabs) -> Kanji Composition (bottom)
  const vocabInfo = subjectInfo({
    id: 'vocabulary:目玉',
    type: 'vocabulary',
    level: 2,
    character: '目玉',
    meaning: 'Eyeball',
    meanings: ['Eyeball'],
    meaningMnemonic: "What is an eye ball ? It's an eyeball !",
    readings: ['めだま'],
    readingMnemonic: 'Read as めだま.',
    components: [
      { id: 'kanji:目', name: 'Eye', character: '目' },
      { id: 'kanji:玉', name: 'Ball', character: '玉' },
    ],
    sentences: [
      { japanese: 'イベントの目玉', english: 'the highlights of the event' },
      { japanese: '目玉メニュー', english: 'special menu' },
      { japanese: 'サーモンは目玉もおいしいですよ。', english: 'Salmon eye balls are tasty too.' },
    ],
  });
  const vocabHtml = renderSubjectSections(vocabInfo, { mode: 'detail' });
  assert.match(vocabHtml, /Patterns of Use/);
  assert.match(vocabHtml, /Common Word Combinations/);
  assert.match(vocabHtml, /data-pattern-tab="0" aria-selected="true" lang="ja">〜の目玉<\/button>/);
  assert.match(vocabHtml, /data-pattern-tab="1" aria-selected="false" lang="ja">目玉〜<\/button>/);
  assert.match(vocabHtml, /data-pattern-panel="0">/);
  assert.match(vocabHtml, /data-pattern-panel="1" hidden>/);
  assert.match(vocabHtml, /Context Sentences/);
  assert.match(vocabHtml, /KANJI COMPOSITION/);
  assert.ok(vocabHtml.indexOf('CONTEXT') < vocabHtml.indexOf('KANJI COMPOSITION'));
});

test('renderFoundInVocabulary sorts unlocked first, marks locked dashed, caps at 12 with Show all, and renders at bottom of Kanji views', () => {
  const vocabList = Array.from({ length: 14 }, (_, i) => ({
    id: `vocabulary:五${i}`,
    type: 'vocabulary',
    level: i < 2 ? 18 : 2 + Math.floor(i / 4),
    character: `五${i}`,
    meaning: `Five ${i}`,
    readings: [`ご${i}`],
  }));
  const resolveStatus = (v) => (v.level >= 18 ? { state: 'locked' } : { state: 'review' });

  const html = renderFoundInVocabulary(vocabList, { resolveStatus });
  assert.match(html, /<details class="info-section info-fold found-in-vocab-section" data-info-section="found-in-vocabulary">/);
  assert.match(html, /FOUND IN VOCABULARY/);
  // Unlocked items appear before locked items
  assert.ok(html.indexOf('data-item="vocabulary:五2"') < html.indexOf('data-item="vocabulary:五0"'));
  assert.match(html, /vocab-ref-badge vocabulary is-locked/);
  // Overflow items beyond 12 are hidden with is-extra, and Show all button renders
  assert.equal((html.match(/class="vocab-ref-card[^"]*is-extra"[^>]*hidden/g) || []).length, 2);
  assert.match(html, /data-vocab-show-all>Show all 14 vocabulary<\/button>/);

  // Integrated at bottom of Kanji renderSubjectSections (after READINGS)
  const kanjiInfo = subjectInfo(MOUNTAIN_SUBJECT);
  const kanjiHtml = renderSubjectSections(kanjiInfo, {
    mode: 'detail',
    resolveVocabulary: (id) => (id === 'kanji:山' ? vocabList.slice(0, 2) : []),
    resolveStatus,
  });
  assert.match(kanjiHtml, /FOUND IN VOCABULARY/);
  assert.ok(kanjiHtml.indexOf('READINGS') < kanjiHtml.indexOf('FOUND IN VOCABULARY'));
});
