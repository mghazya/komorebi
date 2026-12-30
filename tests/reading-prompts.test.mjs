import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {checkAnswer,subjectKindLabel,meaningPrompt,meaningSubtext,answerInputLabel,readingPrompt,readingSubtext,readingTypeLabel,readingsOf,classifyKanjiReadings,subjectInfo,splitVocabularyContext,newProfile} from '../engine.mjs';
import {KANJI_READINGS} from '../kanji-readings.mjs';
import {createCurriculum} from '../curriculum.mjs';
import {createStudySession} from '../study-session.mjs';
import {renderStudySession} from '../app-view.mjs';
const subjects=Array.from({length:60},(_,n)=>JSON.parse(fs.readFileSync(new URL(`../data/level-${n+1}.json`,import.meta.url)))).flat();
const kanji=c=>subjects.find(i=>i.type==='kanji'&&i.character===c);
const radical=id=>subjects.find(i=>i.id===id);
const vocab=c=>subjects.find(i=>i.type==='vocabulary'&&i.character===c);
test('Prompts distinguish on, kun, name and vocabulary readings',()=>{
 assert.equal(readingPrompt(kanji('山')),'What is the on’yomi reading?');
 assert.equal(readingPrompt(kanji('川')),'What is the kun’yomi reading?');
 assert.equal(readingPrompt(kanji('叔')),'What is the nanori (name reading)?');
 assert.equal(readingSubtext(kanji('叔')),'Enter the nanori (name reading) taught in this lesson, in kana or romaji.');
 assert.equal(readingPrompt({type:'vocabulary',character:'山',readings:['やま']}),'How do you read this word?');
 assert.equal(readingTypeLabel({type:'kanji',character:'?',readings:['あ']}),'');
});
test('Meaning prompts, visible labels, and accessible input labels distinguish radical, kanji, and vocabulary before answering',()=>{
 const rTen = radical('radical:cross');
 const kTen = kanji('十');
 const vTen = vocab('十');
 assert.equal(subjectKindLabel(rTen, 'meaning'), 'Radical · Meaning');
 assert.equal(subjectKindLabel(kTen, 'meaning'), 'Kanji · Meaning');
 assert.equal(subjectKindLabel(vTen, 'meaning'), 'Vocabulary · Meaning');
 assert.equal(subjectKindLabel(kTen, 'reading'), 'Kanji · Reading');
 assert.equal(subjectKindLabel(vTen, 'reading'), 'Vocabulary · Reading');

 assert.equal(meaningPrompt(rTen), 'What is this radical’s name?');
 assert.equal(meaningPrompt(kTen), 'What does this kanji mean?');
 assert.equal(meaningPrompt(vTen), 'What does this word mean?');

 assert.match(answerInputLabel(rTen, 'meaning'), /Radical · Meaning/);
 assert.match(answerInputLabel(rTen, 'meaning'), /What is this radical’s name\?/);
 assert.match(answerInputLabel(kTen, 'meaning'), /Kanji · Meaning/);
 assert.match(answerInputLabel(kTen, 'meaning'), /What does this kanji mean\?/);
 assert.match(answerInputLabel(vTen, 'meaning'), /Vocabulary · Meaning/);
 assert.match(answerInputLabel(vTen, 'meaning'), /What does this word mean\?/);
 assert.match(answerInputLabel(kTen, 'reading'), /Kanji · Reading.*on’yomi/);
 assert.match(answerInputLabel(vTen, 'reading'), /Vocabulary · Reading.*How do you read this word\?/);

 // Render the three Level 1 十 cards before answering and verify visible labels and no early answer leak
 for (const [subject, expectedKind, expectedPrompt, forbiddenAnswer] of [
  [rTen, 'Radical · Meaning', 'What is this radical’s name?', 'Cross'],
  [kTen, 'Kanji · Meaning', 'What does this kanji mean?', 'Ten'],
  [vTen, 'Vocabulary · Meaning', 'What does this word mean?', 'Ten'],
 ]) {
  const studyView={
   phase:'quiz',mode:'practice',item:subject,kind:'meaning',position:0,
   progress:{selectedCount:1,finishedCount:0},
   subjectKindLabel:subjectKindLabel(subject,'meaning'),
   prompt:meaningPrompt(subject),subtext:meaningSubtext(subject),
   inputLabel:answerInputLabel(subject,'meaning'),inputLang:'en',placeholder:'Your answer…',
   feedback:null,infoOpen:false,canShowInfo:false,hints:[],
   revealable:{meaning:false,reading:false},wrapUp:{available:false,active:false},milestone:null,
  };
  const html=renderStudySession(studyView);
  assert.doesNotMatch(html, /class="subject-kind"/);
  assert.match(html, new RegExp(`<h1>${expectedPrompt.replace('?','\\?')}</h1>`));
  assert.match(html, new RegExp(`<label class="sr-only" for="answer">${expectedKind}`));
  const textOnly = html.replace(/<[^>]+>/g, ' ');
  assert.doesNotMatch(textOnly, new RegExp(`\\b${forbiddenAnswer}\\b`, 'i'), `${subject.id} must not reveal ${forbiddenAnswer} before answering`);
 }

 // Grader behavior unchanged for the three Level 1 十 cards
 assert.equal(checkAnswer(rTen, 'meaning', 'Cross').correct, true);
 assert.equal(checkAnswer(rTen, 'meaning', 'Ten').correct, false);
 assert.equal(checkAnswer(kTen, 'meaning', 'Ten').correct, true);
 assert.equal(checkAnswer(kTen, 'meaning', 'Cross').correct, false);
 assert.equal(checkAnswer(vTen, 'meaning', 'Ten').correct, true);
 assert.equal(checkAnswer(vTen, 'meaning', 'Cross').correct, false);
});
test('Known alternatives retry; taught readings pass; unrelated answers fail',()=>{
 for(const [c,answer,expectedMessage] of [
  ['山','yama','We’re looking for the on’yomi reading. No mistake counted.'],
  ['川','セン','We’re looking for the kun’yomi reading. No mistake counted.'],
  ['叔','shuku','This question asks for nanori (a name reading). No mistake counted.'],
  ['玉','gyoku','We’re looking for the kun’yomi reading. No mistake counted.'],
  ['一','かず','We’re looking for the on’yomi reading. No mistake counted.'],
 ]) {
  const r=checkAnswer(kanji(c),'reading',answer);
  assert.equal(r.retry,true,c);
  assert.equal(r.message,expectedMessage);
 }
 assert.equal(checkAnswer(kanji('山'),'reading','san').correct,true);
 assert.equal(checkAnswer(kanji('川'),'reading','kawa').correct,true);
 assert.equal(checkAnswer(kanji('叔'),'reading','o').correct,true);
 assert.equal(checkAnswer(kanji('山'),'reading','ねこ').retry,undefined);
 assert.equal(checkAnswer({type:'vocabulary',character:'山',readings:['やま']},'reading','さん').retry,undefined);
 assert.equal(checkAnswer({type:'vocabulary',character:'山',readings:['やま']},'reading','さん').correct,false);
});
test('All taught course readings remain accepted and every mapped alternative permits retry',()=>{
 for(const i of subjects.filter(i=>i.type==='kanji')){
  assert.ok(readingTypeLabel(i),i.character+' needs a reading type');
  for(const r of i.readings) assert.equal(checkAnswer(i,'reading',r).correct,true,`${i.character}:${r}`);
  const data=KANJI_READINGS[i.character];
  for(const r of [...(data?.onyomi||[]),...(data?.kunyomi||[]),...(data?.nanori||[])]){
   const result=checkAnswer(i,'reading',r);assert.ok(result.correct||result.retry,`${i.character}:${r}`);
  }
 }
});
test('Study Session submitAnswer leaves scores, placement answers and progress untouched on retry',async()=>{
 const subject={...kanji('一'),dependencies:[]};
 for(const mode of ['review','lesson','practice','placement']){
  let saveCalls=0;
  const profile=newProfile('Test');
  if(mode==='review'){
   profile.progress[subject.id]={stage:1,availableAt:0,mistakes:0};
  }
  const curriculum=createCurriculum({subjects:[subject],availableLevels:[1],loadedLevels:[1]});
  const studySession=createStudySession({
   getCurriculum:()=>curriculum,
   getProfile:()=>profile,
   saveProfile:()=>{saveCalls++;return {ok:true,blocked:false,stale:false,notice:null};},
   now:()=>1000,
  });
  const startOut=studySession.start(mode==='practice'?{mode,subjects:[subject]}:{mode});
  assert.equal(startOut.ok,true,mode);
  if(mode==='lesson'){
   assert.equal(studySession.stepLesson('next').ok,true);
  }
  if(studySession.view().kind==='meaning'){
   await studySession.submitAnswer({answer:subject.meaning});
   await studySession.continueAnswer();
  }
  assert.equal(studySession.view().kind,'reading',mode);
  const before=studySession.view().progress;
  const res=await studySession.submitAnswer({answer:'kazu'});
  assert.equal(res.ok,true,mode);
  assert.equal(res.retry,true,mode);
  assert.equal(studySession.view().feedback?.retry,true,mode);
  assert.equal(studySession.view().progress.answers,before.answers,mode);
  assert.equal(studySession.view().progress.correct,before.correct,mode);
  assert.equal(studySession.view().progress.completed,before.completed,mode);
  assert.equal(studySession.view().progress.finishedCount,before.finishedCount,mode);
  assert.equal(studySession.view().progress.remaining,before.remaining,mode);
  assert.equal(studySession.view().kind,'reading',mode);
  assert.equal(saveCalls,0,mode);
 }
});

