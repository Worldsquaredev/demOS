// The mobile node core is vendored under src/vendor/ so bundling needs
// no cross-package watchFolders — the Expo defaults are sufficient.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// The workspace root (packages/) holds index.js, the entry shim that
// forwards to mobile/index.js. Metro must be allowed to read it.
config.watchFolders = [__dirname, require('path').resolve(__dirname, '..')];

// packages/node_modules holds the hoisted copies of most deps (expo,
// safe-area-context, viem...) AND stale lockfile copies no workspace
// declares: react-native 0.77.2, react 18.3.1 (web/desktop's), the
// matching @react-native/* and old @noble/*. Any module resolved from a
// packages/node_modules context — the entry shim's subtree, the expo
// winter runtime — pulls the stale copies into the bundle alongside
// mobile's real ones, and the mixed React/react-native copies crash the
// release app at startup (useState on a null dispatcher).
// Pin resolution: when a root node_modules file requests a package that
// mobile also has, resolve it as if the request came from mobile.
const path = require('path');
const fs = require('fs');
const MOBILE_NM = path.join(__dirname, 'node_modules');
const PACKAGES_NM = path.join(__dirname, '..', 'node_modules');
const mobilePkgs = new Set();
for (const d of fs.readdirSync(MOBILE_NM)) {
  if (d.startsWith('@')) {
    for (const p of fs.readdirSync(path.join(MOBILE_NM, d))) {
      mobilePkgs.add(d + '/' + p);
    }
  } else {
    mobilePkgs.add(d);
  }
}

// The same stale copies leak in through the serializer: expo/metro-config
// resolves getPolyfills at load time against packages/node_modules, so the
// bundled polyfills were @react-native/js-polyfills 0.77.2. Remap each
// polyfill path to mobile's copy when it exists there.
const origGetPolyfills = config.serializer.getPolyfills;
config.serializer.getPolyfills = (opts) =>
  origGetPolyfills(opts).map((p) => {
    const rel = path.relative(PACKAGES_NM, p);
    if (rel.startsWith('..')) return p;
    const underMobile = path.join(MOBILE_NM, rel);
    return fs.existsSync(underMobile) ? underMobile : p;
  });

// viem's webSocket transport imports `isows`; its Node build requires the
// `ws` package (node:stream), which Metro cannot bundle. Resolve isows to
// its native build that uses the built-in WebSocket.
const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'isows') {
    return {
      type: 'sourceFile',
      filePath: path.join(
        path.dirname(require.resolve('isows/package.json')),
        '_esm',
        'native.js'
      ),
    };
  }
  const origin = context.originModulePath.replace(/\//g, path.sep);
  if (!moduleName.startsWith('.') && origin.includes(PACKAGES_NM)) {
    const base = moduleName.startsWith('@')
      ? moduleName.split('/').slice(0, 2).join('/')
      : moduleName.split('/')[0];
    if (mobilePkgs.has(base)) {
      const mobileContext = {
        ...context,
        originModulePath: path.join(__dirname, 'index.js'),
      };
      return upstream
        ? upstream(mobileContext, moduleName, platform)
        : mobileContext.resolveRequest(mobileContext, moduleName, platform);
    }
  }
  return upstream
    ? upstream(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
