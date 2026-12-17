/** @typedef {import('../types.js').Report} Report */
/** @typedef {import('../types.js').Finding} Finding */

/** @param {string} text */
function cell(text) {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/** @param {Finding} f */
function location(f) {
  if (!f.path) return '(repository)';
  return `\`${f.path}${f.line ? `:${f.line}` : ''}\``;
}

const STATUS_LABEL = { pass: 'pass', fail: 'FAIL', waived: 'waived', not_applicable: 'n/a', disabled: 'DISABLED', error: 'ERROR' };

/**
 * @param {Report} report
 * @returns {string}
 */
export function renderMarkdown(report) {
  const { gate } = report;
  const active = report.findings.filter((f) => !f.waived);
  const waived = report.findings.filter((f) => f.waived);
  /** @type {string[]} */
  const out = [];

  out.push('# prodproof report', '');
  out.push(`**Gate: ${gate.passed ? 'PASSED' : 'FAILED'}** | Score: **${report.score}/100** | fail-on: \`${gate.failOn}\` | min-score: ${gate.minScore}`, '');
  for (const reason of gate.reasons) out.push(`- ${reason}`);
  if (gate.reasons.length > 0) out.push('');
  const s = report.summary.bySeverity;
  out.push(`Active findings: ${report.summary.active} (critical ${s.critical}, high ${s.high}, medium ${s.medium}, low ${s.low}, info ${s.info}); waived: ${report.summary.waived}.`, '');
  out.push(`Scanned \`${report.scannedPath}\` (${report.scan.filesScanned} files) at ${report.timestamp} with ${report.tool.name} ${report.tool.version}.`);
  if (report.config.source) out.push(`Configuration: \`${report.config.source}\`.`);
  if (report.scan.truncated) out.push('', `> **Warning:** the file limit (${report.config.maxFiles}) was reached, so the scan is partial. Raise "maxFiles" or add "ignore" patterns.`);

  out.push('', `## Findings (${active.length})`, '');
  if (active.length === 0) {
    out.push('No active findings.');
  } else {
    out.push('| Severity | Check | Location | Finding |', '| --- | --- | --- | --- |');
    for (const f of active) out.push(`| ${f.severity} | ${f.checkId} | ${location(f)} | ${cell(f.message)} |`);
    out.push('', '## How to fix', '');
    const seen = new Set();
    for (const f of active) {
      if (seen.has(f.checkId)) continue;
      seen.add(f.checkId);
      out.push(`- **${f.checkId} ${cell(f.title)}**: ${f.fix}`);
    }
  }

  if (waived.length > 0) {
    out.push('', `## Waived (${waived.length})`, '');
    out.push('| Check | Location | Finding | Reason | Expires |', '| --- | --- | --- | --- | --- |');
    for (const f of waived) {
      out.push(`| ${f.checkId} | ${location(f)} | ${cell(f.message)} | ${cell(f.waiver?.reason ?? '')} | ${f.waiver?.expires ?? ''} |`);
    }
  }

  out.push('', '## Checks', '', '| Check | Status | Findings | Title | Note |', '| --- | --- | --- | --- | --- |');
  for (const c of report.checksRun) {
    const note = c.reason ?? (c.details ? Object.entries(c.details).map(([k, v]) => `${k}: ${v}`).join('; ') : '');
    out.push(`| ${c.id} | ${STATUS_LABEL[c.status]} | ${c.findings} | ${cell(c.title)} | ${cell(note)} |`);
  }

  out.push('', '<sub>Score = 100 minus, for each check with active findings, the weight of its highest severity (critical 30, high 15, medium 7, low 3, info 0). Every finding cites a file or the repository; secret values are never printed.</sub>', '');
  return out.join('\n');
}
