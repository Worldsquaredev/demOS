#!/usr/bin/env node
/**
 * APK-side share kit (M7a, ADR 027): the Android app carries a Windows
 * installer WITHOUT the APK inside (an APK cannot contain itself), plus a
 * signed manifest covering that installer and the Linux helper, plus NOTICE.txt.
 *
 *   node packages/mobile/scripts/release-kit.mjs stage \
 *     --windows <demOS_x.y.z_x64-setup.exe> --helper demos-linux-helper.tar.gz \
 *     --key demos/app/desktop/dev-release.key [--windows-version 0.1.0] \
 *     [--helper-version 0.1.0] [--release-id <id>] [--built-at <ISO>] [--android-assets]
 *
 * Writes packages/mobile/assets/kit/ (git-ignored). Metro does not package arbitrary binaries, so
 * `--android-assets` also copies the kit into android/app/src/main/assets/kit/
 * of a prebuilt android/ tree, which Gradle packs into the APK as native
 * assets. Run it after `expo prebuild --clean` (which wipes android/) and right
 * before `gradlew assembleRelease`. Reading the kit at runtime and serving it is M7b.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MOBILE = path.resolve(HERE, '..');
const SHARED = path.resolve(MOBILE, '..', '..', 'demos', 'app', 'scripts', 'release-kit.mjs');
const DESKTOP = path.resolve(MOBILE, '..', '..', 'demos', 'app', 'desktop');
const require = createRequire(import.meta.url);
const rm = require(path.join(DESKTOP, 'release-manifest.cjs'));

/** Classify a kit's signer against the same key sources the desktop uses. */
export function signerNotice(publicKey) {
  return rm.signerNotice(publicKey, rm.DEV_RELEASE_PUBLIC_KEYS);
}

function arg(argv, name) {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : undefined;
}

export async function stage({ windows, helper, keyFile, windowsVersion, helperVersion, releaseId, builtAt, out = path.join(MOBILE, 'assets', 'kit'), androidAssets = false, mobileRoot = MOBILE }) {
  if (!windows || !keyFile) throw new Error('stage needs --windows and --key');
  const { bundle } = await import(pathToFileURL(SHARED).href);
  const manifest = bundle({ windows, helper, windowsVersion, helperVersion, out, keyFile, releaseId, builtAt });
  if (manifest.packages.some((p) => p.platform === 'android-apk')) throw new Error('APK kit must not contain an APK');
  if (androidAssets) {
    const android = path.join(mobileRoot, 'android', 'app', 'src', 'main');
    if (!fs.existsSync(android)) throw new Error('android/ not prebuilt — run npx expo prebuild -p android first');
    const dest = path.join(android, 'assets', 'kit');
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(dest, { recursive: true });
    for (const f of fs.readdirSync(out)) fs.copyFileSync(path.join(out, f), path.join(dest, f));
  }
  return manifest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  if (argv[0] !== 'stage') {
    console.error('usage: release-kit.mjs stage --windows <setup.exe> [--helper <demos-linux-helper.tar.gz>] --key <dev-release.key> [--windows-version v] [--helper-version v] [--release-id id] [--built-at ISO] [--android-assets]');
    process.exitCode = 2;
  } else {
    stage({
      windows: arg(argv, 'windows'),
      helper: arg(argv, 'helper'),
      keyFile: arg(argv, 'key'),
      windowsVersion: arg(argv, 'windows-version'),
      helperVersion: arg(argv, 'helper-version'),
      releaseId: arg(argv, 'release-id'),
      builtAt: arg(argv, 'built-at'),
      androidAssets: argv.includes('--android-assets'),
    }).then((m) => {
      console.log(`APK kit staged: ${m.releaseId} — ${m.packages.map((p) => `${p.file} ${p.size}B`).join(', ')}`);
      const notice = signerNotice(m.signature.publicKey);
      console.log(notice);
      if (notice === 'Unknown key') process.exitCode = 1;
    }).catch((e) => {
      console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
      process.exitCode = 1;
    });
  }
}
