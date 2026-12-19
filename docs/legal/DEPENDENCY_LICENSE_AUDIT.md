# Dependency license audit

<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

Date: 2026-12-17. Branch `oss/agpl-transition`, based on `main` at `661cbd9` (0.1.6).
Project license: AGPL-3.0-or-later. This is an engineering audit, not legal advice. An
independent legal review is still recommended before publication (risk O12).

## Method

| Ecosystem | Source of truth | Tool |
|---|---|---|
| npm | The `packages` maps in `demos/app`, `demos`, `packages` (the `mobile` workspace only) and `site` lockfiles, walked from each project's runtime dependencies (Node resolution). The license comes from the lock entry or the installed `package.json` | `node scripts/oss/license-audit.mjs` (no network, no installs; exits 1 on a violation, ready for CI) |
| npm, as shipped | Every `node_modules/*/package.json` inside the staged Windows runtime (`src-tauri/target/release/runtime`, 0.1.6) | ad hoc scan |
| Rust | `cargo metadata --locked --offline --filter-platform x86_64-pc-windows-msvc` in `demos/app/src-tauri` | ad hoc scan |
| Android (Gradle) | `gradlew :app:dependencies --configuration releaseRuntimeClasspath --offline`, with each artifact's POM `<licenses>` read from Google Maven or Maven Central (following parent POMs) | ad hoc scan |

## Results

### npm (runtime dependency closure)

| Target | Packages | Result |
|---|---|---|
| Web/desktop app (`demos/app`) | 501 | all allowed |
| Storage layer (`demos`) | 35 | all allowed |
| Android JS (`packages`, workspace `mobile`) | 653 | all allowed; 10 platform-specific optional binaries can't be checked offline (`fsevents`, MIT; `lightningcss-*`, MPL-2.0, as for the installed Windows variant) |
| Public site (`site`, including build tools) | 42 | all allowed |

License mix (web/desktop): MIT 343, Apache-2.0 OR MIT 71, ISC 27, Apache-2.0 22,
LGPL-3.0-or-later 11 (`openpgp` and the `@img/sharp-libvips-*` binaries), BSD 10, MIT-0 2, plus
single cases of Python-2.0, CC-BY-4.0 (`caniuse-lite` data), Unlicense and 0BSD.

**Resolved 2026-12-17 (owner approval).** The first pass flagged two packages with no license in
their metadata: `@metamask/eth-json-rpc-provider@1.0.1`, which had no license file at all, and
`valid-url@1.0.9`, which had an MIT file. Both came in through an unused wallet stack. That stack
(`@web3modal/*`, `wagmi`, `siwe`, `ethers`, `@walletconnect/ethereum-provider`), the unused
`@prisma/client`/`prisma`, and the 24 unreachable files that used them have been removed.
`viem` stays; the identity and record cryptography use it.

### npm, as actually shipped in the Windows runtime (0.1.6)

There are 89 packages: MIT 73, Apache-2.0 5, BSD-3-Clause 4, ISC 3, BSD-2-Clause 2,
CC-BY-4.0 1 (`caniuse-lite`, browser data), and Apache-2.0 AND LGPL-3.0-or-later 1
(`@img/sharp-win32-x64`, which ships `libvips-42.dll` and `libvips-cpp-*.dll`).

**libvips (LGPL) obligation:** the DLLs are dynamically linked, so relinking is possible. Each
release must still include the LGPL text and give access to the exact libvips source. Two ways to
meet this:
- (a) mirror the matching `sharp-libvips` source archive next to each release; or
- (b) drop `sharp` from the desktop build. Next's image optimizer is its only user, and the app
  could set `images.unoptimized`.

**Resolved from 0.1.7 by (b):** `next.config.js` sets `images.unoptimized`, and
`desktop/prepare.cjs` leaves `sharp` and `@img/*` out of the staged runtime, so the Windows build
ships no libvips (checked: the packaged server serves every page without it).

### Rust (Windows target)

There are 248 crates: MIT OR Apache-2.0 121, MIT 44, Apache-2.0 OR MIT 25, Unicode-3.0 18,
Unlicense OR MIT 9, MPL-2.0 5, Zlib-containing alternatives 8, BSD-3-Clause 2, and others that
are all permissive. **Every one is compatible.** MPL-2.0 is file-level copyleft and compatible
with (A)GPLv3 under MPL §3.3.

### Android native (Gradle `releaseRuntimeClasspath`)

There are 121 artifacts, all free software: Apache-2.0 (86), MIT (26) and BSD (1). They include
AndroidX, Kotlin, React Native, Fresco, OkHttp, ZXing and Material. The 8 `expo.modules.*` are
local builds of npm packages (MIT, covered above).

**Resolved 2026-12-17 (owner decision: replace the scanner).** The first pass found 11
proprietary Google artifacts that `expo-camera` brought in for the QR scan on the device-linking
screen: ML Kit barcode scanning (ML Kit Terms of Service), and the Play services base, basement
and tasks libraries plus `odml:image` (Android Software Development Kit License). Firebase
`datatransport`/`encoders` came with them; that is the channel ML Kit uses to send usage metrics
to Google, as Google's ML Kit terms state.

`expo-camera` was replaced by a local Expo module, `packages/mobile/modules/qr-scanner`, built on
**zxing-android-embedded 4.3.0** (Apache-2.0), which depends only on **ZXing core 3.4.1**
(Apache-2.0). Decoding runs on the device, and nothing is sent anywhere. The rebuilt classpath
contains no `com.google.mlkit`, `com.google.android.gms`, `com.google.firebase`,
`com.google.android.datatransport` or `com.google.android.odml` artifacts. No AGPL additional
permission is needed, so the draft exception was withdrawn.

## Enforcement

- CI runs `node scripts/oss/license-audit.mjs` (npm) on every PR.
- Cargo: add `cargo-deny` with a `deny.toml` mirroring the allowlist once the owner approves the
  tool install (it needs a published version at least 7 days old).
- Gradle: re-run the scan above when native dependencies change. A Gradle license plugin is
  optional.

## Release-manifest compatibility finding (affects plan §7.3)

`manifestShapeError` (`demos/lib/core/release/manifest.ts`) requires the manifest to have
**exactly** the keys `manifestVersion, releaseId, builtAt, packages, signature`. A 0.1.6 client
therefore rejects any manifest with an added `source` field (`unexpected-fields`). If 0.1.7's
manifest carried `source`, every installed client would stop receiving updates.

So the change happens in two steps:
- **0.1.7** accepts an optional, signed `source` object but never emits one. The source location
  for 0.1.7 is carried in the app's About screen, `/source`, `/api/kit/status`, and the
  `LICENSE`/`SOURCE.txt` files in the installer, APK and kit.
- **0.1.8 or later** emits `source` once 0.1.7 is the oldest version in use.
