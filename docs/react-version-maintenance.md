# React Version Maintenance Guide

## Overview

This document outlines the process for maintaining consistent React versions across the monorepo and resolving version conflicts that may arise during dependency updates.

## Background

The monorepo is pinned to React 18.2.0 to ensure compatibility with React Native 0.77.2 and related dependencies. Due to npm hoisting behavior, multiple React versions (18.2.0, 18.3.1, 19.1.0) can sometimes be present in the node_modules tree, causing runtime errors such as:

- Invalid hook call warnings
- ReactDOM rendering errors
- Type errors in React context usage

## Maintenance Scripts

### force-react-versions.js

We've created a script to forcefully ensure consistent React versions across all node_modules. This script:

1. Identifies all instances of React, ReactDOM, and react-test-renderer in node_modules
2. Replaces any problematic versions (18.3.1, 19.1.0) with the target version (18.2.0)
3. Updates peer dependencies to match the target version

```javascript
// Usage: node force-react-versions.js
const fs = require('fs');
const path = require('path');

// Target versions we want to enforce
const TARGET_REACT_VERSION = '18.2.0';
const TARGET_REACT_DOM_VERSION = '18.2.0';
const TARGET_REACT_TEST_RENDERER_VERSION = '18.2.0';

// Problematic versions to replace
const PROBLEMATIC_VERSIONS = ['18.3.1', '19.1.0', '19.0.0'];

// Paths to check for installations
const rootNodeModules = path.join(__dirname, 'node_modules');
const packagesNodeModules = path.join(__dirname, 'packages', 'node_modules');

console.log('Starting React-related versions enforcement script...');
console.log(`Enforcing React version ${TARGET_REACT_VERSION} across all node_modules`);
console.log(`Enforcing ReactDOM version ${TARGET_REACT_DOM_VERSION} across all node_modules`);
console.log(`Enforcing React Test Renderer version ${TARGET_REACT_TEST_RENDERER_VERSION} across all node_modules`);

// Fix packages/node_modules/react-dom if it exists
const packagesReactDomPath = path.join(packagesNodeModules, 'react-dom');
if (fs.existsSync(packagesReactDomPath)) {
  console.log(`Found ReactDOM in ${packagesReactDomPath}, checking version...`);
  
  // Read package.json to check version
  const packageJsonPath = path.join(packagesReactDomPath, 'package.json');
  if (fs.existsSync(packageJsonPath)) {
    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    console.log(`Current ReactDOM version: ${packageJson.version}`);
    
    if (PROBLEMATIC_VERSIONS.includes(packageJson.version)) {
      console.log(`Found problematic ReactDOM ${packageJson.version}, replacing with ${TARGET_REACT_DOM_VERSION}...`);
      
      // Update the version in package.json
      packageJson.version = TARGET_REACT_DOM_VERSION;
      
      // Also update peerDependencies if they exist
      if (packageJson.peerDependencies && packageJson.peerDependencies.react) {
        console.log(`Updating ReactDOM's React peer dependency to ${TARGET_REACT_VERSION}`);
        packageJson.peerDependencies.react = TARGET_REACT_VERSION;
      }
      
      fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2), 'utf8');
      console.log(`Updated ReactDOM package.json version to ${TARGET_REACT_DOM_VERSION}`);
    }
  }
}

// Function to recursively find all package.json files in node_modules
function findAllPackageJsons(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  
  const files = fs.readdirSync(dir);
  
  for (const file of files) {
    const fullPath = path.join(dir, file);
    if (!fs.existsSync(fullPath)) continue;
    
    try {
      const stat = fs.statSync(fullPath);
      
      if (stat.isDirectory()) {
        // Skip node_modules inside node_modules to avoid infinite recursion
        if (file === 'node_modules' && dir.includes('node_modules')) continue;
        
        // Check if this is a package directory with package.json
        const packageJsonPath = path.join(fullPath, 'package.json');
        if (fs.existsSync(packageJsonPath)) {
          results.push(packageJsonPath);
        }
        
        // Recursively search subdirectories
        findAllPackageJsons(fullPath, results);
      }
    } catch (error) {
      console.error(`Error processing ${fullPath}:`, error.message);
    }
  }
  
  return results;
}

// Find all package.json files in node_modules
console.log('Searching for all package.json files in node_modules...');
const packageJsonFiles = [
  ...findAllPackageJsons(rootNodeModules),
  ...findAllPackageJsons(packagesNodeModules)
];
console.log(`Found ${packageJsonFiles.length} package.json files`);

