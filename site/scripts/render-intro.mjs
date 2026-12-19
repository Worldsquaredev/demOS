#!/usr/bin/env node
/**
 * Renders the one-page printable introduction (site/print/introduction.html)
 * to public/demOS-introduction.pdf with headless Edge.
 *
 *   node scripts/render-intro.mjs
 *
 * Run from site/. Fonts, the pillar and the QR code (drawn locally with the
 * site's qrcode dependency, for https://demos.us.com) are inlined, so the
 * render is offline. Edge runs with a throwaway profile that is removed
 * afterwards. The PDF must be exactly one US Letter page with selectable
 * text; src/introduce.test.ts checks the committed file.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(SITE, '..');
const OUT = path.join(SITE, 'public', 'demOS-introduction.pdf');
const EDGE = process.env.DEMOS_EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const FONTS = 'packages/node_modules/@expo-google-fonts';
const ASSETS = {
  __FONT_JAKARTA_800__: [`${FONTS}/plus-jakarta-sans/800ExtraBold/PlusJakartaSans_800ExtraBold.ttf`, 'font/ttf'],
  __FONT_JAKARTA_700__: [`${FONTS}/plus-jakarta-sans/700Bold/PlusJakartaSans_700Bold.ttf`, 'font/ttf'],
  __FONT_INTER_400__: [`${FONTS}/inter/400Regular/Inter_400Regular.ttf`, 'font/ttf'],
  __FONT_INTER_600__: [`${FONTS}/inter/600SemiBold/Inter_600SemiBold.ttf`, 'font/ttf'],
  __LOGO_PNG__: ['demos/app/public/logo-color.png', 'image/png'],
};
const fail = (m) => { throw new Error(`render-intro: ${m}`); };

const QRCode = createRequire(path.join(SITE, 'package.json'))('qrcode');
let html = readFileSync(path.join(SITE, 'print', 'introduction.html'), 'utf8');
for (const [token, [rel, mime]] of Object.entries(ASSETS)) {
  const file = path.join(REPO, rel);
  if (!existsSync(file)) fail(`asset not found: ${file}`);
  html = html.split(token).join(`data:${mime};base64,${readFileSync(file).toString('base64')}`);
}
html = html.replace('__QR_SVG__', await QRCode.toString('https://demos.us.com', { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }));
if (/__[A-Z0-9_]+__/.test(html)) fail('the template still has an unfilled placeholder');

const work = mkdtempSync(path.join(tmpdir(), 'demos-intro-'));
try {
  const page = path.join(work, 'introduction.html');
  writeFileSync(page, html);
  if (existsSync(OUT)) rmSync(OUT);
  try {
    execFileSync(EDGE, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
      `--user-data-dir=${path.join(work, 'profile')}`, '--no-pdf-header-footer', '--virtual-time-budget=3000',
      `--print-to-pdf=${OUT}`, pathToFileURL(page).href,
    ], { stdio: 'ignore', timeout: 60_000 });
  } catch { /* msedge.exe can exit before the file is complete; wait for the file below */ }
  const deadline = Date.now() + 45_000;
  let last = -1;
  for (;;) {
    const size = existsSync(OUT) ? statSync(OUT).size : 0;
    if (size > 0 && size === last && readFileSync(OUT).subarray(-32).toString('latin1').includes('%%EOF')) break;
    if (Date.now() > deadline) fail('Edge did not write the PDF');
    last = size;
    await new Promise((r) => setTimeout(r, 500));
  }
  const pdf = readFileSync(OUT).toString('latin1');
  const pages = (pdf.match(/\/Type\s*\/Page\b/g) ?? []).length;
  if (pages !== 1) fail(`expected one page, got ${pages}`);
  console.log(`wrote ${path.relative(SITE, OUT)} (${statSync(OUT).size} bytes, 1 page)`);
} finally {
  for (let i = 0; i < 10; i++) { try { rmSync(work, { recursive: true, force: true }); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
}
