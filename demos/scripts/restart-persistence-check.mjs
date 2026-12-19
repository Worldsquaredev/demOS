#!/usr/bin/env node
/**
 * restart-persistence-check.mjs
 *
 * TRUE process-restart durability check for the proposal workflow.
 *
 * Run from the demos/ directory:
 *   node scripts/restart-persistence-check.mjs
 *
 * What it does:
 *   1. Creates an absolute scratch DEMOS_DATA_DIR under os.tmpdir()
 *      (e.g. C:\Users\...\Temp\demos-restart-XXXX) — never touches the
 *      repo's .data/ or any owner data.
 *   2. Spawns child process 1 (jest, node environment) running
 *      app/api/proposals/restart-persistence.phase.test.ts with
 *      DEMOS_RESTART_PHASE=write: real route handlers exercise the real
 *      durable FileAdapter (<scratch>/hybrid-storage.jsonl) — create a
 *      tagged proposal, edit it (revision 2), invite/accept/role-change/
 *      revoke a synthetic collaborator — then the process EXITS.
 *   3. Spawns child process 2 (a genuinely fresh process) with
 *      DEMOS_RESTART_PHASE=verify against the SAME scratch dir: a brand
 *      new FileAdapter reloads the JSONL log and the real handlers
 *      re-read proposal, tags, revision history and the revoked
 *      collaborator record — including a persisted 403/404 denial.
 *
 * This is a standalone script, intentionally NOT wired into the default
 * jest suite: the suite must stay hermetic (JEST_WORKER_ID keeps the
 * durable adapter out of jest runs). The jest-level in-process reopen
 * approximation lives in app/lib/restart-persistence.file-adapter.test.ts.
 *
 * Exit code 0 = both phases passed; non-zero = failure.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scratch = mkdtempSync(path.join(tmpdir(), 'demos-restart-'));
const jestBin = path.join(root, 'node_modules', 'jest', 'bin', 'jest.js');
const testFile = 'app/api/proposals/restart-persistence.phase.test.ts';
const marker = path.join(scratch, 'restart-check.json');
const jsonl = path.join(scratch, 'hybrid-storage.jsonl');

console.log(`[restart-check] scratch DEMOS_DATA_DIR: ${scratch}`);

const run = (phase) =>
  spawnSync(
    process.execPath,
    [jestBin, '--config', 'jest.config.cjs', '--env', 'node', '--runInBand', testFile],
    {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        DEMOS_RESTART_PHASE: phase,
        DEMOS_RESTART_DIR: scratch,
        DEMOS_DATA_DIR: scratch,
        DEMOS_PEER_URL: '',
        DEMOS_BOOTSTRAP_PEERS: '',
        DEMOS_LAN_DISCOVERY: '0',
      },
    }
  );

console.log('\n=== PHASE 1: WRITE (fresh process, real FileAdapter) ===');
const write = run('write');
if (write.status !== 0) {
  console.error(`\n[restart-check] FAIL: write phase exited ${write.status}`);
  process.exit(write.status ?? 1);
}
if (!existsSync(marker) || !existsSync(jsonl)) {
  console.error('\n[restart-check] FAIL: durable artifacts missing after write phase');
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(marker, 'utf8'));
console.log(`[restart-check] write phase persisted proposal ${manifest.proposalId}; JSONL: ${jsonl}`);

console.log('\n=== PHASE 2: VERIFY (brand-new process, fresh FileAdapter on same JSONL) ===');
const verify = run('verify');
if (verify.status !== 0) {
  console.error(`\n[restart-check] FAIL: verify phase exited ${verify.status}`);
  process.exit(verify.status ?? 1);
}

console.log(`\n[restart-check] PASS: proposal, tags, revisions and revoked-collaborator`);
console.log(`[restart-check] permissions survived a genuine process restart.`);
console.log(`[restart-check] durable log kept for inspection: ${jsonl}`);
