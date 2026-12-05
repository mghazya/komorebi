import fs from 'node:fs';
import vm from 'node:vm';
import { KANJI_READINGS } from '../kanji-readings.mjs';

const appSource = fs.readFileSync(new URL('../app.mjs', import.meta.url), 'utf8');
const start = appSource.indexOf('function renderStudySession(');
const end = appSource.indexOf('\nfunction ', start + 1);
const renderStudySessionCode = appSource.slice(start, end);

export function renderStudySessionMarkup(studyView, { renderKanjiReadings = () => '' } = {}) {
  const context = vm.createContext({
    sv: studyView,
    esc: String,
    readingsOf: (subject) => subject.readings,
    icon: () => '',
    glyph: (subject) => subject.character,
    charLenClass: () => 'char-len-1',
    KANJI_READINGS,
    renderKanjiReadings,
    subjectDetails: () => '',
    renderLevelUpTooltip: () => '',
    safeHref: (url) => url,
    hoursText: () => '',
  });
  vm.runInContext(renderStudySessionCode, context);
  return vm.runInContext('renderStudySession(sv)', context);
}
