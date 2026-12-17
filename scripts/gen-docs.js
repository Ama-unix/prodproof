// Regenerates the check reference from the registry: `npm run docs`.
import { writeFileSync } from 'node:fs';
import { renderChecksDoc } from '../src/checks-doc.js';

const doc = renderChecksDoc();
for (const target of ['docs/checks.md', 'skills/prodproof/references/checks.md']) {
  writeFileSync(target, doc);
  process.stdout.write(`wrote ${target}\n`);
}
