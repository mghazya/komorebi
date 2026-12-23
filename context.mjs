/**
 * Practice in context — on-demand grammar & sentence pack loader, session state,
 * first-attempt + follow-up scoring, and isolated completion recording.
 *
 * Pack files are loaded only when opened by the learner, never on dashboard startup.
 * Completion is stored under `profile.contextPractice[packId]` and never touches
 * `profile.progress` (SRS stages or review dates), `profile.unlockedLevel`, or `profile.history`.
 */
import { isSafeDataPath } from './curriculum.mjs';

export const CONTEXT_PACK_1_PATH = './data/context-pack-1.json';
export const CONTEXT_PACK_2_PATH = './data/context-pack-2.json';
export const CONTEXT_PACK_3_PATH = './data/context-pack-3.json';
export const CONTEXT_PACK_4_PATH = './data/context-pack-4.json';
export const CONTEXT_PACK_5_PATH = './data/context-pack-5.json';
export const CONTEXT_PACK_6_PATH = './data/context-pack-6.json';
export const CONTEXT_PACK_7_PATH = './data/context-pack-7.json';
export const CONTEXT_PACK_8_PATH = './data/context-pack-8.json';
export const CONTEXT_PACK_9_PATH = './data/context-pack-9.json';
export const CONTEXT_PACK_10_PATH = './data/context-pack-10.json';
export const CONTEXT_PACK_11_PATH = './data/context-pack-11.json';
export const CONTEXT_PACK_12_PATH = './data/context-pack-12.json';

export const ALL_PACKS_PRACTISED_MESSAGE =
  'You’ve practised all currently available packs. Keep reviewing; more lessons are being added.';

export const CONTEXT_PACKS = Object.freeze([
  Object.freeze({
    id: 'pack:beginner-1',
    title: 'Beginner Pack 1',
    subtitle: 'Copula, Noun Modifier & Inanimate Existence',
    label: '3 patterns · 6 questions',
    patternsSummary: 'は…です, の, に…があります',
    patternsCount: 3,
    questionsCount: 6,
    prerequisites: Object.freeze([]),
    path: CONTEXT_PACK_1_PATH,
    status: 'live',
  }),
  Object.freeze({
    id: 'pack:beginner-2',
    title: 'Beginner Pack 2',
    subtitle: 'Questions, Shared Topics & Requests',
    label: '3 patterns · 6 questions',
    patternsSummary: '…ですか, も, を下さい',
    patternsCount: 3,
    questionsCount: 6,
    prerequisites: Object.freeze(['pack:beginner-1']),
    path: CONTEXT_PACK_2_PATH,
    status: 'live',
  }),
  Object.freeze({
    id: 'pack:beginner-3',
    title: 'Beginner Pack 3',
    subtitle: 'Living Beings, Joining Nouns & Past Facts',
    label: '3 patterns · 6 questions',
    patternsSummary: 'に…がいます, と, でした',
    patternsCount: 3,
    questionsCount: 6,
    prerequisites: Object.freeze(['pack:beginner-1']),
    path: CONTEXT_PACK_3_PATH,
    status: 'live',
  }),
  Object.freeze({
    id: 'pack:beginner-4',
    title: 'Beginner Pack 4',
    subtitle: 'Everyday Actions — Destination, Direct Object & Polite Verbs',
    label: '3 patterns · 6 questions',
    patternsSummary: 'に (enter), を (object), ます / ません',
    patternsCount: 3,
    questionsCount: 6,
    prerequisites: Object.freeze(['pack:beginner-1', 'pack:beginner-2']),
    path: CONTEXT_PACK_4_PATH,
    status: 'live',
  }),
  Object.freeze({
    id: 'pack:beginner-5',
    title: 'Beginner Pack 5',
    subtitle: 'Actions, Accompaniment & Movement Origin',
    label: '3 patterns · 6 questions',
    patternsSummary: 'で (action), と (with), から (from)',
    patternsCount: 3,
    questionsCount: 6,
    prerequisites: Object.freeze(['pack:beginner-3', 'pack:beginner-4']),
    path: CONTEXT_PACK_5_PATH,
    status: 'live',
  }),
  Object.freeze({
    id: 'pack:beginner-6',
    title: 'Beginner Pack 6',
    subtitle: 'Time Points, Movement Extent & Polite Past Actions',
    label: '3 patterns · 6 questions',
    patternsSummary: 'に (time), から…まで, ました / ませんでした',
    patternsCount: 3,
    questionsCount: 6,
    prerequisites: Object.freeze(['pack:beginner-4', 'pack:beginner-5']),
    path: CONTEXT_PACK_6_PATH,
    status: 'live',
  }),
  Object.freeze({
    id: 'pack:beginner-7',
    title: 'Beginner Pack 7',
    subtitle: 'Describing Things — Adjectives, Negative Forms & Clause Contrast',
    label: '3 patterns · 6 questions',
    patternsSummary: '大きい (adjective), 〜くないです, …ですが、…',
    patternsCount: 3,
    questionsCount: 6,
    prerequisites: Object.freeze(['pack:beginner-1', 'pack:beginner-3']),
    path: CONTEXT_PACK_7_PATH,
    status: 'live',
  }),
  Object.freeze({
    id: 'pack:beginner-8',
    title: 'Beginner Pack 8',
    subtitle: 'Everyday Questions — Who, What & Where',
    label: '3 patterns · 6 questions',
    patternsSummary: '何 (なん), どこ, だれ',
    patternsCount: 3,
    questionsCount: 6,
    prerequisites: Object.freeze(['pack:beginner-2', 'pack:beginner-3']),
    path: CONTEXT_PACK_8_PATH,
    status: 'live',
  }),
  Object.freeze({
    id: 'pack:beginner-9',
    title: 'Beginner Pack 9',
    subtitle: 'Wants, Likes & Subject Markers',
    label: '3 patterns · 6 questions',
    patternsSummary: 'ほしいです, 好きです / 嫌いです, が (target)',
    patternsCount: 3,
    questionsCount: 6,
    prerequisites: Object.freeze(['pack:beginner-7']),
    path: CONTEXT_PACK_9_PATH,
    status: 'live',
  }),
  Object.freeze({
    id: 'pack:beginner-10',
    title: 'Beginner Pack 10',
    subtitle: 'Means of Travel, Exemplary Lists & Conversational Nuance',
    label: '3 patterns · 6 questions',
    patternsSummary: 'で (means), や (listing), よ / ね (conversational)',
    patternsCount: 3,
    questionsCount: 6,
    prerequisites: Object.freeze(['pack:beginner-5', 'pack:beginner-8']),
    path: CONTEXT_PACK_10_PATH,
    status: 'live',
  }),
  Object.freeze({
    id: 'pack:beginner-11',
    title: 'Beginner Pack 11',
    subtitle: 'Past Negative States, Linked Descriptions & Degree',
    label: '3 patterns · 6 questions',
    patternsSummary: 'ではありませんでした, 〜くて / 〜で, あまり 〜ないです / 〜ません',
    patternsCount: 3,
    questionsCount: 6,
    prerequisites: Object.freeze(['pack:beginner-3', 'pack:beginner-7', 'pack:beginner-9']),
    path: CONTEXT_PACK_11_PATH,
    status: 'live',
  }),
  Object.freeze({
    id: 'pack:beginner-12',
    title: 'Beginner Pack 12',
    subtitle: 'Action Desires & Polite Invitations',
    label: '3 patterns · 6 questions',
    patternsSummary: '〜たいです / たくないです, 〜ましょう, 〜ませんか',
    patternsCount: 3,
    questionsCount: 6,
    prerequisites: Object.freeze(['pack:beginner-4', 'pack:beginner-8', 'pack:beginner-9']),
    path: CONTEXT_PACK_12_PATH,
    status: 'live',
  }),
]);

