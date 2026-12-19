// Adds a real `release` signingConfig that reads DEMOS_UPLOAD_* Gradle
// properties (user-level ~/.gradle/gradle.properties — the keystore and
// passwords stay out of the repo). buildTypes.release uses it when the
// property is set, and falls back to signingConfigs.debug so lab builds
// without the upload key keep working.
// @expo/config-plugins ships inside the expo package — no extra dep.
const { withAppBuildGradle } = require('@expo/config-plugins');

const SIGNING_BLOCK = `        release {
            def demosUploadStoreFile = findProperty('DEMOS_UPLOAD_STORE_FILE')
            if (demosUploadStoreFile) {
                storeFile file(demosUploadStoreFile)
                storePassword findProperty('DEMOS_UPLOAD_STORE_PASSWORD')
                keyAlias findProperty('DEMOS_UPLOAD_KEY_ALIAS')
                keyPassword findProperty('DEMOS_UPLOAD_KEY_PASSWORD')
            }
        }
`;

const RELEASE_SIGNING_LINE =
  "signingConfig findProperty('DEMOS_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug";

const fail = (msg) => {
  throw new Error(`with-release-signing: ${msg}`);
};

/** Pure text transform of app/build.gradle — exported for tests. */
function transformReleaseSigning(src) {
  if (src.includes('DEMOS_UPLOAD_STORE_FILE')) return src; // idempotent
  const signingAnchor = /signingConfigs \{\s*\n/;
  if (!signingAnchor.test(src)) {
    fail('signingConfigs { anchor not found in app/build.gradle');
  }
  src = src.replace(signingAnchor, (m) => m + SIGNING_BLOCK);
  const buildTypesIdx = src.indexOf('buildTypes {');
  const releaseIdx = buildTypesIdx < 0 ? -1 : src.indexOf('release {', buildTypesIdx);
  const signIdx = releaseIdx < 0 ? -1 : src.indexOf('signingConfig signingConfigs.debug', releaseIdx);
  if (buildTypesIdx < 0 || releaseIdx < 0 || signIdx < 0) {
    fail('buildTypes/release/signingConfig-debug anchor not found in app/build.gradle');
  }
  return src.slice(0, signIdx) + RELEASE_SIGNING_LINE + src.slice(signIdx + 'signingConfig signingConfigs.debug'.length);
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (c) => {
    c.modResults.contents = transformReleaseSigning(c.modResults.contents);
    return c;
  });
};
module.exports.transformReleaseSigning = transformReleaseSigning;
