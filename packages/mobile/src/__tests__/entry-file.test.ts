/**
 * The entry-file config plugin (plugins/with-entry-file.js) replaces the
 * manual post-prebuild edit of app/build.gradle (BUILDING.md).
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { transformEntryFile } = require('../../plugins/with-entry-file.js') as {
  transformEntryFile(src: string): string;
};

const FIXED = 'entryFile = file("${projectRoot}/index.js")';

const TEMPLATE = `def projectRoot = rootDir.getAbsoluteFile().getParentFile().getAbsolutePath()

react {
    entryFile = file(["node", "-e", "require('expo/scripts/resolveAppEntry')", projectRoot, "android", "absolute"].execute(null, rootDir).text.trim())
    reactNativeDir = new File(["node", "--print", "require.resolve('react-native/package.json')"].execute(null, rootDir).text.trim()).getParentFile().getAbsoluteFile()
    //   The entry file for bundle generation. Default is 'index.android.js' or 'index.js'
    // entryFile = file("../js/MyApplication.android.js")
}

android {
}
`;

it('replaces the template entry resolution with mobile/index.js', () => {
  const out = transformEntryFile(TEMPLATE);
  expect(out).toContain(FIXED);
  expect(out).not.toContain('resolveAppEntry');
  // Comments and the rest of the block are untouched.
  expect(out).toContain('// entryFile = file("../js/MyApplication.android.js")');
  expect(out).toContain('reactNativeDir = new File(');
});

it('adds the line when the template has no active entryFile', () => {
  const out = transformEntryFile(TEMPLATE.replace(/^ {4}entryFile = .*\n/m, ''));
  expect(out.match(/^ {4}entryFile = /gm)).toHaveLength(1);
  expect(out).toContain(FIXED);
});

it('is idempotent', () => {
  const once = transformEntryFile(TEMPLATE);
  expect(transformEntryFile(once)).toBe(once);
});

it('fails loudly when the template changes shape', () => {
  expect(() => transformEntryFile('android {\n}\n')).toThrow(/react \{ block not found/);
});
