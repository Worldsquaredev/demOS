'use strict';
// Update preference + scheduler state under <DEMOS_DATA_DIR>, shared by
// the update scheduler and the /api/updates routes — Next route handlers
// are bundled separately from server.cjs, so files are the only shared
// state between them.
//
//   update-settings.json   { "auto": boolean }            missing/invalid => ON
//   kit/online/state.json  { lastAutoCheckAt?, nextAttemptAt?, lastCheck?,
//                            ready?, downloadFailedAt?, downloadReason?,
//                            wantDownload? }
//
// All writes are atomic (tmp + rename) so a reader never sees a torn file.
const fs = require('node:fs');
const path = require('node:path');

const SETTINGS_FILE = 'update-settings.json';
const STATE_FILE = path.join('kit', 'online', 'state.json');

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

const settingsPath = (dataDir) => path.join(dataDir, SETTINGS_FILE);
const statePath = (dataDir) => path.join(dataDir, STATE_FILE);

/** The "check + download automatically" preference; default ON. */
function getAutoUpdate(dataDir) {
  const s = readJson(settingsPath(dataDir));
  return !(s && s.auto === false);
}
function setAutoUpdate(dataDir, auto) {
  const value = { auto: auto === true };
  writeJsonAtomic(settingsPath(dataDir), value);
  return value;
}

function readUpdateState(dataDir) {
  const s = readJson(statePath(dataDir));
  return s && typeof s === 'object' ? s : {};
}
function writeUpdateState(dataDir, state) {
  writeJsonAtomic(statePath(dataDir), state);
}

module.exports = {
  getAutoUpdate, setAutoUpdate, readUpdateState, writeUpdateState,
  settingsPath, statePath,
};
