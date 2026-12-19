const createExpoWebpackConfigAsync = require('@expo/webpack-config');
const webpack = require('webpack');
const path = require('path');

module.exports = async function (env, argv) {
  const config = await createExpoWebpackConfigAsync({
    ...env,
    babel: {
      dangerouslyAddModulePathsToTranspile: [
        // Add modules that need to be transpiled
        'react-native',
        '@react-native',
        '@react-navigation',
        'expo',
        '@expo',
        '@unimodules',
      ],
    },
  }, argv);

  // Customize the config before returning it
  if (config.resolve) {
    // Add fallbacks for node modules
    config.resolve.fallback = {
      ...config.resolve.fallback,
      'crypto': require.resolve('crypto-browserify'),
      'stream': require.resolve('stream-browserify'),
      'buffer': require.resolve('buffer/'),
      'process': require.resolve('process/browser'),
    };
    
    // Add alias for problematic libraries
    config.resolve.alias = {
      ...config.resolve.alias,
      'react-native-safe-area-context': require.resolve('./src/__mocks__/react-native-safe-area-context.js'),
      '@react-navigation/native': require.resolve('./src/__mocks__/@react-navigation/native.js'),
      'react-native': require.resolve('./src/__mocks__/react-native.js'),
    };
  }
  
  // Add plugins to provide polyfills for Node.js globals and modules
  if (!config.plugins) {
    config.plugins = [];
  }
  
  // Add plugins to provide polyfills for Node.js globals and modules
  config.plugins = [
    ...config.plugins,
    new webpack.ProvidePlugin({
      process: 'process/browser',
      Buffer: ['buffer', 'Buffer'],
    }),
    // Define global variables
    new webpack.DefinePlugin({
      'global.require': JSON.stringify(undefined),
      'window.require': JSON.stringify(undefined),
    }),
  ];
  
  // Add a custom entry point to define global require
  const originalEntry = config.entry;
  config.entry = () => Promise.resolve(originalEntry()).then(entries => {
    return {
      ...entries,
      'require-polyfill': path.resolve(__dirname, './src/__mocks__/require-polyfill.js'),
    };
  });
  
  // Add a custom loader to handle require calls
  config.module.rules.push({
    test: /\.js$|\.jsx$|\.ts$|\.tsx$/,
    exclude: /node_modules/,
    use: [
      {
        loader: 'string-replace-loader',
        options: {
          search: /require\(['"]([^'"]+)['"]\)/g,
          replace: (match, p1) => {
            return `({})/* replaced require('${p1}') */`;
          },
        },
      },
    ],
  });
  
  // Add DefinePlugin to define global variables
  config.plugins.push(
    new webpack.DefinePlugin({
      'global.require': 'window.require = function(module) { throw new Error("Browser environment does not support Node.js require: " + module); }',
    })
  );

  // Fix for TypeScript syntax in JS files
  if (config.module && config.module.rules) {
    // Find the rule that handles JS files
    const jsRule = config.module.rules.find(
      rule => rule.test && rule.test.toString().includes('js')
    );

    if (jsRule && jsRule.use && Array.isArray(jsRule.use)) {
      // Ensure babel-loader is configured to handle TypeScript syntax
      const babelLoader = jsRule.use.find(
        use => use.loader && use.loader.includes('babel-loader')
      );

      if (babelLoader && babelLoader.options) {
        babelLoader.options.presets = [
          ...babelLoader.options.presets || [],
          '@babel/preset-typescript'
        ];
      }
    }
  }

  // Add entry points for polyfills
  if (config.entry) {
    // Make sure entry is an array
    if (typeof config.entry === 'string') {
      config.entry = [config.entry];
    } else if (typeof config.entry === 'object' && !Array.isArray(config.entry)) {
      const entryPoints = config.entry;
      config.entry = {};
      Object.keys(entryPoints).forEach(entryPoint => {
        if (Array.isArray(entryPoints[entryPoint])) {
          config.entry[entryPoint] = ['process/browser', 'buffer', ...entryPoints[entryPoint]];
        } else {
          config.entry[entryPoint] = ['process/browser', 'buffer', entryPoints[entryPoint]];
        }
      });
    } else if (Array.isArray(config.entry)) {
      config.entry = ['process/browser', 'buffer', ...config.entry];
    }
  }

  // Add devServer configuration to ensure proper MIME types
  if (!config.devServer) {
    config.devServer = {};
  }

  // Configure devServer to serve JavaScript files with the correct MIME type
  config.devServer = {
    ...config.devServer,
    headers: {
      ...config.devServer.headers,
      'Access-Control-Allow-Origin': '*',
    },
    static: {
      ...config.devServer?.static,
      serveIndex: true,
      watch: true,
    },
    devMiddleware: {
      ...config.devServer?.devMiddleware,
      headers: {
        'Content-Type': 'application/javascript',
      },
    },
  };
  
  // Add explicit MIME type handling
  if (!config.module) {
    config.module = { rules: [] };
  }
  
  // Add rule to ensure JavaScript files are served with correct MIME type
  config.module.rules.push({
    test: /\.js$/,
    type: 'javascript/auto',
    use: [
      {
        loader: 'babel-loader',
        options: {
          presets: ['@babel/preset-env', '@babel/preset-react'],
        },
      },
    ],
  });

  return config;
};
