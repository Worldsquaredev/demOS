# Building demOS from source

This file plus the repository is the complete recipe for building the apps that are released
(the AGPL's "Corresponding Source"). If a step here no longer produces a working build, that's a
bug. Please report it.

Signing keys are **not** part of the source. Builds you make yourself are signed with your own
keys (or the Android debug key). The official apps accept updates only from the official release
key (`SECURITY.md`), so your build installs beside the official one rather than updating it.

## Common setup

- Node.js 20 or later, with npm.
- Install dependencies from the committed lockfiles:

```sh
npm ci --ignore-scripts   # repository root
(cd demos/app && npm ci)
(cd demos && npm ci)
(cd packages && npm ci -w mobile --ignore-scripts --no-audit --no-fund)
```

Checks:

```sh
(cd demos/app && npm run type-check)
(cd demos && node node_modules/jest/bin/jest.js --config jest.config.cjs --runInBand)
(cd demos/app && npm run desktop:test)
node scripts/oss/license-audit.mjs
```

## Windows desktop app (Tauri 2, x64)

Prerequisites: Rust stable with the MSVC toolchain (`rustc`, `cargo`), Visual Studio 2022 C++
build tools with the Windows 10/11 SDK, and WebView2 (it is not bundled).

```sh
cd demos/app
npm run tauri build
```

- Run it from a Visual Studio x64 developer shell. Otherwise, set `LIB` and `INCLUDE` to the MSVC
  and Windows SDK x64 directories first.
- The before-build hook (`desktop/prepare.cjs`) builds the Next.js standalone server, copies the
  Windows `node.exe` you're running, and stages everything into `src-tauri/runtime/`. It removes
  build-time data and `.env*` files from the staging tree. Build from a clean environment, because
  `NEXT_PUBLIC_*` variables are compiled into the client code.
- Output: `src-tauri/target/release/bundle/nsis/*.exe`.
- To include a share kit (the installer and APK the app can pass to nearby devices), build it with
  `node scripts/release-kit.mjs bundle ...` and set `DEMOS_KIT_DIR` to the kit directory. Kits are
  signed manifests; see `demos/app/desktop/RELEASE-KIT.md`. Generate your own key with
  `node scripts/release-kit.mjs gen-key --out <file>`.

## Android app (Expo 58 / React Native 0.88)

Prerequisites: Node.js 22.13+ on the 22 line, 24.3+ on the 24 line, or Node.js 26 or later;
JDK 17; and the Android SDK (platform 37, build-tools 37.0.0, cmdline-tools) with
`ANDROID_HOME` or `ANDROID_SDK_ROOT` set.

```sh
cd packages && npm ci -w mobile --ignore-scripts
cd mobile
npx expo prebuild -p android --clean
cd android && ./gradlew assembleRelease        # gradlew.bat on Windows
```

- `prebuild` regenerates `android/` (git-ignored). The config plugins in `packages/mobile/plugins/`
  apply every project-specific change automatically: cleartext traffic for `http://` peers,
  release signing, and the bundle entry file.
- Signing: if `DEMOS_UPLOAD_STORE_FILE`, `DEMOS_UPLOAD_STORE_PASSWORD`, `DEMOS_UPLOAD_KEY_ALIAS`
  and `DEMOS_UPLOAD_KEY_PASSWORD` are set in `~/.gradle/gradle.properties`, the release APK is
  signed with that keystore. Otherwise it falls back to the debug key.
- To include the phone's share kit, run the kit `stage` script with `--android-assets` **after**
  `prebuild` (prebuild wipes `android/`). See `demos/app/desktop/RELEASE-KIT.md`.
- Output: `android/app/build/outputs/apk/release/app-release.apk`.
- QR scanning uses the local `modules/qr-scanner` module (zxing-android-embedded, Apache-2.0).
  The Android build contains no proprietary Google libraries
  (`docs/legal/DEPENDENCY_LICENSE_AUDIT.md`).

## Public website

```sh
cd site
npm run build && npm run typecheck && npm run deploy-check && npm test
```

The static export is written to `site/out/`.