export const CONTEXT_PACK_META = CONTEXT_PACKS[0];

export function getContextPackMeta(packId = CONTEXT_PACK_META.id) {
  return CONTEXT_PACKS.find((p) => p.id === packId) || null;
}

/**
 * Pure, read-only recommendation of one manageable next published grammar pack
 * in strict prerequisite order. Never recommends unpublished/draft packs, never
 * implies mastery, and never mutates the learner profile.
 */
export function recommendNextGrammarPack(profile, packs = CONTEXT_PACKS) {
  const practiceMap = isPlainObject(profile?.contextPractice) ? profile.contextPractice : {};
  const livePacks = (Array.isArray(packs) ? packs : []).filter((p) => p && p.status === 'live');
  const unpractised = livePacks.filter((p) => !isPlainObject(practiceMap[p.id]));
  if (!unpractised.length) {
    return {
      recommendedPack: null,
      allPractised: livePacks.length > 0,
      endOfPublishedMessage: livePacks.length > 0 ? ALL_PACKS_PRACTISED_MESSAGE : null,
    };
  }
  const eligible = unpractised.find((p) =>
    !Array.isArray(p.prerequisites) || p.prerequisites.every((pre) => isPlainObject(practiceMap[pre])),
  );
  return {
    recommendedPack: eligible || unpractised[0],
    allPractised: false,
    endOfPublishedMessage: null,
  };
}

export class ContextPackError extends Error {
  constructor(message, code = 'CONTEXT_PACK_ERROR') {
    super(message);
    this.name = 'ContextPackError';
    this.code = code;
  }
}

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const deepCopy = (value) => JSON.parse(JSON.stringify(value));
const SRS_PREFIX = /^(?:radical|kanji|vocabulary):/;

function validateChoicesList(choices, correctChoice, ownerId) {
  if (!Array.isArray(choices) || choices.length < 2 || typeof correctChoice !== 'string') {
    throw new ContextPackError(`Question ${ownerId} has invalid choices.`, 'BAD_PACK');
  }
  const choiceIds = new Set();
  const choiceTexts = new Set();
  for (const c of choices) {
    if (!isPlainObject(c) || typeof c.id !== 'string' || !c.id || choiceIds.has(c.id) ||
      typeof c.text !== 'string' || !c.text.trim() ||
      typeof c.explanation !== 'string' || !c.explanation.trim()) {
      throw new ContextPackError(`Question ${ownerId} has an invalid answer choice.`, 'BAD_PACK');
    }
    const normText = c.text.trim();
    if (choiceTexts.has(normText)) {
      throw new ContextPackError(`Question ${ownerId} has duplicate choice text "${normText}".`, 'BAD_PACK');
    }
    choiceIds.add(c.id);
    choiceTexts.add(normText);
  }
  if (!choiceIds.has(correctChoice)) {
    throw new ContextPackError(`Question ${ownerId} is missing its expected choice.`, 'BAD_PACK');
  }
}

function validateWordsList(words, sentenceText, ownerId) {
  if (!Array.isArray(words) || !words.length) {
    throw new ContextPackError(`Word help for ${ownerId} must be a non-empty array.`, 'BAD_PACK');
  }
  let reconstructed = '';
  for (const w of words) {
    if (!isPlainObject(w) || typeof w.text !== 'string' || !w.text) {
      throw new ContextPackError(`Word help item in ${ownerId} has invalid text.`, 'BAD_PACK');
    }
    reconstructed += w.text;
    if (w.blank) {
      if (w.text !== '（　）' && w.text !== '(  )' && w.text !== '（ ）') {
        throw new ContextPackError(`Blank word item in ${ownerId} must represent the sentence blank.`, 'BAD_PACK');
      }
      if (w.kana !== undefined || w.romaji !== undefined || w.meaning !== undefined) {
        throw new ContextPackError(`Blank word item in ${ownerId} must not reveal kana, romaji, or meaning.`, 'BAD_PACK');
      }
    } else if (w.punctuation) {
      // Punctuation like '。' or '、' without word help
    } else {
      if (typeof w.kana !== 'string' || !w.kana.trim() ||
        typeof w.romaji !== 'string' || !w.romaji.trim() ||
        typeof w.meaning !== 'string' || !w.meaning.trim()) {
        throw new ContextPackError(`Word "${w.text}" in ${ownerId} must specify kana, romaji, and meaning.`, 'BAD_PACK');
      }
    }
  }
  if (reconstructed !== sentenceText) {
    throw new ContextPackError(
      `Word help in ${ownerId} does not match sentence: "${reconstructed}" vs "${sentenceText}".`,
      'BAD_PACK'
    );
  }
}

