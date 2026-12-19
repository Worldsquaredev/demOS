/** @jest-environment node */
import {
  BackupError,
  checkBackupPassphrase,
  createAccount,
  createBackup,
  openBackup,
} from './index';
import { generatePrivateKey } from 'viem/accounts';

const FAST = { N: 2 ** 10 };
const PASS = 'a-long-enough-passphrase';

async function makePayload() {
  const { accountId, genesis } = await createAccount({
    label: 'laptop',
    platform: 'windows',
    now: new Date('2026-01-01T00:00:00.000Z'),
  });
  return {
    accountId,
    recoveryPrivateKey: generatePrivateKey(),
    links: [genesis],
    displayName: 'Test User',
    createdAt: '2026-01-02T00:00:00.000Z',
  };
}

describe('backup', () => {
  it('checkBackupPassphrase enforces min 12 chars', () => {
    expect(checkBackupPassphrase('short')).toBe(false);
    expect(checkBackupPassphrase('123456789012')).toBe(true);
  });

  it('round-trips a backup', async () => {
    const payload = await makePayload();
    const text = await createBackup(payload, PASS, FAST);
    const doc = JSON.parse(text);
    expect(doc.format).toBe('demos-backup');
    expect(doc.v).toBe(1);
    expect(doc.accountId).toBe(payload.accountId);
    expect(doc.createdAt).toBe(payload.createdAt);
    const opened = await openBackup(text, PASS);
    expect(opened.accountId).toBe(payload.accountId);
    expect(opened.recoveryPrivateKey).toBe(payload.recoveryPrivateKey);
    expect(opened.displayName).toBe(payload.displayName);
    expect(opened.links).toEqual(payload.links);
  });

  it('round-trips peer hints inside the encrypted payload', async () => {
    const payload = { ...(await makePayload()), peers: ['http://192.168.0.26:3162', 'https://peer.example'] };
    const opened = await openBackup(await createBackup(payload, PASS, FAST), PASS);
    expect(opened.peers).toEqual(payload.peers);
  });

  it('keeps backups without peer hints valid', async () => {
    const opened = await openBackup(await createBackup(await makePayload(), PASS, FAST), PASS);
    expect(opened.peers).toBeUndefined();
  });

  it('round-trips the poll secret inside the encrypted payload (ADR 046)', async () => {
    const pollSecret = 'ab'.repeat(32);
    const payload = { ...(await makePayload()), pollSecret };
    const opened = await openBackup(await createBackup(payload, PASS, FAST), PASS);
    expect(opened.pollSecret).toBe(pollSecret);
  });

  it('keeps backups without a poll secret valid', async () => {
    const opened = await openBackup(await createBackup(await makePayload(), PASS, FAST), PASS);
    expect(opened.pollSecret).toBeUndefined();
  });

  it('drops a malformed poll secret instead of failing the restore', async () => {
    for (const pollSecret of ['not-hex', 'ab', 'zz'.repeat(32), 12345]) {
      const payload = { ...(await makePayload()), pollSecret: pollSecret as string };
      const opened = await openBackup(await createBackup(payload, PASS, FAST), PASS);
      expect(opened.pollSecret).toBeUndefined();
      expect(opened.accountId).toBe(payload.accountId); // restore still succeeded
    }
  });

  it('drops invalid peer hints and caps at five', async () => {
    const peers = [
      'not-a-url', 'ftp://peer.example', 'http://ok1.test:1', 'http://ok2.test',
      'http://ok3.test', 'http://ok4.test', 'http://ok5.test', 'http://ok6.test',
      'http://user:pw@bad.test', 'https://has-path.test/x', '',
    ];
    const opened = await openBackup(await createBackup({ ...(await makePayload()), peers }, PASS, FAST), PASS);
    expect(opened.peers).toEqual(['http://ok1.test:1', 'http://ok2.test', 'http://ok3.test', 'http://ok4.test', 'http://ok5.test']);
  });

  it('wrong passphrase throws wrong-passphrase', async () => {
    const text = await createBackup(await makePayload(), PASS, FAST);
    await expect(openBackup(text, PASS + 'x')).rejects.toThrow('wrong-passphrase');
    await expect(openBackup(text, PASS + 'x')).rejects.toBeInstanceOf(BackupError);
  });

  it('weak passphrase is rejected on create', async () => {
    await expect(createBackup(await makePayload(), 'short', FAST)).rejects.toThrow(
      'weak-passphrase',
    );
  });

  it('tampered ciphertext fails', async () => {
    const text = await createBackup(await makePayload(), PASS, FAST);
    const doc = JSON.parse(text);
    // Flip the first byte — 'ff'+slice(2) was a no-op tamper whenever
    // the ciphertext happened to start with 0xff (a ~1/256 flake).
    const b0 = parseInt(doc.ciphertext.slice(0, 2), 16) ^ 0xff;
    doc.ciphertext = b0.toString(16).padStart(2, '0') + doc.ciphertext.slice(2);
    await expect(openBackup(JSON.stringify(doc), PASS)).rejects.toThrow('wrong-passphrase');
  });

  it('tampered cleartext header (accountId) fails authentication', async () => {
    const text = await createBackup(await makePayload(), PASS, FAST);
    const doc = JSON.parse(text);
    doc.accountId = 'did:demos:' + '0'.repeat(64);
    await expect(openBackup(JSON.stringify(doc), PASS)).rejects.toThrow('wrong-passphrase');
  });

  it('corrupt and unsupported inputs', async () => {
    await expect(openBackup('not json', PASS)).rejects.toThrow('corrupt');
    const text = await createBackup(await makePayload(), PASS, FAST);
    const doc = JSON.parse(text);
    doc.v = 99;
    await expect(openBackup(JSON.stringify(doc), PASS)).rejects.toThrow('unsupported');
  });
});
