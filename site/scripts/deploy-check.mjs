#!/usr/bin/env node
/**
 * Pre-deploy gate for the static export. Run AFTER `npm run build`:
 *
 *   node scripts/deploy-check.mjs        (or: npm run deploy-check)
 *
 * Asserts:
 *   - out/index.html, out/download/index.html, out/report/index.html,
 *     out/changelog/index.html, out/technology/index.html, out/join/index.html,
 *     out/.well-known/assetlinks.json, out/404.html and
 *     the printable introduction (one-page PDF) exist,
 *   - this is not a draft-preview build, and nothing from a draft release
 *     (its version in "What's new", its headline or summary) is in out/,
 *   - every published version has its /changelog/ anchor, the hero shows the
 *     newest one, and that entry links its public Record,
 *   - no private repository address is in out/, and source, license and
 *     name-policy links appear only when the source is marked public,
 *   - the removed "What works today" section and its anchor are gone,
 *   - the removed network-browsing routes and SPA fallback files
 *     (_redirects, peers.json) are absent from the export,
 *   - no localhost / 127.0.0.1 / dev-server origins are baked anywhere in
 *     out/,
 *   - every exported page carries an <h1>, a skip link, and a <main>,
 *   - the link-preview wiring shipped: out/index.html carries the
 *     og:image/twitter:card meta tags pointing at the absolute
 *     https://demos.us.com/og-image.png URL, and out/og-image.png +
 *     out/apple-touch-icon.png exist.
 *
 * Exits non-zero on the first failure category. Deploy itself is owner-gated.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'out');

let failures = 0;
const fail = (msg) => { failures++; console.error(`FAIL ${msg}`); };
const ok = (msg) => console.log(` ok  ${msg}`);

if (!existsSync(OUT)) {
  console.error('FAIL out/ does not exist — run `npm run build` first.');
  process.exit(1);
}

for (const f of ['index.html', 'download/index.html', 'report/index.html', 'changelog/index.html', 'technology/index.html', 'join/index.html', '.well-known/assetlinks.json', '404.html', 'demOS-introduction.pdf']) {
  if (existsSync(join(OUT, f))) ok(`out/${f} present`);
  else fail(`out/${f} missing`);
}

for (const entry of ['communities', 'elections', 'global-polls', 'ledger', 'polls', 'proposals', '_redirects', 'peers.json']) {
  if (existsSync(join(OUT, entry))) fail(`out/${entry} must not ship with the landing site`);
}

// No baked loopback/dev origin URLs anywhere in the export. Matches real
// `scheme://host` origins only — the shipped URL polyfill legitimately
// contains the string "localhost" in parser code.
const LOCAL = /https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0|10\.0\.2\.2)([:/"']|$)/;
const walk = (dir) => {
  const files = [];
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) files.push(...walk(p));
    else files.push(p);
  }
  return files;
};
let localHits = 0;
for (const f of walk(OUT)) {
  const text = readFileSync(f, 'utf8');
  const m = text.match(LOCAL);
  if (m) {
    localHits++;
    fail(`baked local origin "${m[0]}" in ${f.slice(OUT.length + 1)}`);
  }
}
if (!localHits) ok('no localhost/127.0.0.1/dev origins baked into out/');

// Publication checks (website brief, 2026-12-17). Text files only.
const textFiles = walk(OUT).filter((f) => /\.(html|js|txt|json|css)$/.test(f));
const texts = textFiles.map((f) => [f.slice(OUT.length + 1), readFileSync(f, 'utf8')]);
const anywhere = (needle) => texts.filter(([, t]) => t.includes(needle)).map(([f]) => f);
const REPO = join(OUT, '..', '..');

if (anywhere('demos-preview-drafts').length) fail('this is a draft-preview build (DEMOS_SITE_PREVIEW_DRAFTS=1); rebuild without it before deploying');
else ok('not a draft-preview build');

// A draft release must not be public in any form.
const changelog = readFileSync(join(REPO, 'CHANGELOG.md'), 'utf8').replace(/\r\n/g, '\n');
const sections = changelog.split(/\n(?=## \d+\.\d+\.\d+)/).slice(1);
let draftLeaks = 0;
for (const sec of sections) {
  const head = /^## (\d+\.\d+\.\d+) \(([^)]*)\)/.exec(sec);
  if (!head || !/draft/i.test(head[2])) continue;
  const field = (name) => (new RegExp(`^> ${name}: (.+)$`, 'm').exec(sec)?.[1] ?? '').replace(/\*\*/g, '');
  const needles = [`What’s new in ${head[1]}`, `id="${head[1]}"`, `v-${head[1]}`, field('Headline'), field('Summary').slice(0, 60)].filter((n) => n.length > 8);
  for (const n of needles) {
    const hits = anywhere(n);
    if (hits.length) { draftLeaks++; fail(`draft ${head[1]} leaks into ${hits[0]}: "${n}"`); }
  }
}
if (!draftLeaks) ok('no draft release content in out/');

// Published entries reach the site in full (WEBSITE_EDITORIAL_GUIDE.md, "Before publication").
const published = sections.map((sec) => {
  const head = /^## (\d+\.\d+\.\d+) \(([^)]*)\)/.exec(sec);
  return head && !/draft/i.test(head[2]) ? { version: head[1], record: /^> Record: (.+)$/m.exec(sec)?.[1] ?? '' } : null;
}).filter(Boolean);
const html = (f) => (existsSync(join(OUT, f)) ? readFileSync(join(OUT, f), 'utf8').replace(/<!-- -->/g, '') : '');
const historyHtml = html('changelog/index.html');
const missingAnchors = published.filter((e) => !historyHtml.includes(`id="${e.version}"`)).map((e) => e.version);
if (missingAnchors.length) fail(`/changelog/ has no anchor for ${missingAnchors.join(', ')}`);
else ok(`/changelog/ has an anchor for each of the ${published.length} published versions`);
if (published[0]) {
  const newest = published[0].version;
  if (!html('index.html').includes(`What’s new in ${newest}`)) fail(`the homepage hero does not show "What’s new in ${newest}"`);
  else ok(`homepage hero shows What’s new in ${newest}`);
  if (!published[0].record) fail(`the newest published entry ${newest} has no Record link`);
  else ok(`${newest} links its public record`);
}

