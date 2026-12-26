#!/usr/bin/env node
/**
 * release-kit.mjs — share-kit tooling (M7a, ADR 027/028). Node only, no deps.
 *
 *   gen-key  --out desktop/dev-release.key [--pub desktop/dev-release.pub]
 *   sign     --manifest m.json --key desktop/dev-release.key [--out m.json]
 *   verify   --manifest kit/manifest.json [--trusted desktop/dev-release.pub ...] [--files kit/]
 *   bundle   [--windows setup.exe [--windows-version 0.1.0]] [--apk app.apk [--apk-version 0.1.0]]
 *            [--helper demos-linux-helper.tar.gz [--helper-version 0.1.0]]
 *            --out kit/ --key desktop/dev-release.key [--release-id id] [--built-at ISO]
 *   online-manifest --dir <staging> --release <tag> --version <x.y.z> --key <keyfile> --out <file>
 *   notices  [--out NOTICE.txt] | --write-repo
 *   notes    [--version x.y.z] [--changelog CHANGELOG.md] [--out notes.md]
 *            Release notes = that version's CHANGELOG.md section. Refuses when the
 *            version has no entry, is not the newest entry, or is still marked
 *            draft (DEMOS_ALLOW_DRAFT_CHANGELOG=1 allows a draft for test builds).
 *
 * Kits are signed with the permanent release key (private half outside the
 * repo); `gen-key` development keys still work for LAN testing and are
 * labelled "Development signature (LAN kits only)" by verify.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const rm = require('../desktop/release-manifest.cjs');
const src = require('../desktop/source-info.cjs');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(HERE, '..');
const REPO_ROOT = path.resolve(APP_ROOT, '..', '..');

export const KIT_FILES = {
  'windows-x64': 'demos-windows-setup.exe',
  'android-apk': 'demos-android.apk',
  'linux-helper': 'demos-linux-helper.tar.gz',
};

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      const val = next === undefined || next.startsWith('--') ? true : (i++, next);
      if (out[key] === undefined) out[key] = val;
      else out[key] = [].concat(out[key], val);
    } else out._.push(a);
  }
  return out;
}

const list = (v) => (v === undefined ? [] : [].concat(v));

function need(args, key) {
  const v = args[key];
  if (typeof v !== 'string' || !v) throw new Error(`missing --${key}`);
  return v;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

/* ----------------------------- license notices ---------------------------- */

function findInstalled(name, searchDirs) {
  for (const dir of searchDirs) {
    const pj = path.join(dir, name, 'package.json');
    if (fs.existsSync(pj)) {
      try { return readJson(pj); } catch { /* unreadable: keep looking */ }
    }
  }
  return null;
}

function licenseOf(pkg) {
  if (!pkg) return null;
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license && typeof pkg.license.type === 'string') return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => (typeof l === 'string' ? l : l.type)).join(' OR ');
  return null;
}

function repoOf(pkg) {
  if (!pkg) return '';
  const r = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  return r || pkg.homepage || '';
}

function section(title, manifestPath, searchDirs) {
  const pj = readJson(manifestPath);
  const names = Object.keys(pj.dependencies || {}).sort();
  const lines = [`== ${title} ==`, `Direct runtime dependencies of ${path.relative(REPO_ROOT, manifestPath).replace(/\\/g, '/')}`, ''];
  for (const name of names) {
    const pkg = findInstalled(name, searchDirs);
    const version = pkg?.version ?? `${pj.dependencies[name]} (not installed in this checkout)`;
    const license = licenseOf(pkg) ?? 'license not declared in package metadata';
    const repo = repoOf(pkg);
    lines.push(`${name}@${version} — ${license}${repo ? ` — ${repo}` : ''}`);
  }
  lines.push('');
  return lines.join('\n');
}