test('readingsOf extracts plain strings and { reading, text } objects while filtering empty values', () => {
 assert.deepEqual(readingsOf({ readings: ['やま', { reading: 'さん' }, { text: 'せん' }, '', { reading: '' }, null, undefined] }), ['やま', 'さん', 'せん']);
 assert.deepEqual(readingsOf({}), []);
 assert.deepEqual(readingsOf(null), []);
});

test('classifyKanjiReadings returns null for non-kanji and classifies real, nanori multi-reading, and unmapped kanji', () => {
 assert.equal(classifyKanjiReadings(null), null);
 assert.equal(classifyKanjiReadings(radical('radical:cross')), null);
 assert.equal(classifyKanjiReadings(vocab('十')), null);

 assert.deepEqual(classifyKanjiReadings(kanji('山')), {
  onyomi: ['さん'],
  kunyomi: ['やま'],
  nanori: [],
  hasDataset: true,
  primaryType: 'onyomi',
  taughtCategory: 'onyomi',
  hasOtherInTaughtCategory: false,
 });

 assert.deepEqual(classifyKanjiReadings(kanji('去')), {
  onyomi: ['きょ', 'こ'],
  kunyomi: ['さ'],
  nanori: [],
  hasDataset: true,
  primaryType: 'onyomi',
  taughtCategory: 'onyomi',
  hasOtherInTaughtCategory: true,
 });

 assert.deepEqual(classifyKanjiReadings(kanji('川')), {
  onyomi: ['せん'],
  kunyomi: ['かわ'],
  nanori: [],
  hasDataset: true,
  primaryType: 'kunyomi',
  taughtCategory: 'kunyomi',
  hasOtherInTaughtCategory: false,
 });

 assert.deepEqual(classifyKanjiReadings({ ...kanji('上'), readings: ['うえ'] }), {
  onyomi: ['じょう'],
  kunyomi: ['うえ', 'あ', 'のぼ', 'うわ', 'かみ'],
  nanori: [],
  hasDataset: true,
  primaryType: 'onyomi',
  taughtCategory: 'kunyomi',
  hasOtherInTaughtCategory: true,
 });

 assert.deepEqual(classifyKanjiReadings(kanji('叔')), {
  onyomi: ['しゅく'],
  kunyomi: [],
  nanori: ['お'],
  hasDataset: true,
  primaryType: 'nanori',
  taughtCategory: 'nanori',
  hasOtherInTaughtCategory: false,
 });

 const nanoriMultiFixture = { id: 'kanji:瑛', type: 'kanji', character: '瑛', readings: [{ reading: 'あき' }] };
 assert.deepEqual(classifyKanjiReadings(nanoriMultiFixture), {
  onyomi: ['えい'],
  kunyomi: [],
  nanori: ['あき', 'あきら'],
  hasDataset: true,
  primaryType: 'onyomi',
  taughtCategory: 'nanori',
  hasOtherInTaughtCategory: true,
 });

 assert.deepEqual(classifyKanjiReadings({ type: 'kanji', character: '?', readings: ['あ'] }), {
  onyomi: [],
  kunyomi: [],
  nanori: [],
  hasDataset: false,
  primaryType: null,
  taughtCategory: null,
  hasOtherInTaughtCategory: false,
 });
});

