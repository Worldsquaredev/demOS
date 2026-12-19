// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2025-2026 Josef Sellers and demOS contributors
'use strict';
// CommonJS twin of demos/lib/core/source.ts for the packaged desktop server
// (route handlers and server.cjs can't import the TS core). Keep the two
// identical — demos/lib/core/source.test.ts compares them. Forks: change
// SOURCE_REPOSITORY in both files (AGPL section 13).

const PROJECT_NAME = 'demOS';
const COPYRIGHT_LINE = 'Copyright (C) 2025-2026 Josef Sellers and demOS contributors';
const LICENSE_ID = 'AGPL-3.0-or-later';
const LICENSE_URL = 'https://www.gnu.org/licenses/agpl-3.0.html';
const SOURCE_REPOSITORY = 'https://github.com/Worldsquaredev/demOS';
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function sourceTag(version) {
  return SEMVER.test(String(version)) ? `v${version}` : null;
}

function sourceUrl(version) {
  const tag = version ? sourceTag(version) : null;
  return tag ? `${SOURCE_REPOSITORY}/tree/${tag}` : SOURCE_REPOSITORY;
}

function sourceInfo(version) {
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

module.exports = { PROJECT_NAME, COPYRIGHT_LINE, LICENSE_ID, LICENSE_URL, SOURCE_REPOSITORY, sourceTag, sourceUrl, sourceInfo };
