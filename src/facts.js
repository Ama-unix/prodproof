// Repository facts shared by several checks, computed once per scan (memoised on the context).
import { dirOf, isObject, parseJson } from './util.js';

/** @typedef {import('./types.js').Context} Context */

const SERVER_FRAMEWORKS = new Set([
  'express', 'fastify', 'koa', '@hapi/hapi', 'hono', '@nestjs/core', 'next', 'nuxt', '@remix-run/node',
  '@remix-run/serve', '@sveltejs/kit', '@adonisjs/core', 'restify', 'flask', 'django', 'fastapi', 'starlette',
  'uvicorn', 'gunicorn', 'aiohttp', 'tornado', 'sanic', 'litestar', 'github.com/gin-gonic/gin',
  'github.com/labstack/echo/v4', 'github.com/gofiber/fiber/v2', 'github.com/go-chi/chi/v5', 'github.com/gorilla/mux',
  'actix-web', 'axum', 'rocket', 'warp', 'rails', 'sinatra', 'puma', 'laravel/framework', 'symfony/framework-bundle',
  'slim/slim',
]);

const DATABASE_DEPENDENCIES = new Set([
  'pg', 'postgres', 'mysql', 'mysql2', 'mariadb', 'sqlite3', 'better-sqlite3', 'mongodb', 'mongoose', 'prisma',
  '@prisma/client', 'typeorm', 'sequelize', 'knex', 'drizzle-orm', 'kysely', '@mikro-orm/core', 'psycopg2',
  'psycopg2-binary', 'psycopg', 'asyncpg', 'sqlalchemy', 'pymongo', 'motor', 'peewee', 'alembic', 'tortoise-orm',
  'gorm.io/gorm', 'github.com/jackc/pgx/v5', 'github.com/lib/pq', 'go.mongodb.org/mongo-driver',
  'github.com/go-sql-driver/mysql', 'github.com/mattn/go-sqlite3', 'diesel', 'sqlx', 'sea-orm', 'rusqlite',
  'tokio-postgres', 'activerecord', 'sequel', 'doctrine/orm', 'illuminate/database',
]);

const OBSERVABILITY_EXACT = new Set([
  'dd-trace', 'ddtrace', 'newrelic', 'rollbar', 'bugsnag', 'honeybadger', 'prom-client', 'prometheus-client',
  'prometheus_client', 'elastic-apm-node', 'elastic-apm', 'raven', 'sentry', 'airbrake', 'scout_apm',
  'github.com/getsentry/sentry-go', 'github.com/prometheus/client_golang', 'tracing-opentelemetry', 'opentelemetry',
  'sentry/sentry', 'sentry/sentry-laravel',
]);
const OBSERVABILITY_PREFIXES = [
  '@sentry/', 'sentry-', '@opentelemetry/', 'opentelemetry-', 'go.opentelemetry.io/', '@datadog/', '@newrelic/',
  '@bugsnag/', '@honeybadger-io/', '@airbrake/', '@highlight-run/', '@axiomhq/',
];

const DOC_EXTENSIONS = new Set(['.md', '.mdx', '.markdown', '.rst', '.txt', '.adoc']);
const CONTAINER_FILE = /^(dockerfile|containerfile)(\..+)?$|\.dockerfile$/i;
const COMPOSE_FILE = /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/i;
const PLATFORM_FILES = new Set(['procfile', 'fly.toml', 'render.yaml', 'railway.json', 'railway.toml', 'app.yaml']);

/**
 * @param {Context} ctx
 * @returns {Array<{path: string, dir: string, data: Record<string, unknown>}>}
 */
export function packageJsons(ctx) {
  return ctx.memo('packageJsons', () => {
    /** @type {Array<{path: string, dir: string, data: Record<string, unknown>}>} */
    const out = [];
    for (const f of ctx.files) {
      if (f.name !== 'package.json') continue;
      const text = ctx.readText(f.path);
      const data = text === null ? undefined : parseJson(text);
      if (isObject(data)) out.push({ path: f.path, dir: dirOf(f.path), data });
    }
    return out;
  });
}

/**
 * @param {Record<string, unknown>} pkg
 * @returns {string[]}
 */
export function npmDependencyNames(pkg) {
  /** @type {string[]} */
  const names = [];
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    const deps = pkg[field];
    if (isObject(deps)) names.push(...Object.keys(deps));
  }
  return names;
}

/**
 * Lower-cased dependency names across ecosystems (rough, text-based for non-JSON manifests).
 * @param {Context} ctx
 * @returns {Set<string>}
 */
