// Writes the failing example repository used in tests and in the README sample output.
// Usage: node scripts/make-bad-repo.js <target-dir>
import { createBadRepo } from '../tests/helpers/bad-repo.js';

const target = process.argv[2];
if (!target) {
  process.stderr.write('usage: node scripts/make-bad-repo.js <target-dir>\n');
  process.exitCode = 2;
} else {
  createBadRepo(target);
  process.stdout.write(`bad example repository written to ${target}\n`);
}