for (const n of ['DEMOS_P2t', 'Worldsquaredev/DEMOS']) {
  const hits = anywhere(n);
  if (hits.length) fail(`private repository address "${n}" in ${hits[0]}`);
}
const facts = readFileSync(join(REPO, 'site', 'src', 'lib', 'publication.ts'), 'utf8');
const sourcePublic = /sourcePublic: true/.test(facts);
const sourceLinks = anywhere('github.com/Worldsquaredev/demOS/').concat(anywhere('github.com/Worldsquaredev/demOS"'));
if (!sourcePublic && sourceLinks.length) fail(`source links in ${sourceLinks[0]} while the source is not marked public`);
else ok(sourcePublic ? 'source is marked public; source links allowed' : 'no source, license or name-policy links (source not public yet)');

// A visit must contact no third party: fonts, scripts and images are local.
for (const n of ['fonts.googleapis.com', 'fonts.gstatic.com', 'googletagmanager', 'google-analytics']) {
  // Pages and stylesheets only: the framework's own scripts mention font hosts in code that never runs here.
  const hits = anywhere(n).filter((f) => /\.(html|css)$/.test(f));
  if (hits.length) fail(`third-party address "${n}" in ${hits[0]}`);
}
for (const f of ['fonts/inter-400.woff2', 'fonts/jakarta-800.woff2']) {
  if (!existsSync(join(OUT, f))) fail(`out/${f} missing`);
}
ok('no third-party font or analytics addresses; fonts are local');

for (const n of ['where-today', 'What works today']) {
  if (anywhere(n).length) fail(`removed section "${n}" still in ${anywhere(n)[0]}`);
}

const pdf = join(OUT, 'demOS-introduction.pdf');
if (existsSync(pdf)) {
  const pages = (readFileSync(pdf, 'latin1').match(/\/Type\s*\/Page\b/g) ?? []).length;
  if (pages === 1) ok('printable introduction is one page');
  else fail(`printable introduction has ${pages} pages, expected 1`);
}

// Structural a11y spot-check on every exported page.
const pages = walk(OUT).filter((f) => f.endsWith('.html'));
for (const f of pages) {
  const html = readFileSync(f, 'utf8');
  const rel = f.slice(OUT.length + 1);
  const checks = [
    ['<h1>', /<h1[\s>]/],
    ['lang attribute', /<html lang=/],
  ];
  // The framework's default 404 has no site shell; skip-link/main apply
  // only to pages rendered through the shell.
  if (rel !== '404.html') {
    checks.push(['skip link', /class="skip-link"/], ['<main>', /<main[\s>]/]);
  }
  for (const [label, re] of checks) {
    if (!re.test(html)) fail(`${rel}: missing ${label}`);
  }
}
ok(`${pages.length} exported pages checked for h1 / skip link / main / lang`);

// Link-preview wiring: the exported homepage must carry the absolute OG
// image URL social scrapers see, and both image assets must ship.
const indexHtml = readFileSync(join(OUT, 'index.html'), 'utf8');
const meta = (property, attr = 'property') => {
  const m =
    indexHtml.match(new RegExp(`<meta ${attr}="${property}" content="([^"]*)"`)) ||
    indexHtml.match(new RegExp(`<meta content="([^"]*)" ${attr}="${property}"`));
  return m ? m[1] : null;
};
const ogChecks = [
  ['og:image', 'https://demos.us.com/og-image-square.png'],
  ['og:image:width', '1200'],
  ['og:image:height', '1200'],
  ['twitter:card', 'summary_large_image', 'name'],
];
for (const [tag, expected, attr] of ogChecks) {
  const got = meta(tag, attr);
  if (got === expected) ok(`index.html <meta ${tag}> = ${expected}`);
  else fail(`index.html <meta ${tag}> = ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`);
}
// Invite links open the Android app only if this file names the app and its release key.
try {
  const links = JSON.parse(readFileSync(join(OUT, '.well-known', 'assetlinks.json'), 'utf8'));
  const t = links?.[0]?.target;
  if (t?.package_name === 'org.demos.mobile' && /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(t?.sha256_cert_fingerprints?.[0] ?? '')) ok('assetlinks.json names org.demos.mobile and a release-key fingerprint');
  else fail('assetlinks.json does not name org.demos.mobile with a SHA-256 fingerprint');
} catch { fail('.well-known/assetlinks.json is not valid JSON'); }

for (const f of ['og-image-square.png', 'og-image.png', 'apple-touch-icon.png']) {
  if (existsSync(join(OUT, f))) ok(`out/${f} present`);
  else fail(`out/${f} missing`);
}

if (existsSync(join(OUT, 'og-image.png')) && existsSync(join(OUT, 'og-image-square.png')) &&
    !readFileSync(join(OUT, 'og-image.png')).equals(readFileSync(join(OUT, 'og-image-square.png')))) {
  fail('out/og-image.png and out/og-image-square.png differ (the old address must serve the new image)');
}

if (failures) {
  console.error(`\n${failures} deploy-check failure(s). Do NOT deploy.`);
  process.exit(1);
}
console.log('\ndeploy-check passed. Deploy still requires owner approval.');
