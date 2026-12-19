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