function validateDialogueTurns(dialogue, words, ownerId) {
  if (!Array.isArray(dialogue) || dialogue.length < 2) {
    throw new ContextPackError(`Dialogue in ${ownerId} must have at least two speaker turns.`, 'BAD_PACK');
  }
  const EXPECTED_SPEAKERS = ['A', 'B'];
  const flattenedTurnWords = [];
  for (let i = 0; i < dialogue.length; i++) {
    const turn = dialogue[i];
    const expectedSpeaker = EXPECTED_SPEAKERS[i % 2];
    if (!isPlainObject(turn) || turn.speaker !== expectedSpeaker ||
      typeof turn.japanese !== 'string' || !turn.japanese.trim()) {
      throw new ContextPackError(
        `Dialogue turn ${i + 1} in ${ownerId} must specify speaker "${expectedSpeaker}" and non-empty japanese text.`,
        'BAD_PACK'
      );
    }
    if (/[「」]/.test(turn.japanese)) {
      throw new ContextPackError(
        `Dialogue turn ${i + 1} in ${ownerId} must use explicit speaker turns rather than quotation marks.`,
        'BAD_PACK'
      );
    }
    if (turn.reading !== undefined && (typeof turn.reading !== 'string' || !turn.reading.trim())) {
      throw new ContextPackError(`Dialogue turn ${i + 1} in ${ownerId} has an invalid reading.`, 'BAD_PACK');
    }
    validateWordsList(turn.words, turn.japanese, `${ownerId} (Speaker ${turn.speaker})`);
    flattenedTurnWords.push(...turn.words);
  }
  if (words !== undefined) {
    if (!Array.isArray(words) || words.length !== flattenedTurnWords.length) {
      throw new ContextPackError(`Top-level words in dialogue ${ownerId} must match the flattened dialogue turn words.`, 'BAD_PACK');
    }
    for (let idx = 0; idx < flattenedTurnWords.length; idx++) {
      const tw = flattenedTurnWords[idx];
      const fw = words[idx];
      if (!isPlainObject(fw) || fw.text !== tw.text || Boolean(fw.blank) !== Boolean(tw.blank) ||
        Boolean(fw.punctuation) !== Boolean(tw.punctuation) || fw.kana !== tw.kana ||
        fw.romaji !== tw.romaji || fw.meaning !== tw.meaning) {
        throw new ContextPackError(`Word at index ${idx} in dialogue ${ownerId} does not match its speaker turn word.`, 'BAD_PACK');
      }
    }
  }
  return flattenedTurnWords;
}

export function validateContextPack(data) {
  if (!isPlainObject(data) || data.schemaVersion !== 1 || typeof data.id !== 'string' || !data.id.startsWith('pack:') ||
    typeof data.title !== 'string' || !data.title.trim() || !Array.isArray(data.patterns) || !data.patterns.length) {
    throw new ContextPackError('This practice pack is not in a supported format.', 'BAD_PACK');
  }
  const normalized = deepCopy(data);
  const patternIds = new Set();
  const questionIds = new Set();
  const followUpIds = new Set();

  for (const pattern of normalized.patterns) {
    if (!isPlainObject(pattern) || typeof pattern.id !== 'string' || !pattern.id.startsWith('grammar:') ||
      SRS_PREFIX.test(pattern.id) || patternIds.has(pattern.id) ||
      typeof pattern.pattern !== 'string' || !pattern.pattern.trim() ||
      typeof pattern.gloss !== 'string' || !pattern.gloss.trim() ||
      typeof pattern.summary !== 'string' || !pattern.summary.trim() ||
      !Array.isArray(pattern.examples) || !pattern.examples.length ||
      !Array.isArray(pattern.questions) || !pattern.questions.length) {
      throw new ContextPackError('This practice pack contains an invalid grammar pattern.', 'BAD_PACK');
    }
    patternIds.add(pattern.id);

    for (const ex of pattern.examples) {
      if (!isPlainObject(ex) || typeof ex.id !== 'string' || !ex.id ||
        typeof ex.japanese !== 'string' || !ex.japanese.trim() ||
        typeof ex.english !== 'string' || !ex.english.trim()) {
        throw new ContextPackError(`Pattern ${pattern.id} has an invalid example.`, 'BAD_PACK');
      }
    }

    for (const q of pattern.questions) {
      if (!isPlainObject(q) || typeof q.id !== 'string' || !q.id.startsWith('question:') ||
        SRS_PREFIX.test(q.id) || questionIds.has(q.id) ||
        typeof q.prompt !== 'string' || !q.prompt.trim() ||
        typeof q.japanese !== 'string' || !q.japanese.trim()) {
        throw new ContextPackError(`Pattern ${pattern.id} has an invalid question.`, 'BAD_PACK');
      }
      questionIds.add(q.id);
      validateChoicesList(q.choices, q.correctChoice, q.id);
      if (q.dialogue !== undefined) {
        q.words = validateDialogueTurns(q.dialogue, q.words, q.id);
        const expectedDialogueJp = q.dialogue.map((t) => `${t.speaker}: ${t.japanese}`).join(' ');
        if (q.japanese !== expectedDialogueJp) {
          throw new ContextPackError(
            `Dialogue question ${q.id} japanese "${q.japanese}" must match "${expectedDialogueJp}".`,
            'BAD_PACK'
          );
        }
      } else if (q.words !== undefined) {
        validateWordsList(q.words, q.japanese, q.id);
      }

      const fu = q.followUp;
      if (!isPlainObject(fu) || typeof fu.id !== 'string' || !fu.id.startsWith('followup:') ||
        SRS_PREFIX.test(fu.id) || followUpIds.has(fu.id) ||
        typeof fu.prompt !== 'string' || !fu.prompt.trim() ||
        typeof fu.japanese !== 'string' || !fu.japanese.trim() ||
        fu.japanese.trim() === q.japanese.trim()) {
        throw new ContextPackError(`Question ${q.id} is missing a valid fresh follow-up question.`, 'BAD_PACK');
      }
      followUpIds.add(fu.id);
      validateChoicesList(fu.choices, fu.correctChoice, fu.id);
      if (fu.dialogue !== undefined) {
        fu.words = validateDialogueTurns(fu.dialogue, fu.words, fu.id);
        const expectedFollowUpJp = fu.dialogue.map((t) => `${t.speaker}: ${t.japanese}`).join(' ');
        if (fu.japanese !== expectedFollowUpJp) {
          throw new ContextPackError(
            `Dialogue follow-up ${fu.id} japanese "${fu.japanese}" must match "${expectedFollowUpJp}".`,
            'BAD_PACK'
          );
        }
      } else if (fu.words !== undefined) {
        validateWordsList(fu.words, fu.japanese, fu.id);
      }

      const we = fu.workedExample;
      if (!isPlainObject(we) || typeof we.japanese !== 'string' || !we.japanese.trim() ||
        typeof we.english !== 'string' || !we.english.trim() ||
        typeof we.breakdown !== 'string' || !we.breakdown.trim()) {
        throw new ContextPackError(`Follow-up ${fu.id} is missing a valid worked example.`, 'BAD_PACK');
      }
    }
  }

  return normalized;
}