test('subjectInfo projects full kanji details without HTML and omits otherReadings on kanji', () => {
 const kanjiSubject = {
  ...kanji('上'),
  meaningMnemonic: '',
  sentences: [{ japanese: '上にあります。', english: 'It is above.', extra: 'ignored' }],
 };
 const info = subjectInfo(kanjiSubject);
 assert.deepEqual(info, {
  id: 'kanji:上',
  type: 'kanji',
  level: 1,
  meaning: 'Above',
  readings: ['じょう'],
  meaningSection: {
   meanings: ['Above', 'Up', 'Over'],
   mnemonic: 'Look closely at the character and connect its shape with its meaning.',
  },
  readingSection: {
   isKanji: true,
   kanjiReadings: classifyKanjiReadings(kanjiSubject),
   readings: ['じょう'],
   mnemonic: kanjiSubject.readingMnemonic,
   otherReadings: [],
  },
  components: [
   { id: 'radical:toe', name: 'Toe', character: 'ト', fallbackType: 'radical' },
   { id: 'radical:ground', name: 'Ground', character: '一', fallbackType: 'radical' },
  ],
  sentences: [{ japanese: '上にあります。', english: 'It is above.' }],
  context: {
   patterns: [],
   sentences: [{ japanese: '上にあります。', english: 'It is above.' }],
  },
  sourceUrl: 'https://www.wanikani.com/kanji/%E4%B8%8A',
 });
});

