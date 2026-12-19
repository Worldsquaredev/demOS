'use strict';
// The daily online-update scheduler (ADR 052): ticks every minute inside
// the node process — including while demOS sits in the tray — checks the
// signed manifest once per local 09:00 slot (a missed slot runs at the
// next tick), downloads + verifies the offered installer in the
// background, and keeps kit/online/state.json for the routes to read.
// State is file-based only (update-state.cjs) so the separately-bundled
// Next route handlers see the same picture.
const fs = require('node:fs');
const path = require('node:path');
const { checkOnlineUpdate, downloadOnlineUpdate } = require('./online-update.cjs');
const { currentVersion } = require('./app-version.cjs');
const rm = require('./release-manifest.cjs');
const {
  AUTO_CHECK_HOUR, CHECK_RETRY_MS, DOWNLOAD_RETRY_MS, autoCheckDue, retryElapsed, nextAttemptDue,
} = require('./update-schedule.cjs');
const { getAutoUpdate, readUpdateState, writeUpdateState } = require('./update-state.cjs');

function startUpdateScheduler({
  dataDir,
  intervalMs = 60_000,
  firstDelayMs = 60_000,
  now = () => new Date(),
  check = checkOnlineUpdate,
  download = downloadOnlineUpdate,
  current = currentVersion,
  log = (m) => console.error(`[updates] ${m}`),
} = {}) {
  const version = () => (typeof current === 'function' ? current() : current);
  let ticking = null;

  /** One scheduler pass; overlapping calls join the in-flight one. */
  const tick = () => {
    if (ticking) return ticking;
    ticking = (async () => {
      const state = readUpdateState(dataDir);
      const at = now();

      // 1. Once the running version is the same or newer, the staged
      //    installer is dead weight — delete it and forget it.
      const cur = version();
      const newer = (v) => !!cur && !!v && rm.isSemver(cur) && rm.semverNewer(v, cur);
      if (state.ready && cur && rm.isSemver(cur) && !rm.semverNewer(state.ready.version, cur)) {
        try { fs.rmSync(state.ready.file, { force: true }); } catch { /* gone */ }
        delete state.ready;
      }

      if (!getAutoUpdate(dataDir)) { writeUpdateState(dataDir, state); return; }

      // 2. A check runs when the 09:00 slot is unclaimed (respecting the
      //    transport retry backoff), or a manual check asked us to fetch
      //    an offer, or a previous download failure became retryable.
      const offer = state.lastCheck?.available;
      const readyMatches = !!(offer && state.ready
        && state.ready.version === offer.version && state.ready.sha256 === offer.sha256
        && state.ready.file && fs.existsSync(state.ready.file));
      const downloadRetryDue = offer && newer(offer.version)
        && !readyMatches
        && retryElapsed(at, state.downloadFailedAt, DOWNLOAD_RETRY_MS);
      const due = (autoCheckDue(at, state.lastAutoCheckAt ?? null)
        && nextAttemptDue(at, state.nextAttemptAt))
        || state.wantDownload === true
        || !!downloadRetryDue;
      if (!due) { writeUpdateState(dataDir, state); return; }

      // 3. Check. A transport failure keeps the slot open and retries in
      //    30 minutes; any answered check consumes the slot.
      const result = await check();
      if (result.error) {
        state.nextAttemptAt = new Date(at.getTime() + CHECK_RETRY_MS).toISOString();
        writeUpdateState(dataDir, state);
        return;
      }
      delete state.nextAttemptAt;
      delete state.wantDownload;
      state.lastAutoCheckAt = at.toISOString();
      state.lastCheck = result;

      // 4. Offer newer than running and not already staged => download.
      const next = result.available;
      if (next && newer(next.version)) {
        const already = state.ready
          && state.ready.version === next.version && state.ready.sha256 === next.sha256
          && state.ready.file && fs.existsSync(state.ready.file);
        if (!already) {
          const got = await download({ dataDir, offer: next });
          if (got.ok) {
            state.ready = { ...next, file: got.file };
            delete state.downloadFailedAt;
            delete state.downloadReason;
            // Only the staged file belongs in kit/online: drop older
            // installers and crashed-download leftovers, but never
            // state.json, its tmp writer, or a still-running .part.
            try {
              const dir = path.join(dataDir, 'kit', 'online');
              for (const f of fs.readdirSync(dir)) {
                const p = path.join(dir, f);
                const st = fs.statSync(p);
                if (!st.isFile()) continue;
                if (f.endsWith('.exe') && p !== got.file) { fs.rmSync(p, { force: true }); continue; }
                if (/\.part-[0-9a-f]+$/i.test(f) && at.getTime() - st.mtimeMs > 60 * 60 * 1000) {
                  fs.rmSync(p, { force: true });
                }
              }
            } catch { /* dir may not exist yet */ }
          } else {
            state.downloadFailedAt = at.toISOString();
            state.downloadReason = got.reason;
          }
        }
      }
      writeUpdateState(dataDir, state);
    })().catch((e) => log(e instanceof Error ? e.message : String(e))).finally(() => { ticking = null; });
    return ticking;
  };

  // The first automatic tick waits firstDelayMs — at sign-in the network
  // is often still coming up, and a failed check costs a 30-minute wait.
  // Manual tick() calls (tests, wantDownload checks) are unaffected.
  let timer = null;
  const first = setTimeout(() => {
    void tick();
    timer = setInterval(() => { void tick(); }, intervalMs);
    if (timer.unref) timer.unref();
  }, firstDelayMs);
  if (first.unref) first.unref();
  return { tick, stop: () => { clearTimeout(first); if (timer) clearInterval(timer); } };
}

module.exports = { startUpdateScheduler, AUTO_CHECK_HOUR, CHECK_RETRY_MS, DOWNLOAD_RETRY_MS };