export async function loadContextPack({
  fetch = globalThis.fetch?.bind(globalThis),
  packId = null,
  path = null,
} = {}) {
  const resolvedPath = path || (packId ? getContextPackMeta(packId)?.path : CONTEXT_PACK_1_PATH);
  if (!resolvedPath || !isSafeDataPath(resolvedPath)) {
    throw new ContextPackError('Invalid practice pack path.', 'BAD_PATH');
  }
  if (typeof fetch !== 'function') {
    throw new ContextPackError('Practice pack could not be loaded right now.', 'NETWORK');
  }
  let response;
  try {
    response = await fetch(resolvedPath, { cache: 'no-cache' });
  } catch {
    throw new ContextPackError('Practice pack could not be loaded. Check your connection and try again.', 'NETWORK');
  }
  if (!response || !response.ok) {
    throw new ContextPackError('Practice pack could not be loaded right now. Your lessons and reviews are still ready.', 'NETWORK');
  }
  let raw;
  try {
    raw = await response.json();
  } catch {
    throw new ContextPackError('Practice pack data could not be read.', 'BAD_PACK');
  }
  return validateContextPack(raw);
}

function buildContextSessionState(pack, startedAt = Date.now()) {
  const validated = validateContextPack(pack);
  const questions = [];
  validated.patterns.forEach((pattern, pIdx) => {
    pattern.questions.forEach((q, qIdx) => {
      questions.push({
        ...q,
        patternId: pattern.id,
        patternIndex: pIdx,
        patternQuestionIndex: qIdx,
      });
    });
  });

  return {
    mode: 'context',
    phase: 'quiz',
    pack: validated,
    questions,
    position: 0,
    inFollowUp: false,
    showReading: false,
    activeWordHelp: null,
    selectedChoice: null,
    triedChoices: {},
    feedback: null,
    firstAttempts: {},
    awaitingFollowUp: {},
    followUpResults: {},
    resolved: {},
    startedAt,
  };
}

/**
 * Evaluates a learner's selected choice in Practice in context:
 * - On the original question (`!session.inFollowUp`):
 *   - First attempt is permanently recorded in `firstAttempts[q.id]`.
 *   - If right: marks `resolved[q.id] = true` so the learner can advance.
 *   - If wrong: explains the specific misunderstanding, marks `awaitingFollowUp[q.id] = true`,
 *     and locks the original question so the missed sentence is not immediately repeated.
 * - On the follow-up question (`session.inFollowUp === true`):
 *   - Records the follow-up outcome separately in `followUpResults[q.id]`.
 *   - If right: explains why the follow-up choice works and marks `resolved[q.id] = true`.
 *   - If wrong: explains why the follow-up choice doesn't work, attaches the prewritten
 *     `workedExample`, and marks `resolved[q.id] = true` so the learner can continue.
 */
function selectContextChoice(session, choiceId) {
  if (!session || session.mode !== 'context' || session.phase !== 'quiz') {
    return { session, blocked: false };
  }
  const q = session.questions?.[session.position];
  if (!q || session.resolved?.[q.id]) {
    return { session, blocked: false };
  }

  if (!session.inFollowUp) {
    if (session.awaitingFollowUp?.[q.id]) {
      return { session, blocked: true };
    }
    const choice = q.choices.find((c) => c.id === choiceId);
    if (!choice) return { session, blocked: false };

    const isCorrect = choice.id === q.correctChoice;
    const firstAttempts = { ...(session.firstAttempts || {}), [q.id]: isCorrect };
    const triedChoices = { ...(session.triedChoices || {}), [q.id]: [choice.id] };
    const resolved = { ...(session.resolved || {}) };
    const awaitingFollowUp = { ...(session.awaitingFollowUp || {}) };

    if (isCorrect) {
      resolved[q.id] = true;
    } else {
      awaitingFollowUp[q.id] = true;
    }

    return {
      blocked: false,
      session: {
        ...session,
        selectedChoice: choice.id,
        triedChoices,
        firstAttempts,
        awaitingFollowUp,
        resolved,
        feedback: {
          stage: 'primary',
          questionId: q.id,
          choiceId: choice.id,
          text: choice.text,
          lang: choice.lang || 'en',
          correct: isCorrect,
          explanation: choice.explanation,
          workedExample: null,
        },
      },
    };
  }

  // Follow-up stage for a missed original question
  const fu = q.followUp;
  if (!fu) return { session, blocked: false };
  const choice = fu.choices.find((c) => c.id === choiceId);
  if (!choice) return { session, blocked: false };

  const isCorrect = choice.id === fu.correctChoice;
  const triedChoices = { ...(session.triedChoices || {}), [fu.id]: [choice.id] };
  const followUpResults = {
    ...(session.followUpResults || {}),
    [q.id]: {
      questionId: q.id,
      followUpId: fu.id,
      choiceId: choice.id,
      correct: isCorrect,
      workedExampleShown: !isCorrect,
    },
  };
  const resolved = { ...(session.resolved || {}), [q.id]: true };

  return {
    blocked: false,
    session: {
      ...session,
      selectedChoice: choice.id,
      triedChoices,
      followUpResults,
      resolved,
      feedback: {
        stage: 'followup',
        questionId: q.id,
        followUpId: fu.id,
        choiceId: choice.id,
        text: choice.text,
        lang: choice.lang || 'en',
        correct: isCorrect,
        explanation: choice.explanation,
        workedExample: isCorrect ? null : deepCopy(fu.workedExample),
      },
    },
  };
}

