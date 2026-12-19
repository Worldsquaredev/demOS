# Contributing to demOS

Thank you for helping. demOS is free software for groups to propose, deliberate and decide
together. It is governed by Charter 1.2 (`demos/app/lib/charter.ts`, shown at `/charter`) and run
as described in `GOVERNANCE.md`. Everyone who takes part follows `CODE_OF_CONDUCT.md`.

## License of contributions (inbound = outbound)

- **Code:** you license it under **AGPL-3.0-or-later**, the same as the project (`LICENSE`).
- **Documentation and other prose:** you license it under **CC BY-SA 4.0**.
- **The Charter text** is CC BY-ND 4.0. Changes to it go through the amendment process in
  `GOVERNANCE.md`, section 4.3, not ordinary pull requests.
- You keep your copyright. There is no contributor license agreement and no assignment.

## Developer Certificate of Origin (required)

Every commit must carry a sign-off certifying the Developer Certificate of Origin 1.1 (`DCO`):

```
Signed-off-by: Your Name <you@example.org>
```

Use `git commit -s`. A pull request with an unsigned commit can't be merged. Use a name you are
willing to have recorded permanently. A GitHub `noreply` address is fine.

**AI-assisted contributions** are welcome, but the human who submits them signs off and is
responsible for them: that they meet the DCO, carry no third-party code under an incompatible
license, and have been reviewed and tested. Keep the tool's `Co-Authored-By` trailer if it adds
one. Purely machine-generated material may not be protected by copyright, which is one more
reason to review it as carefully as your own.

## Before you start

- Small fixes: open a pull request directly.
- Features: open an issue first so the scope can be agreed.
- Significant changes need an RFC (`governance/rfcs/`). That covers protocol, cryptography,
  identity, voting, governance rules, the update path, licensing, and new dependency license types.
- Security problems: **don't open a public issue.** Follow `SECURITY.md`.

## Project rules that every change keeps

These come from Charter Articles III (Trust) and VII (Transparency) and are enforced by tests:

- **Honesty.** Feature readiness has one source, `demos/app/lib/feature-status.ts`. Change a
  status only after the behavior has shipped and been verified. Public copy is checked by
  `demos/app/lib/public-copy.test.ts`; add new public copy files to its list. Never add
  fabricated metrics or sample activity, and label any demonstration data as illustrative.
- **Neutrality.** Ballots and results style every option identically. A leader is shown with a
  text label, never color, animation or celebration. Elections always carry the "Unverified"
  notice until independent verification exists.
- **Privacy and security.** Never commit data directories, keys, `.env` files, logs or personal
  information. Release keys never enter the repository.
- **Accessibility.** Keep `lib/design-contrast.test.ts` green (WCAG AA text contrast). Honor
  `prefers-reduced-motion`. Never convey meaning by motion alone.

`AGENTS.md` holds detailed working notes on layout, commands, desktop, Android and known
limitations.

## Checks to run

```sh
# Type check (from demos/app)
node node_modules/typescript/bin/tsc --project tsconfig.json --noEmit --incremental false --pretty false
# Tests (from demos/, not demos/app/)
node node_modules/jest/bin/jest.js --config jest.config.cjs --runInBand
# Dependency licenses (from the repository root)
node scripts/oss/license-audit.mjs
```

Read the `Test Suites:` line as well as `Tests:`, because a suite that fails to load isn't counted
in `Tests:`. After dependency changes, run `node scripts/release-kit.mjs notices --write-repo`
from `demos/app` to regenerate the third-party notices.

## Dependencies

A new dependency must:

- carry a license on this list: MIT, MIT-0, ISC, 0BSD, BSD-2-Clause, BSD-3-Clause, Apache-2.0,
  Zlib, Unlicense, CC0-1.0, MPL-2.0, LGPL-2.1-or-later, LGPL-3.0-or-later, GPL-3.0-or-later,
  AGPL-3.0-or-later, Unicode-3.0, BSL-1.0, BlueOak-1.0.0. Fonts may also be OFL-1.1. Data files
  may also be CC-BY-4.0. Anything else needs an RFC. GPL-2.0-only, SSPL, BUSL, "Commons Clause",
  non-commercial or no-derivatives terms, and packages with no license can't be used;
- be a release published at least 7 days earlier;
- be named in the pull request with its version, license and purpose.

`scripts/oss/license-audit.mjs` checks the npm lockfiles in CI.

## File headers

New source files start with SPDX headers (use the comment style of the language):

<!-- REUSE-IgnoreStart -->
```
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2025-2026 Josef Sellers and demOS contributors
```
<!-- REUSE-IgnoreEnd -->

Files without a header are covered by `REUSE.toml`. Third-party files keep their own notices and
need an entry there.

## Pull requests

- Keep each pull request focused. Explain *why* the change is needed, and how it was tested.
- Fill in the pull request checklist (DCO, tests, Charter check, public copy, licenses).
- A Maintainer and a code owner review. Routine changes merge by lazy consensus after 72 hours
  with no unresolved objection (`GOVERNANCE.md`, section 4.1).
