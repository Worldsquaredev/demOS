#!/usr/bin/env node
/**
 * After an owner-approved deploy: does the live site present what
 * CHANGELOG.md says (WEBSITE_EDITORIAL_GUIDE.md, "After publication")?
 *
 *   node scripts/live-check.mjs [--base https://demos.us.com]
 *
 * Fetches the homepage and /changelog/ only (read-only) and checks:
 *   - the hero shows "What's new in <newest published version>",
 *   - every published version has its /changelog/#x.y.z anchor,
 *   - the newest entry's headline, summary and Record link are there as written,
 *   - nothing from a draft entry is visible.
 * It cannot judge wording; the owner approves that before publication.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const arg = process.argv.indexOf('--base');
const BASE = (arg > 0 ? process.argv[arg + 1] : 'https://demos.us.com').replace(/\/$/, '');
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const md = readFileSync(join(REPO, 'CHANGELOG.md'), 'utf8').replace(/\r\n/g, '\n');
const sections = md.split(/\n(?=## \d+\.\d+\.\d+)/).slice(1).map((sec) => {
  const head = /^## (\d+\.\d+\.\d+) \(([^)]*)\)/.exec(sec);
  const field = (name) => (new RegExp(`^> ${name}: (.+)$`, 'm').exec(sec)?.[1] ?? '').replace(/\*\*/g, '').trim();
  return { version: head?.[1], draft: /draft/i.test(head?.[2] ?? ''), headline: field('Headline'), summary: field('Summary'), record: field('Record') };
});
const published = sections.filter((s) => s.version && !s.draft);
const drafts = sections.filter((s) => s.draft);

const decode = (html) => html.replace(/<!-- -->/g, '').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const get = async (path) => {
  const r = await fetch(`${BASE}${path}`, { headers: { 'cache-control': 'no-cache' } });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return decode(await r.text());
};

let failures = 0;
const fail = (m) => { failures++; console.error(`FAIL ${m}`); };
const ok = (m) => console.log(` ok  ${m}`);
const has = (text, needle) => text.includes(needle) || text.includes(needle.replace(/'/g, '’'));

const [home, history] = await Promise.all([get('/'), get('/changelog/')]);
const newest = published[0];
if (has(home, `What’s new in ${newest.version}`)) ok(`hero shows What's new in ${newest.version}`);
else fail(`hero does not show What's new in ${newest.version}`);
for (const e of published) if (!history.includes(`id="${e.version}"`)) fail(`/changelog/ has no anchor for ${e.version}`);
ok(`checked ${published.length} anchors on /changelog/`);
for (const [label, value] of [['headline', newest.headline], ['summary', newest.summary.slice(0, 80)], ['Record link', newest.record]]) {
  if (!value) continue;
  if (has(history, value)) ok(`${newest.version} ${label} matches CHANGELOG.md`);
  else fail(`${newest.version} ${label} on /changelog/ differs from CHANGELOG.md: "${value}"`);
}
for (const d of drafts) {
  for (const needle of [`id="${d.version}"`, `What’s new in ${d.version}`, d.headline].filter((n) => n && n.length > 8)) {
    if (has(home, needle) || has(history, needle)) fail(`draft ${d.version} is visible live: "${needle}"`);
  }
}
if (failures) { console.error(`\n${failures} live-check failure(s) on ${BASE}.`); process.exit(1); }
console.log(`\nlive-check passed on ${BASE}. Record it in the session handoff (live verification).`);
