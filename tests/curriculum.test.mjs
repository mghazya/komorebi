import test from 'node:test';
import assert from 'node:assert/strict';
import { createCurriculum, loadCurriculum, svgDataUrl } from '../curriculum.mjs';
import { learnerLevel, statusFor, newProfile } from '../engine.mjs';

const FIXTURE_SUBJECTS = [
  {
    id: 'radical:ground',
    type: 'radical',
    level: 1,
    character: '一',
    meaning: 'Ground',
    meanings: ['Ground'],
    dependencies: [],
  },
  {
    id: 'kanji:一',
    type: 'kanji',
    level: 1,
    character: '一',
    meaning: 'One',
    meanings: ['One'],
    dependencies: ['radical:ground'],
  },
  {
    id: 'vocabulary:一',
    type: 'vocabulary',
    level: 1,
    character: '一',
    meaning: 'One',
    meanings: ['One'],
    dependencies: ['kanji:一'],
  },
  {
    id: 'radical:barb',
    type: 'radical',
    level: 2,
    character: null,
    characterImage: './data/radicals/barb.svg',
    meaning: 'Barb',
    meanings: ['Barb'],
    dependencies: [],
  },
  {
    id: 'kanji:了',
    type: 'kanji',
    level: 2,
    character: '了',
    meaning: 'Finish',
    meanings: ['Finish'],
    dependencies: ['radical:barb'],
  },
];

test('createCurriculum returns an immutable Curriculum with empty defaults and Learning Engine agreement', () => {
  const empty = createCurriculum();
  assert.equal(Object.isFrozen(empty), true);
  assert.deepEqual(empty.subjects, []);
  assert.equal(empty.get('kanji:一'), undefined);
  assert.deepEqual(empty.availableLevels, []);
  assert.deepEqual(empty.loadedLevels, []);
  assert.deepEqual(empty.failedLevels, []);
  assert.deepEqual(empty.counts, { total: 0, radical: 0, kanji: 0, vocabulary: 0 });
  assert.equal(empty.knownIds.size, 0);
  assert.deepEqual([...empty.knownIds], []);
  assert.deepEqual(empty.warnings, []);
  assert.equal(empty.version, '');
  assert.equal('datasetVersion' in empty, false);
  assert.equal('levelOptions' in empty, false);
  assert.equal(empty.nextLevelAfter(1), undefined);
  assert.equal(empty.resolveImage('./data/radicals/barb.svg'), null);

  const barbUrl = svgDataUrl('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  const curriculum = createCurriculum({
    subjects: FIXTURE_SUBJECTS,
    availableLevels: [1, 2, 3],
    loadedLevels: [1, 2],
    failedLevels: [3],
    version: 'v-test',
    warnings: ['sample warning'],
    images: new Map([['./data/radicals/barb.svg', barbUrl]]),
  });

  assert.equal(Object.isFrozen(curriculum), true);
  assert.equal(curriculum.subjects.length, FIXTURE_SUBJECTS.length);
  assert.equal(curriculum.get('kanji:一')?.meaning, 'One');
  assert.equal(curriculum.get('missing:id'), undefined);
  assert.deepEqual(curriculum.availableLevels, [1, 2, 3]);
  assert.deepEqual(curriculum.loadedLevels, [1, 2]);
  assert.deepEqual(curriculum.failedLevels, [3]);
  assert.deepEqual(curriculum.counts, { total: 5, radical: 2, kanji: 2, vocabulary: 1 });
  assert.equal(Object.isFrozen(curriculum.knownIds), true);
  assert.equal(curriculum.knownIds.size, 5);
  assert.equal(curriculum.knownIds.has('kanji:一'), true);
  assert.equal(curriculum.knownIds.has('missing:id'), false);
  assert.deepEqual([...curriculum.knownIds], FIXTURE_SUBJECTS.map((s) => s.id));
  assert.equal(curriculum.knownIds.add, undefined);
  assert.equal(curriculum.knownIds.delete, undefined);
  assert.throws(() => curriculum.knownIds.add('kanji:extra'), TypeError);
  assert.throws(() => curriculum.knownIds.delete('kanji:一'), TypeError);
  assert.equal(curriculum.knownIds.size, 5);
  assert.equal(curriculum.knownIds.has('kanji:一'), true);
  assert.equal(curriculum.knownIds.has('kanji:extra'), false);
  assert.deepEqual(curriculum.warnings, ['sample warning']);
  assert.equal(curriculum.version, 'v-test');
  assert.equal('datasetVersion' in curriculum, false);
  assert.equal('levelOptions' in curriculum, false);
  assert.equal(curriculum.nextLevelAfter(1), 2);
  assert.equal(curriculum.nextLevelAfter(2), 3);
  assert.equal(curriculum.nextLevelAfter(3), undefined);
  assert.equal(curriculum.resolveImage('./data/radicals/barb.svg'), barbUrl);
  assert.equal(curriculum.resolveImage('./data/radicals/unknown.svg'), null);

  const engineLevelOptions = { levels: curriculum.availableLevels, loadedLevels: curriculum.loadedLevels };
  const now = 1762300000000;
  const freshProfile = newProfile('Fresh', 'fresh-1');
  assert.equal(
    curriculum.learnerLevel(freshProfile),
    learnerLevel(FIXTURE_SUBJECTS, freshProfile, engineLevelOptions)
  );
  assert.equal(curriculum.learnerLevel(freshProfile), 1);

  // Level 2 radical should be level-locked for a Level 1 learner
  const l2Radical = curriculum.get('radical:barb');
  assert.deepEqual(
    curriculum.statusOf(l2Radical, freshProfile, now),
    statusFor(l2Radical, freshProfile, now, { maxLevel: 1 })
  );
  assert.equal(curriculum.statusOf(l2Radical, freshProfile, now).levelLocked, true);

  // Passing all Level 1 kanji unlocks Level 2
  const advancedProfile = {
    ...freshProfile,
    progress: {
      'radical:ground': { stage: 5, availableAt: now + 1000, passedAt: now - 1000 },
      'kanji:一': { stage: 5, availableAt: now + 1000, passedAt: now - 1000 },
    },
  };
  assert.equal(
    curriculum.learnerLevel(advancedProfile),
    learnerLevel(FIXTURE_SUBJECTS, advancedProfile, engineLevelOptions)
  );
  assert.equal(curriculum.learnerLevel(advancedProfile), 2);
  assert.deepEqual(
    curriculum.statusOf(l2Radical, advancedProfile, now),
    statusFor(l2Radical, advancedProfile, now, { maxLevel: 2 })
  );
  assert.equal(curriculum.statusOf(l2Radical, advancedProfile, now).state, 'lesson');
});

