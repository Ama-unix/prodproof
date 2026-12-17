// Runs tests/**/*.test.js with node:test. An explicit file list keeps fixtures out of the run
// and behaves the same on Node 20, 22 and 24, on Linux and Windows.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

/** @param {string} dir @returns {string[]} */
function collect(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'fixtures' ? [] : collect(p);
    return e.name.endsWith('.test.js') ? [p] : [];
  });
}

const files = collect('tests').sort();
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exitCode = result.status ?? 1;
