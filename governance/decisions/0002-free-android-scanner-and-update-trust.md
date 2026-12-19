# 0002. Free QR scanner, release-key-only nearby updates, wallet stack removed

- **Status:** accepted
- **Date:** 2026-12-17
- **Decided by:** Josef Sellers, Founding Steward (`GOVERNANCE.md`, reserved powers 1 and 3)

## Context

The license audit before publication (`docs/legal/DEPENDENCY_LICENSE_AUDIT.md`) found three
problems:

1. **The Android app's QR scanner** (`expo-camera`) bundled 11 proprietary Google libraries (ML
   Kit and Play services). Keeping them would have needed an AGPL additional permission, and ML
   Kit sends usage metrics to Google. That conflicts with "no data mining" and Charter Articles
   IV and VII.
2. **Nearby updates still trusted the development signing key**, which is held less carefully
   than the release key.
3. **An unused wallet sign-in stack** pulled in a package published without a license file.

## Decision

1. Replace `expo-camera` with a local module built on zxing-android-embedded (Apache-2.0). No AGPL
   exception is granted.
2. From 0.1.7, release builds trust only the release key, for nearby kits and updates as well as
   online updates. Development and lab builds can still opt in to the development key.
3. Remove the unused wallet stack (`@web3modal/*`, `wagmi`, `siwe`, `ethers`,
   `@walletconnect/ethereum-provider`) and the unused Prisma client.

## Reasons

Free software end to end, no third-party telemetry, and a single update-signing authority.
Together these keep the published code consistent with the license and with Charter Articles
III, IV and VII.

## Alternatives considered

- **An AGPL section 7 exception for the Google libraries.** Legally workable, but it leaves
  non-free code and Google telemetry in the app.
- **Keeping the development key for nearby updates.** Convenient for lab testing, but it creates
  a second, weaker way to push software to users.

## Consequences

- Scanning opens a full-screen scanner from a button instead of an inline camera view. Pasting
  the link code still works.
- 0.1.6 and earlier keep their old behaviour until they update.
