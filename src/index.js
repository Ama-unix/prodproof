// Public programmatic API.
export { scan, ScanError, evaluateWaivers } from './engine.js';
export { CHECKS, CHECK_IDS } from './checks/index.js';
export { loadConfig, validateConfig, defaultConfig, ConfigError } from './config.js';
export { render, renderMarkdown, renderSarif, FORMATS } from './format/index.js';
export { computeScore, computeGate } from './scoring.js';
export { mask, scanSecrets } from './secrets.js';
export { VERSION, REPORT_SCHEMA_VERSION } from './version.js';
