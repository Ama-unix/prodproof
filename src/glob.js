// Minimal gitignore-style pattern support, written to avoid runtime dependencies.
// It covers the common subset: *, **, ?, [...], leading /, trailing /, ! negation, # comments.

/**
 * @typedef {object} IgnoreRule
 * @property {RegExp} regex
 * @property {boolean} negate
 * @property {boolean} dirOnly
 * @property {string} base  directory (POSIX, relative to the scan root) the rule is scoped to; '' for root
 */

/** @param {string} c */
function escapeChar(c) {
  return /[.*+?^${}()|[\]\\]/.test(c) ? `\\${c}` : c;
}

/**
 * Converts a gitignore-style glob to a regular expression source (unanchored).
 * @param {string} glob
 * @returns {string}
 */
export function globToRegexSource(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        const atSegmentStart = i === 0 || glob[i - 1] === '/';
        if (atSegmentStart && glob[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 2;
        } else {
          re += '.*';
          i += 1;
        }
        continue;
      }
      re += '[^/]*';
    } else if (c === '?') {
      re += '[^/]';
    } else if (c === '[') {
      const end = glob.indexOf(']', i + 2);
      if (end === -1) {
        re += '\\[';
        continue;
      }
      let body = glob.slice(i + 1, end);
      if (body.startsWith('!')) body = `^${body.slice(1)}`;
      re += `[${body.replace(/\\/g, '\\\\')}]`;
      i = end;
    } else if (c === '\\' && i + 1 < glob.length) {
      i += 1;
      re += escapeChar(glob[i]);
    } else {
      re += escapeChar(c);
    }
  }
  return re;
}

/**
 * @param {string} text  contents of a .gitignore file (or newline-joined patterns)
 * @param {string} base  directory the file lives in, '' for the root
 * @returns {IgnoreRule[]}
 */
export function parseIgnore(text, base) {
  /** @type {IgnoreRule[]} */
  const rules = [];
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.replace(/(?<!\\)\s+$/, '');
    if (!line || line.startsWith('#')) continue;
    let negate = false;
    if (line.startsWith('!')) {
      negate = true;
      line = line.slice(1);
    } else if (line.startsWith('\\!') || line.startsWith('\\#')) {
      line = line.slice(1);
    }
    let dirOnly = false;
    if (line.endsWith('/')) {
      dirOnly = true;
      line = line.replace(/\/+$/, '');
    }
    if (!line) continue;
    const anchored = line.includes('/');
    line = line.replace(/^\/+/, '');
    if (!line) continue;
    const source = globToRegexSource(line);
    const regex = new RegExp(anchored ? `^${source}$` : `(?:^|/)${source}$`);
    rules.push({ regex, negate, dirOnly, base });
  }
  return rules;
}

/**
 * Last matching rule wins, as in git.
 * @param {IgnoreRule[]} rules
 * @param {string} relPath  POSIX path relative to the scan root
 * @param {boolean} isDir
 */
export function isIgnored(rules, relPath, isDir) {
  let ignored = false;
  for (const rule of rules) {
    if (rule.dirOnly && !isDir) continue;
    let sub = relPath;
    if (rule.base) {
      if (!relPath.startsWith(`${rule.base}/`)) continue;
      sub = relPath.slice(rule.base.length + 1);
    }
    if (rule.regex.test(sub)) ignored = !rule.negate;
  }
  return ignored;
}

/**
 * Matches a waiver path: exact file, directory prefix, or glob.
 * @param {string} pattern
 * @param {string} filePath
 */
export function pathMatchesPattern(pattern, filePath) {
  const p = pattern.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '');
  if (!p) return true;
  return new RegExp(`^${globToRegexSource(p)}(?:/.*)?$`).test(filePath);
}