test('splitVocabularyContext partitions collocations into Patterns of Use and separates Context Sentences', () => {
 const eyeball = vocab('目玉');
 const eyeballCtx = splitVocabularyContext(eyeball);
 assert.deepEqual(
  eyeballCtx.patterns.map((p) => p.pattern),
  ['〜の目玉', '目玉〜', '目玉を〜']
 );
 assert.equal(eyeballCtx.patterns[0].items.length, 3);
 assert.equal(eyeballCtx.patterns[0].items[0].japanese, 'イベントの目玉');
 assert.equal(eyeballCtx.sentences.length, 3);
 assert.match(eyeballCtx.sentences[0].japanese, /サーモンは目玉もおいしいですよ。/);

 const big = vocab('大きい');
 assert.deepEqual(
  splitVocabularyContext(big).patterns.map((p) => p.pattern),
  ['大きい〜', '〜が大きい']
 );

 const genki = vocab('元気');
 assert.deepEqual(
  splitVocabularyContext(genki).patterns.map((p) => p.pattern),
  ['元気な〜', '元気に〜', '元気を〜', '元気が〜']
 );

 // Sentence-only vocabulary (higher level) keeps patterns empty and returns full sentences
 const sentenceOnly = {
  id: 'vocabulary:テスト',
  type: 'vocabulary',
  level: 40,
  character: 'テスト',
  sentences: [{ japanese: '明日はテストがあります。', english: 'There is a test tomorrow.' }],
 };
 const sentenceOnlyCtx = splitVocabularyContext(sentenceOnly);
 assert.deepEqual(sentenceOnlyCtx.patterns, []);
 assert.equal(sentenceOnlyCtx.sentences.length, 1);
});

test('subjectInfo gates meaning/reading/sentences, handles unmapped kanji, non-kanji otherReadings, radicals, and building blocks', () => {
 const vocabSubject = {
  id: 'vocab:山',
  type: 'vocabulary',
  level: 1,
  meaning: 'Mountain',
  readings: [{ reading: 'やま' }],
  otherReadings: ['さん'],
  meaningMnemonic: 'It is a mountain.',
  readingMnemonic: 'Yama is mountain.',
  components: [{ id: 'kanji:山', name: 'Mountain', character: '山' }, { id: 'radical:missing' }],
  sentences: [{ japanese: '山に登る。', english: 'Climb a mountain.' }],
 };

 const meaningOnly = subjectInfo(vocabSubject, { revealMeaning: true, revealReading: false });
 assert.deepEqual(meaningOnly.meaningSection, { meanings: ['Mountain'], mnemonic: 'It is a mountain.' });
 assert.equal(meaningOnly.readingSection, null);
 assert.deepEqual(meaningOnly.sentences, [{ japanese: '山に登る。', english: 'Climb a mountain.' }]);
 assert.equal(meaningOnly.sourceUrl, null);
 assert.deepEqual(meaningOnly.components, [
  { id: 'kanji:山', name: 'Mountain', character: '山', fallbackType: 'kanji' },
  { id: 'radical:missing', name: '', character: '', fallbackType: 'radical' },
 ]);

 const readingOnly = subjectInfo(vocabSubject, { revealMeaning: false, revealReading: true });
 assert.equal(readingOnly.meaningSection, null);
 assert.deepEqual(readingOnly.readingSection, {
  isKanji: false,
  kanjiReadings: null,
  readings: ['やま'],
  mnemonic: 'Yama is mountain.',
  otherReadings: ['さん'],
 });
 assert.deepEqual(readingOnly.sentences, []);

 const unmappedKanji = subjectInfo({
  id: 'kanji:?',
  type: 'kanji',
  level: 1,
  meaning: 'Unknown',
  readings: ['あ'],
 });
 assert.equal(unmappedKanji.readingSection.isKanji, true);
 assert.equal(unmappedKanji.readingSection.kanjiReadings, null);
 assert.deepEqual(unmappedKanji.readingSection.readings, ['あ']);

 const radicalInfo = subjectInfo(radical('radical:cross'));
 assert.equal(radicalInfo.readingSection, null);
 assert.ok(radicalInfo.meaningSection);
});

