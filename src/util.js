/**
 * @param {string} p POSIX relative path
 * @returns {string} parent directory, '' for root-level entries
 */
export function dirOf(p) {
  const i = p.lastIndexOf('/');
  return i === -1 ? '' : p.slice(0, i);
}

/**
 * @param {string} p
 */
export function baseOf(p) {
  const i = p.lastIndexOf('/');
  return i === -1 ? p : p.slice(i + 1);
}

/**
 * @param {string} dir
 * @param {string} name
 */
export function joinPosix(dir, name) {
  return dir ? `${dir}/${name}` : name;
}

/**
 * The directory itself followed by each ancestor, ending with '' (the scan root).
 * @param {string} dir
 * @returns {string[]}
 */
export function selfAndAncestors(dir) {
  const out = [dir];
  let d = dir;
  while (d) {
    d = dirOf(d);
    out.push(d);
  }
  return out;
}

/**
 * @param {string} text
 */
export function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * @param {string} text
 * @returns {unknown} parsed value, or undefined when the text is not valid JSON
 */
export function parseJson(text) {
  try {
    return JSON.parse(stripBom(text));
  } catch {
    return undefined;
  }
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Precomputes line start offsets so repeated offset-to-line lookups stay cheap.
 * @param {string} text
 * @returns {(index: number) => number} 1-based line number for a character offset
 */
export function lineLocator(text) {
  /** @type {number[]} */
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return (index) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

/**
 * @param {string} text
 * @param {string} needle
 * @returns {number | undefined}
 */
export function lineOf(text, needle) {
  if (!needle) return undefined;
  const i = text.indexOf(needle);
  if (i === -1) return undefined;
  let line = 1;
  for (let k = 0; k < i; k++) if (text.charCodeAt(k) === 10) line++;
  return line;
}

/**
 * Strips // and /* *\/ comments outside strings and trailing commas, then parses (JSONC as used by VS Code).
 * @param {string} text
 * @returns {unknown}
 */
export function parseJsonc(text) {
  const src = stripBom(text);
  let out = '';
  let inString = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inString) {
      out += c;
      if (c === '\\') {
        out += src[i + 1] ?? '';
        i++;
      } else if (c === '"') {
        inString = false;
      }
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') out += '\n';
        i++;
      }
      i++;
    } else {
      out += c;
    }
  }
  return parseJson(out.replace(/,(\s*[}\]])/g, '$1'));
}
