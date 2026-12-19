const fs = require('fs');
const path = require('path');

// Target version we want to enforce
const TARGET_REACT_VERSION = '18.2.0';
const PROBLEMATIC_REACT_VERSION = '18.3.1';

// Paths to check for React installations
const rootNodeModules = path.join(__dirname, 'node_modules');
const packagesNodeModules = path.join(__dirname, 'packages', 'node_modules');

console.log('Starting React version enforcement script...');
console.log(`Enforcing React version ${TARGET_REACT_VERSION} across all node_modules`);

// Check if React 18.3.1 exists in packages/node_modules
const packagesReactPath = path.join(packagesNodeModules, 'react');
if (fs.existsSync(packagesReactPath)) {
  console.log(`Found React in ${packagesReactPath}, checking version...`);
  
  // Read package.json to check version
  const packageJsonPath = path.join(packagesReactPath, 'package.json');
  if (fs.existsSync(packageJsonPath)) {
    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    console.log(`Current version: ${packageJson.version}`);
    
    if (packageJson.version === PROBLEMATIC_REACT_VERSION) {
      console.log(`Found problematic React ${PROBLEMATIC_REACT_VERSION}, replacing with ${TARGET_REACT_VERSION}...`);
      
      // Update the version in package.json
      packageJson.version = TARGET_REACT_VERSION;
      fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2), 'utf8');
      console.log(`Updated package.json version to ${TARGET_REACT_VERSION}`);
    }
  }
}

// Function to recursively find all package.json files in node_modules
function findAllPackageJsons(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  
  const files = fs.readdirSync(dir);
  
  for (const file of files) {
    const fullPath = path.join(dir, file);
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
  }
  
  return results;
}

// Find all package.json files in node_modules
console.log('Searching for all package.json files in node_modules...');
const packageJsonFiles = findAllPackageJsons(rootNodeModules);
console.log(`Found ${packageJsonFiles.length} package.json files`);

// Check each package.json for React dependencies
let modifiedCount = 0;
for (const packageJsonPath of packageJsonFiles) {
  try {
    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    let modified = false;
    
    // Check if this is a React package
    if (packageJson.name === 'react' && packageJson.version === PROBLEMATIC_REACT_VERSION) {
      console.log(`Found React ${PROBLEMATIC_REACT_VERSION} at ${packageJsonPath}`);
      packageJson.version = TARGET_REACT_VERSION;
      modified = true;
    }
    
    // Check dependencies for React
    if (packageJson.dependencies && packageJson.dependencies.react === PROBLEMATIC_REACT_VERSION) {
      console.log(`Found React ${PROBLEMATIC_REACT_VERSION} dependency in ${packageJsonPath}`);
      packageJson.dependencies.react = TARGET_REACT_VERSION;
      modified = true;
    }
    
    // Check peerDependencies for React
    if (packageJson.peerDependencies && packageJson.peerDependencies.react) {
      const peerDep = packageJson.peerDependencies.react;
      if (peerDep === PROBLEMATIC_REACT_VERSION || peerDep.includes(PROBLEMATIC_REACT_VERSION)) {
        console.log(`Found React ${PROBLEMATIC_REACT_VERSION} peerDependency in ${packageJsonPath}`);
        packageJson.peerDependencies.react = TARGET_REACT_VERSION;
        modified = true;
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

console.log(`Modified ${modifiedCount} package.json files to enforce React ${TARGET_REACT_VERSION}`);
console.log('Script completed.');
