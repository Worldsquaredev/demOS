/** @jest-environment node */
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

const PIN = 'test-pin-1';
let dir: string;

// Modules read DEMOS_DATA_DIR per call, so a plain import is safe; each
// test suite just gets a fresh directory.
beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'demos-keystore-'));
  process.env.DEMOS_DATA_DIR = dir;
  process.env.DEMOS_KEYSTORE = 'pin-only';
});

afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

import {
  createLocalAccount,
  exportBackup,
  getUnlocked,
  listDevices,
  lock,
  restoreFromBackup,
  status,
  unlock,
  UnlockError,
  UnlockStateSaveError,
} from './keystore';
import hybridStorage from '../hybrid-storage';
import { resolveSigchain } from '../../../lib/core/identity';

describe('device keystore', () => {
  it('starts with no account, creates one, and persists the key file', async () => {
    expect((await status()).hasAccount).toBe(false);
    await createLocalAccount({ displayName: 'Alice', deviceLabel: 'PC', pin: PIN });
    const s = await status();
    expect(s.hasAccount).toBe(true);
    expect(s.unlocked).toBe(true);
    expect(s.accountId).toMatch(/^did:demos:[0-9a-f]{64}$/);
    const kf = JSON.parse(await fs.readFile(path.join(dir, 'device-key.json'), 'utf8'));
    expect(kf.format).toBe('demos-device-key');
    expect(kf.protection).toBe('pin-only');
    // never store raw key material
    expect(JSON.stringify(kf)).not.toContain(getUnlocked()!.device.privateKey.slice(2));
    const mode = (await fs.stat(path.join(dir, 'device-key.json'))).mode & 0o777;
    // Windows has no POSIX modes — the 0o600 write flag applies on real installs.
    expect(mode === 0o600 || (process.platform === 'win32' && mode === 0o666)).toBe(true);
  });

  it('records can be signed and a second account is refused', async () => {
    const signed = await hybridStorage.store({
      type: 'probe',
      id: 'p1',
      authorId: getUnlocked()!.accountId,
    } as any);
    expect(signed.data.chainSeq).toBe(0);
    await expect(
      createLocalAccount({ displayName: 'B', deviceLabel: 'x', pin: PIN }),
    ).rejects.toThrow('account-exists');
  });

  it('lock/unlock roundtrip; wrong PIN counted and locks out', async () => {
    lock();
    expect((await status()).unlocked).toBe(false);
    await expect(unlock('wrong-pin')).rejects.toThrow(UnlockError);
    const u = await unlock(PIN);
    expect(u.accountId).toMatch(/^did:demos:/);
    // force the lockout counter to the edge
    const us = path.join(dir, 'unlock-state.json');
    await fs.writeFile(us, JSON.stringify({ failures: 4 }));
    lock();
    await expect(unlock('nope123')).rejects.toThrow('wrong-pin');
    await expect(unlock(PIN)).rejects.toThrow('locked');
    // clear the lockout for subsequent tests
    await fs.writeFile(us, JSON.stringify({ failures: 0 }));
  });

  it('unlocks after a transient Windows error replacing the unlock state', async () => {
    lock();
    const target = path.join(dir, 'unlock-state.json');
    await fs.writeFile(target, JSON.stringify({ failures: 1 }));
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
    const rename = jest.spyOn(fs, 'rename').mockRejectedValueOnce(Object.assign(new Error('sharing violation'), {
      code: 'EPERM', syscall: 'rename',
    }));
    try {
      await expect(unlock(PIN)).resolves.toMatchObject({ accountId: expect.stringMatching(/^did:demos:/) });
      expect(rename).toHaveBeenCalledTimes(2);
      expect(JSON.parse(await fs.readFile(target, 'utf8'))).toEqual({ failures: 0 });
    } finally {
      rename.mockRestore();
      Object.defineProperty(process, 'platform', platform);
    }
  });

  it('leaves the device locked and reports a save error when replacement fails', async () => {
    lock();
    const target = path.join(dir, 'unlock-state.json');
    const original = JSON.stringify({ failures: 3 });
    await fs.writeFile(target, original);
    const files = (await fs.readdir(dir)).sort();
    const error = Object.assign(new Error('disk full'), { code: 'ENOSPC', syscall: 'rename' });
    const rename = jest.spyOn(fs, 'rename').mockRejectedValueOnce(error);
    try {
      await expect(unlock(PIN)).rejects.toMatchObject({
        name: UnlockStateSaveError.name,
        message: 'unlock-state-save-failed',
        cause: error,
      });
      expect(getUnlocked()).toBeNull();
      expect(await fs.readFile(target, 'utf8')).toBe(original);
      expect((await fs.readdir(dir)).sort()).toEqual(files);
    } finally {
      rename.mockRestore();
      await fs.writeFile(target, JSON.stringify({ failures: 0 }));
    }
  });

  it('exports a backup and lists devices', async () => {
    await unlock(PIN);
    const text = await exportBackup({ pin: PIN, passphrase: 'backup-passphrase-1' });
    const doc = JSON.parse(text);
    expect(doc.format).toBe('demos-backup');
    expect(doc.accountId).toBe(getUnlocked()!.accountId);
    expect((await status()).backupSavedAt).toBeTruthy();
    const devices = await listDevices();
    expect(devices).toHaveLength(1);
    // exporting rotated the recovery key — chain grew by one link
    const state = await resolveSigchain(
      (await hybridStorage.query('sigchain-link', { accountId: getUnlocked()!.accountId })) as any,
    );
    expect(state.headSeq).toBe(1);
  });
});

