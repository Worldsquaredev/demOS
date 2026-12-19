// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2025-2026 Josef Sellers and demOS contributors
/**
 * Where the source of this program is, and its legal notices (AGPL-3.0
 * sections 0, 5(d), 6 and 13). Shared by the web/desktop app and Android
 * (vendored via sync-vendor.cjs) — pure TS, no Node or DOM APIs. The
 * desktop server reads the CommonJS twin desktop/source-info.cjs;
 * source.test.ts checks that the two agree.
 *
 * IF YOU MODIFY demOS and let others use your version over a network, the
 * AGPL requires you to offer them your version's source: point
 * SOURCE_REPOSITORY at your own public repository before you build, and
 * publish a tag `v<version>` for every version you distribute.
 */

export const PROJECT_NAME = 'demOS';
export const COPYRIGHT_LINE = 'Copyright (C) 2025-2026 Josef Sellers and demOS contributors';
export const LICENSE_ID = 'AGPL-3.0-or-later';
export const LICENSE_NAME = 'GNU Affero General Public License, version 3 or (at your option) any later version';
export const LICENSE_URL = 'https://www.gnu.org/licenses/agpl-3.0.html';
export const SOURCE_REPOSITORY = 'https://github.com/Worldsquaredev/demOS';

export const WARRANTY_NOTICE =
  'This program is free software: you can redistribute it and/or modify it under the terms of the ' +
  'GNU Affero General Public License as published by the Free Software Foundation, either version 3 ' +
  'of the License, or (at your option) any later version. It is distributed in the hope that it will ' +
  'be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or ' +
  'FITNESS FOR A PARTICULAR PURPOSE. See the license for details.';

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** The source tag for a released version: `v<major>.<minor>.<patch>`. */
export function sourceTag(version: string): string | null {
  return SEMVER.test(version) ? `v${version}` : null;
}

/** The exact source of `version`, or the repository when it is unknown. */
export function sourceUrl(version?: string | null): string {
  const tag = version ? sourceTag(version) : null;
  return tag ? `${SOURCE_REPOSITORY}/tree/${tag}` : SOURCE_REPOSITORY;
}

export type SourceInfo = {
  name: string;
  version: string | null;
  copyright: string;
  license: string;
  licenseUrl: string;
  repository: string;
  url: string;
};

/** The machine-readable summary served by /api/kit/status and /source. */
export function sourceInfo(version?: string | null): SourceInfo {
  return {
    name: PROJECT_NAME,
    version: version ?? null,
    copyright: COPYRIGHT_LINE,
    license: LICENSE_ID,
    licenseUrl: LICENSE_URL,
    repository: SOURCE_REPOSITORY,
    url: sourceUrl(version),
  };
}
