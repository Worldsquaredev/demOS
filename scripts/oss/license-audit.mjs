#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2025-2026 Josef Sellers and demOS contributors
//
// Dependency license gate for npm lockfiles (no network, no installs).
// Reads each lockfile's `packages` map, takes the license from the lock entry
// or the installed package.json, and checks it against the project allowlist
// (CONTRIBUTING.md, "Dependencies").
//
//   node scripts/oss/license-audit.mjs            # report + exit 1 on a violation
//   node scripts/oss/license-audit.mjs --json     # machine-readable report
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');

// Lockfiles whose packages are distributed. `scope: 'prod'` skips dev-only
// packages; `scope: 'all'` covers static sites whose dev tools are bundled.
export const TARGETS = [
  { name: 'web/desktop app', lock: 'demos/app/package-lock.json', scope: 'prod' },
  { name: 'storage layer', lock: 'demos/package-lock.json', scope: 'prod' },
  { name: 'Android app', lock: 'packages/package-lock.json', scope: 'prod', only: ['mobile'] },
  { name: 'public site', lock: 'site/package-lock.json', scope: 'all' },
];

export const ALLOWED = new Set([
  'MIT', 'MIT-0', 'ISC', '0BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'Zlib', 'Unlicense',
  'CC0-1.0', 'MPL-2.0', 'LGPL-2.1-or-later', 'LGPL-3.0-or-later', 'LGPL-3.0', 'GPL-3.0-or-later',
  'AGPL-3.0-or-later', 'Unicode-3.0', 'Unicode-DFS-2016', 'BSL-1.0', 'Python-2.0', 'BlueOak-1.0.0',
  'CC-BY-4.0', 'CC-BY-3.0', 'OFL-1.1', 'WTFPL', 'Artistic-2.0',
]);

// Packages whose metadata lacks a license but which were reviewed by hand
// (docs/legal/DEPENDENCY_LICENSE_AUDIT.md). Each entry needs a reason; remove
// it once the package is gone or fixed upstream.
export const REVIEWED = {};

const ALIASES = {
  'APACHE 2.0': 'Apache-2.0', 'APACHE-2': 'Apache-2.0', 'APACHE LICENSE 2.0': 'Apache-2.0',
  'BSD': 'BSD-3-Clause', 'LGPL-3.0+': 'LGPL-3.0-or-later', 'LGPL-2.1+': 'LGPL-2.1-or-later',
  'GPL-3.0+': 'GPL-3.0-or-later', 'AGPL-3.0+': 'AGPL-3.0-or-later', 'MIT/X11': 'MIT', 'MIT LICENSE': 'MIT',
};

function norm(id) {
  const t = id.trim().replace(/^\(+|\)+$/g, '');
  return ALIASES[t.toUpperCase()] || t;
}

// Minimal SPDX evaluation: OR = any alternative allowed; AND / WITH = all parts allowed.
export function allowed(expr) {
  if (!expr) return false;
  return expr.replace(/[()]/g, ' ').split(/\s+OR\s+/i).some((alt) =>
    alt.split(/\s+AND\s+/i).every((part) => ALLOWED.has(norm(part.split(/\s+WITH\s+/i)[0]))),
  );
}

function licenseOf(entry, dir) {
  if (entry.license) return String(entry.license);
  try {
    const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    if (typeof pj.license === 'string') return pj.license;
    if (pj.license?.type) return pj.license.type;
    if (typeof pj.licenses === 'string') return pj.licenses;
    if (Array.isArray(pj.licenses)) return pj.licenses.map((l) => l.type || l).join(' OR ');
  } catch {}
  return null;
}

// Node-style resolution inside the lockfile: from `fromKey`, look for
// `<dir>/node_modules/<name>` walking up to the root.
function resolve(packages, fromKey, name) {
  let dir = fromKey;
  for (;;) {
    const key = (dir ? dir + '/' : '') + 'node_modules/' + name;
    if (packages[key]) return key;
    if (!dir) return null;
    const i = dir.lastIndexOf('/node_modules/');
    dir = i >= 0 ? dir.slice(0, i) : (dir.startsWith('node_modules/') ? '' : '');
  }
}

export function audit(target) {
  const lockPath = path.join(ROOT, target.lock);
  const base = path.dirname(lockPath);
  const { packages } = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  const roots = target.only || [''];
  const seen = new Set();
  const queue = [];
  const depNames = (e, isRoot) => Object.keys({
    ...(e.dependencies || {}), ...(e.optionalDependencies || {}),
    ...(target.scope === 'all' && isRoot ? e.devDependencies || {} : {}),
  });
  for (const r of roots) {
    const e = packages[r];
    if (!e) throw new Error(`${target.lock}: no entry for workspace "${r}"`);
    for (const n of depNames(e, true)) queue.push([r, n]);
  }
  while (queue.length) {
    const [from, name] = queue.pop();
    let key = resolve(packages, from, name);
    if (!key) continue; // optional dependency not locked for this platform
    if (packages[key].link) key = packages[key].resolved;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const n of depNames(packages[key] || {}, false)) queue.push([key, n]);
  }
  const rows = [];
  for (const key of seen) {
    const entry = packages[key];
    if (!entry || !key.includes('node_modules/')) continue;
    const name = entry.name || key.slice(key.lastIndexOf('node_modules/') + 13);
    const dir = path.join(base, key);
    const installed = fs.existsSync(path.join(dir, 'package.json'));
    const license = licenseOf(entry, dir);
    const reviewed = REVIEWED[`${name}@${entry.version}`];
    rows.push({ name, version: entry.version, license, installed, ok: allowed(license) || Boolean(reviewed), ...(reviewed ? { reviewed } : {}) });
  }
  const uniq = new Map(rows.map((r) => [`${r.name}@${r.version}`, r]));
  return [...uniq.values()].sort((a, b) => a.name.localeCompare(b.name));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  const json = process.argv.includes('--json');
  const report = {};
  const rowsReviewed = {};
  let bad = 0;
  for (const t of TARGETS) {
    const rows = audit(t);
    const counts = {};
    for (const r of rows) counts[r.license || 'UNKNOWN'] = (counts[r.license || 'UNKNOWN'] || 0) + 1;
    // A package with no license in the lockfile that is not installed here
    // (another platform's optional binary) cannot be checked offline.
    const violations = rows.filter((r) => !r.ok && (r.license || r.installed));
    const unverifiable = rows.filter((r) => !r.license && !r.installed);
    rowsReviewed[t.name] = rows.filter((r) => r.reviewed);
    bad += violations.length;
    report[t.name] = { lock: t.lock, packages: rows.length, counts, violations, unverifiable };
  }
  if (json) console.log(JSON.stringify(report, null, 2));
  else {
    for (const [name, r] of Object.entries(report)) {
      console.log(`\n== ${name} (${r.lock}): ${r.packages} packages`);
      for (const [l, n] of Object.entries(r.counts).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(5)}  ${l}`);
      for (const v of r.violations) console.log(`  NOT ALLOWED: ${v.name}@${v.version} — ${v.license ?? 'UNKNOWN'}`);
      for (const v of r.unverifiable) console.log(`  unverifiable (not installed here): ${v.name}@${v.version}`);
      for (const v of rowsReviewed[name]) console.log(`  reviewed by hand: ${v.name}@${v.version} — ${v.reviewed}`);
    }
    console.log(bad ? `\n${bad} package(s) need review.` : '\nAll packages carry allowed licenses.');
  }
  process.exit(bad ? 1 : 0);
}
