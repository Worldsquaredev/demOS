# Copyright and licensing

demOS
Copyright (C) 2025-2026 Josef Sellers and demOS contributors

This program is free software: you can redistribute it and/or modify it under the terms of the
GNU Affero General Public License as published by the Free Software Foundation, either version 3
of the License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without
even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU
Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License along with this program
(`LICENSE`). If not, see <https://www.gnu.org/licenses/>.

## What is under which license

| Material | License |
|---|---|
| Source code, build scripts and configuration | AGPL-3.0-or-later (`LICENSE`) |
| Documentation and other prose | CC BY-SA 4.0 (`LICENSES/CC-BY-SA-4.0.txt`) |
| The text of the demOS Charter (`demos/app/lib/charter.ts`, `packages/mobile/src/charter.ts`) | CC BY-ND 4.0 (`LICENSES/CC-BY-ND-4.0.txt`) |
| The demOS logo and icons | CC BY-SA 4.0 for the images. Use of the name and logo is governed by `TRADEMARKS.md` |
| Third-party code, photographs and fonts | Their own licenses, listed in `REUSE.toml` and `demos/app/public/NOTICE.txt` |

File-by-file details are in `REUSE.toml`, following the REUSE specification.

## Source code for the apps you received

The Windows and Android apps show their license, this notice and a link to their exact source
under **Settings → About**. A running node also serves the same information at `/source`. The
source of every release is at the matching tag of the official repository, and in the
`demOS-<version>-source.tar.gz` file attached to each release (`RELEASING.md`).

If you modify demOS and let other people interact with your version over a network, the AGPL
requires you to offer them your version's source. Set the source address in
`demos/lib/core/source.ts` before you build.
