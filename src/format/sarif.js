import { CHECKS } from '../checks/index.js';

/** @typedef {import('../types.js').Report} Report */
/** @typedef {import('../severity.js').Severity} Severity */

/** @type {Record<Severity, 'error'|'warning'|'note'>} */
const LEVEL = { critical: 'error', high: 'error', medium: 'warning', low: 'note', info: 'note' };

/** GitHub code scanning reads this property (0.1 - 10) to rank security alerts. */
/** @type {Record<Severity, string>} */
const SECURITY_SEVERITY = { critical: '9.5', high: '8.0', medium: '5.5', low: '3.0', info: '1.0' };

const SECURITY_CATEGORIES = new Set(['security', 'agent', 'ci', 'dependencies']);

/** @param {string} path */
function toUri(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

/**
 * SARIF 2.1.0, shaped for GitHub code scanning (github/codeql-action/upload-sarif).
 * Repository-level findings (missing files) are anchored to report.scan.anchorPath, line 1.
 * Waived findings are included with an "external" suppression.
 * @param {Report} report
 * @returns {string}
 */
export function renderSarif(report) {
  const rules = CHECKS.map((c) => {
    const tags = [c.category];
    if (SECURITY_CATEGORIES.has(c.category)) tags.push('security');
    /** @type {Record<string, unknown>} */
    const properties = { tags, precision: 'high' };
    if (SECURITY_CATEGORIES.has(c.category)) properties['security-severity'] = SECURITY_SEVERITY[c.severity];
    return {
      id: c.id,
      name: c.title.replace(/[^A-Za-z0-9]+(.)?/g, (_m, ch) => (ch ? String(ch).toUpperCase() : '')).replace(/^./, (ch) => ch.toUpperCase()),
      shortDescription: { text: c.title },
      fullDescription: { text: c.rationale },
      help: { text: `${c.fix}\n\nDetection: ${c.detection}`, markdown: `**How to fix.** ${c.fix}\n\n**Detection.** ${c.detection}` },
      defaultConfiguration: { level: LEVEL[c.severity] },
      properties,
    };
  });
  const ruleIndex = new Map(rules.map((r, i) => [r.id, i]));

  const results = report.findings.map((f) => {
    /** @type {Record<string, unknown>} */
    const result = {
      ruleId: f.checkId,
      ruleIndex: ruleIndex.get(f.checkId) ?? 0,
      level: LEVEL[f.severity],
      message: { text: f.message },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: toUri(f.path ?? report.scan.anchorPath), uriBaseId: '%SRCROOT%' },
            region: { startLine: f.line ?? 1 },
          },
        },
      ],
      properties: { severity: f.severity, repositoryLevel: !f.path },
    };
    if (f.waived && f.waiver) {
      result.suppressions = [{ kind: 'external', status: 'accepted', justification: `${f.waiver.reason} (expires ${f.waiver.expires})` }];
    }
    return result;
  });

  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: { driver: { name: report.tool.name, version: report.tool.version, semanticVersion: report.tool.version, rules } },
        automationDetails: { id: 'prodproof/' },
        columnKind: 'utf16CodeUnits',
        results,
        properties: { score: report.score, gatePassed: report.gate.passed, timestamp: report.timestamp },
      },
    ],
  };
  return `${JSON.stringify(sarif, null, 2)}\n`;
}
