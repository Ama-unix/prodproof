import { databaseSignal, docTexts, isComposeFile, isContainerFile, observabilityDependency, serviceSignal } from '../facts.js';

/** @typedef {import('../types.js').Check} Check */

const CODE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.tsx', '.jsx', '.py', '.go', '.rb', '.java', '.kt', '.rs', '.php', '.cs', '.ex', '.exs']);
const HEALTH_ROUTE = /["'`]\/(?:api\/)?(?:health|healthz|healthcheck|health-check|livez|readyz|liveness|readiness)\b/i;
const MAX_CODE_FILES = 5000;

/** @type {Check} */
export const OPS_001 = {
  id: 'OPS-001',
  title: 'Health endpoint or container HEALTHCHECK',
  category: 'operability',
  severity: 'info',
  rationale:
    'Load balancers, orchestrators and uptime monitors need a cheap way to ask "is this instance able to serve?". Without it, a hung process keeps receiving traffic and deploys cannot be verified automatically.',
  fix: 'Expose a lightweight /healthz (liveness) and, if useful, /readyz (dependencies reachable) endpoint, and declare it as a Docker HEALTHCHECK or Kubernetes probe.',
  detection:
    'Heuristic, only for repositories that look like a service (container or compose file, deployment file such as Procfile/fly.toml, or a server framework dependency). Passes on a Dockerfile HEALTHCHECK, a compose healthcheck, a Kubernetes liveness/readiness/startup probe, or a string route like "/health", "/healthz", "/livez" or "/readyz" in source code (first 5000 code files).',
  run(ctx) {
    const service = serviceSignal(ctx);
    if (!service.yes) return { notApplicable: service.reason };
    let codeFiles = 0;
    for (const f of ctx.files) {
      const isYaml = f.ext === '.yml' || f.ext === '.yaml';
      if (isContainerFile(f.name)) {
        if (/^\s*HEALTHCHECK\s/im.test(ctx.readText(f.path) ?? '')) return { details: { evidence: f.path } };
      } else if (isYaml && (isComposeFile(f.name) || !f.path.startsWith('.github/'))) {
        if (/^\s*(healthcheck|livenessProbe|readinessProbe|startupProbe)\s*:/m.test(ctx.readText(f.path) ?? '')) return { details: { evidence: f.path } };
      } else if (CODE_EXTENSIONS.has(f.ext) && codeFiles < MAX_CODE_FILES) {
        codeFiles++;
        if (HEALTH_ROUTE.test(ctx.readText(f.path, false) ?? '')) return { details: { evidence: f.path } };
      }
    }
    return { findings: [{ message: `Looks like a service (${service.reason}) but no health endpoint, HEALTHCHECK or probe was found.` }] };
  },
};

const ROLLBACK_FILE = /(^|\/)(runbooks?|rollback|playbooks?|operations|releasing|deploy(ment|ing)?)[^/]*\.(md|mdx|rst|txt|adoc)$/i;
const ROLLBACK_HEADING = /^\s{0,3}#{1,6}\s.*\b(roll(?:ing)?[ -]?backs?|runbooks?|revert(?:ing)? a (?:release|deploy(?:ment)?))\b/im;

/** @type {Check} */
export const OPS_002 = {
  id: 'OPS-002',
  title: 'Rollback / runbook documentation',
  category: 'operability',
  severity: 'medium',
  severityNote: 'medium for repositories that look like a service; low otherwise (for libraries and tools, "rollback" means reverting a bad release)',
  rationale:
    'Every deploy or release eventually goes wrong. Teams that wrote down how to roll back (and how to know it worked) recover in minutes; teams that did not improvise under pressure. Agents shipping code make this more frequent, not less.',
  fix: 'Add a runbook (for example docs/RUNBOOK.md, or a "Rollback" section in README/CONTRIBUTING) that states how to revert to the previous version, who can do it, and how to verify recovery.',
  detection:
    'Passes when a documentation file is named like runbook, rollback, playbook, operations, releasing or deploy(ment), or when any Markdown heading mentions rollback, rolling back, runbook or reverting a release/deploy. It does not judge the quality of the content.',
  run(ctx) {
    const service = serviceSignal(ctx);
    const severity = service.yes ? 'medium' : 'low';
    for (const doc of docTexts(ctx)) {
      if (ROLLBACK_FILE.test(doc.path) || ROLLBACK_HEADING.test(doc.text)) return { details: { evidence: doc.path } };
    }
    return { findings: [{ severity, message: 'No rollback or runbook documentation found (no runbook file and no heading mentioning rollback).' }] };
  },
};

/** @type {Check} */
export const OPS_003 = {
  id: 'OPS-003',
  title: 'Backup and restore documentation (when a database is used)',
  category: 'operability',
  severity: 'medium',
  rationale:
    'A backup that has never been restored is a hope, not a backup. When the project owns a database, the restore procedure is what turns a data-loss incident into an inconvenience, and it must be written before it is needed.',
  fix: 'Document where backups are taken, how often, how long they are kept, and the exact restore steps; schedule a periodic restore test and record the result.',
  detection:
    'Only when a database is detected (database client/ORM dependency, Prisma/Alembic/Knex/Drizzle config, a migrations directory, or a database image in a compose file). Passes when one documentation file mentions both "backup" and "restore".',
  run(ctx) {
    const db = databaseSignal(ctx);
    if (!db.yes) return { notApplicable: db.reason };
    for (const doc of docTexts(ctx)) {
      if (/\bbackups?\b/i.test(doc.text) && /\brestor(?:e|es|ed|ing|ation)\b/i.test(doc.text)) return { details: { evidence: doc.path, database: db.reason } };
    }
    return { findings: [{ message: `A database is used (${db.reason}) but no documentation mentions both backup and restore.` }] };
  },
};

/** @type {Check} */
export const OPS_004 = {
  id: 'OPS-004',
  title: 'Error tracking or observability dependency',
  category: 'operability',
  severity: 'info',
  rationale:
    'If production errors are only visible in a container log nobody reads, users find the bugs first. An error tracker or tracing/metrics library makes failures visible and attributable to a release.',
  fix: 'Add an error tracking or observability SDK (for example Sentry, OpenTelemetry, Datadog, New Relic, Honeybadger, Rollbar, Prometheus client) and initialise it at startup with the release version.',
  detection:
    'Heuristic, only for repositories that look like a service (see OPS-001). Passes when a dependency matches a known error-tracking or observability package (@sentry/*, sentry-sdk, @opentelemetry/*, dd-trace, newrelic, prom-client, prometheus_client, ...).',
  run(ctx) {
    const service = serviceSignal(ctx);
    if (!service.yes) return { notApplicable: service.reason };
    const dep = observabilityDependency(ctx);
    if (dep) return { details: { dependency: dep } };
    return { findings: [{ message: 'No error tracking or observability dependency detected.' }] };
  },
};

export const OPS_CHECKS = [OPS_001, OPS_002, OPS_003, OPS_004];
