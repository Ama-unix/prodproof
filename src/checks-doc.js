import { CHECKS } from './checks/index.js';

/**
 * Renders the check reference (docs/checks.md and skills/prodproof/references/checks.md) from the registry,
 * so the documentation cannot drift from the code. Regenerate with `npm run docs`.
 * @returns {string}
 */
export function renderChecksDoc() {
  const out = [
    '# prodproof checks',
    '',
    '<!-- Generated from src/checks by `npm run docs`. Do not edit by hand. -->',
    '',
    'Every check is deterministic: it reads files, never calls a network service or a language model, and cites the file (and line when relevant) behind each finding. Check IDs are stable and never reused.',
    '',
    'Severities: `critical`, `high`, `medium`, `low`, `info`. The gate fails on any active finding at or above `failOn` (default `high`) or when the score is below `minScore` (default 70).',
    '',
    '| ID | Category | Severity | Title |',
    '| --- | --- | --- | --- |',
    ...CHECKS.map((c) => `| [${c.id}](#${c.id.toLowerCase()}) | ${c.category} | ${c.severity} | ${c.title} |`),
    '',
  ];
  for (const c of CHECKS) {
    out.push(`## ${c.id}`, '', `**${c.title}**`, '');
    out.push(`- Category: ${c.category}`);
    out.push(`- Severity: ${c.severity}${c.severityNote ? ` (${c.severityNote})` : ''}`, '');
    out.push(`**Why it matters.** ${c.rationale}`, '');
    out.push(`**How to fix.** ${c.fix}`, '');
    out.push(`**Detection.** ${c.detection}`, '');
  }
  return out.join('\n');
}
