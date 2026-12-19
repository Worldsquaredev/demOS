/**
 * The release-signing config plugin (plugins/with-release-signing.js):
 * injects a DEMOS_UPLOAD_*-driven release signingConfig, flips
 * buildTypes.release to it only when the property exists, is
 * idempotent, and fails loudly on a changed template.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { transformReleaseSigning } = require('../../plugins/with-release-signing.js') as {
  transformReleaseSigning(src: string): string;
};

const TEMPLATE = `android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            signingConfig signingConfigs.debug
        }
    }
}
`;

it('adds a release signingConfig driven by DEMOS_UPLOAD_* properties', () => {
  const out = transformReleaseSigning(TEMPLATE);
  expect(out).toContain("findProperty('DEMOS_UPLOAD_STORE_FILE')");
  expect(out).toContain("findProperty('DEMOS_UPLOAD_STORE_PASSWORD')");
  expect(out).toContain("findProperty('DEMOS_UPLOAD_KEY_ALIAS')");
  expect(out).toContain("findProperty('DEMOS_UPLOAD_KEY_PASSWORD')");
  expect(out).toContain('storeFile file(demosUploadStoreFile)');
});

it('signs release builds with the upload key only when it exists, else debug', () => {
  const out = transformReleaseSigning(TEMPLATE);
  expect(out).toContain(
    "signingConfig findProperty('DEMOS_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug",
  );
});

it('keeps the debug signingConfig and is idempotent', () => {
  const once = transformReleaseSigning(TEMPLATE);
  expect(once).toContain('signingConfig signingConfigs.debug');
  expect(transformReleaseSigning(once)).toBe(once);
});

it('throws when the template anchors are missing', () => {
  expect(() => transformReleaseSigning('android { }')).toThrow(/signingConfigs/);
  expect(() => transformReleaseSigning('signingConfigs {\n}')).toThrow(/buildTypes|release|debug/);
});

it('is registered in app.json plugins', () => {
  const appJson = JSON.parse(readFileSync(join(__dirname, '..', '..', 'app.json'), 'utf8')) as {
    expo: { plugins?: string[] };
  };
  expect(appJson.expo.plugins).toContain('./plugins/with-release-signing.js');
});
