#!/usr/bin/env node
/**
 * Renders the demOS link-preview image in site/og/og-image.html to
 * PNG with headless Edge.
 *
 *   node scripts/render-og.mjs --out <dir>
 *
 * Run from site/. Fonts and the pillar logo are inlined as base64 data
 * URLs so the render is deterministic and offline. The render uses a
 * fresh temporary Edge profile (--user-data-dir) so the owner's real
 * browser profile is never touched; the temp dir is removed afterwards.
 *
 * The PNG is verified to be exactly 1200x1200 and at most 300 KB.
 * An oversized PNG is re-encoded once with sharp (repo-root dependency)
 * as a palette PNG; the script never falls back to JPEG.
 */
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(SCRIPT_DIR, '..');
const REPO_ROOT = path.resolve(SITE_DIR, '..');
const TEMPLATE = path.join(SITE_DIR, 'og', 'og-image.html');
const EDGE =
  process.env.DEMOS_EDGE_PATH ||
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const WIDTH = 1200;
const HEIGHT = 1200;
const MAX_BYTES = 300 * 1024;
const FONT_FILES = {
  __FONT_JAKARTA_800__:
    'packages/node_modules/@expo-google-fonts/plus-jakarta-sans/800ExtraBold/PlusJakartaSans_800ExtraBold.ttf',
  __FONT_INTER_700__:
    'packages/node_modules/@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf',
};
const LOGO_FILE = 'demos/app/public/logo-color.png';

function fail(message) {
  console.error(`render-og: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  let out = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out') out = argv[++i];
    else if (arg.startsWith('--out=')) out = arg.slice('--out='.length);
    else fail(`unknown argument: ${arg}`);
  }
  if (!out) fail('missing --out <dir>');
  return path.resolve(out);
}

function dataUrl(relPath, mime) {
  const file = path.join(REPO_ROOT, relPath);
  if (!existsSync(file)) fail(`asset not found: ${file}`);
  return `data:${mime};base64,${readFileSync(file).toString('base64')}`;
}

function filledTemplate() {
  let html = readFileSync(TEMPLATE, 'utf8');
  for (const [token, rel] of Object.entries(FONT_FILES)) {
    html = html.split(token).join(dataUrl(rel, 'font/ttf'));
  }
  html = html.split('__LOGO_PNG__').join(dataUrl(LOGO_FILE, 'image/png'));
  for (const token of [...Object.keys(FONT_FILES), '__LOGO_PNG__']) {
    if (html.includes(token)) fail(`template still contains unfilled placeholder ${token}`);
  }
  return html;
}

function pngSize(file) {
  const buf = readFileSync(file);
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(pngSig)) {
    fail(`${file} is not a PNG`);
  }
  if (buf.toString('ascii', 12, 16) !== 'IHDR') {
    fail(`${file}: first chunk is not IHDR`);
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function edgeArgs(profileDir, outFile, url, headlessFlag) {
  return [
    headlessFlag,
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    `--window-size=${WIDTH},${HEIGHT}`,
    '--virtual-time-budget=3000',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    `--user-data-dir=${profileDir}`,
    `--screenshot=${outFile}`,
    url,
  ];
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// PNG files end with the 12-byte IEND chunk; Edge writes the screenshot
// incrementally, so a stable byte count alone does not mean it is done.
const PNG_IEND = Buffer.from([
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

/**
 * msedge.exe is a launcher stub: the process we spawn exits as soon as the
 * real browser starts, so we cannot wait on the child. Poll for the
 * screenshot until it ends with an IEND chunk and its size stays stable
 * across several checks, or we time out.
 */
async function waitForScreenshot(outFile, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  let lastSize = -1;
  let stableReads = 0;
  while (Date.now() < deadline) {
    try {
      const size = statSync(outFile).size;
      const complete =
        size >= PNG_IEND.length + 21 &&
        readFileSync(outFile).subarray(size - PNG_IEND.length).equals(PNG_IEND);
      if (complete && size === lastSize) {
        stableReads += 1;
        if (stableReads >= 3) return true;
      } else {
        stableReads = 0;
      }
      lastSize = size;
    } catch {
      // File may be mid-write; keep polling.
    }
    await sleep(250);
  }
  return false;
}

async function edgeScreenshot(profileDir, outFile, url) {
  if (!existsSync(EDGE)) fail(`Edge not found at ${EDGE}`);
  for (const headlessFlag of ['--headless=new', '--headless']) {
    try {
      execFileSync(EDGE, edgeArgs(profileDir, outFile, url, headlessFlag), {
        stdio: 'pipe',
        timeout: 60_000,
      });
    } catch {
      // The launcher may exit nonzero while the browser keeps running;
      // the screenshot poll below is the real success signal.
    }
    if (await waitForScreenshot(outFile)) return;
  }
  fail(`Edge produced no screenshot at ${outFile}`);
}

async function reencodeWithSharp(outFile, bytesBefore) {
  const require = createRequire(path.join(REPO_ROOT, 'package.json'));
  const sharp = require('sharp');
  const buf = await sharp(outFile)
    .png({ palette: true, quality: 92, effort: 10, compressionLevel: 9, dither: 1 })
    .toBuffer();
  writeFileSync(outFile, buf);
  return { before: bytesBefore, after: buf.length };
}

async function render(html, outDir) {
  const tmpDir = mkdtempSync(path.join(tmpdir(), 'demos-og-'));
  try {
    const profileDir = path.join(tmpDir, 'edge-profile');
    const htmlFile = path.join(tmpDir, 'og-image.html');
    const outFile = path.join(outDir, 'og-image.png');
    writeFileSync(htmlFile, html);
    const url = pathToFileURL(htmlFile).href;

    await edgeScreenshot(profileDir, outFile, url);

    const { width, height } = pngSize(outFile);
    if (width !== WIDTH || height !== HEIGHT) {
      fail(`${outFile}: expected ${WIDTH}x${HEIGHT}, got ${width}x${height}`);
    }

    let size = statSync(outFile).size;
    let reencoded = null;
    if (size > MAX_BYTES) {
      reencoded = await reencodeWithSharp(outFile, size);
      size = reencoded.after;
    }
    if (size > MAX_BYTES) {
      fail(
        `${outFile}: still ${(size / 1024).toFixed(1)} KB after palette ` +
          `re-encode (limit ${MAX_BYTES / 1024} KB). Refusing JPEG fallback.`,
      );
    }
    // The pages point at og-image-square.png: a new address, because
    // link-preview caches keyed on /og-image.png kept showing the old wide
    // image. The old name keeps the same bytes for anything still using it.
    copyFileSync(outFile, path.join(outDir, 'og-image-square.png'));
    return { outFile, width, height, size, reencoded };
  } finally {
    try {
      rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
    } catch (err) {
      console.warn(`render-og: could not remove temp dir ${tmpDir}: ${err.message}`);
    }
  }
}

async function main() {
  const outDir = parseArgs(process.argv.slice(2));
  mkdirSync(outDir, { recursive: true });
  const html = filledTemplate();

  const r = await render(html, outDir);
  const kb = (r.size / 1024).toFixed(1);
  const note = r.reencoded
    ? ` (sharp palette re-encode: ${(r.reencoded.before / 1024).toFixed(1)} KB -> ${kb} KB)`
    : '';
  console.log(`${r.outFile}  ${r.width}x${r.height}  ${kb} KB${note}`);
}

main().catch((err) => fail(err.message || String(err)));
