# Releasing demOS

Only the Founding Steward builds, signs and publishes official releases (`GOVERNANCE.md`,
reserved powers 1 and 3). This is the public procedure. Key handling and machine-specific steps
are in the Steward's private runbook. Build details are in `BUILDING.md` and
`demos/app/desktop/RELEASE-KIT.md`.

## Before you start

- The version's entry is in `CHANGELOG.md` under `## x.y.z (draft, not released)` and the text has
  been approved. At release, the heading becomes the date (`## x.y.z (16 December 2026)`).
  `node scripts/release-kit.mjs notes --version x.y.z` (from `demos/app`) prints the release body.
  It refuses a draft heading.
- Bump the version in `demos/app/package.json`, `demos/app/package-lock.json`,
  `demos/app/src-tauri/Cargo.toml`, `Cargo.lock` (the `demos-desktop` entry only),
  `src-tauri/tauri.conf.json`, `packages/mobile/app.json` (version, and raise `versionCode`),
  `packages/mobile/package.json`, and the `packages/mobile` entry in `packages/package-lock.json`.

## Editorially ready (every release, mandatory)

Read `docs/WEBSITE_EDITORIAL_GUIDE.md` before preparing release communications. It is the
authoritative policy and applies to every release, patches and emergency fixes included. A release
is not editorially ready for publication until:

- [ ] the announcement reflects the actual release contents (reconciled against every change since
      the previous tag);
- [ ] both primary audiences, members and organizers, have been considered;
- [ ] important user consequences are disclosed;
- [ ] the short and full presentations have been reviewed;
- [ ] the owner has approved the final wording;
- [ ] the required structural validation has passed (`npm test` and `npm run deploy-check` in
      `site/`, `release-kit.mjs notes`).

Publishing a new changelog entry is a website content change, even when no other website content
has changed. It requires the site build, its checks, an authorized deployment and the live check
(step 9 below).

## License compliance (every release)

1. CI is green on the release commit, including the `compliance` job: the dependency license
   gate, `reuse lint` and gitleaks.
2. After any dependency change, regenerate the notices with
   `node scripts/release-kit.mjs notices --write-repo` (from `demos/app`) and commit them. A test
   fails if they're stale. `NOTICE.txt` carries the full AGPL text and the source location, and
   travels inside the desktop install, the APK and every share kit.
3. If native Android dependencies changed, rerun the Gradle license scan described in
   `docs/legal/DEPENDENCY_LICENSE_AUDIT.md`.

## Build and publish

1. **Tag the source.** The release commit is on `main`, merged through a pull request with CI
   green. Tag it `v<x.y.z>` in this repository with a signed tag
   (`git tag -s v0.1.7`) and push the tag. `v<x.y.z>` is the tag the apps link to as "the source
   of this version" (`demos/lib/core/source.ts`), so it must exist before any binary is
   distributed. The binaries repository may use its own release names (for example
   `v0.1.7-beta.10`).
2. **Build from the tag** with a clean tree. Every file the build needs must be committed. If a
   build needed anything else, fix the repository and tag again.
   - Windows: `npm run tauri build` in `demos/app`.
   - Android: `prebuild --clean`, then `assembleRelease`, signed with the release keystore. Stage
     the phone kit after `prebuild`.
   - Linux helper and share kits: build the standalone helper first, then include it in every
     installer build following the multi-pass build in `RELEASE-KIT.md`. Pass `--release-id <tag>` to `bundle`.
     Delete `src-tauri/runtime` and `src-tauri/target/release/runtime` first.
3. **Check the artifacts.**
   - Windows: the installer and file versions are right. The license page shows and continues with
     Next (no "I agree"). The packaged server serves `/`, `/source`, `/settings` and `/NOTICE.txt`,
     and `/api/kit/status` reports the new version and its `source` URL.
   - Android: package name, versionName and versionCode are right. The signing certificate is the
     release one, never the debug key. Settings → About shows the version and source link. The APK
     lists `assets/kit/NOTICE.txt`.
   - Kits: the stage and verify scripts report "Release signature", and `NOTICE.txt` is present.
4. **Make the source archive.**
   `git archive --format=tar.gz --prefix=demOS-<x.y.z>/ -o demOS-<x.y.z>-source.tar.gz v<x.y.z>`
5. **Stage** `demOS-windows-x64-setup.exe`, `demOS-android.apk`,
   `demos-linux-helper.tar.gz` and `demOS-<x.y.z>-source.tar.gz`, and write
   `SHA256SUMS.txt` covering all four.
6. **Sign the update manifest** with
   `node scripts/release-kit.mjs online-manifest --dir <staging> --release <tag> --version <x.y.z> --key <manifest key> --out <staging>/demOS-manifest.json`.
   Verify it, and check that it offers the new version to the previous one and nothing to itself.
   Leave the helper out of this online app-update manifest so older apps can still verify it.
   Don't add the optional `source` field until 0.1.7 is the oldest version in use (older clients
   reject manifests with extra fields).
7. **Publish** with `gh release create <tag> -R Worldsquaredev/demOS-releases`, including all
   staged files. Keep the previous release as a fallback. Source archives are never deleted,
   because the AGPL requires the source to stay available as long as the binaries are offered.
8. **Verify in public.** Download every file through the `releases/latest/download/` addresses
   and compare hashes. Check the source tag and archive download without signing in. Run the
   update check against the live manifest.
9. **Website.** Every release changes it, because the new changelog entry is website content. Build
   and check it (`BUILDING.md`), deploy with authorization, then run `npm run live-check` in `site/`
   and compare `/changelog/#x.y.z` with the approved text (`docs/WEBSITE_EDITORIAL_GUIDE.md`).

## Libraries with their own source obligations

- **Tor for Windows** (the Tor Expert Bundle's `tor.exe` is a GPL-3.0 build): attach the matching
  Tor source archive to each release (`tor-<version>.tar.gz` from https://dist.torproject.org/,
  checked against its published `.sha256sum`). The version is pinned in `desktop/stage-tor.cjs`.
- **libvips** (LGPL): no longer shipped from 0.1.7. `desktop/prepare.cjs` leaves `sharp` out of the
  desktop runtime (images are unoptimized), so there is no libvips source to publish
  (`docs/legal/DEPENDENCY_LICENSE_AUDIT.md`).