test('checkAnswer returns nearMiss in original display casing for 1-2 edit misses on 3+ char inputs', () => {
 const threeCharSubject = { id: 'kanji:犬', type: 'kanji', meaning: 'Dog', meanings: ['Dog', 'Hound'] };
 const dogMiss = checkAnswer(threeCharSubject, 'meaning', 'dug');
 assert.equal(dogMiss.correct, false);
 assert.equal(dogMiss.nearMiss, 'Dog');

 const dogTransp = checkAnswer(threeCharSubject, 'meaning', 'dgo');
 assert.equal(dogTransp.correct, false);
 assert.equal(dogTransp.nearMiss, 'Dog');

 const transpositionSubject = { id: 'kanji:山', type: 'kanji', meaning: 'Mountain', meanings: ['Mountain', 'Peak'] };
 const transpAccepted = checkAnswer(transpositionSubject, 'meaning', 'Mountian');
 assert.equal(transpAccepted.correct, true);
 assert.equal('nearMiss' in transpAccepted, false);

 const twoEditTransp = checkAnswer(transpositionSubject, 'meaning', 'Pake');
 assert.equal(twoEditTransp.correct, false);
 assert.equal(twoEditTransp.nearMiss, 'Peak');

 const multiMeaning = { id: 'kanji:大', type: 'kanji', meaning: 'Large', meanings: ['Large', 'Big', 'Great'] };
 const greatMiss = checkAnswer(multiMeaning, 'meaning', 'grate');
 assert.equal(greatMiss.correct, false);
 assert.equal(greatMiss.nearMiss, 'Great');
});

test('checkAnswer omits nearMiss on short inputs, distant misses, accepted answers, and retries', () => {
 const subject = { id: 'kanji:犬', type: 'kanji', meaning: 'Dog', meanings: ['Dog', 'Canine'] };

 // Short normalized input (< 3 chars), even within distance 1 of 'Dog'
 const shortMiss = checkAnswer(subject, 'meaning', 'do');
 assert.equal(shortMiss.correct, false);
 assert.equal('nearMiss' in shortMiss, false);

 // Punctuation-padded short normalized input (' d o ' -> 'do', 2 chars? No, 'd o' is 3; use 'd!' -> 'd', or 'do!' -> 'do')
 const punctuatedShort = checkAnswer(subject, 'meaning', 'do!');
 assert.equal(punctuatedShort.correct, false);
 assert.equal('nearMiss' in punctuatedShort, false);

 // Distant input (> 2 edits from all accepted meanings)
 const distantMiss = checkAnswer(subject, 'meaning', 'elephant');
 assert.equal(distantMiss.correct, false);
 assert.equal('nearMiss' in distantMiss, false);

 // Exact accepted match
 const exactMatch = checkAnswer(subject, 'meaning', 'dog');
 assert.equal(exactMatch.correct, true);
 assert.equal('nearMiss' in exactMatch, false);

 // Allowed typo match
 const typoMatch = checkAnswer(subject, 'meaning', 'canin');
 assert.equal(typoMatch.correct, true);
 assert.equal(typoMatch.typo, true);
 assert.equal('nearMiss' in typoMatch, false);

 // Retry results (empty and non-English script)
 const emptyRetry = checkAnswer(subject, 'meaning', '   ');
 assert.equal(emptyRetry.retry, true);
 assert.equal('nearMiss' in emptyRetry, false);

 const scriptRetry = checkAnswer(subject, 'meaning', 'いぬ');
 assert.equal(scriptRetry.retry, true);
 assert.equal('nearMiss' in scriptRetry, false);
});
