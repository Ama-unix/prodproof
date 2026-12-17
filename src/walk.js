import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { isIgnored, parseIgnore } from './glob.js';

/** @typedef {import('./types.js').FileEntry} FileEntry */
/** @typedef {import('./glob.js').IgnoreRule} IgnoreRule */

/** Directories never descended into, whatever .gitignore says. */
export const SKIP_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'vendor', '.venv', 'venv',
  '__pycache__', '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache', 'coverage', 'target',
  '.gradle', '.terraform', '.pytest_cache', '.mypy_cache', '.tox', 'bower_components',
]);

/** Extensions whose content is never read (files are still listed, e.g. bun.lockb). */
export const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.webp', '.avif', '.tif', '.tiff', '.psd',
  '.pdf', '.zip', '.gz', '.tgz', '.bz2', '.xz', '.7z', '.rar', '.tar', '.jar', '.war', '.class',
  '.exe', '.dll', '.so', '.dylib', '.a', '.o', '.obj', '.bin', '.dat', '.wasm', '.pyc', '.pyd',
  '.woff', '.woff2', '.ttf', '.otf', '.eot', '.mp3', '.mp4', '.mov', '.avi', '.mkv', '.webm',
  '.wav', '.flac', '.ogg', '.sqlite', '.db', '.lockb', '.node', '.keystore', '.p12', '.pfx',
]);

/** Files larger than this are listed but their content is not read. */
export const MAX_FILE_SIZE = 1024 * 1024;

export const DEFAULT_MAX_FILES = 20000;

/**
 * @typedef {object} WalkResult
 * @property {FileEntry[]} files  sorted by path
 * @property {boolean} truncated  true when maxFiles was reached
 * @property {{ignored: number, symlinks: number, unreadable: number}} skipped
 */

/**
 * Lists repository files, honouring .gitignore files (roughly) and the built-in skip list.
 * Symbolic links are not followed.
 * @param {string} root absolute directory
 * @param {{maxFiles?: number, ignore?: string[]}} [options]
 * @returns {WalkResult}
 */
export function walk(root, options = {}) {
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  /** @type {FileEntry[]} */
  const files = [];
  const skipped = { ignored: 0, symlinks: 0, unreadable: 0 };
  let truncated = false;
  /** @type {Array<{dir: string, rules: IgnoreRule[]}>} */
  const stack = [{ dir: '', rules: parseIgnore((options.ignore ?? []).join('\n'), '') }];

  while (stack.length > 0 && !truncated) {
    const item = /** @type {{dir: string, rules: IgnoreRule[]}} */ (stack.pop());
    const absDir = item.dir ? join(root, item.dir) : root;
    let entries;
    try {
      entries = readdirSync(absDir, { withFileTypes: true });
    } catch {
      skipped.unreadable++;
      continue;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    let rules = item.rules;
    if (entries.some((e) => e.name === '.gitignore' && e.isFile())) {
      try {
        rules = rules.concat(parseIgnore(readFileSync(join(absDir, '.gitignore'), 'utf8'), item.dir));
      } catch {
        skipped.unreadable++;
      }
    }

    /** @type {string[]} */
    const subdirs = [];
    for (const entry of entries) {
      const rel = item.dir ? `${item.dir}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) {
        skipped.symlinks++;
      } else if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || isIgnored(rules, rel, true)) skipped.ignored++;
        else subdirs.push(rel);
      } else if (entry.isFile()) {
        if (isIgnored(rules, rel, false)) {
          skipped.ignored++;
          continue;
        }
        if (files.length >= maxFiles) {
          truncated = true;
          break;
        }
        let size;
        try {
          size = statSync(join(root, rel)).size;
        } catch {
          skipped.unreadable++;
          continue;
        }
        const dot = entry.name.lastIndexOf('.');
        const ext = dot > 0 ? entry.name.slice(dot).toLowerCase() : '';
        files.push({ path: rel, name: entry.name, ext, size, binary: BINARY_EXTENSIONS.has(ext), large: size > MAX_FILE_SIZE });
      }
    }
    for (let i = subdirs.length - 1; i >= 0; i--) stack.push({ dir: subdirs[i], rules });
  }

  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { files, truncated, skipped };
}