/** Deterministic NOTICE text for both package trees (no timestamps). */
export function buildNotice(repoRoot = REPO_ROOT) {
  const appDir = path.join(repoRoot, 'demos', 'app');
  const mobileDir = path.join(repoRoot, 'packages', 'mobile');
  const head = [
    'demOS — license, source and third-party notices',
    '',
    '== demOS ==',
    src.COPYRIGHT_LINE,
    '',
    'demOS is free software: you can redistribute it and/or modify it under the',
    'terms of the GNU Affero General Public License as published by the Free',
    'Software Foundation, either version 3 of the License, or (at your option)',
    'any later version. It is distributed in the hope that it will be useful,',
    'but WITHOUT ANY WARRANTY; without even the implied warranty of',
    'MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. The full license text',
    'is at the end of this file.',
    '',
    'Source code: the complete corresponding source of each version is offered',
    'to everyone at no charge at',
    `  ${src.SOURCE_REPOSITORY}`,
    'under the tag v<version> (for example v0.1.7), and as the file',
    'demOS-<version>-source.tar.gz attached to that release. If you received',
    'this app or a share kit from another person or device, this is where its',
    'source is (AGPL-3.0 section 6(e)). Your version: Settings → About.',
    '',
    'The demOS name and logo: see TRADEMARKS.md in the source.',
    '',
    '== Third-party notices ==',
    'Generated by demos/app/scripts/release-kit.mjs notices. Lists the direct',
    'runtime dependencies of the web/desktop app and the Android app with the',
    'license declared in each installed package. Transitive dependencies carry',
    'their own license files inside the distributed packages. The full audit is',
    'docs/legal/DEPENDENCY_LICENSE_AUDIT.md in the source.',
    '',
    '== Bundled runtimes and native libraries ==',
    'Node.js (Windows x64 runtime bundled in the desktop app) — MIT plus bundled',
    'third-party licenses — https://github.com/nodejs/node/blob/main/LICENSE',
    'ZXing Android Embedded 4.3.0 and ZXing core 3.4.1 (Android app, QR scanning)',
    '— Apache-2.0 — https://github.com/journeyapps/zxing-android-embedded',
    'Tor 0.4.9.18 via tor-android 0.4.9.18.1 (Android app, connections between',
    'devices), with libevent, OpenSSL 3, zlib and zstd — BSD-3-Clause, Apache-2.0,',
    'Zlib — full texts below and in docs/legal/third-party/tor-android-notices.txt',
    '— https://github.com/guardianproject/tor-android',
    'Tor 0.4.9.18 (Windows desktop, Tor Expert Bundle 16.0.4: tor.exe with libevent,',
    'OpenSSL 3 and zlib) — this build of Tor is GPL-3.0; source at',
    'https://dist.torproject.org/ and mirrored with each demOS release; license',
    'texts in the installed runtime/tor/docs folder — https://www.torproject.org/',
    'Microsoft Edge WebView2 (not bundled; installed separately on Windows).',
    '',
  ].join('\n');
  const license = fs.readFileSync(path.join(repoRoot, 'LICENSE'), 'utf8').replace(/\r\n/g, '\n');
  return [
    head,
    section('Web and Windows desktop app', path.join(appDir, 'package.json'), [
      path.join(appDir, 'node_modules'), path.join(repoRoot, 'demos', 'node_modules'), path.join(repoRoot, 'node_modules'),
    ]),
    section('Android app', path.join(mobileDir, 'package.json'), [
      path.join(mobileDir, 'node_modules'), path.join(repoRoot, 'packages', 'node_modules'), path.join(repoRoot, 'node_modules'),
    ]),
    '== Tor and its components (Android app) ==',
    '',
    fs.readFileSync(path.join(repoRoot, 'docs', 'legal', 'third-party', 'tor-android-notices.txt'), 'utf8').replace(/\r\n/g, '\n'),
    '== GNU Affero General Public License, version 3 ==',
    '',
    license,
  ].join('\n');
}

export function writeRepoNotices(repoRoot = REPO_ROOT) {
  const text = buildNotice(repoRoot);
  const pub = path.join(repoRoot, 'demos', 'app', 'public', 'NOTICE.txt');
  fs.writeFileSync(pub, text);
  const mobile = path.join(repoRoot, 'packages', 'mobile', 'src', 'notices.generated.ts');
  fs.writeFileSync(
    mobile,
    `// Generated by demos/app/scripts/release-kit.mjs notices --write-repo. Do not edit.\nexport const NOTICE_TEXT: string = ${JSON.stringify(text)};\n`,
  );
  return [pub, mobile];
}

/* --------------------------------- bundle --------------------------------- */

function defaultVersions() {
  const win = readJson(path.join(APP_ROOT, 'src-tauri', 'tauri.conf.json')).version;
  const apk = readJson(path.join(REPO_ROOT, 'packages', 'mobile', 'app.json')).expo.version;
  const helper = readJson(path.join(APP_ROOT, 'package.json')).version;
  return { win, apk, helper };
}

