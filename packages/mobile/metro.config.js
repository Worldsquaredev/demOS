// The mobile node core is vendored under src/vendor/ so bundling needs
// no cross-package watchFolders — the Expo defaults are sufficient.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// The workspace root (packages/) holds index.js, the entry shim that
// forwards to mobile/index.js. Metro must be allowed to read it.
config.watchFolders = [__dirname, require('path').resolve(__dirname, '..')];

const path = require('path');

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
  return upstream
    ? upstream(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