function makeFakeFetch(routes) {
  return async (url) => {
    if (!Object.prototype.hasOwnProperty.call(routes, url)) {
      return { ok: false, status: 404 };
    }
    const entry = routes[url];
    if (entry instanceof Error) throw entry;
    if (entry && typeof entry === 'object' && 'status' in entry && entry.ok === false) {
      return entry;
    }
    const body = typeof entry === 'string' ? entry : JSON.stringify(entry);
    const bytes = new TextEncoder().encode(body);
    return {
      ok: true,
      status: 200,
      json: async () => JSON.parse(body),
      text: async () => body,
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    };
  };
}

test('loadCurriculum reports integrity-failed levels while loading others, skips duplicate ids, and sanitises radical SVGs', async () => {
  const SAFE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M0 0h10v10z"/></svg>';
  const UNSAFE_SVG = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';

  const level1Subjects = [
    {
      id: 'radical:safe',
      type: 'radical',
      level: 1,
      character: null,
      characterImage: './data/radicals/safe.svg',
      meaning: 'Safe',
      meanings: ['Safe'],
      dependencies: [],
    },
    {
      id: 'radical:unsafe',
      type: 'radical',
      level: 1,
      character: null,
      characterImage: './data/radicals/unsafe.svg',
      meaning: 'Unsafe',
      meanings: ['Unsafe'],
      dependencies: [],
    },
    {
      id: 'kanji:一',
      type: 'kanji',
      level: 1,
      character: '一',
      meaning: 'One',
      meanings: ['One'],
      dependencies: ['radical:safe'],
      components: [{ id: 'radical:missing-img', characterImage: './data/radicals/missing.svg' }],
    },
  ];
  const level2Subjects = [
    {
      id: 'kanji:二',
      type: 'kanji',
      level: 2,
      character: '二',
      meaning: 'Two',
      meanings: ['Two'],
      dependencies: [],
    },
  ];
  const level3Subjects = [
    {
      id: 'kanji:一', // duplicate of level 1 subject
      type: 'kanji',
      level: 3,
      character: '一',
      meaning: 'Duplicate One',
      meanings: ['Duplicate One'],
      dependencies: [],
    },
    {
      id: 'kanji:三',
      type: 'kanji',
      level: 3,
      character: '三',
      meaning: 'Three',
      meanings: ['Three'],
      dependencies: [],
    },
  ];

  const hash1 = 'a'.repeat(64);
  const hash2Expected = 'b'.repeat(64);
  const hash2Actual = 'c'.repeat(64);
  const hash3 = 'd'.repeat(64);

  const manifest = {
    schemaVersion: 1,
    datasetVersion: '2026-test',
    levels: [
      { level: 1, path: './data/level-1.json', itemCount: 3, counts: { radical: 2, kanji: 1 }, sha256: hash1 },
      { level: 2, path: './data/level-2.json', itemCount: 1, counts: { kanji: 1 }, sha256: hash2Expected },
      { level: 3, path: './data/level-3.json', itemCount: 2, counts: { kanji: 2 }, sha256: hash3 },
    ],
  };

  const fakeFetch = makeFakeFetch({
    './data/manifest.json': manifest,
    './data/level-1.json': level1Subjects,
    './data/level-2.json': level2Subjects,
    './data/level-3.json': level3Subjects,
    './data/radicals/safe.svg': SAFE_SVG,
    './data/radicals/unsafe.svg': UNSAFE_SVG,
    './data/radicals/missing.svg': { ok: false, status: 500 },
  });

  const fakeDigest = async (buffer) => {
    const text = new TextDecoder().decode(buffer);
    if (text.includes('radical:safe')) return hash1;
    if (text.includes('kanji:二')) return hash2Actual; // mismatches hash2Expected
    if (text.includes('kanji:三')) return hash3;
    return '0'.repeat(64);
  };

  const curriculum = await loadCurriculum({ fetch: fakeFetch, digest: fakeDigest, concurrency: 2 });

  assert.equal(Object.isFrozen(curriculum), true);
  assert.equal(curriculum.version, '2026-test');
  assert.equal('datasetVersion' in curriculum, false);
  assert.equal('levelOptions' in curriculum, false);
  assert.deepEqual(curriculum.availableLevels, [1, 2, 3]);
  assert.deepEqual(curriculum.loadedLevels, [1, 3]);
  assert.deepEqual(curriculum.failedLevels, [2]);

  // Duplicate kanji:一 from level 3 was skipped; level 1 original kept
  assert.deepEqual(
    curriculum.subjects.map((s) => s.id),
    ['radical:safe', 'radical:unsafe', 'kanji:一', 'kanji:三']
  );
  assert.equal(curriculum.get('kanji:一').meaning, 'One');
  assert.equal(curriculum.get('kanji:二'), undefined);
  assert.equal(curriculum.get('kanji:三').meaning, 'Three');
  assert.equal(curriculum.warnings.length, 1);
  assert.match(curriculum.warnings[0], /kanji:一/);
  assert.deepEqual(curriculum.counts, { total: 4, radical: 2, kanji: 2, vocabulary: 0 });
  assert.equal(curriculum.knownIds.has('kanji:三'), true);
  assert.equal(curriculum.knownIds.has('kanji:二'), false);

  // Radical SVG preloading & sanitisation
  assert.equal(curriculum.resolveImage('./data/radicals/safe.svg'), svgDataUrl(SAFE_SVG));
  assert.equal(curriculum.resolveImage('./data/radicals/unsafe.svg'), null);
  assert.equal(curriculum.resolveImage('./data/radicals/missing.svg'), null);

  // Level-aware queries work on the loaded Curriculum
  assert.equal(curriculum.nextLevelAfter(1), 2);
  const profile = newProfile('Test', 'test-1');
  assert.equal(
    curriculum.learnerLevel(profile),
    learnerLevel(curriculum.subjects, profile, {
      levels: curriculum.availableLevels,
      loadedLevels: curriculum.loadedLevels,
    })
  );
  const now = 1762300000000;
  assert.deepEqual(
    curriculum.statusOf(curriculum.get('kanji:三'), profile, now),
    statusFor(curriculum.get('kanji:三'), profile, now, { maxLevel: curriculum.learnerLevel(profile) })
  );
});

