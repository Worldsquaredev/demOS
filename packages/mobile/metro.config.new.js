// @ts-nocheck
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

// Find the project root directory
const projectRoot = __dirname;
// Find the workspace root (monorepo root)
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// 1. Watch all files in the monorepo
config.watchFolders = [
  workspaceRoot,
];

// 2. Let Metro know where to resolve packages
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// 3. Configure Metro to resolve workspace packages
config.resolver.extraNodeModules = {
  '@socra/shared': path.resolve(workspaceRoot, 'packages/shared'),
  '@socra/ui': path.resolve(workspaceRoot, 'packages/ui'),
};

// 4. Configure asset resolution for web support
const { assetExts, sourceExts } = config.resolver;
config.resolver.assetExts = assetExts.filter(ext => ext !== 'svg');
config.resolver.sourceExts = [...sourceExts, 'svg', 'web.js', 'web.ts', 'web.tsx'];

// 5. Configure transformer for SVG and other assets
config.transformer = {
  ...config.transformer,
  babelTransformerPath: require.resolve('react-native-svg-transformer'),
  assetPlugins: ['expo-asset/tools/hashAssetFiles'],
};

// 6. Configure resolver to ignore problematic files
config.resolver.resolverMainFields = ['react-native', 'browser', 'main'];

// 7. Configure watchFolders to exclude node_modules
config.watchFolders = config.watchFolders.filter(folder => !folder.includes('node_modules'));

// 8. Configure resolver to use custom module map
config.resolver.useWatchman = false;

module.exports = config;
