import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const VALID_TAG_RE = /^[A-Za-z0-9._-]+$/;
const EXCLUDED_ROOT_FILES = new Set(['server.mjs', 'sw.js']);
const EXCLUDED_DIRS = new Set(['tests', 'scripts', 'node_modules', '.git']);
const BROWSER_EXT_RE = /\.(?:mjs|js)$/i;

/**
 * Strip JS comments so commented-out imports are not walked.
 * Preserves string literals while stripping // and /* ... *\/ comments.
 * @param {string} source
 * @returns {string}
 */
function stripComments(source) {
  return source.replace(
    /(['"`])(?:\\[\s\S]|(?!\1)[^\\])*\1|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (match, quote) => (quote ? match : ''),
  );
}

/**
 * Extract static relative import/export-from specifiers from a JS/MJS module.
 * @param {string} source
 * @returns {string[]}
 */
function extractStaticRelativeSpecifiers(source) {
  const cleaned = stripComments(source);
  const specifiers = [];
  const fromRe = /\b(?:import|export)\b[\s\S]*?\bfrom\s*['"](\.[^'"]+)['"]/g;
  const sideEffectRe = /(?:^|[;\n])\s*import\s*['"](\.[^'"]+)['"]/g;

  for (const re of [fromRe, sideEffectRe]) {
    let m;
    while ((m = re.exec(cleaned)) !== null) {
      specifiers.push(m[1]);
    }
  }
  return specifiers;
}

/**
 * Discover all local browser JS modules reachable from app.mjs via static relative imports.
 * @param {string} rootDir
 * @returns {{ modules: string[], importsByModule: Map<string, string[]> }}
 */
function discoverBrowserModuleGraph(rootDir) {
  const entryKey = './app.mjs';
  const visited = new Set();
  const queue = [entryKey];
  const importsByModule = new Map();

  while (queue.length > 0) {
    const moduleKey = queue.shift();
    if (visited.has(moduleKey)) continue;

    const relFromRoot = moduleKey.slice(2); // strip "./"
    const topDir = relFromRoot.split('/')[0];
    if (EXCLUDED_ROOT_FILES.has(relFromRoot) || EXCLUDED_DIRS.has(topDir)) {
      continue;
    }

    const absPath = path.resolve(rootDir, relFromRoot);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Missing browser module referenced in import graph: ${moduleKey}`);
    }

    visited.add(moduleKey);
    const source = fs.readFileSync(absPath, 'utf8');
    const rawSpecifiers = extractStaticRelativeSpecifiers(source);
    importsByModule.set(moduleKey, rawSpecifiers);

    const moduleDir = path.dirname(absPath);
    for (const rawSpec of rawSpecifiers) {
      const cleanSpec = rawSpec.split(/[?#]/)[0];
      if (!BROWSER_EXT_RE.test(cleanSpec)) continue;

      const resolvedAbs = path.resolve(moduleDir, cleanSpec);
      const relPosix = path.relative(rootDir, resolvedAbs).split(path.sep).join('/');
      if (relPosix.startsWith('..')) continue;

      const top = relPosix.split('/')[0];
      if (EXCLUDED_ROOT_FILES.has(relPosix) || EXCLUDED_DIRS.has(top)) continue;

      const targetKey = `./${relPosix}`;
      if (!visited.has(targetKey)) {
        queue.push(targetKey);
      }
    }
  }

  return {
    modules: Array.from(visited).sort(),
    importsByModule,
  };
}

/**
 * Validate a release query-string tag token.
 * @param {unknown} tag
 * @returns {string}
 */
function assertValidTag(tag) {
  if (typeof tag !== 'string' || !VALID_TAG_RE.test(tag)) {
    throw new Error(
      `Invalid release tag ${JSON.stringify(tag)}: expected non-empty [A-Za-z0-9._-]+`,
    );
  }
  return tag;
}

/**
 * Read the active release tag from the entry HTML (or rootDir/index.html).
 * @param {{ rootDir?: string, html?: string }} [options]
 * @returns {string}
 */
export function readReleaseTag({ rootDir = ROOT, html } = {}) {
  const source = typeof html === 'string'
    ? html
    : fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  const styleMatch = source.match(/<link\b[^>]*\bhref=["']\.\/style\.css\?v=([^"'&#\s>]+)["']/i);
  const appMatch = source.match(/<script\b[^>]*\bsrc=["']\.\/app\.mjs\?v=([^"'&#\s>]+)["']/i);

  if (!styleMatch || !appMatch) {
    throw new Error('Could not find versioned ./style.css?v=... and ./app.mjs?v=... tags in index.html');
  }

  const styleTag = styleMatch[1];
  const appTag = appMatch[1];
  if (styleTag !== appTag) {
    throw new Error(
      `Release tag mismatch in index.html: style.css has "${styleTag}" but app.mjs has "${appTag}"`,
    );
  }
  return assertValidTag(styleTag);
}

/**
 * Stamp a unified release tag onto the entry HTML.
 * @param {{ rootDir?: string, tag: string }} options
 */
/**
 * Compute the CSP `'sha256-...'` token for the exact UTF-8 inner text of an inline script.
 * @param {string} innerText
 * @returns {string}
 */
function computeSha256Token(innerText) {
  const digest = crypto.createHash('sha256').update(innerText, 'utf8').digest('base64');
  return `'sha256-${digest}'`;
}

const CSP_META_RE = /(<meta\b[^>]*http-equiv=["']Content-Security-Policy["'][^>]*\bcontent=)(?:"([^"]*)"|'([^']*)')([^>]*>)/i;

/**
 * Parse directives from the Content-Security-Policy meta tag.
 * @param {string} html
 * @returns {{ directives: string[], scriptIdx: number, tokens: string[] }}
 */
function parseCspScriptSrc(html) {
  const match = html.match(CSP_META_RE);
  if (!match) {
    throw new Error('Could not find Content-Security-Policy meta tag in index.html');
  }
  const content = match[2] !== undefined ? match[2] : match[3];
  const directives = content
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean);
  const scriptIdx = directives.findIndex((d) => /^script-src\b/i.test(d));
  if (scriptIdx === -1) {
    throw new Error('Content-Security-Policy meta tag is missing a script-src directive');
  }
  const tokens = directives[scriptIdx].split(/\s+/).slice(1).filter(Boolean);
  return { directives, scriptIdx, tokens };
}

/**
 * Update the Content-Security-Policy meta tag's script-src directive with hashToken.
 * @param {string} html
 * @param {string} hashToken
 * @returns {string}
 */
function updateCspScriptSrc(html, hashToken) {
  const { directives, scriptIdx, tokens } = parseCspScriptSrc(html);
  const cleaned = tokens.filter(
    (t) => t !== "'unsafe-inline'" && !/^'sha256-[^']+'$/i.test(t),
  );
  if (!cleaned.includes("'self'")) {
    cleaned.unshift("'self'");
  }
  cleaned.push(hashToken);
  directives[scriptIdx] = `script-src ${cleaned.join(' ')}`;

  return html.replace(CSP_META_RE, (_, prefix, dqContent, _sqContent, suffix) => {
    const quote = dqContent !== undefined ? '"' : "'";
    return `${prefix}${quote}${directives.join('; ')};${quote}${suffix}`;
  });
}

/**
 * Stamp a unified release tag onto the entry HTML.
 * @param {{ rootDir?: string, tag: string }} options
 */
export function stampReleaseAssets({ rootDir = ROOT, tag }) {
  assertValidTag(tag);
  const { modules } = discoverBrowserModuleGraph(rootDir);

  const indexPath = path.join(rootDir, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf8');
  const eol = html.includes('\r\n') ? '\r\n' : '\n';

  const imports = {};
  for (const mod of modules) {
    imports[mod] = `${mod}?v=${tag}`;
  }
  const jsonBody = JSON.stringify({ imports }, null, 2)
    .split('\n')
    .map((line) => `    ${line}`)
    .join(eol);
  const importMapInnerText = `${eol}${jsonBody}${eol}  `;
  const importMapTag = `<script type="importmap">${importMapInnerText}</script>`;
  const hashToken = computeSha256Token(importMapInnerText);

  const styleRe = /(\bhref=["'])\.\/style\.css(?:\?[^"']*)?(["'])/i;
  if (!styleRe.test(html)) {
    throw new Error('Could not find ./style.css link in index.html');
  }
  html = html.replace(styleRe, `$1./style.css?v=${tag}$2`);

  const appRe = /(\bsrc=["'])\.\/app\.mjs(?:\?[^"']*)?(["'])/i;
  if (!appRe.test(html)) {
    throw new Error('Could not find ./app.mjs module script in index.html');
  }
  html = html.replace(appRe, `$1./app.mjs?v=${tag}$2`);

  // Remove any existing importmap script blocks cleanly before inserting the fresh one in <head>
  html = html.replace(/[ \t]*<script\b[^>]*\btype=["']importmap["'][^>]*>[\s\S]*?<\/script>[ \t]*(?:\r?\n)?/gi, '');

  const headCloseIdx = html.search(/<\/head>/i);
  if (headCloseIdx === -1) {
    throw new Error('Could not find </head> in index.html');
  }
  const headSection = html.slice(0, headCloseIdx);
  const moduleInHeadMatch = headSection.match(/^[ \t]*<script\b[^>]*\btype=["']module["']/im);
  if (moduleInHeadMatch && moduleInHeadMatch.index !== undefined) {
    html =
      html.slice(0, moduleInHeadMatch.index) +
      `  ${importMapTag}${eol}` +
      html.slice(moduleInHeadMatch.index);
  } else {
    html =
      html.slice(0, headCloseIdx) +
      `  ${importMapTag}${eol}` +
      html.slice(headCloseIdx);
  }

  html = updateCspScriptSrc(html, hashToken);

  const tmpPath = path.join(rootDir, `index.html.tmp-${process.pid}-${Date.now()}`);
  fs.writeFileSync(tmpPath, html, 'utf8');
  fs.renameSync(tmpPath, indexPath);

  return { ok: true, tag, rootDir, modules, hash: hashToken };
}

/**
 * Verify release asset versioning invariants in rootDir.
 * Throws an Error (with `.diagnostics`) if any invariant is violated.
 * @param {{ rootDir?: string }} [options]
 * @returns {{ ok: true, tag: string, modules: string[], hash: string, errors: [] }}
 */
export function verifyReleaseAssets({ rootDir = ROOT } = {}) {
  const errors = [];
  const { modules, importsByModule } = discoverBrowserModuleGraph(rootDir);

  for (const [mod, specifiers] of importsByModule.entries()) {
    for (const spec of specifiers) {
      if (/\?v=/i.test(spec)) {
        errors.push(`Browser module ${mod} contains leftover ?v= query string in import "${spec}"`);
      }
    }
  }

  const indexPath = path.join(rootDir, 'index.html');
  const html = fs.readFileSync(indexPath, 'utf8');

  let tag = null;
  try {
    tag = readReleaseTag({ html });
  } catch (err) {
    errors.push(err.message);
  }

  const importMapMatches = [...html.matchAll(/<script\b[^>]*\btype=["']importmap["'][^>]*>([\s\S]*?)<\/script>/gi)];
  let expectedHash = null;

  if (importMapMatches.length !== 1) {
    errors.push(`Expected exactly 1 <script type="importmap"> in index.html, found ${importMapMatches.length}`);
  } else {
    const mapMatch = importMapMatches[0];
    const headCloseIdx = html.search(/<\/head>/i);
    const appScriptIdx = html.search(/<script\b[^>]*\btype=["']module["']/i);
    if (headCloseIdx === -1 || mapMatch.index > headCloseIdx) {
      errors.push('<script type="importmap"> must be placed inside <head>');
    }
    if (appScriptIdx !== -1 && mapMatch.index > appScriptIdx) {
      errors.push('<script type="importmap"> must appear before <script type="module">');
    }

    const innerText = mapMatch[1];
    expectedHash = computeSha256Token(innerText);

    try {
      const parsed = JSON.parse(innerText);
      const imports = parsed && typeof parsed === 'object' ? parsed.imports : null;
      if (!imports || typeof imports !== 'object' || Array.isArray(imports)) {
        errors.push('Import map JSON must contain an "imports" object');
      } else {
        const keys = Object.keys(imports);
        const sortedKeys = [...keys].sort();
        if (JSON.stringify(keys) !== JSON.stringify(sortedKeys)) {
          errors.push('Import map keys must be in deterministic sorted order');
        }
        for (const mod of modules) {
          if (!(mod in imports)) {
            errors.push(`Import map is missing discovered browser module ${mod}`);
          } else if (tag && imports[mod] !== `${mod}?v=${tag}`) {
            errors.push(`Import map entry for ${mod} is "${imports[mod]}", expected "${mod}?v=${tag}"`);
          }
        }
        for (const key of keys) {
          if (!modules.includes(key)) {
            errors.push(`Import map contains unreferenced or excluded module ${key}`);
          }
        }
      }
    } catch (err) {
      errors.push(`Invalid JSON in <script type="importmap">: ${err.message}`);
    }
  }

  try {
    const { tokens } = parseCspScriptSrc(html);
    if (!tokens.includes("'self'")) {
      errors.push("Content-Security-Policy script-src must include 'self'");
    }
    if (tokens.includes("'unsafe-inline'")) {
      errors.push("Content-Security-Policy script-src must never include 'unsafe-inline'");
    }
    const shaTokens = tokens.filter((t) => /^'sha256-[^']+'$/i.test(t));
    if (shaTokens.length !== 1) {
      errors.push(`Content-Security-Policy script-src must contain exactly one 'sha256-...' hash, found ${shaTokens.length}`);
    } else if (expectedHash && shaTokens[0] !== expectedHash) {
      errors.push(`Content-Security-Policy script-src hash ${shaTokens[0]} does not match importmap SHA-256 ${expectedHash}`);
    }
  } catch (err) {
    errors.push(err.message);
  }

  if (errors.length > 0) {
    const err = new Error(`Release asset verification failed:\n- ${errors.join('\n- ')}`);
    err.diagnostics = { ok: false, tag, modules, hash: expectedHash, errors };
    throw err;
  }

  return { ok: true, tag, modules, hash: expectedHash, errors: [] };
}

function parseCliArgs(argv) {
  const [command, ...rest] = argv;
  let rootDir = ROOT;
  let tag = null;
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--root' && rest[i + 1]) {
      rootDir = path.resolve(rest[++i]);
    } else if (arg === '--tag' && rest[i + 1]) {
      tag = rest[++i];
    } else if (!arg.startsWith('-') && tag === null) {
      tag = arg;
    }
  }
  return { command, rootDir, tag };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { command, rootDir, tag } = parseCliArgs(process.argv.slice(2));
  try {
    if (command === 'stamp') {
      const stamped = stampReleaseAssets({ rootDir, tag });
      const verified = verifyReleaseAssets({ rootDir });
      console.log(JSON.stringify({ ...stamped, verified: verified.ok }, null, 2));
    } else if (command === 'verify') {
      const result = verifyReleaseAssets({ rootDir });
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.error('Usage: node scripts/release-assets.mjs <stamp <tag>|verify> [--root <dir>]');
      process.exitCode = 1;
    }
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
