import { AGENT_CHECKS } from './agent.js';
import { CI_CHECKS } from './ci.js';
import { DEP_CHECKS } from './deps.js';
import { DOC_CHECKS } from './docs.js';
import { OPS_CHECKS } from './ops.js';
import { SECURITY_CHECKS } from './security.js';
import { TEST_CHECKS } from './tests.js';

/** @typedef {import('../types.js').Check} Check */

/**
 * Waiver problems are computed by the engine from the configuration; this entry documents them.
 * @type {Check}
 */
export const CFG_001 = {
  id: 'CFG-001',
  title: 'Waivers have a reason and a valid expiry',
  category: 'config',
  severity: 'medium',
  rationale:
    'A waiver is a recorded decision to accept a risk for a limited time. Without a reason nobody can review the decision; without an expiry it becomes a permanent blind spot. Invalid waivers are not applied, and are reported so they cannot silently hide findings.',
  fix: 'Give every waiver in .prodproof.json a "reason" (why the risk is accepted, by whom) and an "expires" date (YYYY-MM-DD). When a waiver expires, fix the finding or renew the waiver with a fresh justification.',
  detection: 'Reports each waiver in the configuration that has an empty or missing reason, no expiry date, or an expiry date before the scan date (UTC). This check cannot be disabled or waived.',
  run() {
    return {};
  },
};

/** All checks, in report order. IDs are stable and never reused. */
/** @type {readonly Check[]} */
export const CHECKS = [...DOC_CHECKS, ...SECURITY_CHECKS, ...AGENT_CHECKS, ...TEST_CHECKS, ...CI_CHECKS, ...DEP_CHECKS, ...OPS_CHECKS, CFG_001];

export const CHECK_IDS = new Set(CHECKS.map((c) => c.id));

/** Checks that cannot be disabled or waived. */
export const PROTECTED_CHECK_IDS = new Set(['CFG-001']);
