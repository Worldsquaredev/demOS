# Building demOS from source

This file plus the repository is the complete recipe for building the apps that are released
(the AGPL's "Corresponding Source"). If a step here no longer produces a working build, that's a
bug. Please report it.

Signing keys are **not** part of the source. Builds you make yourself are signed with your own
keys (or the Android debug key). The official apps accept updates only from the official release
key (`SECURITY.md`), so your build installs beside the official one rather than updating it.

Read [AGENTS.md](AGENTS.md) for approval boundaries and [lab isolation](docs/LAB_ISOLATION.md)
before running a dev build or test. A command here is not permission to run it.

## Common setup

- Node.js 24 is the CI baseline; use 24.3+ if also building Android.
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

## Worktrees and cleanup

**Applicability:** isolated development worktrees on a filesystem that supports hardlinks.
**Verification status:** observed in earlier worktree builds/checks; not re-verified in this
documentation pass.

- Where dependencies are already installed, hardlink-copy both `packages/node_modules` and
  `packages/mobile/node_modules` when preparing an authorized worktree. Directory symlinks or
  junctions break Metro resolution; missing copies can fail the release-kit NOTICE test. Keep
  the copies read-only in practice: do not install into or mutate shared hardlinked files.
  This is not a release build recipe; see [desktop release artifacts](docs/DESKTOP.md).
- Remove worktrees you created after their branches merge (`git worktree remove <path>`,
  `git worktree prune`). On Windows, before recursively deleting a leftover worktree whose path
  is too long for normal tools, remove any `node_modules` junctions into another checkout using
  `[System.IO.Directory]::Delete("<junction>", $false)`; recursive deletion follows junctions.
  Then use PowerShell `Remove-Item -LiteralPath "\\?\<full path>" -Recurse -Force` on the leftover
  worktree only. Never delete owner data or another person's uncommitted changes.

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

**Applicability:** Windows Android release builds with Expo SDK 58.
**Verification status:** observed in earlier builds; not re-verified in this documentation pass.

- `expo prebuild --clean` deletes `android/local.properties`. Restore the machine's local
  `sdk.dir` before Gradle runs; do not commit it.
- Expo SDK 58's native C++ object paths can exceed the Windows 260-character limit. Configure
  CMake with `-DCMAKE_OBJECT_PATH_MAX=100` for the affected Gradle native build.

## Public website

```sh
cd site
npm run build && npm run typecheck && npm run deploy-check && npm test
```

The static export is written to `site/out/`.