describe('restoreFromBackup', () => {
  it('restores the same account on a fresh install with two devices', async () => {
    // create + backup in dir A
    const dirA = await fs.mkdtemp(path.join(os.tmpdir(), 'demos-restore-a-'));
    const dirB = await fs.mkdtemp(path.join(os.tmpdir(), 'demos-restore-b-'));
    const saved = process.env.DEMOS_DATA_DIR;
    try {
      process.env.DEMOS_DATA_DIR = dirA;
      await createLocalAccount({ displayName: 'Carol', deviceLabel: 'A', pin: PIN });
      const accountId = getUnlocked()!.accountId;
      const backupText = await exportBackup({ pin: PIN, passphrase: 'backup-passphrase-2' });
      lock();

      process.env.DEMOS_DATA_DIR = dirB;
      expect((await status()).hasAccount).toBe(false);
      await restoreFromBackup({
        fileText: backupText,
        passphrase: 'backup-passphrase-2',
        pin: PIN,
        deviceLabel: 'B',
      });
      const s = await status();
      expect(s.accountId).toBe(accountId);
      expect(s.unlocked).toBe(true);
      const devices = await listDevices();
      expect(devices).toHaveLength(2);
      expect(devices.filter((d) => d.revokedAtSeq === undefined)).toHaveLength(2);
    } finally {
      process.env.DEMOS_DATA_DIR = saved;
      await fs.rm(dirA, { recursive: true, force: true });
      await fs.rm(dirB, { recursive: true, force: true });
    }
  });
});

describe('legacy archive', () => {
  it('moves pre-DID storage files into an archive dir and writes data-format.json', async () => {
    const dirC = await fs.mkdtemp(path.join(os.tmpdir(), 'demos-legacy-'));
    await fs.writeFile(path.join(dirC, 'hybrid-storage.jsonl'), '{"old":1}\n');
    await fs.writeFile(path.join(dirC, 'node-identity.json'), '{"did":"did:ethr:0x0"}');
    const saved = process.env.DEMOS_DATA_DIR;
    try {
      process.env.DEMOS_DATA_DIR = dirC;
      const { deviceBoot } = await import('./keystore');
      await deviceBoot();
      const entries = await fs.readdir(dirC);
      const archive = entries.find((e) => e.startsWith('archive-pre-did-'));
      expect(archive).toBeTruthy();
      const moved = await fs.readdir(path.join(dirC, archive!));
      expect(moved).toContain('hybrid-storage.jsonl');
      expect(moved).toContain('node-identity.json');
      expect(JSON.parse(await fs.readFile(path.join(dirC, 'data-format.json'), 'utf8'))).toEqual({
        v: 2,
      });
      // second boot is a no-op
      await deviceBoot();
      expect((await fs.readdir(dirC)).filter((e) => e.startsWith('archive-pre-did-'))).toHaveLength(1);
    } finally {
      process.env.DEMOS_DATA_DIR = saved;
      await fs.rm(dirC, { recursive: true, force: true });
    }
  });
});