/**
 * Copy packages into `out` under fixed names, hash them, sign the manifest
 * and write NOTICE.txt. The APK-side kit omits the APK itself.
 */
export function bundle({ windows, apk, helper, windowsVersion, apkVersion, helperVersion, out, keyFile, releaseId, builtAt, notice }) {
  if (!windows && !apk && !helper) throw new Error('bundle needs --windows, --apk and/or --helper');
  const key = rm.readKeyFile(keyFile);
  const defaults = defaultVersions();
  fs.mkdirSync(out, { recursive: true });
  const packages = [];
  const add = (platform, src, version) => {
    if (!fs.existsSync(src)) throw new Error(`missing package: ${src}`);
    const file = KIT_FILES[platform];
    const dest = path.join(out, file);
    if (path.resolve(src) !== path.resolve(dest)) fs.copyFileSync(src, dest);
    const { sha256, size } = rm.hashFile(dest);
    packages.push({ platform, version, file, sha256, size });
  };
  if (windows) add('windows-x64', windows, windowsVersion || defaults.win);
  if (apk) add('android-apk', apk, apkVersion || defaults.apk);
  if (helper) add('linux-helper', helper, helperVersion || defaults.helper);
  // Never leave a stale package from an earlier bundle beside the manifest.
  for (const [platform, file] of Object.entries(KIT_FILES)) {
    if (!packages.some((p) => p.platform === platform)) fs.rmSync(path.join(out, file), { force: true });
  }
  const at = builtAt || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const unsigned = {
    manifestVersion: 1,
    releaseId: releaseId || `dev-${at.replace(/[^0-9]/g, '').slice(0, 14)}`,
    builtAt: at,
    packages,
  };
  const manifest = rm.signManifest(unsigned, key.privateKey);
  const fullPath = path.join(out, 'manifest-full.json');
  if (helper && (windows || apk)) {
    const legacy = rm.signManifest({
      ...unsigned, packages: packages.filter((p) => p.platform !== 'linux-helper'),
    }, key.privateKey);
    writeJson(path.join(out, 'manifest.json'), legacy);
    writeJson(fullPath, manifest);
  } else {
    writeJson(path.join(out, 'manifest.json'), manifest);
    fs.rmSync(fullPath, { force: true });
  }
  fs.writeFileSync(path.join(out, 'NOTICE.txt'), notice ?? buildNotice());
  return manifest;
}

/* ----------------------------- online manifest ---------------------------- */

// The fixed staged file names the GitHub release carries (M7d).
export const ONLINE_FILES = {
  'windows-x64': 'demOS-windows-x64-setup.exe',
  'android-apk': 'demOS-android.apk',
};

const RELEASE_ID = /^v\d+\.\d+\.\d+(-[a-z0-9.]+)?$/;

/**
 * Hash the two staged release files in `dir`, sign the manifest with the
 * permanent release key (releaseId = the git tag), write it to `out`, then
 * verify the written file back against the files themselves.
 */
export function onlineManifest({ dir, releaseId, version, keyFile, out }) {
  if (!RELEASE_ID.test(releaseId)) throw new Error(`bad release tag: ${releaseId}`);
  if (!rm.isSemver(version)) throw new Error(`bad version: ${version}`);
  const key = rm.readKeyFile(keyFile);
  const packages = [];
  for (const [platform, file] of Object.entries(ONLINE_FILES)) {
    const f = path.join(dir, file);
    if (!fs.existsSync(f)) throw new Error(`missing staged file: ${f}`);
    const { sha256, size } = rm.hashFile(f);
    packages.push({ platform, version, file, sha256, size });
  }
  const manifest = rm.signManifest({
    manifestVersion: 1,
    releaseId,
    builtAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    packages,
  }, key.privateKey);
  writeJson(out, manifest);
  // Read the file back and verify signature + the staged files it names.
  const back = verify({ manifestFile: out, trusted: [key.publicKey], filesDir: dir });
  if (!back.ok) throw new Error(`written manifest failed verification: ${back.reason}`);
  return manifest;
}

