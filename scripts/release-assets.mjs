import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const VALID_TAG_RE = /^[A-Za-z0-9._-]+$/;
const EXCLUDED_ROOT_FILES = new Set(['server.mjs', 'sw.js']);
const EXCLUDED_DIRS = new Set(['tests', 'scripts', 'node_modules', '.git']);
const FIXED_PUBLISH_FILES = [
  'index.html',
  'style.css',
  'grammar.html',
  'grammar.css',
  'sw.js',
  'manifest.webmanifest',
  'favicon.svg',
];
const FIXED_PUBLISH_DIRS = ['icons', 'data'];
const BROWSER_EXT_RE = /\.(?:mjs|js)$/i;
const SHA256_TOKEN_RE = /^'sha256-[^']+'$/i;
const IMPORTMAP_SCRIPT_RE = /<script\b[^>]*\btype=["']importmap["'][^>]*>([\s\S]*?)<\/script>/gi;
const MODULE_SCRIPT_RE = /<script\b[^>]*\btype=["']module["']/i;

/**
 * Return true if a root-relative POSIX path belongs to an excluded file or directory.
 * @param {string} relPosix
 * @returns {boolean}
 */
function isExcludedBrowserPath(relPosix) {
  const topDir = relPosix.split('/')[0];
  return EXCLUDED_ROOT_FILES.has(relPosix) || EXCLUDED_DIRS.has(topDir);
}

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
 * @param {string} sourceWithoutComments
 * @returns {string[]}
 */
function extractStaticRelativeSpecifiers(sourceWithoutComments) {
  const specifiers = [];
  const fromRe = /(?:^|[;\n])\s*(?:import|export)\b[^;'"]*?\bfrom\s*['"](\.[^'"]+)['"]/g;
  const sideEffectRe = /(?:^|[;\n])\s*import\s*['"](\.[^'"]+)['"]/g;

  for (const re of [fromRe, sideEffectRe]) {
    let m;
    while ((m = re.exec(sourceWithoutComments)) !== null) {
      specifiers.push(m[1]);
    }
  }
  return specifiers;
}

/**
 * Extract dynamic import(...) specifiers (including template literals) from a JS/MJS module.
 * @param {string} sourceWithoutComments
 * @returns {string[]}
 */
function extractDynamicImportSpecifiers(sourceWithoutComments) {
  const specifiers = [];
  const dynamicRe = /\bimport\s*\(\s*(['"`])([^'"`\n]+)\1\s*\)/g;
  let m;
  while ((m = dynamicRe.exec(sourceWithoutComments)) !== null) {
    specifiers.push(m[2]);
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
  if (fs.existsSync(path.join(rootDir, 'grammar-app.mjs'))) {
    queue.push('./grammar-app.mjs');
  }
  const importsByModule = new Map();

  while (queue.length > 0) {
    const moduleKey = queue.shift();
    if (visited.has(moduleKey)) continue;

    const relFromRoot = moduleKey.slice(2); // strip "./"
    if (isExcludedBrowserPath(relFromRoot)) {
      continue;
    }

    const absPath = path.resolve(rootDir, relFromRoot);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Missing browser module referenced in import graph: ${moduleKey}`);
    }

    visited.add(moduleKey);
    const sourceWithoutComments = stripComments(fs.readFileSync(absPath, 'utf8'));
    const staticSpecifiers = extractStaticRelativeSpecifiers(sourceWithoutComments);
    const dynamicSpecifiers = extractDynamicImportSpecifiers(sourceWithoutComments);
    importsByModule.set(moduleKey, [...staticSpecifiers, ...dynamicSpecifiers]);

    const moduleDir = path.dirname(absPath);
    for (const rawSpec of staticSpecifiers) {
      const cleanSpec = rawSpec.split(/[?#]/)[0];
      if (!BROWSER_EXT_RE.test(cleanSpec)) continue;

      const resolvedAbs = path.resolve(moduleDir, cleanSpec);
      const relPosix = path.relative(rootDir, resolvedAbs).split(path.sep).join('/');
      if (relPosix.startsWith('..') || isExcludedBrowserPath(relPosix)) continue;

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
 * Recursively collect all files under a directory as root-relative POSIX paths.
 * @param {string} rootDir
 * @param {string} currentDir
 * @param {Set<string>} outSet
 */
function collectFilesInDir(rootDir, currentDir, outSet) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectFilesInDir(rootDir, fullPath, outSet);
    } else if (entry.isFile()) {
      outSet.add(path.relative(rootDir, fullPath).split(path.sep).join('/'));
    }
  }
}

/**
 * Derive the publish set (root-relative POSIX file paths) from the browser module graph
 * reachable from ./app.mjs plus the fixed list of deploy files and folders.
 * @param {string} rootDir
 * @returns {Set<string>}
 */
function derivePublishSet(rootDir) {
  const { modules } = discoverBrowserModuleGraph(rootDir);
  const publishSet = new Set();

  for (const mod of modules) {
    publishSet.add(mod.slice(2));
  }

  for (const relFile of FIXED_PUBLISH_FILES) {
    const absPath = path.join(rootDir, relFile);
    if (fs.existsSync(absPath) && fs.statSync(absPath).isFile()) {
      publishSet.add(relFile);
    }
  }

  for (const relDir of FIXED_PUBLISH_DIRS) {
    const absDir = path.join(rootDir, relDir);
    if (fs.existsSync(absDir) && fs.statSync(absDir).isDirectory()) {
      collectFilesInDir(rootDir, absDir, publishSet);
    }
  }

  return publishSet;
}

/**
 * Copy the derived publish set from rootDir into outDir, preserving relative paths.
 * @param {string} rootDir
 * @param {string} outDir
 * @returns {{ ok: true, rootDir: string, outDir: string, files: string[] }}
 */
export function publish(rootDir, outDir) {
  if (typeof outDir !== 'string' || outDir.trim() === '') {
    throw new Error('Invalid output directory for publish: expected a non-empty path');
  }
  const resolvedRoot = path.resolve(rootDir);
  const resolvedOut = path.resolve(outDir);
  const files = Array.from(derivePublishSet(resolvedRoot)).sort();

  fs.mkdirSync(resolvedOut, { recursive: true });
  for (const relPosix of files) {
    const srcPath = path.join(resolvedRoot, relPosix);
    const destPath = path.join(resolvedOut, relPosix);
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.copyFileSync(srcPath, destPath);
  }

  return { ok: true, rootDir: resolvedRoot, outDir: resolvedOut, files };
}

/**
 * Normalize a repo-relative path to POSIX form without leading `/` or `./`,
 * returning null for empty paths or any path traversal (`..`).
 * @param {unknown} relativePath
 * @returns {string | null}
 */
function normalizePublishedRelativePath(relativePath) {
  if (typeof relativePath !== 'string' || relativePath.trim() === '') {
    return null;
  }
  const slashPath = relativePath.replace(/\\/g, '/');
  if (slashPath.split('/').includes('..')) {
    return null;
  }
  const stripped = slashPath.replace(/^(?:\/+|\.\/)+/, '');
  if (!stripped) {
    return null;
  }
  const normalized = path.posix.normalize(stripped);
  if (!normalized || normalized === '.' || normalized === '..' || normalized.startsWith('../') || normalized.startsWith('/')) {
    return null;
  }
  return normalized;
}

/**
 * Answer whether a repo-relative path belongs to the derived publish set.
 * Uses the exact same derivation as publish(rootDir, outDir).
 * @param {string} rootDir
 * @param {string} relativePath
 * @returns {boolean}
 */
export function isPublished(rootDir, relativePath) {
  const normalized = normalizePublishedRelativePath(relativePath);
  if (normalized === null) {
    return false;
  }
  const publishSet = derivePublishSet(path.resolve(rootDir));
  return publishSet.has(normalized);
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
 * Compute the CSP `'sha256-...'` token for the exact UTF-8 inner text of an inline script.
 * @param {string} innerText
 * @returns {string}
 */
function computeSha256Token(innerText) {
  const normalized = innerText.replace(/\r\n?/g, '\n');
  const digest = crypto.createHash('sha256').update(normalized, 'utf8').digest('base64');
  return `'sha256-${digest}'`;
}

/**
 * Find the Content-Security-Policy <meta> tag regardless of attribute order.
 * @param {string} html
 * @returns {{ tag: string, index: number, content: string, contentMatch: RegExpMatchArray }}
 */
function findCspMetaTag(html) {
  const metaRe = /<meta\b[^>]*>/gi;
  let m;
  while ((m = metaRe.exec(html)) !== null) {
    const tag = m[0];
    if (/\bhttp-equiv=["']Content-Security-Policy["']/i.test(tag)) {
      const contentMatch = tag.match(/(\bcontent=)(?:"([^"]*)"|'([^']*)')/i);
      if (!contentMatch) {
        throw new Error('Content-Security-Policy meta tag is missing a content attribute');
      }
      const content = contentMatch[2] !== undefined ? contentMatch[2] : contentMatch[3];
      return { tag, index: m.index, content, contentMatch };
    }
  }
  throw new Error('Could not find Content-Security-Policy meta tag in index.html');
}

/**
 * Parse directives from the Content-Security-Policy meta tag.
 * @param {string} html
 * @returns {{ meta: ReturnType<typeof findCspMetaTag>, directives: string[], scriptIdx: number, tokens: string[] }}
 */
function parseCspScriptSrc(html) {
  const meta = findCspMetaTag(html);
  const directives = meta.content
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean);
  const scriptIdx = directives.findIndex((d) => /^script-src\b/i.test(d));
  if (scriptIdx === -1) {
    throw new Error('Content-Security-Policy meta tag is missing a script-src directive');
  }
  const tokens = directives[scriptIdx].split(/\s+/).slice(1).filter(Boolean);
  return { meta, directives, scriptIdx, tokens };
}

/**
 * Update the Content-Security-Policy meta tag's script-src directive with hashToken.
 * @param {string} html
 * @param {string} hashToken
 * @returns {string}
 */
function updateCspScriptSrc(html, hashToken) {
  const { meta, directives, scriptIdx, tokens } = parseCspScriptSrc(html);
  const cleaned = tokens.filter((t) => {
    const lower = t.toLowerCase();
    return lower !== "'unsafe-inline'" && !SHA256_TOKEN_RE.test(t);
  });
  if (!cleaned.some((t) => t.toLowerCase() === "'self'")) {
    cleaned.unshift("'self'");
  }
  cleaned.push(hashToken);
  directives[scriptIdx] = `script-src ${cleaned.join(' ')}`;

  const quote = meta.contentMatch[2] !== undefined ? '"' : "'";
  const updatedTag = meta.tag.replace(
    meta.contentMatch[0],
    `${meta.contentMatch[1]}${quote}${directives.join('; ')};${quote}`,
  );
  return html.slice(0, meta.index) + updatedTag + html.slice(meta.index + meta.tag.length);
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
  const stripImportMapRe = new RegExp(`[ \\t]*${IMPORTMAP_SCRIPT_RE.source}[ \\t]*(?:\\r?\\n)?`, 'gi');
  html = html.replace(stripImportMapRe, '');

  const headCloseIdx = html.search(/<\/head>/i);
  if (headCloseIdx === -1) {
    throw new Error('Could not find </head> in index.html');
  }
  const headSection = html.slice(0, headCloseIdx);
  const moduleInHeadMatch = headSection.match(MODULE_SCRIPT_RE);
  if (moduleInHeadMatch && moduleInHeadMatch.index !== undefined) {
    html =
      html.slice(0, moduleInHeadMatch.index) +
      `${importMapTag}${eol}` +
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

  const grammarHtmlPath = path.join(rootDir, 'grammar.html');
  if (fs.existsSync(grammarHtmlPath)) {
    let gHtml = fs.readFileSync(grammarHtmlPath, 'utf8');
    const gEol = gHtml.includes('\r\n') ? '\r\n' : '\n';
    const gJsonBody = JSON.stringify({ imports }, null, 2)
      .split('\n')
      .map((line) => `    ${line}`)
      .join(gEol);
    const gInnerText = `${gEol}${gJsonBody}${gEol}  `;
    const gImportMapTag = `<script type="importmap">${gInnerText}</script>`;
    const gHashToken = computeSha256Token(gInnerText);

    gHtml = gHtml.replace(/(\bhref=["'])\.\/grammar\.css(?:\?[^"']*)?(["'])/i, `$1./grammar.css?v=${tag}$2`);
    gHtml = gHtml.replace(/(\bsrc=["'])\.\/grammar-app\.mjs(?:\?[^"']*)?(["'])/i, `$1./grammar-app.mjs?v=${tag}$2`);
    gHtml = gHtml.replace(stripImportMapRe, '');
    const gHeadCloseIdx = gHtml.search(/<\/head>/i);
    if (gHeadCloseIdx !== -1) {
      gHtml = `${gHtml.slice(0, gHeadCloseIdx)}  ${gImportMapTag}${gEol}${gHtml.slice(gHeadCloseIdx)}`;
    }
    gHtml = updateCspScriptSrc(gHtml, gHashToken);
    const gTmpPath = path.join(rootDir, `grammar.html.tmp-${process.pid}-${Date.now()}`);
    fs.writeFileSync(gTmpPath, gHtml, 'utf8');
    fs.renameSync(gTmpPath, grammarHtmlPath);
  }

  return verifyReleaseAssets({ rootDir });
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

  const importMapMatches = [...html.matchAll(IMPORTMAP_SCRIPT_RE)];
  let expectedHash = null;

  if (importMapMatches.length !== 1) {
    errors.push(`Expected exactly 1 <script type="importmap"> in index.html, found ${importMapMatches.length}`);
  } else {
    const mapMatch = importMapMatches[0];
    const headCloseIdx = html.search(/<\/head>/i);
    const appScriptIdx = html.search(MODULE_SCRIPT_RE);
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
    const lowerTokens = tokens.map((t) => t.toLowerCase());
    if (!lowerTokens.includes("'self'")) {
      errors.push("Content-Security-Policy script-src must include 'self'");
    }
    if (lowerTokens.includes("'unsafe-inline'")) {
      errors.push("Content-Security-Policy script-src must never include 'unsafe-inline'");
    }
    const shaTokens = tokens.filter((t) => SHA256_TOKEN_RE.test(t));
    if (shaTokens.length !== 1) {
      errors.push(`Content-Security-Policy script-src must contain exactly one 'sha256-...' hash, found ${shaTokens.length}`);
    } else if (expectedHash && shaTokens[0] !== expectedHash) {
      errors.push(`Content-Security-Policy script-src hash ${shaTokens[0]} does not match importmap SHA-256 ${expectedHash}`);
    }
  } catch (err) {
    errors.push(err.message);
  }

  const grammarHtmlPath = path.join(rootDir, 'grammar.html');
  if (fs.existsSync(grammarHtmlPath)) {
    const gHtml = fs.readFileSync(grammarHtmlPath, 'utf8');
    const gStyleMatch = gHtml.match(/<link\b[^>]*\bhref=["']\.\/grammar\.css\?v=([^"'&#\s>]+)["']/i);
    const gAppMatch = gHtml.match(/<script\b[^>]*\bsrc=["']\.\/grammar-app\.mjs\?v=([^"'&#\s>]+)["']/i);
    if (!gStyleMatch || !gAppMatch) {
      errors.push('Could not find versioned ./grammar.css?v=... and ./grammar-app.mjs?v=... tags in grammar.html');
    } else if (tag && (gStyleMatch[1] !== tag || gAppMatch[1] !== tag)) {
      errors.push(`Release tag mismatch in grammar.html: expected "${tag}"`);
    }
    const gMapMatches = [...gHtml.matchAll(IMPORTMAP_SCRIPT_RE)];
    if (gMapMatches.length !== 1) {
      errors.push(`Expected exactly 1 <script type="importmap"> in grammar.html, found ${gMapMatches.length}`);
    } else {
      const gHash = computeSha256Token(gMapMatches[0][1]);
      try {
        const { tokens: gTokens } = parseCspScriptSrc(gHtml);
        const gSha = gTokens.filter((t) => SHA256_TOKEN_RE.test(t));
        if (gSha.length !== 1 || gSha[0] !== gHash) {
          errors.push('Content-Security-Policy script-src hash in grammar.html does not match its importmap SHA-256');
        }
      } catch (err) {
        errors.push(`grammar.html: ${err.message}`);
      }
    }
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
  const positionals = [];
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--root') {
      const value = rest[++i];
      if (!value || value.startsWith('-')) {
        throw new Error('Missing value for --root');
      }
      rootDir = path.resolve(value);
    } else if (arg === '--tag') {
      const value = rest[++i];
      if (!value || value.startsWith('-')) {
        throw new Error('Missing value for --tag');
      }
      tag = value;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown CLI flag: ${arg}`);
    } else {
      positionals.push(arg);
    }
  }
  return { command, rootDir, tag, positionals };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { command, rootDir, tag, positionals } = parseCliArgs(process.argv.slice(2));
    if (command === 'stamp') {
      const resolvedTag = tag ?? positionals[0] ?? null;
      const verified = stampReleaseAssets({ rootDir, tag: resolvedTag });
      console.log(JSON.stringify(verified, null, 2));
    } else if (command === 'verify') {
      const result = verifyReleaseAssets({ rootDir });
      console.log(JSON.stringify(result, null, 2));
    } else if (command === 'publish') {
      const outDir = positionals[0] ? path.resolve(positionals[0]) : null;
      if (!outDir) {
        throw new Error('Missing output directory for publish: usage publish <outDir> [--root <dir>]');
      }
      const result = publish(rootDir, outDir);
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.error('Usage: node scripts/release-assets.mjs <stamp <tag>|verify|publish <outDir>> [--root <dir>]');
      process.exitCode = 1;
    }
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