test('createCurriculum.vocabularyForKanji indexes deduplicated level-sorted vocabulary per kanji', () => {
  const curriculum = createCurriculum({
    subjects: [
      { id: 'kanji:五', type: 'kanji', level: 2, character: '五', meaning: 'Five', meanings: ['Five'] },
      { id: 'vocabulary:五百', type: 'vocabulary', level: 4, character: '五百', meaning: 'Five Hundred', meanings: ['Five Hundred'], components: [{ id: 'kanji:五' }] },
      { id: 'vocabulary:五日', type: 'vocabulary', level: 2, character: '五日', meaning: 'Fifth Day', meanings: ['Fifth Day'], components: [{ id: 'kanji:五' }] },
      { id: 'vocabulary:五五', type: 'vocabulary', level: 3, character: '五五', meaning: 'Five Five', meanings: ['Five Five'], components: [{ id: 'kanji:五' }, { id: 'kanji:五' }] },
    ],
  });

  const list = curriculum.vocabularyForKanji('kanji:五');
  assert.equal(Object.isFrozen(list), true);
  assert.deepEqual(list.map((v) => v.id), ['vocabulary:五日', 'vocabulary:五五', 'vocabulary:五百']);
  assert.deepEqual(curriculum.vocabularyForKanji('kanji:missing'), []);
});