/**
 * Transitions from a missed original question's misunderstanding explanation
 * to its fresh, prewritten follow-up question testing the same grammar point.
 */
function startContextFollowUp(session) {
  if (!session || session.mode !== 'context' || session.phase !== 'quiz') return session;
  const q = session.questions?.[session.position];
  if (!q || session.inFollowUp || !session.awaitingFollowUp?.[q.id] || session.resolved?.[q.id]) {
    return session;
  }
  return {
    ...session,
    inFollowUp: true,
    showReading: false,
    activeWordHelp: null,
    selectedChoice: null,
    feedback: null,
  };
}

function scoreContextSession(session) {
  const questions = session?.questions || [];
  const total = questions.length;
  const correct = questions.filter((q) => session?.firstAttempts?.[q.id] === true).length;
  const resolvedCount = questions.filter((q) => session?.resolved?.[q.id] === true).length;
  const complete = total > 0 && resolvedCount === total;
  const missedQuestions = questions
    .filter((q) => session?.firstAttempts?.[q.id] === false)
    .map((q) => q.id);
  const followUpItems = {};
  let followUpAttempted = 0;
  let followUpCorrect = 0;
  let workedExamplesShown = 0;
  for (const q of questions) {
    const res = session?.followUpResults?.[q.id];
    if (res) {
      followUpAttempted += 1;
      if (res.correct) followUpCorrect += 1;
      if (res.workedExampleShown) workedExamplesShown += 1;
      followUpItems[q.id] = {
        followUpId: res.followUpId,
        choiceId: res.choiceId,
        correct: Boolean(res.correct),
        workedExampleShown: Boolean(res.workedExampleShown),
      };
    }
  }
  return {
    correct,
    total,
    resolvedCount,
    complete,
    missedQuestions,
    followUp: {
      attempted: followUpAttempted,
      correct: followUpCorrect,
      workedExamplesShown,
      items: followUpItems,
    },
  };
}

/**
 * Saves completion under `profile.contextPractice[pack.id]` for the active learner only.
 * Records both the first-attempt score (`lastScore`, `missedQuestions`) and the separate
 * follow-up outcomes (`followUp`). Refuses to mark an unfinished pack complete, and never
 * modifies `profile.progress`, `profile.unlockedLevel`, or `profile.history`.
 */
function recordContextCompletion(profile, pack, score, now = Date.now()) {
  if (!isPlainObject(profile) || !isPlainObject(pack) || typeof pack.id !== 'string') {
    throw new ContextPackError('Cannot record completion without a valid learner profile and pack.', 'INVALID_ARGS');
  }
  if (!isPlainObject(score) || !score.complete || !Number.isInteger(score.correct) || !Number.isInteger(score.total) ||
    score.total <= 0 || score.correct < 0 || score.correct > score.total) {
    throw new ContextPackError('An unfinished practice pack cannot be marked complete.', 'INCOMPLETE_PACK');
  }
  const next = deepCopy(profile);
  if (!isPlainObject(next.contextPractice)) {
    next.contextPractice = {};
  }
  const prev = isPlainObject(next.contextPractice[pack.id]) ? next.contextPractice[pack.id] : null;
  const prevBest = Number.isInteger(prev?.bestScore?.correct) ? prev.bestScore.correct : -1;
  const bestCorrect = Math.max(prevBest, score.correct);
  const prevAttempts = Number.isInteger(prev?.attempts) && prev.attempts >= 0 ? prev.attempts : 0;

  const missedQuestions = Array.isArray(score.missedQuestions)
    ? score.missedQuestions.filter((id) => typeof id === 'string' && id)
    : [];
  const rawFollowUp = isPlainObject(score.followUp) ? score.followUp : null;
  const followUp = rawFollowUp
    ? {
        attempted: Number.isInteger(rawFollowUp.attempted) && rawFollowUp.attempted >= 0 ? rawFollowUp.attempted : missedQuestions.length,
        correct: Number.isInteger(rawFollowUp.correct) && rawFollowUp.correct >= 0 ? rawFollowUp.correct : 0,
        workedExamplesShown: Number.isInteger(rawFollowUp.workedExamplesShown) && rawFollowUp.workedExamplesShown >= 0 ? rawFollowUp.workedExamplesShown : 0,
        items: isPlainObject(rawFollowUp.items) ? deepCopy(rawFollowUp.items) : {},
      }
    : {
        attempted: 0,
        correct: 0,
        workedExamplesShown: 0,
        items: {},
      };

  next.contextPractice[pack.id] = {
    completedAt: now,
    patterns: Array.isArray(pack.patterns) ? pack.patterns.map((p) => p.id) : [],
    lastScore: { correct: score.correct, total: score.total },
    bestScore: { correct: bestCorrect, total: score.total },
    missedQuestions,
    followUp,
    attempts: prevAttempts + 1,
  };
  return next;
}

