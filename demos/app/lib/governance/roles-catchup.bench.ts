/** @jest-environment node */
/**
 * T-018 benchmark (not part of the normal suite: the file name does not
 * match *.test.ts). Replays a busy lab node's records and times what the
 * phone's Roles screen derives (mobile src/node/api/roles.ts getRoles):
 * rolesOf, effectiveRules, needsReport, roleTerms per role, membersOf and
 * displayNames, plus the draw-accept validator's roleTerms reads.
 *
 * Run from demos/:
 *   T018_LAB_DIR=<lab node data dir> T018_COMMUNITY=<id> T018_PIN=<pin> \
 *   T018_OFFSET_MS=<lab clock offset> node node_modules/jest/bin/jest.js \
 *   --config jest.config.cjs --testMatch '**' '/roles-catchup.bench.ts' --runInBand
 * (the two quoted halves are one glob: two asterisks, then /roles-catchup.bench.ts)
 *
 * The lab data never enters the repository; it lives with the round-two
 * evidence (round2-evidence/labdata-5d13). Timings are Node on a desktop
 * CPU: a phone running Hermes is several times slower, so compare runs
 * with each other, not with the phone's wall-clock figures.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LAB = process.env.T018_LAB_DIR ?? '';
const COMM = process.env.T018_COMMUNITY ?? '';
const PIN = process.env.T018_PIN ?? '';
const OFFSET = Number(process.env.T018_OFFSET_MS ?? 0);
const ROUNDS = Number(process.env.T018_ROUNDS ?? 2);

const maybe = LAB && COMM && PIN ? describe : describe.skip;

maybe('T-018: Roles derivations over a busy lab node', () => {
  it('times getRoles-equivalent derivations', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't018-'));
    // A copy of the whole node directory: the lab data stays untouched.
    for (const f of fs.readdirSync(LAB)) {
      const src = path.join(LAB, f);
      if (fs.statSync(src).isFile()) fs.copyFileSync(src, path.join(dir, f));
    }
    process.env.DEMOS_DATA_DIR = dir;
    if (OFFSET) jest.useFakeTimers({ advanceTimers: true, now: Date.now() + OFFSET, doNotFake: ['performance', 'nextTick', 'setImmediate', 'queueMicrotask'] });
    jest.resetModules();
    const ks = require('../device/keystore');
    await ks.unlock(PIN);
    const hs = require('../hybrid-storage').default;
    const lines = fs.readFileSync(path.join(LAB, 'hybrid-storage.jsonl'), 'utf8').split('\n').filter(Boolean);
    // Jest runs the store in memory: put the node's records back in (the
    // log also holds non-record lines, such as deletions, which are skipped).
    const t0 = performance.now();
    let held = 0;
    for (const l of lines) {
      const o = JSON.parse(l);
      if (o?.data?.type && o.cid) { await hs.put(o); held++; }
    }
    const load = performance.now() - t0;
    expect(held).toBeGreaterThan(0);
    const { serverView, invalidateServerView } = require('../records/server-view');
    const roles = require('../../../lib/core/governance/roles');
    const views = require('../../../lib/core/records/views');
    const names = require('../../../lib/core/identity/names');

    // T018_COUNT=1: count view reads by method and type (where the time goes).
    const counts = new Map<string, { n: number; ms: number }>();
    if (process.env.T018_COUNT) {
      for (const m of ['versions', 'head', 'heads', 'getByCid'] as const) {
        const orig = serverView[m].bind(serverView);
        (serverView as any)[m] = async (...args: any[]) => {
          const s = performance.now();
          try { return await orig(...args); } finally {
            const k = `${m} ${m === 'getByCid' ? '' : args[0]}`;
            if (process.env.T018_STACK === k && (counts.get(k)?.n ?? 0) % 200000 === 1) {
              console.log('STACK', new Error().stack?.split('\n').slice(2, 14).join('\n'));
            }
            const c = counts.get(k) ?? { n: 0, ms: 0 };
            c.n++; c.ms += performance.now() - s; counts.set(k, c);
          }
        };
      }
    }
    if (process.env.T018_COUNT) {
      const { validators } = require('../../../lib/core/records/validators');
      for (const [ty, fn] of Object.entries(validators as Record<string, any>)) {
        (validators as any)[ty] = async (...args: any[]) => {
          const s = performance.now();
          try { return await fn(...args); } finally {
            const k = `validate ${ty}`;
            const c = counts.get(k) ?? { n: 0, ms: 0 };
            c.n++; c.ms += performance.now() - s; counts.set(k, c);
          }
        };
      }
    }
    const timings: Record<string, number[]> = {};
    const time = async <T>(label: string, fn: () => Promise<T>): Promise<T> => {
      const s = performance.now();
      const r = await fn();
      (timings[label] ??= []).push(performance.now() - s);
      return r;
    };
    for (let round = 0; round < ROUNDS; round++) {
      // Round 0 is the cold open after catch-up; later rounds are warm.
      if (round === 0) invalidateServerView?.();
      const total = performance.now();
      const defs: { roleId: string }[] = await time('rolesOf', () => roles.rolesOf(serverView, COMM));
      await time('effectiveRules', () => views.effectiveRules(serverView, COMM));
      await time('needsReport', () => roles.needsReport(serverView, COMM));
      for (const r of defs) await time('roleTerms (all roles)', () => roles.roleTerms(serverView, r.roleId));
      const members: Map<string, number> = await time('membersOf', () => views.membersOf(serverView, COMM));
      await time('displayNames', () => names.displayNames(serverView, [...members.keys()], { alwaysTag: true, communityId: COMM }));
      (timings['total'] ??= []).push(performance.now() - total);
    }
    const fmt = (xs: number[]) => xs.map((x) => `${(x / 1000).toFixed(2)}s`).join(' / ');
    console.log([
      `T-018 bench: ${held} of ${lines.length} records held, loaded in ${(load / 1000).toFixed(1)}s`,
      ...Object.entries(timings).map(([k, v]) => `  ${k.padEnd(22)} ${fmt(v)}`),
    ].join('\n'));
    if (counts.size) {
      console.log([...counts].sort((x, y) => y[1].ms - x[1].ms).slice(0, 25)
        .map(([k, c]) => `  ${k.padEnd(36)} ${String(c.n).padStart(8)} calls ${(c.ms / 1000).toFixed(1)}s`).join('\n'));
    }
    jest.useRealTimers();
  }, 3_600_000);
});