// Check each package.json for React dependencies
let modifiedCount = 0;
for (const packageJsonPath of packageJsonFiles) {
  try {
    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    let modified = false;
    
    // Check if this is a React package
    if (packageJson.name === 'react' && PROBLEMATIC_VERSIONS.includes(packageJson.version)) {
      console.log(`Found React ${packageJson.version} at ${packageJsonPath}`);
      packageJson.version = TARGET_REACT_VERSION;
      modified = true;
    }
    
    // Check if this is a React DOM package
    if (packageJson.name === 'react-dom' && PROBLEMATIC_VERSIONS.includes(packageJson.version)) {
      console.log(`Found ReactDOM ${packageJson.version} at ${packageJsonPath}`);
      packageJson.version = TARGET_REACT_DOM_VERSION;
      modified = true;
      
      // Also update peerDependencies if they exist
      if (packageJson.peerDependencies && packageJson.peerDependencies.react) {
        packageJson.peerDependencies.react = TARGET_REACT_VERSION;
      }
    }
    
    // Check if this is a React Test Renderer package
    if (packageJson.name === 'react-test-renderer' && PROBLEMATIC_VERSIONS.includes(packageJson.version)) {
      console.log(`Found React Test Renderer ${packageJson.version} at ${packageJsonPath}`);
      packageJson.version = TARGET_REACT_TEST_RENDERER_VERSION;
      modified = true;
      
      // Also update peerDependencies if they exist
      if (packageJson.peerDependencies && packageJson.peerDependencies.react) {
        packageJson.peerDependencies.react = TARGET_REACT_VERSION;
      }
    }
    
    // Check dependencies for React
    if (packageJson.dependencies) {
      if (packageJson.dependencies.react && PROBLEMATIC_VERSIONS.includes(packageJson.dependencies.react)) {
        console.log(`Found React ${packageJson.dependencies.react} dependency in ${packageJsonPath}`);
        packageJson.dependencies.react = TARGET_REACT_VERSION;
        modified = true;
      }
      
      if (packageJson.dependencies['react-dom'] && PROBLEMATIC_VERSIONS.includes(packageJson.dependencies['react-dom'])) {
        console.log(`Found ReactDOM ${packageJson.dependencies['react-dom']} dependency in ${packageJsonPath}`);
        packageJson.dependencies['react-dom'] = TARGET_REACT_DOM_VERSION;
        modified = true;
      }
      
      if (packageJson.dependencies['react-test-renderer'] && PROBLEMATIC_VERSIONS.includes(packageJson.dependencies['react-test-renderer'])) {
        console.log(`Found React Test Renderer ${packageJson.dependencies['react-test-renderer']} dependency in ${packageJsonPath}`);
        packageJson.dependencies['react-test-renderer'] = TARGET_REACT_TEST_RENDERER_VERSION;
        modified = true;
      }
    }
    
    // Check peerDependencies for React
    if (packageJson.peerDependencies) {
      if (packageJson.peerDependencies.react) {
        const peerDep = packageJson.peerDependencies.react;
        if (PROBLEMATIC_VERSIONS.includes(peerDep) || 
            (typeof peerDep === 'string' && PROBLEMATIC_VERSIONS.some(v => peerDep.includes(v)))) {
          console.log(`Found React ${peerDep} peerDependency in ${packageJsonPath}`);
          packageJson.peerDependencies.react = TARGET_REACT_VERSION;
          modified = true;
        }
      }
      
      if (packageJson.peerDependencies['react-dom']) {
        const peerDep = packageJson.peerDependencies['react-dom'];
        if (PROBLEMATIC_VERSIONS.includes(peerDep) || 
            (typeof peerDep === 'string' && PROBLEMATIC_VERSIONS.some(v => peerDep.includes(v)))) {
          console.log(`Found ReactDOM ${peerDep} peerDependency in ${packageJsonPath}`);
          packageJson.peerDependencies['react-dom'] = TARGET_REACT_DOM_VERSION;
          modified = true;
        }
      }
      
      if (packageJson.peerDependencies['react-test-renderer']) {
        const peerDep = packageJson.peerDependencies['react-test-renderer'];
        if (PROBLEMATIC_VERSIONS.includes(peerDep) || 
            (typeof peerDep === 'string' && PROBLEMATIC_VERSIONS.some(v => peerDep.includes(v)))) {
          console.log(`Found React Test Renderer ${peerDep} peerDependency in ${packageJsonPath}`);
          packageJson.peerDependencies['react-test-renderer'] = TARGET_REACT_TEST_RENDERER_VERSION;
          modified = true;
        }
      }
    }
    
    // Save changes if modified
    if (modified) {
      fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2), 'utf8');
      modifiedCount++;
    }
  } catch (error) {
    console.error(`Error processing ${packageJsonPath}:`, error.message);
  }
}

console.log(`Modified ${modifiedCount} package.json files to enforce React-related versions`);
console.log('Script completed.');
```

## When to Use the Maintenance Script

Run this script after:

1. Installing new dependencies that might introduce conflicting React versions
2. Updating existing dependencies that might change React peer dependencies
3. Encountering runtime errors related to React hooks or multiple React instances

## Best Practices for Dependency Management

1. **Use npm overrides**: Add overrides in the root package.json to enforce React 18.2.0:

```json
"overrides": {
  "react": "18.2.0",
  "react-dom": "18.2.0",
  "react-test-renderer": "18.2.0"
}
```

2. **Check for hoisted versions**: After installing dependencies, run `npm ls react` to verify only one version is present.

3. **Pin explicit versions**: In all workspace package.json files, use exact versions (e.g., "18.2.0") instead of ranges (e.g., "^18.2.0").

4. **Clean before major updates**: Before major dependency updates, clean all node_modules and lockfiles to prevent version conflicts.

## Future Considerations

When updating to React 19.x in the future:

1. Update all React-related dependencies simultaneously
2. Update the TARGET_REACT_VERSION in the maintenance script
3. Update npm overrides in the root package.json
4. Update React Native to a compatible version (e.g., 0.80.1+ for React 19.1.0)
5. Update Expo to a compatible version
