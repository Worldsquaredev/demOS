/** @jest-environment node */
/** release-kit.mjs CLI on fixture binaries (M7a): gen-key, bundle, verify, sign, notices. */
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { verifyManifest } from '../../lib/core/release/manifest';

const CLI = resolve(__dirname, 'release-kit.mjs');
const run = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

describe('release-kit CLI', () => {
  const dir = mkdtempSync(join(tmpdir(), 'demos-release-kit-'));
  const key = join(dir, 'dev-release.key');
  const pubFile = join(dir, 'dev-release.pub');
  const kit = join(dir, 'kit');
  const win = Buffer.alloc(5000, 3);
  const apk = Buffer.alloc(7000, 4);
  const helper = Buffer.alloc(4000, 5);

  beforeAll(() => {
    writeFileSync(join(dir, 'setup.exe'), win);
    writeFileSync(join(dir, 'app-release.apk'), apk);
    writeFileSync(join(dir, 'helper.tar.gz'), helper);
    const g = run('gen-key', '--out', key);
    expect(g.status).toBe(0);
    expect(readFileSync(pubFile, 'utf8')).toMatch(/Dev only: M9 replaces/);
    expect(run('gen-key', '--out', key).status).toBe(1); // never silently overwrite
  });

  it('bundle signs a 0.1.8-compatible manifest and a full manifest with all three packages', () => {
    const b = run('bundle', '--windows', join(dir, 'setup.exe'), '--apk', join(dir, 'app-release.apk'),
      '--helper', join(dir, 'helper.tar.gz'), '--helper-version', '0.2.1',
      '--out', kit, '--key', key, '--release-id', 'fixture-1', '--built-at', '2026-11-12T00:00:00Z',
      '--windows-version', '0.2.0', '--apk-version', '0.2.0');
    expect(b.status).toBe(0);
    const m = JSON.parse(readFileSync(join(kit, 'manifest.json'), 'utf8'));
    expect(m.packages).toEqual([
      { platform: 'windows-x64', version: '0.2.0', file: 'demos-windows-setup.exe', sha256: sha(win), size: 5000 },
      { platform: 'android-apk', version: '0.2.0', file: 'demos-android.apk', sha256: sha(apk), size: 7000 },
    ]);
    expect(m.manifestVersion).toBe(1);
    expect(m.packages.length).toBeLessThanOrEqual(2);
    const full = JSON.parse(readFileSync(join(kit, 'manifest-full.json'), 'utf8'));
    expect(full.packages).toEqual([
      ...m.packages,
      { platform: 'linux-helper', version: '0.2.1', file: 'demos-linux-helper.tar.gz', sha256: sha(helper), size: 4000 },
    ]);
    expect(existsSync(join(kit, 'NOTICE.txt'))).toBe(true);
    const pub = readFileSync(pubFile, 'utf8').trim().split('\n').pop()!;
    // The Node-signed manifest verifies in the shared TS core.
    expect(verifyManifest(readFileSync(join(kit, 'manifest.json'), 'utf8'), [pub]).ok).toBe(true);
    expect(verifyManifest(full, [pub]).ok).toBe(true);
  });

  it.each(['--windows', '--helper'])('removes the full sidecar when rebuilt with only %s', (flag) => {
    const out = join(dir, `single-${flag}`);
    const helperFile = join(dir, 'helper.tar.gz');
    const winFile = join(dir, 'setup.exe');
    expect(run('bundle', '--windows', winFile, '--helper', helperFile, '--out', out, '--key', key).status).toBe(0);
    expect(existsSync(join(out, 'manifest-full.json'))).toBe(true);
    const helperOnly = flag === '--helper';
    expect(run('bundle', flag, helperOnly ? helperFile : winFile, '--out', out, '--key', key).status).toBe(0);
    expect(existsSync(join(out, 'manifest-full.json'))).toBe(false);
    const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
    expect(manifest.packages.map((p: { platform: string }) => p.platform)).toEqual([helperOnly ? 'linux-helper' : 'windows-x64']);
  });

  it('verify passes on the fixture kit and fails on tamper or an untrusted key', () => {
    const ok = run('verify', '--manifest', join(kit, 'manifest.json'), '--trusted', pubFile, '--files', kit);
    expect(ok.status).toBe(0);
    expect(ok.stdout).toMatch(/OK fixture-1/);
    expect(ok.stdout).toMatch(/Unknown key \(explicitly trusted by --trusted\)/);

    const otherKey = join(dir, 'other.key');
    expect(run('gen-key', '--out', otherKey).status).toBe(0);
    const untrusted = run('verify', '--manifest', join(kit, 'manifest.json'), '--trusted', join(dir, 'other.pub'));
    expect(untrusted.status).toBe(1);
    expect(untrusted.stderr).toMatch(/untrusted-key/);

    appendFileSync(join(kit, 'demos-android.apk'), 'x');
    const bad = run('verify', '--manifest', join(kit, 'manifest.json'), '--trusted', pubFile, '--files', kit);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toMatch(/demos-android\.apk: size-mismatch/);
  });

  it('APK-side kit carries the installer only; sign re-signs an edited manifest', () => {
    const apkKit = join(dir, 'apk-kit');
    expect(run('bundle', '--windows', join(dir, 'setup.exe'), '--out', apkKit, '--key', key).status).toBe(0);
    const m = JSON.parse(readFileSync(join(apkKit, 'manifest.json'), 'utf8'));
    expect(m.packages.map((p: { platform: string }) => p.platform)).toEqual(['windows-x64']);
    expect(existsSync(join(apkKit, 'demos-android.apk'))).toBe(false);

    m.releaseId = 'edited';
    writeFileSync(join(apkKit, 'manifest.json'), JSON.stringify(m));
    expect(run('verify', '--manifest', join(apkKit, 'manifest.json')).status).toBe(1);
    expect(run('sign', '--manifest', join(apkKit, 'manifest.json'), '--key', key).status).toBe(0);
    expect(run('verify', '--manifest', join(apkKit, 'manifest.json'), '--trusted', pubFile, '--files', apkKit).status).toBe(0);
  });

  it('online-manifest signs the two staged files, verifies back, rejects bad input', () => {
    const staging = join(dir, 'staging');
    mkdirSync(staging, { recursive: true });
    writeFileSync(join(staging, 'demOS-windows-x64-setup.exe'), win);
    writeFileSync(join(staging, 'demOS-android.apk'), apk);
    const out = join(staging, 'demOS-manifest.json');

    expect(run('online-manifest', '--dir', staging, '--release', 'v0.2.0', '--version', '0.2.0',
      '--key', key, '--out', out).status).toBe(0);
    const m = JSON.parse(readFileSync(out, 'utf8'));
    expect(m.releaseId).toBe('v0.2.0');
    expect(m.packages).toEqual([
      { platform: 'windows-x64', version: '0.2.0', file: 'demOS-windows-x64-setup.exe', sha256: sha(win), size: 5000 },
      { platform: 'android-apk', version: '0.2.0', file: 'demOS-android.apk', sha256: sha(apk), size: 7000 },
    ]);
    const pub = readFileSync(pubFile, 'utf8').trim().split('\n').pop()!;
    expect(m.signature.publicKey).toBe(pub);
    expect(verifyManifest(readFileSync(out, 'utf8'), [pub]).ok).toBe(true);

    expect(run('online-manifest', '--dir', staging, '--release', 'not-a-tag', '--version', '0.2.0',
      '--key', key, '--out', out).status).toBe(1);
    expect(run('online-manifest', '--dir', dir, '--release', 'v0.2.0', '--version', '0.2.0',
      '--key', key, '--out', join(dir, 'x.json')).status).toBe(1);
  });

  it('notices are deterministic and match the committed copies', () => {
    const a = run('notices');
    const b = run('notices');
    expect(a.status).toBe(0);
    expect(a.stdout).toBe(b.stdout);
    expect(a.stdout).toMatch(/react-native@/);
    expect(a.stdout).toMatch(/next@/);
    // Every copy of the app and every share kit carries the license, the
    // copyright and where the source is (AGPL-3.0 sections 4, 6(e)).
    const src = require('../desktop/source-info.cjs');
    expect(a.stdout).toContain(src.COPYRIGHT_LINE);
    expect(a.stdout).toContain(src.SOURCE_REPOSITORY);
    expect(a.stdout).toMatch(/WITHOUT ANY WARRANTY/);
    const license = readFileSync(resolve(__dirname, '..', '..', '..', 'LICENSE'), 'utf8').replace(/\r\n/g, '\n');
    expect(a.stdout.endsWith(license)).toBe(true);
    expect(a.stdout).not.toMatch(/license has not been chosen/);
    const hint = 'regenerate with: node demos/app/scripts/release-kit.mjs notices --write-repo';
    const committed = readFileSync(resolve(__dirname, '..', 'public', 'NOTICE.txt'), 'utf8').replace(/\r\n/g, '\n');
    if (committed !== a.stdout) throw new Error(`public/NOTICE.txt is stale — ${hint}`);
    const mobile = readFileSync(resolve(__dirname, '..', '..', '..', 'packages', 'mobile', 'src', 'notices.generated.ts'), 'utf8');
    if (!mobile.includes(JSON.stringify(a.stdout))) throw new Error(`mobile notices.generated.ts is stale — ${hint}`);
  });
});

