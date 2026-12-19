#!/usr/bin/env node

// Simple script to start Expo directly
const { spawn } = require('child_process');
const path = require('path');

console.log('Starting Expo...');

// Use the expo CLI from the root node_modules
const expoCli = path.resolve(__dirname, '../../node_modules/expo/bin/cli.js');
console.log(`Using Expo CLI at: ${expoCli}`);

// Start the Expo process
const expo = spawn('node', [expoCli, 'start'], {
  stdio: 'inherit',
  env: process.env
});

// Handle process events
expo.on('error', (err) => {
  console.error('Failed to start Expo:', err);
  process.exit(1);
});

expo.on('close', (code) => {
  console.log(`Expo process exited with code ${code}`);
  process.exit(code);
});
