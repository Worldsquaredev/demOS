// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2025-2026 Josef Sellers and demOS contributors
//
// Points the React Native Gradle plugin at mobile/index.js after
// `expo prebuild`. Expo's template resolves the entry through a Node
// command that, inside the `packages/` workspace on Windows, lands on the
// wrong file; this used to be a manual edit after every prebuild. Doing it
// here keeps the build reproducible from the repository alone (BUILDING.md).
// @expo/config-plugins ships inside the expo package — no extra dep.
const { withAppBuildGradle } = require('@expo/config-plugins');

const ENTRY_LINE = '    entryFile = file("${projectRoot}/index.js")';

const fail = (msg) => {
  throw new Error(`with-entry-file: ${msg}`);
};

/** Pure text transform of app/build.gradle — exported for tests. */
function transformEntryFile(src) {
  const reactIdx = src.search(/^react \{\s*$/m);
  if (reactIdx < 0) fail('react { block not found in app/build.gradle');
  const bodyStart = src.indexOf('\n', reactIdx) + 1;
  const closing = /^\}\s*$/gm;
  closing.lastIndex = bodyStart;
  const bodyEnd = closing.exec(src)?.index ?? -1;
  if (bodyEnd < 0) fail('end of react { block not found in app/build.gradle');
  const body = src.slice(bodyStart, bodyEnd);
  const active = /^[ \t]*entryFile\s*=.*$/m;
  const newBody = active.test(body)
    ? body.replace(active, ENTRY_LINE)
    : ENTRY_LINE + '\n' + body;
  return src.slice(0, bodyStart) + newBody + src.slice(bodyEnd);
}

module.exports = function withEntryFile(config) {
  return withAppBuildGradle(config, (c) => {
    c.modResults.contents = transformEntryFile(c.modResults.contents);
    return c;
  });
};
module.exports.transformEntryFile = transformEntryFile;