/** Verify a manifest and (optionally) the package files beside it. */
export function verify({ manifestFile, trusted = [], filesDir }) {
  const res = rm.verifyManifest(fs.readFileSync(manifestFile, 'utf8'), trusted.length ? trusted : undefined);
  if (!res.ok) return res;
  const files = [];
  if (filesDir) {
    for (const entry of res.manifest.packages) {
      const f = path.join(filesDir, entry.file);
      const r = fs.existsSync(f) ? rm.verifyPackageFile(entry, f) : { ok: false, reason: 'missing-file' };
      files.push({ file: entry.file, ...r });
      if (!r.ok) return { ok: false, reason: `${entry.file}: ${r.reason}`, files };
    }
  }
  return { ok: true, releaseId: res.releaseId, publicKey: res.manifest.signature.publicKey, files };
}

/* --------------------------------- notes ---------------------------------- */

const ENTRY_HEADING = /^## (\d+\.\d+\.\d+)(?: \(([^)]*)\))?\s*$/;

/** ADR 077: the global poll restart time must be set before a release. */
export function gpollResetIsPlaceholder(file = path.join(REPO_ROOT, 'demos', 'lib', 'core', 'gpolls.ts')) {
  return /export const GPOLL_RESET_PLACEHOLDER = true;/.test(fs.readFileSync(file, 'utf8'));
}

/** The release notes for `version`: its CHANGELOG.md section (stage 5f —
 *  one source for the site's /changelog page and the release). */
export function releaseNotes({ changelog, version, allowDraft = false }) {
  const lines = changelog.replace(/\r\n/g, '\n').split('\n');
  const entries = [];
  lines.forEach((line, i) => {
    const m = ENTRY_HEADING.exec(line);
    if (m) entries.push({ version: m[1], note: m[2] ?? '', at: i });
  });
  const idx = entries.findIndex((e) => e.version === version);
  if (idx < 0) throw new Error(`CHANGELOG.md has no entry for ${version}`);
  if (idx !== 0) throw new Error(`the newest CHANGELOG.md entry is ${entries[0].version}, not ${version}`);
  const draft = /draft/i.test(entries[0].note);
  if (draft && !allowDraft) {
    throw new Error(`the CHANGELOG.md entry for ${version} is still marked "${entries[0].note}"`);
  }
  const end = entries[1]?.at ?? lines.length;
  if (!draft) {
    for (const field of ['Headline', 'Summary']) {
      if (!lines.slice(entries[0].at + 1, end).some((l) => new RegExp(`^> ${field}: \\S`).test(l))) {
        throw new Error(`the CHANGELOG.md entry ${version} needs a ${field} line (docs/WEBSITE_EDITORIAL_GUIDE.md)`);
      }
    }
  }
  if (!draft && gpollResetIsPlaceholder()) {
    throw new Error('GPOLL_RESET_AT is still the placeholder: set it to the release build time (demos/lib/core/gpolls.ts)');
  }
  return formatReleaseNotes(lines.slice(entries[0].at + 1, end));
}

/** The entry's "> Field: value" lines (headline, summary, notices; see
 *  WEBSITE_EDITORIAL_GUIDE.md) become readable notes: the headline, the
 *  summary, then the full sections. Notices are printed only when the entry
 *  has no full sections, because the sections already carry them. Highlight
 *  and Record lines are for the website's short version and are left out. */
export function formatReleaseNotes(sectionLines) {
  const meta = { Headline: '', Summary: '', Also: '', Provenance: '', notices: [] };
  const body = [];
  for (const line of sectionLines) {
    const m = /^> (Headline|Summary|Also|Highlight|Notice|Record|Provenance): (.+)$/.exec(line);
    if (!m) { body.push(line); continue; }
    if (m[1] === 'Notice') {
      const bar = m[2].indexOf(' | ');
      meta.notices.push(bar < 0 ? m[2] : `**${m[2].slice(0, bar).trim()}**\n\n${m[2].slice(bar + 3).trim()}`);
    } else if (m[1] in meta) meta[m[1]] = m[2].trim();
  }
  const sections = body.join('\n').trim();
  const parts = [];
  // A headline that repeats the first section title is not printed twice.
  if (meta.Headline && !sections.startsWith(`**${meta.Headline}**`)) parts.push(`**${meta.Headline}**`);
  if (meta.Summary) parts.push([meta.Summary, meta.Also].filter(Boolean).join(' '));
  if (sections) parts.push(sections);
  else parts.push(...meta.notices);
  if (meta.Provenance) parts.push(`*${meta.Provenance}*`);
  return parts.join('\n\n').trim() + '\n';
}

