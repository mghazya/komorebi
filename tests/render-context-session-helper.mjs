import fs from 'node:fs';
import vm from 'node:vm';

const appSource = fs.readFileSync(new URL('../app.mjs', import.meta.url), 'utf8');
const start = appSource.indexOf('function renderContextSession(');
const end = appSource.indexOf('\nfunction ', start + 1);
const renderContextSessionCode = appSource.slice(start, end);

export function renderContextSessionMarkup(contextView, {
  esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  icon = () => '',
  glyph = (subject) => subject?.character || '',
} = {}) {
  const context = vm.createContext({
    cv: contextView,
    esc,
    icon,
    glyph,
  });
  vm.runInContext(renderContextSessionCode, context);
  return vm.runInContext('renderContextSession(cv)', context);
}
