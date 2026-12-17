import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripBom } from './util.js';

/** @typedef {import('./types.js').Context} Context */
/** @typedef {import('./types.js').FileEntry} FileEntry */

/**
 * @param {string} root
 * @param {FileEntry[]} files
 * @returns {Context}
 */
export function createContext(root, files) {
  /** @type {Map<string, FileEntry>} */
  const byPath = new Map(files.map((f) => [f.path, f]));
  /** @type {Map<string, string>} */
  const rootByLower = new Map();
  for (const f of files) {
    if (!f.path.includes('/') && !rootByLower.has(f.name.toLowerCase())) rootByLower.set(f.name.toLowerCase(), f.path);
  }
  /** @type {Map<string, string | null>} */
  const textCache = new Map();
  /** @type {Map<string, unknown>} */
  const memoStore = new Map();

  /** @type {Context} */
  const ctx = {
    root,
    files,
    has: (p) => byPath.has(p),
    file: (p) => byPath.get(p),
    findRoot(names) {
      for (const name of names) {
        const hit = rootByLower.get(name.toLowerCase());
        if (hit) return hit;
      }
      return undefined;
    },
    readText(p, cache = true) {
      if (textCache.has(p)) return /** @type {string | null} */ (textCache.get(p));
      const entry = byPath.get(p);
      /** @type {string | null} */
      let text = null;
      if (entry && !entry.binary && !entry.large) {
        try {
          const buf = readFileSync(join(root, p));
          if (!buf.subarray(0, 8000).includes(0)) text = stripBom(buf.toString('utf8'));
        } catch {
          text = null;
        }
      }
      if (cache) textCache.set(p, text);
      return text;
    },
    memo(key, compute) {
      if (!memoStore.has(key)) memoStore.set(key, compute());
      return /** @type {any} */ (memoStore.get(key));
    },
  };
  return ctx;
}
