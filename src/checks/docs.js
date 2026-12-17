import { packageJsons } from '../facts.js';

/** @typedef {import('../types.js').Check} Check */

const README_NAMES = ['README.md', 'README.markdown', 'README.mdx', 'README.rst', 'README.txt', 'README.adoc', 'README'];

const INSTALL_PATTERNS = [
  /^\s{0,3}#{1,6}\s.*\b(install|installation|installing|setup|set up|getting started|quick ?start)\b/im,
  /^(install\w*|setup|getting started|quick ?start)\s*\r?\n[=\-~^"]{3,}\s*$/im,
  /\b(npm (i|install|add)|npx |pnpm (add|install|dlx)|yarn (add|global add|dlx)|bun (add|install|x)|pip3? install|pipx install|uv (add|pip install|tool install)|poetry add|go (get|install)|cargo (add|install)|brew install|gem install|composer require|docker (run|pull)|dotnet (add|tool install)|git clone|helm install)\b/i,
];

const USAGE_PATTERNS = [
  /^\s{0,3}#{1,6}\s.*\b(usage|use|using|examples?|quick ?start|getting started|how to|cli|commands?|running|run|api)\b/im,
  /^(usage|examples?|quick ?start|getting started)\s*\r?\n[=\-~^"]{3,}\s*$/im,
];

/** @type {Check} */
export const DOC_001 = {
  id: 'DOC-001',
  title: 'README with installation and usage',
  category: 'docs',
  severity: 'high',
  severityNote: 'high when no README exists; medium when the README lacks installation or usage instructions',
  rationale:
    'The README is the entry point for every human and agent that touches the repository. Without installation and usage instructions, each consumer reverse-engineers the code, and agents guess commands.',
  fix: 'Add a README.md at the repository root with an "Installation" section and a "Usage" section that contains at least one runnable example.',
  detection:
    'Looks for README, README.md, README.rst (and similar) at the root. Installation is satisfied by a heading such as Install/Setup/Getting started or by an install command (npm install, pip install, go install, cargo add, docker run, git clone...). Usage is satisfied by a heading such as Usage/Examples/Quick start/CLI.',
  run(ctx) {
    const readme = ctx.findRoot(README_NAMES);
    if (!readme) return { findings: [{ message: 'No README found at the repository root.' }] };
    const text = ctx.readText(readme) ?? '';
    const missing = [];
    if (!INSTALL_PATTERNS.some((re) => re.test(text))) missing.push('installation');
    if (!USAGE_PATTERNS.some((re) => re.test(text))) missing.push('usage');
    if (missing.length > 0) {
      return {
        findings: [{ severity: 'medium', path: readme, message: `${readme} does not document ${missing.join(' or ')} (no matching heading or command found).` }],
      };
    }
    return { details: { readme } };
  },
};

const LICENSE_FILE = /^(licen[cs]e|copying|unlicense)([.-][\w.-]+)?$/i;

/**
 * Recognises common license texts. Returns an SPDX identifier or null.
 * @param {string} text
 * @returns {string | null}
 */
export function detectSpdx(text) {
  const explicit = /SPDX-License-Identifier:\s*([A-Za-z0-9.+-]+(?:\s+(?:OR|AND|WITH)\s+[A-Za-z0-9.+-]+)*)/.exec(text);
  if (explicit) return explicit[1].trim();
  const t = text.replace(/\s+/g, ' ');
  if (/GNU AFFERO GENERAL PUBLIC LICENSE/i.test(t)) return 'AGPL-3.0';
  if (/GNU LESSER GENERAL PUBLIC LICENSE/i.test(t)) return /Version 2\.1/i.test(t) ? 'LGPL-2.1' : 'LGPL-3.0';
  if (/GNU GENERAL PUBLIC LICENSE/i.test(t)) return /Version 2, June 1991/i.test(t) ? 'GPL-2.0' : 'GPL-3.0';
  if (/Apache License,? Version 2\.0/i.test(t)) return 'Apache-2.0';
  if (/Mozilla Public License,? (Version|v\.?) ?2\.0/i.test(t)) return 'MPL-2.0';
  if (/This is free and unencumbered software released into the public domain/i.test(t)) return 'Unlicense';
  if (/Boost Software License/i.test(t)) return 'BSL-1.0';
  if (/CC0 1\.0 Universal/i.test(t)) return 'CC0-1.0';
  if (/Permission to use, copy, modify, and(\/or)? distribute this software for any purpose with or without fee/i.test(t)) return 'ISC';
  if (/Permission is hereby granted, free of charge/i.test(t)) return 'MIT';
  if (/Redistribution and use in source and binary forms/i.test(t)) return /Neither the name/i.test(t) ? 'BSD-3-Clause' : 'BSD-2-Clause';
  return null;
}

/** @type {Check} */
export const DOC_002 = {
  id: 'DOC-002',
  title: 'LICENSE file present',
  category: 'docs',
  severity: 'medium',
  severityNote: 'medium when missing; info when present but the license text is not recognised',
  rationale:
    'Without a license file, nobody else has a legal right to use, modify or redistribute the code, and many organisations cannot adopt it. A recognisable license also lets tooling (GitHub, package registries, SBOMs) report it correctly.',
  fix: 'Add a LICENSE file at the repository root containing the full, unmodified text of the chosen license (or an SPDX-License-Identifier line).',
  detection:
    'Looks for LICENSE, LICENCE, COPYING or UNLICENSE (any extension) at the root and identifies MIT, Apache-2.0, BSD-2/3-Clause, ISC, MPL-2.0, GPL/LGPL/AGPL, Unlicense, BSL-1.0 and CC0-1.0 from their text or an SPDX-License-Identifier line.',
  run(ctx) {
    const file = ctx.files.find((f) => !f.path.includes('/') && LICENSE_FILE.test(f.name));
    const rootPkg = packageJsons(ctx).find((p) => p.dir === '');
    const declared = rootPkg && typeof rootPkg.data.license === 'string' ? rootPkg.data.license : undefined;
    if (!file) {
      const suffix = declared ? ` (package.json declares "${declared}")` : '';
      return { findings: [{ message: `No LICENSE file at the repository root${suffix}.` }] };
    }
    const spdx = detectSpdx(ctx.readText(file.path) ?? '');
    if (!spdx) {
      return {
        details: { license: file.path, spdx: 'unrecognised' },
        findings: [{ severity: 'info', path: file.path, message: `${file.path} exists but its license could not be identified; prefer an unmodified standard text or add an SPDX-License-Identifier line.` }],
      };
    }
    return { details: { license: file.path, spdx } };
  },
};

const CHANGELOG_FILE = /^(changelog|changes|history|news|releases)([.-][\w.-]+)?$/i;

/** @type {Check} */
export const DOC_003 = {
  id: 'DOC-003',
  title: 'CHANGELOG present',
  category: 'docs',
  severity: 'low',
  rationale:
    'A changelog tells operators what changed between versions, which is what they need when deciding to upgrade or when rolling back after an incident.',
  fix: 'Add a CHANGELOG.md at the root (for example in the "Keep a Changelog" format) and update it with every release.',
  detection: 'Looks for CHANGELOG, CHANGES, HISTORY, NEWS or RELEASES (any extension) at the root or in docs/.',
  run(ctx) {
    const hit = ctx.files.find((f) => (!f.path.includes('/') || /^docs\/[^/]+$/i.test(f.path)) && CHANGELOG_FILE.test(f.name));
    if (!hit) return { findings: [{ message: 'No CHANGELOG found at the repository root or in docs/.' }] };
    return { details: { changelog: hit.path } };
  },
};

export const DOC_CHECKS = [DOC_001, DOC_002, DOC_003];