function formatEnglishQuote(text, { allowSpeakerPrefix = false } = {}) {
  if (typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (!trimmed) return '';
  const pattern = allowSpeakerPrefix ? /^(?:[“"]|A:\s)/ : /^[“"]/;
  return pattern.test(trimmed) ? trimmed : `“${trimmed}”`;
}

const TRAILING_PUNCT_RE = /^[。、！？.,!?]$/;

function resolveActiveWords(activeQ) {
  if (!activeQ) return null;
  if (Array.isArray(activeQ.words) && activeQ.words.length) return activeQ.words;
  if (Array.isArray(activeQ.dialogue) && activeQ.dialogue.length >= 2) {
    const flat = activeQ.dialogue.flatMap((t) => (Array.isArray(t.words) ? t.words : []));
    return flat.length ? flat : null;
  }
  return null;
}

function buildContextTokens(tokenList, startIdx = 0, activeWordHelp = null) {
  if (!Array.isArray(tokenList) || !tokenList.length) return [];
  const tokens = [];
  for (let localIdx = 0; localIdx < tokenList.length; localIdx += 1) {
    const w = tokenList[localIdx];
    const wordIndex = startIdx + localIdx;
    if (w.punctuation) {
      const prev = localIdx > 0 ? tokenList[localIdx - 1] : null;
      if (prev && (prev.blank || !prev.punctuation) && TRAILING_PUNCT_RE.test(w.text)) {
        continue;
      }
      tokens.push({
        kind: 'punct',
        text: w.text,
        wordIndex,
        active: false,
        trailingPunct: null,
      });
      continue;
    }
    const nextToken = tokenList[localIdx + 1];
    const trailingPunct = (nextToken && nextToken.punctuation && TRAILING_PUNCT_RE.test(nextToken.text))
      ? nextToken.text
      : null;
    if (w.blank) {
      tokens.push({
        kind: 'blank',
        text: '（　）',
        wordIndex,
        active: false,
        trailingPunct,
      });
      continue;
    }
    tokens.push({
      kind: 'word',
      text: w.text,
      wordIndex,
      active: activeWordHelp === wordIndex,
      trailingPunct,
    });
  }
  return tokens;
}

const BLOCKED_SAVE_NOTICE = 'Resolve the cloud connection before making more changes.';
const DEFAULT_CONTEXT_FAIL_NOTICE = 'Your completion could not be saved right now, so your profile is unchanged.';

function normalizeSaveResult(result, failNotice) {
  if (result === true) {
    return { ok: true, blocked: false, notice: null };
  }
  if (result === 'blocked') {
    return { ok: false, blocked: true, notice: BLOCKED_SAVE_NOTICE };
  }
  if (result && typeof result === 'object') {
    const ok = Boolean(result.ok);
    const blocked = !ok && Boolean(result.blocked);
    const rawNotice = typeof result.notice === 'string' && result.notice.trim()
      ? result.notice
      : null;
    return {
      ok,
      blocked,
      notice: rawNotice || (ok ? null : (blocked ? BLOCKED_SAVE_NOTICE : failNotice)),
    };
  }
  return { ok: false, blocked: false, notice: failNotice };
}

/**
 * Create a Practice in Context controller behind an HTML-free seam.
 * @param {object} adapters
 */
export function createContextPractice(adapters = {}) {
  const fetchAdapter = adapters.fetch ?? globalThis.fetch?.bind(globalThis);
  const getProfile = typeof adapters.getProfile === 'function' ? adapters.getProfile : () => null;
  const saveProfile = typeof adapters.saveProfile === 'function' ? adapters.saveProfile : async () => true;
  const getItem = typeof adapters.getItem === 'function' ? adapters.getItem : () => null;
  const onChange = typeof adapters.onChange === 'function' ? adapters.onChange : null;
  const onBusy = typeof adapters.onBusy === 'function' ? adapters.onBusy : null;
  const now = typeof adapters.now === 'function' ? adapters.now : () => Date.now();

  let session = null;
  let busy = false;
  let saving = false;
  let busyMessage = null;
  let asyncToken = 0;

  function setBusyState(value, message = null) {
    busy = Boolean(value);
    busyMessage = busy ? message : null;
    onBusy?.(busy, busy ? busyMessage : undefined);
  }

  function projectFeedback(feedback) {
    if (!feedback) return null;
    if (!feedback.workedExample) return feedback;
    return {
      ...feedback,
      workedExample: {
        ...feedback.workedExample,
        englishText: formatEnglishQuote(feedback.workedExample.english),
      },
    };
  }

  function view() {
    const isBusy = Boolean(busy || saving);
    if (!session) {
      return {
        active: false,
        busy: isBusy,
        busyMessage,
      };
    }
    const resolvedCount = Object.keys(session.resolved || {}).length;
    const totalQuestions = session.questions.length;
    const progressPct = totalQuestions > 0 ? Math.round((resolvedCount / totalQuestions) * 100) : 0;
    const base = {
      active: true,
      busy: isBusy,
      busyMessage,
      mode: 'context',
      phase: session.phase,
      pack: session.pack,
      questions: session.questions,
      position: session.position,
      totalQuestions,
      resolvedCount,
      progressPct,
      inFollowUp: session.inFollowUp,
      showReading: session.showReading,
      activeWordHelp: session.activeWordHelp,
      selectedChoice: session.selectedChoice,
      saveFailed: Boolean(session.saveFailed),
    };

    if (session.phase === 'saving') {
      return {
        ...base,
        score: session.score || null,
        eyebrow: 'PRACTICE IN CONTEXT',
        feedback: null,
        canStartFollowUp: false,
        canAdvance: false,
        nextActionLabel: null,
      };
    }

    if (session.phase === 'done') {
      const score = session.score || scoreContextSession(session);
      const recap = session.questions.map((qItem, idx) => {
        const pat = session.pack.patterns[qItem.patternIndex];
        const firstCorrect = session.firstAttempts?.[qItem.id] === true;
        const followUpResult = session.followUpResults?.[qItem.id] || score.followUp?.items?.[qItem.id] || null;
        return {
          questionId: qItem.id,
          index: idx,
          pattern: pat.pattern,
          japanese: qItem.japanese,
          firstCorrect,
          followUpResult: followUpResult ? deepCopy(followUpResult) : null,
        };
      });
      const curPackIdx = CONTEXT_PACKS.findIndex((pItem) => pItem.id === session.pack.id);
      const nextPack = curPackIdx >= 0 && curPackIdx < CONTEXT_PACKS.length - 1 ? CONTEXT_PACKS[curPackIdx + 1] : null;
      return {
        ...base,
        score,
        eyebrow: `PRACTICE IN CONTEXT · ${session.pack.title.toUpperCase()}`,
        recap,
        nextPack,
        feedback: null,
        canStartFollowUp: false,
        canAdvance: false,
        nextActionLabel: null,
      };
    }

    const q = session.questions[session.position];
    const pat = session.pack.patterns[q.patternIndex];
    const activeQ = session.inFollowUp ? q.followUp : q;
    const isResolved = Boolean(session.resolved?.[q.id]);
    const isAwaitingFollowUp = !session.inFollowUp && Boolean(session.awaitingFollowUp?.[q.id]);
    const choicesLocked = isResolved || isAwaitingFollowUp;
    const tried = session.triedChoices?.[activeQ.id] || [];
    const choices = activeQ.choices.map((c) => {
      const isSelected = session.selectedChoice === c.id;
      const wasTried = tried.includes(c.id);
      const stateClass = isSelected
        ? (c.id === activeQ.correctChoice ? 'is-correct' : 'is-incorrect')
        : (wasTried ? (c.id === activeQ.correctChoice ? 'is-correct' : 'is-tried-wrong') : '');
      return {
        ...c,
        isSelected,
        wasTried,
        stateClass,
        disabled: choicesLocked,
      };
    });

    const dialogueTurns = Array.isArray(activeQ.dialogue) && activeQ.dialogue.length >= 2 ? activeQ.dialogue : null;
    const hasDialogueReading = Boolean(dialogueTurns && dialogueTurns.some((t) => t.reading));
    const reading = session.showReading && activeQ.reading && !hasDialogueReading ? activeQ.reading : null;
    let wordOffset = 0;
    const dialogue = dialogueTurns
      ? dialogueTurns.map((turn) => {
          const turnWords = Array.isArray(turn.words) && turn.words.length ? turn.words : [];
          const turnTokens = turnWords.length
            ? buildContextTokens(turnWords, wordOffset, session.activeWordHelp)
            : [];
          wordOffset += turnWords.length;
          return {
            speaker: turn.speaker,
            japanese: turn.japanese,
            reading: session.showReading && turn.reading ? turn.reading : null,
            tokens: turnTokens,
          };
        })
      : null;
    const tokens = !dialogueTurns && Array.isArray(activeQ.words) && activeQ.words.length
      ? buildContextTokens(activeQ.words, 0, session.activeWordHelp)
      : null;
    const activeWords = resolveActiveWords(activeQ);
    const rawActiveWord = activeWords && typeof session.activeWordHelp === 'number'
      ? activeWords[session.activeWordHelp]
      : null;
    const activeWord = rawActiveWord && !rawActiveWord.blank && !rawActiveWord.punctuation
      ? {
          wordIndex: session.activeWordHelp,
          text: rawActiveWord.text,
          kana: rawActiveWord.kana,
          romaji: rawActiveWord.romaji,
          meaning: rawActiveWord.meaning,
        }
      : null;
    const wordHelp = {
      available: Boolean(activeWords && activeWords.length),
      activeWord,
    };

    return {
      ...base,
      eyebrow: session.inFollowUp
        ? `FOLLOW-UP FOR QUESTION ${session.position + 1} · SAME GRAMMAR POINT`
        : `QUESTION ${session.position + 1} OF ${totalQuestions} · ${q.isFreshSentence ? 'FRESH UNSEEN SENTENCE' : 'EXAMPLE CHECK'}`,
      pattern: {
        ...pat,
        index: q.patternIndex,
        total: session.pack.patterns.length,
        examples: pat.examples.map((ex) => ({
          ...ex,
          reading: session.showReading && ex.reading ? ex.reading : null,
        })),
        linkedSubjects: (pat.subjectIds || []).map((id) => getItem(id)).filter(Boolean),
      },
      question: q,
      activeQuestion: activeQ,
      reading,
      dialogue,
      tokens,
      wordHelp,
      targetMeaningText: formatEnglishQuote(activeQ.targetMeaning, { allowSpeakerPrefix: true }),
      choices,
      choicesLocked,
      isResolved,
      isAwaitingFollowUp,
      canStartFollowUp: isAwaitingFollowUp,
      canAdvance: isResolved,
      nextActionLabel: isResolved
        ? (session.position < totalQuestions - 1
          ? `Next question (${session.position + 2} of ${totalQuestions})`
          : 'Finish practice')
        : null,
      feedback: projectFeedback(session.feedback),
    };
  }

  function makeOutcome(overrides = {}) {
    return {
      ok: true,
      view: view(),
      notice: null,
      blocked: false,
      stale: false,
      loadFailed: false,
      saveFailed: false,
      advanced: false,
      completed: false,
      ...overrides,
    };
  }

  function catalog(profile = getProfile()) {
    const practiceMap = isPlainObject(profile?.contextPractice) ? profile.contextPractice : {};
    const packs = CONTEXT_PACKS.map((meta) => {
      const record = isPlainObject(practiceMap[meta.id]) ? deepCopy(practiceMap[meta.id]) : null;
      return {
        ...meta,
        completed: Boolean(record),
        record,
      };
    });
    const totalPacks = packs.length;
    const completedCount = packs.filter((p) => p.completed).length;
    const allCompleted = totalPacks > 0 && completedCount === totalPacks;
    const rec = recommendNextGrammarPack(profile, CONTEXT_PACKS);
    const nextPack = rec.recommendedPack || packs[0] || null;
    return {
      totalPacks,
      completedCount,
      allCompleted,
      allPractised: rec.allPractised,
      recommendedPack: rec.recommendedPack,
      endOfPublishedMessage: rec.endOfPublishedMessage,
      nextPack,
      packs,
    };
  }

  function captureAsyncGuard(ownerId = getProfile()?.id ?? null) {
    return {
      ownerId,
      asyncToken: ++asyncToken,
    };
  }

  function isStaleAsync(guard, { clearSessionOnOwnerChange = false } = {}) {
    const currentOwnerId = getProfile()?.id ?? null;
    const isStale = guard.asyncToken !== asyncToken || currentOwnerId !== guard.ownerId;
    if (!isStale) return false;
    if (guard.asyncToken === asyncToken) {
      if (busy) setBusyState(false);
      saving = false;
      if (clearSessionOnOwnerChange && currentOwnerId !== guard.ownerId) {
        session = null;
      }
    }
    return true;
  }

  async function open(packId = CONTEXT_PACK_META.id) {
    if (busy || saving) {
      return makeOutcome({ ok: false, blocked: true });
    }
    const targetPackId = packId || CONTEXT_PACK_META.id;
    const meta = getContextPackMeta(targetPackId);
    const guard = captureAsyncGuard();

    setBusyState(true, 'Opening practice pack…');
    let pack;
    try {
      pack = await loadContextPack({
        fetch: fetchAdapter,
        packId: targetPackId,
        path: meta?.path,
      });
    } catch (error) {
      if (isStaleAsync(guard)) {
        return makeOutcome({ ok: false, stale: true });
      }
      setBusyState(false);
      return makeOutcome({
        ok: false,
        loadFailed: true,
        notice: error?.message || 'Practice pack could not be loaded right now. Your lessons and reviews are still ready.',
      });
    }

    if (isStaleAsync(guard)) {
      return makeOutcome({ ok: false, stale: true });
    }

    setBusyState(false);
    session = buildContextSessionState(pack, now());
    onChange?.(view());
    return makeOutcome({ ok: true });
  }

  function requireActiveQuiz() {
    if (busy || saving) {
      return makeOutcome({ ok: false, blocked: true });
    }
    if (!session || session.phase !== 'quiz') {
      return makeOutcome({ ok: false });
    }
    return null;
  }

  function choose(choiceId) {
    const blockedOutcome = requireActiveQuiz();
    if (blockedOutcome) return blockedOutcome;
    const { session: nextSession, blocked } = selectContextChoice(session, choiceId);
    if (blocked) {
      return makeOutcome({ ok: false, blocked: true });
    }
    if (nextSession === session) {
      return makeOutcome({ ok: false });
    }
    session = nextSession;
    onChange?.(view());
    return makeOutcome({ ok: true });
  }

  function startFollowUp() {
    const blockedOutcome = requireActiveQuiz();
    if (blockedOutcome) return blockedOutcome;
    const nextSession = startContextFollowUp(session);
    if (nextSession === session) {
      return makeOutcome({ ok: false });
    }
    session = nextSession;
    onChange?.(view());
    return makeOutcome({ ok: true });
  }

  function toggleReading() {
    const blockedOutcome = requireActiveQuiz();
    if (blockedOutcome) return blockedOutcome;
    session = {
      ...session,
      showReading: !session.showReading,
    };
    onChange?.(view());
    return makeOutcome({ ok: true });
  }

  function setWordHelp(wordIndexOrNull) {
    const blockedOutcome = requireActiveQuiz();
    if (blockedOutcome) return blockedOutcome;
    if (wordIndexOrNull === null || wordIndexOrNull === undefined) {
      session = {
        ...session,
        activeWordHelp: null,
      };
      onChange?.(view());
      return makeOutcome({ ok: true });
    }
    if (!Number.isInteger(wordIndexOrNull) || wordIndexOrNull < 0) {
      return makeOutcome({ ok: false });
    }
    const q = session.questions?.[session.position];
    const activeQ = session.inFollowUp ? q?.followUp : q;
    const words = resolveActiveWords(activeQ);
    if (!words || wordIndexOrNull >= words.length) {
      return makeOutcome({ ok: false });
    }
    const token = words[wordIndexOrNull];
    if (!token || token.blank || token.punctuation) {
      return makeOutcome({ ok: false });
    }
    const nextIndex = session.activeWordHelp === wordIndexOrNull ? null : wordIndexOrNull;
    session = {
      ...session,
      activeWordHelp: nextIndex,
    };
    onChange?.(view());
    return makeOutcome({ ok: true });
  }

  async function next() {
    const blockedOutcome = requireActiveQuiz();
    if (blockedOutcome) return blockedOutcome;
    const q = session.questions?.[session.position];
    if (!q || !session.resolved?.[q.id]) {
      const notice = q && session.awaitingFollowUp?.[q.id] && !session.inFollowUp
        ? 'Try the follow-up question for this grammar point before moving on.'
        : 'Choose an answer and read the explanation before moving on.';
      return makeOutcome({ ok: false, blocked: true, notice });
    }

    if (session.position < session.questions.length - 1) {
      session = {
        ...session,
        position: session.position + 1,
        inFollowUp: false,
        showReading: false,
        activeWordHelp: null,
        selectedChoice: null,
        feedback: null,
      };
      onChange?.(view());
      return makeOutcome({ ok: true, advanced: true });
    }

    const score = scoreContextSession(session);
    if (!score.complete) {
      return makeOutcome({ ok: false, blocked: true });
    }

    const failSave = (notice = DEFAULT_CONTEXT_FAIL_NOTICE, blocked = false) => {
      session = {
        ...session,
        score,
        phase: 'done',
        feedback: null,
        saveFailed: true,
      };
      onChange?.(view());
      return makeOutcome({
        ok: false,
        blocked,
        saveFailed: true,
        completed: true,
        notice,
      });
    };

    const currentProfile = getProfile();
    if (!isPlainObject(currentProfile)) {
      return failSave();
    }

    const guard = captureAsyncGuard(currentProfile.id ?? null);
    const nextProfile = recordContextCompletion(currentProfile, session.pack, score, now());

    saving = true;
    session = {
      ...session,
      score,
      phase: 'saving',
      feedback: null,
      saveFailed: false,
    };
    onChange?.(view());

    let result;
    try {
      result = await saveProfile(nextProfile);
    } catch {
      result = false;
    }

    if (isStaleAsync(guard, { clearSessionOnOwnerChange: true })) {
      return makeOutcome({ ok: false, stale: true });
    }

    saving = false;
    const normalized = normalizeSaveResult(result, DEFAULT_CONTEXT_FAIL_NOTICE);
    if (!normalized.ok) {
      return failSave(normalized.notice, normalized.blocked);
    }

    session = {
      ...session,
      phase: 'done',
      saveFailed: false,
    };
    onChange?.(view());
    return makeOutcome({
      ok: true,
      completed: true,
      ...(normalized.notice ? { notice: normalized.notice } : {}),
    });
  }

  function leave({ force = false } = {}) {
    if ((busy || saving) && !force) {
      return makeOutcome({ ok: false, blocked: true });
    }
    asyncToken += 1;
    if (force && (busy || saving)) {
      saving = false;
      if (busy) setBusyState(false);
    }
    session = null;
    return makeOutcome({ ok: true });
  }

  function reset() {
    asyncToken += 1;
    saving = false;
    if (busy) {
      setBusyState(false);
    } else {
      busyMessage = null;
    }
    session = null;
    return makeOutcome({ ok: true });
  }

  return {
    catalog,
    view,
    open,
    choose,
    startFollowUp,
    toggleReading,
    setWordHelp,
    next,
    leave,
    reset,
  };
}
