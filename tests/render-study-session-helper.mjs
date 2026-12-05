import fs from 'node:fs';
import vm from 'node:vm';
import { renderSubjectInfoDrawer } from '../subject-view.mjs';

const appSource = fs.readFileSync(new URL('../app.mjs', import.meta.url), 'utf8');
const start = appSource.indexOf('function renderStudySession(');
const end = appSource.indexOf('\nfunction ', start + 1);
const renderStudySessionCode = appSource.slice(start, end);

export function renderStudySessionMarkup(studyView, { resolveSubject = () => null } = {}) {
  const context = vm.createContext({
    sv: studyView,
    esc: String,
    icon: () => '',
    glyph: (subject) => subject.character,
    charLenClass: () => 'char-len-1',
    getItem: resolveSubject,
    renderSubjectInfoDrawer,
    subjectDetails: () => '',
    renderLevelUpTooltip: () => '',
    safeHref: (url) => url,
    hoursText: () => '',
  });
  vm.runInContext(renderStudySessionCode, context);
  return vm.runInContext('renderStudySession(sv)', context);
}
