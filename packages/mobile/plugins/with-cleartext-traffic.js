// Ensures android:usesCleartextTraffic="true" survives clean prebuilds.
// Needed for dev/LAN sync over plain HTTP (10.0.2.2, local desktops).
// @expo/config-plugins ships inside the expo package — no extra dep.
const { withAndroidManifest } = require('@expo/config-plugins');

module.exports = function withCleartextTraffic(config) {
  return withAndroidManifest(config, (c) => {
    c.modResults.manifest.application[0].$['android:usesCleartextTraffic'] = 'true';
    return c;
  });
};
