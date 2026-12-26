module.exports = {
  preset: '@react-native/jest-preset',
  transformIgnorePatterns: [
    'node_modules/(?!(jest-)?react-native|@react-native|@react-navigation|expo(nent)?|@expo(nent)?/.*|react-navigation|@react-navigation/.*|@unimodules/.*|unimodules|sentry-expo|native-base|@sentry/.*|multiformats|@noble/.*|viem|@scure/.*)'
  ],
  setupFilesAfterEnv: [
    '<rootDir>/src/__tests__/setup.js'
  ],
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json', 'node'],
  testPathIgnorePatterns: [
    '<rootDir>/node_modules/',
    '<rootDir>/.expo/',
    '<rootDir>/src/__tests__/setup.js',
    '<rootDir>/src/__tests__/mocks/'
  ],
  moduleNameMapper: {
    '^multiformats/cid$': '<rootDir>/../node_modules/multiformats/dist/src/cid.js',
    '^multiformats/hashes/digest$': '<rootDir>/../node_modules/multiformats/dist/src/hashes/digest.js',
    '^multiformats/codecs/json$': '<rootDir>/../node_modules/multiformats/dist/src/codecs/json.js',
    '^multiformats/bases/(.*)$': '<rootDir>/../node_modules/multiformats/dist/src/bases/$1.js',
    '^multiformats$': '<rootDir>/../node_modules/multiformats/dist/src/index.js',
    '^viem$': '<rootDir>/src/__tests__/mocks/viem.js',
    '^viem/(.*)$': '<rootDir>/../node_modules/viem/_esm/$1/index.js',
    '\\.svg': '<rootDir>/src/__tests__/mocks/svgMock.js',
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@socra/shared/(.*)$': '<rootDir>/../shared/src/$1',
    '^@socra/ui/(.*)$': '<rootDir>/../ui/src/$1',
    '^@testing-library/react-native$': '<rootDir>/src/__tests__/mocks/react-native-testing-library-mock.js',
    '^react-native/Libraries/Utilities/Platform$': '<rootDir>/src/__tests__/mocks/react-native-platform-mock.js'
  },
  collectCoverageFrom: [
    'src/**/*.{js,jsx,ts,tsx}',
    '!src/**/*.d.ts',
    '!src/tests/**/*',
    '!src/__tests__/**/*'
  ],
  testEnvironment: 'node',
  transform: {
    '^.+\\.(js|jsx|ts|tsx)$': 'babel-jest'
  },
  globals: {
    'ts-jest': {
      babelConfig: true,
      tsconfig: 'tsconfig.json'
    }
  }
};