/* ------------------------------- entry nodes ------------------------------ */

const ONION_ORIGIN = /^http:\/\/[a-z2-7]{56}\.onion$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * ADR 085: choose the starting points a release ships. Input: one or more
 * peer lists from supporting devices (app-data peers.json: the addresses
 * passed along under account-free network keys, with the last time each
 * answered and its recent failures). Keeps onion addresses that answered
 * within `maxAgeDays` and are not failing, most recently reachable first,
 * one per network DID, up to `max`; `include` adds addresses (for example
 * the steward's always-on machines) ahead of the rest.
 */
export function selectEntryNodes(peerLists, { now = Date.now(), maxAgeDays = 14, max = 300, include = [] } = {}) {
  const best = new Map();
  for (const list of peerLists) {
    for (const p of Array.isArray(list) ? list : []) {
      if (!p || typeof p.origin !== 'string' || !ONION_ORIGIN.test(p.origin)) continue;
      if (p.relayOnly || (p.failures ?? 0) >= 3) continue;
      if (!Number.isFinite(p.lastSeen) || now - p.lastSeen > maxAgeDays * DAY_MS) continue;
      const key = typeof p.did === 'string' && p.did ? p.did.toLowerCase() : p.origin;
      const prior = best.get(key);
      if (!prior || p.lastSeen > prior.lastSeen) best.set(key, { origin: p.origin, lastSeen: p.lastSeen });
    }
  }
  const chosen = [...best.values()].sort((a, b) => b.lastSeen - a.lastSeen).map((p) => p.origin);
  const extra = include.filter((o) => ONION_ORIGIN.test(o));
  return [...new Set([...extra, ...chosen])].slice(0, max);
}

/** Write the list where both apps read it (core and the phone's vendored copy). */
export function writeEntryNodes(origins, repoRoot = REPO_ROOT) {
  const text = JSON.stringify(origins, null, 1) + '\n';
  const files = [
    path.join(repoRoot, 'demos', 'lib', 'core', 'records', 'entry-nodes.json'),
    path.join(repoRoot, 'packages', 'mobile', 'src', 'vendor', 'core', 'records', 'entry-nodes.json'),
  ];
  for (const f of files) fs.writeFileSync(f, text);
  return files;
}

/* ---------------------------------- main ---------------------------------- */

function main(argv) {
  const args = parseArgs(argv);
  const cmd = args._[0];
  switch (cmd) {
    case 'gen-key': {
      const out = need(args, 'out');
      if (fs.existsSync(out) && !args.force) throw new Error(`${out} exists (use --force to replace)`);
      const kp = rm.generateKeyPair();
      writeJson(out, { alg: 'ed25519', ...kp, note: 'DEVELOPMENT ONLY. Never ship. Replaced by the offline release key in M9.' });
      const pub = typeof args.pub === 'string' ? args.pub : out.replace(/\.key$/, '') + '.pub';
      fs.writeFileSync(pub, `# demOS DEVELOPMENT release-signing public key (ed25519, hex).\n# Dev only: M9 replaces it with the owner's offline release key.\n${kp.publicKey}\n`);
      console.log(`wrote ${out} (private, keep git-ignored) and ${pub}`);
      console.log(`public key: ${kp.publicKey}`);
      return 0;
    }
    case 'sign': {
      const file = need(args, 'manifest');
      const key = rm.readKeyFile(need(args, 'key'));
      const signed = rm.signManifest(readJson(file), key.privateKey);
      writeJson(typeof args.out === 'string' ? args.out : file, signed);
      console.log(`signed ${signed.releaseId} with ${signed.signature.publicKey}`);
      return 0;
    }
    case 'verify': {
      const trusted = list(args.trusted).map((f) => rm.readPublicKeyFile(f));
      const res = verify({ manifestFile: need(args, 'manifest'), trusted, filesDir: typeof args.files === 'string' ? args.files : undefined });
      if (!res.ok) {
        console.error(`FAIL: ${res.reason}`);
        return 1;
      }
      console.log(`OK ${res.releaseId} signed by ${res.publicKey}${trusted.length ? ' (trusted)' : ' (signature only; no trusted key given)'}`);
      for (const f of res.files) console.log(`  ${f.file}: sha256+size ok`);
      const explicitlyTrusted = trusted.some((k) => k.toLowerCase() === res.publicKey.toLowerCase());
      if (explicitlyTrusted && rm.signerKind(res.publicKey, rm.DEV_RELEASE_PUBLIC_KEYS) === 'unknown') {
        // A --trusted caller asserted this key out-of-band: say so, but
        // never mislabel it as release/development.
        console.log('Unknown key (explicitly trusted by --trusted)');
        return 0;
      }
      console.log(rm.signerNotice(res.publicKey, rm.DEV_RELEASE_PUBLIC_KEYS));
      return rm.signerKind(res.publicKey, rm.DEV_RELEASE_PUBLIC_KEYS) === 'unknown' ? 1 : 0;
    }
    case 'bundle': {
      const m = bundle({
        windows: typeof args.windows === 'string' ? args.windows : undefined,
        apk: typeof args.apk === 'string' ? args.apk : undefined,
        helper: typeof args.helper === 'string' ? args.helper : undefined,
        windowsVersion: typeof args['windows-version'] === 'string' ? args['windows-version'] : undefined,
        apkVersion: typeof args['apk-version'] === 'string' ? args['apk-version'] : undefined,
        helperVersion: typeof args['helper-version'] === 'string' ? args['helper-version'] : undefined,
        out: need(args, 'out'),
        keyFile: need(args, 'key'),
        releaseId: typeof args['release-id'] === 'string' ? args['release-id'] : undefined,
        builtAt: typeof args['built-at'] === 'string' ? args['built-at'] : undefined,
      });
      console.log(`bundled ${m.releaseId}: ${m.packages.map((p) => `${p.file} ${p.size}B`).join(', ')}`);
      return 0;
    }
    case 'online-manifest': {
      const m = onlineManifest({
        dir: need(args, 'dir'),
        releaseId: need(args, 'release'),
        version: need(args, 'version'),
        keyFile: need(args, 'key'),
        out: need(args, 'out'),
      });
      console.log(`wrote ${m.releaseId} manifest: ${m.packages.map((p) => `${p.file} ${p.size}B`).join(', ')} (verified)`);
      return 0;
    }
    case 'notices': {
      if (args['write-repo']) {
        for (const f of writeRepoNotices()) console.log(`wrote ${path.relative(REPO_ROOT, f)}`);
      } else if (typeof args.out === 'string') {
        fs.writeFileSync(args.out, buildNotice());
        console.log(`wrote ${args.out}`);
      } else process.stdout.write(buildNotice());
      return 0;
    }
    case 'notes': {
      const version = typeof args.version === 'string'
        ? args.version : readJson(path.join(APP_ROOT, 'package.json')).version;
      const file = typeof args.changelog === 'string' ? args.changelog : path.join(REPO_ROOT, 'CHANGELOG.md');
      const notes = releaseNotes({
        changelog: fs.readFileSync(file, 'utf8'), version,
        allowDraft: process.env.DEMOS_ALLOW_DRAFT_CHANGELOG === '1',
      });
      if (typeof args.out === 'string') {
        fs.writeFileSync(args.out, notes);
        console.log(`wrote ${args.out} (${version})`);
      } else process.stdout.write(notes);
      return 0;
    }
    case 'entry-nodes': {
      // release-kit.mjs entry-nodes --peers <peers.json>[,<peers.json>...] [--include <onion>[,...]] [--max 300] [--write-repo]
      const files = String(args.peers ?? '').split(',').filter(Boolean);
      if (!files.length) throw new Error('entry-nodes needs --peers <app-data peers.json>[,...]');
      const lists = files.map((f) => readJson(f));
      const include = String(args.include ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      const origins = selectEntryNodes(lists, { include, max: Number(args.max) || 300 });
      if (args['write-repo']) for (const f of writeEntryNodes(origins)) console.log(`wrote ${path.relative(REPO_ROOT, f)} (${origins.length})`);
      else process.stdout.write(JSON.stringify(origins, null, 1) + '\n');
      return 0;
    }
    default:
      console.error('usage: release-kit.mjs gen-key|sign|verify|bundle|notices|notes|entry-nodes (see header)');
      return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  }
}