export function dependencyNames(ctx) {
  return ctx.memo('dependencyNames', () => {
    /** @type {Set<string>} */
    const names = new Set();
    /** @param {string} n */
    const add = (n) => names.add(n.toLowerCase());
    for (const { data } of packageJsons(ctx)) npmDependencyNames(data).forEach(add);

    for (const f of ctx.files) {
      const lower = f.name.toLowerCase();
      const isRequirements = /^requirements.*\.txt$/.test(lower) || (f.ext === '.txt' && /(^|\/)requirements\//.test(f.path));
      const wanted = isRequirements || ['pyproject.toml', 'pipfile', 'go.mod', 'cargo.toml', 'gemfile', 'composer.json'].includes(lower);
      if (!wanted) continue;
      const text = ctx.readText(f.path);
      if (text === null) continue;

      if (isRequirements) {
        for (const line of text.split(/\r?\n/)) {
          const m = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(line);
          if (m && !line.trim().startsWith('-')) add(m[1].replace(/_/g, '-'));
        }
      } else if (lower === 'pyproject.toml' || lower === 'pipfile' || lower === 'cargo.toml') {
        let section = '';
        for (const line of text.split(/\r?\n/)) {
          const header = /^\s*\[([^\]]+)\]/.exec(line);
          if (header) {
            section = header[1].toLowerCase();
            continue;
          }
          if (/dependencies|packages/.test(section)) {
            const key = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/.exec(line);
            if (key) add(key[1].replace(/_/g, '-'));
          }
          for (const q of line.matchAll(/["']([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:\[[^\]]*\])?\s*(?=[<>=!~;@ "'])/g)) {
            add(q[1].replace(/_/g, '-'));
          }
        }
      } else if (lower === 'go.mod') {
        for (const m of text.matchAll(/^\s*(?:require\s+)?([a-z0-9.-]+\.[a-z]+\/\S+)\s+v\d/gm)) add(m[1]);
      } else if (lower === 'gemfile') {
        for (const m of text.matchAll(/^\s*gem\s+["']([^"']+)["']/gm)) add(m[1]);
      } else if (lower === 'composer.json') {
        const data = parseJson(text);
        if (isObject(data)) {
          for (const field of ['require', 'require-dev']) {
            const req = data[field];
            if (isObject(req)) Object.keys(req).forEach(add);
          }
        }
      }
    }
    return names;
  });
}

/**
 * @param {Context} ctx
 * @returns {{yes: boolean, reason: string}}
 */
export function serviceSignal(ctx) {
  return ctx.memo('service', () => {
    for (const f of ctx.files) {
      if (CONTAINER_FILE.test(f.name)) return { yes: true, reason: `container file ${f.path}` };
      if (COMPOSE_FILE.test(f.name)) return { yes: true, reason: `compose file ${f.path}` };
      if (PLATFORM_FILES.has(f.name.toLowerCase())) return { yes: true, reason: `deployment file ${f.path}` };
    }
    for (const dep of dependencyNames(ctx)) {
      if (SERVER_FRAMEWORKS.has(dep)) return { yes: true, reason: `server dependency ${dep}` };
    }
    return { yes: false, reason: 'no container, deployment file or server framework dependency detected' };
  });
}

/**
 * @param {Context} ctx
 * @returns {{yes: boolean, reason: string}}
 */
export function databaseSignal(ctx) {
  return ctx.memo('database', () => {
    for (const dep of dependencyNames(ctx)) {
      if (DATABASE_DEPENDENCIES.has(dep)) return { yes: true, reason: `database dependency ${dep}` };
    }
    for (const f of ctx.files) {
      const lower = f.name.toLowerCase();
      if (lower === 'schema.prisma' || lower === 'alembic.ini' || /^(knexfile|drizzle\.config|ormconfig)\./.test(lower)) {
        return { yes: true, reason: `database file ${f.path}` };
      }
      if (/(^|\/)(migrations|migration|db\/migrate)\//i.test(f.path)) return { yes: true, reason: `migrations in ${dirOf(f.path)}` };
      if (COMPOSE_FILE.test(f.name)) {
        const text = ctx.readText(f.path) ?? '';
        const m = /^\s*image:\s*["']?(?:[\w.-]+\/)*(postgres|postgis|mysql|mariadb|mongo|cockroach\w*|timescale\w*)\b/im.exec(text);
        if (m) return { yes: true, reason: `${m[1]} image in ${f.path}` };
      }
    }
    return { yes: false, reason: 'no database dependency, migrations or database container detected' };
  });
}

/**
 * @param {Context} ctx
 * @returns {string | undefined} first observability dependency found
 */
export function observabilityDependency(ctx) {
  for (const dep of dependencyNames(ctx)) {
    if (OBSERVABILITY_EXACT.has(dep) || OBSERVABILITY_PREFIXES.some((p) => dep.startsWith(p))) return dep;
  }
  return undefined;
}

/**
 * Text of documentation-like files (bounded).
 * @param {Context} ctx
 * @returns {Array<{path: string, text: string}>}
 */
export function docTexts(ctx) {
  return ctx.memo('docTexts', () => {
    /** @type {Array<{path: string, text: string}>} */
    const out = [];
    for (const f of ctx.files) {
      if (out.length >= 3000) break;
      if (!DOC_EXTENSIONS.has(f.ext) || /^requirements/i.test(f.name)) continue;
      const text = ctx.readText(f.path);
      if (text !== null) out.push({ path: f.path, text });
    }
    return out;
  });
}

/**
 * GitHub Actions workflow files at the repository root.
 * @param {Context} ctx
 */
export function workflowFiles(ctx) {
  return ctx.files.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/i.test(f.path));
}

/**
 * Workflow files plus action definitions (composite/JS actions) whose `uses:` lines matter too.
 * @param {Context} ctx
 */
export function actionDefinitionFiles(ctx) {
  return ctx.files.filter((f) => /^action\.ya?ml$/i.test(f.path) || /^\.github\/actions\/.+\/action\.ya?ml$/i.test(f.path));
}

export const isContainerFile = (/** @type {string} */ name) => CONTAINER_FILE.test(name);
export const isComposeFile = (/** @type {string} */ name) => COMPOSE_FILE.test(name);
