# Provenance

This file records where the demOS source came from. The public repository starts from a single
commit (0.1.7, 19 December 2026), so this record stands in for the earlier history (Charter
Article VII). Development has continued in this repository since then.

## Earlier history

- Development began in early 2025 under the name **Socra** (also written SOCRA). The project was
  renamed and rebuilt as **demOS** from November 2026.
- From 2025-05-26 until the public release, the code was developed in a private Git repository:
  about 670 commits on its main line, and release tags `v0.1.0-beta.1` (0.1.0) to
  `v0.1.6-beta.9` (0.1.6).
- That history is kept in a **private archive** by the Founding Steward. It was not published
  because it contains personal contact details and private operational notes about key custody
  and test machines. Nothing was removed from it to hide how the code was written. If a question
  about authorship or the origin of some code needs it, the Steward can answer from the archive
  or show the relevant parts.
- Files dropped when the public tree was prepared: test-result logs and server logs, build caches,
  personal tool settings, archived research PDFs and planning notes, an upload archive from 2025,
  two unused logo images from the Socra era, scripts with machine-specific paths, and the owner's
  private alpha runbook.

## Authorship

- **Human author:** Josef Sellers wrote, directed and reviewed all of the work before the public
  release, committing as "Worldsquaredev". He is the sole copyright holder of that work.
- **AI coding assistants:** much of the code was drafted with AI coding tools working under the
  author's direction and review, mainly Devin (Cognition) and, for a set of unit tests, Jules
  (Google). Under those tools' terms, the output belongs to the user. Purely machine-generated
  material may not be protected by copyright in some countries. That doesn't affect anyone's
  rights under the license, but it may limit what can be enforced for those parts.
- **No outside human contributions** were received before the public release.
- **After the public release,** the Steward's commits carry the name "Fractal Forge" and the
  project address demos.beta.team@gmail.com, with a matching DCO sign-off.

## Third-party material

Third-party code, images and fonts keep their own licenses. They are listed in `REUSE.toml`,
`demos/app/public/NOTICE.txt` and `docs/legal/DEPENDENCY_LICENSE_AUDIT.md`.

## Releases before the license

Releases 0.1.0 to 0.1.6 were distributed before demOS had a license. Copies may still be passed
between devices. Release 0.1.7 is the first under AGPL-3.0-or-later, and every installed copy is
offered it through the app's signed update channel. The source of 0.1.7 and later releases is
published at the matching tag of this repository (`RELEASING.md`).