describe('release-kit notes (CHANGELOG.md is the one source)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'demos-notes-'));
  const log = join(dir, 'CHANGELOG.md');
  const notes = (version: string, env: Record<string, string> = {}) => spawnSync(process.execPath,
    [CLI, 'notes', '--version', version, '--changelog', log], { encoding: 'utf8', env: { ...process.env, ...env } });

  it('prints the version section', () => {
    writeFileSync(log, '# What\'s new\n\nIntro.\n\n## 0.2.0 (draft, not released)\n\n- New thing.\n\n## 0.1.9 (1 February 2027)\n\n- Old thing.\n');
    const r = notes('0.2.0', { DEMOS_ALLOW_DRAFT_CHANGELOG: '1' });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('- New thing.\n');
  });

  it('refuses a version with no entry, or one that is not the newest', () => {
    expect(notes('0.2.1', { DEMOS_ALLOW_DRAFT_CHANGELOG: '1' }).stderr).toMatch(/no entry for 0\.2\.1/);
    expect(notes('0.1.9', { DEMOS_ALLOW_DRAFT_CHANGELOG: '1' }).stderr).toMatch(/newest CHANGELOG\.md entry is 0\.2\.0, not 0\.1\.9/);
  });

  it('turns the headline, summary and notice lines into readable notes', () => {
    const meta = ['> Headline: A better week', '> Summary: Two things changed.', '> Also: And a third.', '> Highlight: **One.** Short.',
      '> Notice: Before you update | Save a backup.', '> Record: https://github.com/Worldsquaredev/demOS-releases/releases/tag/v0.2.0'].join('\n');
    writeFileSync(log, `# What's new\n\n## 0.2.0 (draft, not released)\n\n${meta}\n\n**Before you update**\n\n- Save a backup.\n\n## 0.1.9 (1 February 2027)\n\n- Old thing.\n`);
    expect(notes('0.2.0', { DEMOS_ALLOW_DRAFT_CHANGELOG: '1' }).stdout)
      .toBe('**A better week**\n\nTwo things changed. And a third.\n\n**Before you update**\n\n- Save a backup.\n');
    // No full sections: the notices are printed instead, then the provenance note.
    writeFileSync(log, `# What's new\n\n## 0.2.0 (draft, not released)\n\n> Headline: Small fix\n> Summary: One thing.\n> Notice: Before you update | Save a backup.\n> Provenance: Rebuilt from history.\n`);
    expect(notes('0.2.0', { DEMOS_ALLOW_DRAFT_CHANGELOG: '1' }).stdout)
      .toBe('**Small fix**\n\nOne thing.\n\n**Before you update**\n\nSave a backup.\n\n*Rebuilt from history.*\n');
  });

  it('refuses a draft entry unless DEMOS_ALLOW_DRAFT_CHANGELOG=1', () => {
    writeFileSync(log, '# What\'s new\n\n## 0.2.0 (draft, not released)\n\n- New thing.\n');
    const r = notes('0.2.0');
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/still marked "draft, not released"/);
    expect(notes('0.2.0', { DEMOS_ALLOW_DRAFT_CHANGELOG: '1' }).status).toBe(0);
  });

  it('a dated (released) entry is refused while GPOLL_RESET_AT is still the placeholder', () => {
    writeFileSync(log, '# What\'s new\n\n## 0.2.0 (1 March 2027)\n\n> Headline: New\n> Summary: A new thing.\n\n- New thing.\n');
    const placeholder = /export const GPOLL_RESET_PLACEHOLDER = true;/.test(
      readFileSync(resolve(__dirname, '..', '..', 'lib', 'core', 'gpolls.ts'), 'utf8'));
    const r = notes('0.2.0');
    if (placeholder) {
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/GPOLL_RESET_AT is still the placeholder/);
    } else expect(r.status).toBe(0);
  });

  it('refuses a dated (released) entry without a Headline or Summary line', () => {
    writeFileSync(log, '# What\'s new\n\n## 0.2.0 (1 March 2027)\n\n> Summary: A new thing.\n\n- New thing.\n');
    expect(notes('0.2.0').stderr).toMatch(/0\.2\.0 needs a Headline line/);
    writeFileSync(log, '# What\'s new\n\n## 0.2.0 (1 March 2027)\n\n> Headline: New\n\n- New thing.\n');
    expect(notes('0.2.0').stderr).toMatch(/0\.2\.0 needs a Summary line/);
  });

  it('a release-ready CHANGELOG.md (newest entry dated) needs GPOLL_RESET_AT set', () => {
    const repoLog = readFileSync(resolve(__dirname, '..', '..', '..', 'CHANGELOG.md'), 'utf8');
    const newest = /^## \d+\.\d+\.\d+(?: \(([^)]*)\))?/m.exec(repoLog);
    const gp = readFileSync(resolve(__dirname, '..', '..', 'lib', 'core', 'gpolls.ts'), 'utf8');
    if (!/draft/i.test(newest?.[1] ?? '')) expect(gp).toMatch(/export const GPOLL_RESET_PLACEHOLDER = false;/);
  });

  it('the repo CHANGELOG.md has an entry for the app version, newest or under a newer draft', () => {
    const repoLog = readFileSync(resolve(__dirname, '..', '..', '..', 'CHANGELOG.md'), 'utf8');
    const version = JSON.parse(readFileSync(resolve(__dirname, '..', 'package.json'), 'utf8')).version;
    const heads = [...repoLog.matchAll(/^## (\d+\.\d+\.\d+)(?: \(([^)]*)\))?/gm)].map((m) => ({ v: m[1], note: m[2] ?? '' }));
    expect(heads.map((h) => h.v)).toContain(version);
    if (heads[0].v !== version) expect(heads[0].note).toMatch(/draft/);
  });
});

