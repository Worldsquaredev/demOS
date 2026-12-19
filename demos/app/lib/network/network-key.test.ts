/** ADR 085: the desktop's account-free network key and where it is used. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { networkSigner, identityFor, cameThroughTor, isOnionUrl } from './network-key';

const ONION = `${'e'.repeat(56)}.onion`;
const req = (host: string) => ({ url: 'http://127.0.0.1:43179/api/storage/sync', headers: { get: (k: string) => (k === 'host' ? host : null) } }) as any;

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-netkey-'));
  process.env.DEMOS_DATA_DIR = dir;
  (globalThis as any).__demosNetworkKey = {};
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

it('is created once, kept in app data, and stays the same', () => {
  const a = networkSigner();
  expect(a.did).toMatch(/^did:ethr:0x[0-9a-f]{40}$/);
  (globalThis as any).__demosNetworkKey = {};
  expect(networkSigner().did).toBe(a.did);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'network-key.json'), 'utf8'));
  expect(saved.privateKey).toMatch(/^0x[0-9a-f]{64}$/i);
});

it('answers requests that came through the onion address with the network key, others as before', () => {
  const device = { privateKey: '0x' + '1'.repeat(64), did: 'did:ethr:0xdevice' };
  expect(cameThroughTor(req(ONION))).toBe(true);
  expect(identityFor(req(ONION), device)?.did).toBe(networkSigner().did);
  expect(cameThroughTor(req('192.168.0.26:43180'))).toBe(false);
  expect(identityFor(req('192.168.0.26:43180'), device)).toBe(device);
});

it('recognises onion URLs only', () => {
  expect(isOnionUrl(`http://${ONION}/api/storage/sync`)).toBe(true);
  expect(isOnionUrl('http://192.168.0.26:43180/api/storage/sync')).toBe(false);
  expect(isOnionUrl('https://onion.example.org/')).toBe(false);
});
