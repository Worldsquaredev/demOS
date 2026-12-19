'use strict';
// The running app's own version (M7c, ADR 028): the single source both the
// update check and the Settings UI read, so they can never disagree.
// Dev: <repo>/demos/app/package.json sits one level up from this file.
// Installed: the standalone server lands at <runtime>/app/package.json.
// DEMOS_APP_VERSION overrides everything (tests, packaging experiments).
const fs = require('node:fs');
const path = require('node:path');

function currentVersion() {
  if (process.env.DEMOS_APP_VERSION) return process.env.DEMOS_APP_VERSION;
  for (const candidate of [
    path.join(__dirname, 'app', 'package.json'),
    path.join(__dirname, '..', 'package.json'),
    path.join(process.cwd(), 'package.json'),
  ]) {
    try {
      const v = JSON.parse(fs.readFileSync(candidate, 'utf8')).version;
      if (typeof v === 'string' && v) return v;
    } catch { /* try the next layout */ }
  }
  return null;
}

module.exports = { currentVersion };