describe('entry-nodes (ADR 085): the starting points a release ships', () => {
  const onion = (c: string) => `http://${c.repeat(56)}.onion`;
  const day = 24 * 60 * 60 * 1000;
  it('keeps recently reachable onion addresses, one per network DID, newest first, steward machines first', () => {
    const dir = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'demos-entry-'));
    try {
      const now = Date.now();
      const a = [
        { origin: onion('a'), did: 'did:ethr:0x1', lastSeen: now - 1 * day },
        { origin: onion('b'), did: 'did:ethr:0x2', lastSeen: now - 3 * day },
        { origin: onion('c'), did: 'did:ethr:0x3', lastSeen: now - 30 * day },
        { origin: onion('d'), did: 'did:ethr:0x4', lastSeen: now, failures: 5 },
        { origin: 'http://192.168.0.26:43180', did: 'did:ethr:0x5', lastSeen: now },
        { origin: onion('e'), did: 'did:ethr:0x6', lastSeen: now, relayOnly: true },
      ];
      const b = [{ origin: onion('f'), did: 'did:ethr:0x2', lastSeen: now - 2 * 60 * 1000 }];
      const fa = require('path').join(dir, 'a.json');
      const fb = require('path').join(dir, 'b.json');
      require('fs').writeFileSync(fa, JSON.stringify(a));
      require('fs').writeFileSync(fb, JSON.stringify(b));
      const r = run('entry-nodes', '--peers', `${fa},${fb}`, '--include', onion('z'));
      expect(r.status).toBe(0);
      expect(JSON.parse(r.stdout)).toEqual([onion('z'), onion('f'), onion('a')]);
      expect(run('entry-nodes').status).not.toBe(0);
    } finally { require('fs').rmSync(dir, { recursive: true, force: true }); }
  });
});
