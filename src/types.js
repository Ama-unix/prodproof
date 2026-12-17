// Shared JSDoc type definitions. This module has no runtime code.

/** @typedef {import('./severity.js').Severity} Severity */

/** @typedef {'docs'|'security'|'agent'|'tests'|'ci'|'dependencies'|'operability'|'config'} Category */

/**
 * @typedef {object} FileEntry
 * @property {string} path  POSIX path relative to the scan root
 * @property {string} name  base name
 * @property {string} ext   lower-case extension including the dot, or ''
 * @property {number} size  bytes
 * @property {boolean} binary  known binary extension (content never read)
 * @property {boolean} large   larger than the content size limit (content never read)
 */

/**
 * @typedef {object} RawFinding
 * @property {string} message
 * @property {Severity} [severity]  overrides the check's default severity
 * @property {string} [path]        existing file the finding is about (POSIX, relative)
 * @property {number} [line]        1-based line number
 */

/**
 * @typedef {object} CheckOutcome
 * @property {RawFinding[]} [findings]
 * @property {string} [notApplicable]  reason the check does not apply to this repository
 * @property {Record<string, string|number|boolean>} [details]
 */

/**
 * @typedef {object} Context
 * @property {string} root
 * @property {FileEntry[]} files
 * @property {(path: string) => boolean} has
 * @property {(path: string) => FileEntry | undefined} file
 * @property {(names: string[]) => string | undefined} findRoot  case-insensitive lookup of a root-level file
 * @property {(path: string, cache?: boolean) => string | null} readText  null for binary, large or unreadable files
 * @property {<T>(key: string, compute: () => T) => T} memo
 */

/**
 * @typedef {object} Check
 * @property {string} id
 * @property {string} title
 * @property {Category} category
 * @property {Severity} severity  default (and usually maximum) severity
 * @property {string} [severityNote]
 * @property {string} rationale
 * @property {string} fix
 * @property {string} detection
 * @property {(ctx: Context) => CheckOutcome} run
 */

/**
 * @typedef {object} Waiver
 * @property {string} id
 * @property {string} [path]
 * @property {string} [reason]
 * @property {string} [expires]  YYYY-MM-DD, inclusive
 */

/**
 * @typedef {object} Config
 * @property {Severity|'none'} failOn
 * @property {number} minScore
 * @property {string[]} disabledChecks
 * @property {Waiver[]} waivers
 * @property {string[]} ignore
 * @property {number} maxFiles
 */

/**
 * @typedef {object} Finding
 * @property {string} checkId
 * @property {string} title
 * @property {Category} category
 * @property {Severity} severity
 * @property {string} message
 * @property {string} [path]
 * @property {number} [line]
 * @property {string} fix
 * @property {boolean} waived
 * @property {{reason: string, expires: string, path?: string}} [waiver]
 */

/**
 * @typedef {object} CheckResult
 * @property {string} id
 * @property {string} title
 * @property {Category} category
 * @property {Severity} severity
 * @property {'pass'|'fail'|'waived'|'not_applicable'|'disabled'|'error'} status
 * @property {number} findings  number of active (non-waived) findings
 * @property {string} [reason]  why not applicable, or the error message
 * @property {Record<string, string|number|boolean>} [details]
 */

/**
 * @typedef {object} Gate
 * @property {boolean} passed
 * @property {Severity|'none'} failOn
 * @property {number} minScore
 * @property {string[]} reasons
 */

/**
 * @typedef {object} Report
 * @property {string} schemaVersion
 * @property {{name: string, version: string}} tool
 * @property {string} scannedPath
 * @property {string} timestamp
 * @property {{source: string|null, failOn: Severity|'none', minScore: number, disabledChecks: string[], waivers: number, ignore: string[], maxFiles: number}} config
 * @property {{filesScanned: number, truncated: boolean, skipped: {ignored: number, symlinks: number, unreadable: number}, durationMs: number, anchorPath: string}} scan
 * @property {CheckResult[]} checksRun
 * @property {Finding[]} findings
 * @property {{active: number, waived: number, bySeverity: Record<Severity, number>}} summary
 * @property {number} score
 * @property {Gate} gate
 */

export {};
