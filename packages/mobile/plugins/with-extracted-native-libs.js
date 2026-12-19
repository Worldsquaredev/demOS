// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2025-2026 Josef Sellers and demOS contributors
// ADR 084: Tor's libtor.so runs as a child process (TorNode.kt), so Android
// must unpack native libraries to the app's native library directory at
// install time instead of loading them from inside the APK. Sets
// expo.useLegacyPackaging=true in gradle.properties (read by app/build.gradle).
const { withGradleProperties } = require('@expo/config-plugins');

function setLegacyPackaging(properties) {
  const rest = properties.filter((p) => !(p.type === 'property' && p.key === 'expo.useLegacyPackaging'));
  return [...rest, { type: 'property', key: 'expo.useLegacyPackaging', value: 'true' }];
}

module.exports = function withExtractedNativeLibs(config) {
  return withGradleProperties(config, (cfg) => {
    cfg.modResults = setLegacyPackaging(cfg.modResults);
    return cfg;
  });
};
module.exports.setLegacyPackaging = setLegacyPackaging;
