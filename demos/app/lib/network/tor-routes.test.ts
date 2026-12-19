/** @jest-environment node */
// ADR 085 on the desktop: "Support the network" decides whether this PC
// offers its onion address (peer exchange, invites).
import fs from 'fs';
import os from 'os';
import path from 'path';
import { setSupportsNetwork, supportsNetwork, torSupportOrigin } from './tor-routes';

const ONION = `${'f'.repeat(56)}.onion`;
let data: string; let tor: string;
beforeEach(() => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-support-data-'));
  tor = fs.mkdtempSync(path.join(os.tmpdir(), 'demos-support-tor-'));
  fs.mkdirSync(path.join(tor, 'onion-service'));
  fs.writeFileSync(path.join(tor, 'onion-service', 'hostname'), ONION);
  process.env.DEMOS_DATA_DIR = data;
  process.env.DEMOS_TOR_DIR = tor;
});
afterEach(() => {
  delete process.env.DEMOS_TOR_DIR;
  delete (globalThis as any).__demosTorNode;
  for (const d of [data, tor]) fs.rmSync(d, { recursive: true, force: true });
});

it('on by default; off hides the onion address and restarts Tor without the onion service', () => {
  const calls: boolean[] = [];
  (globalThis as any).__demosTorNode = { setPublish: (p: boolean) => calls.push(p) };
  expect(supportsNetwork()).toBe(true);
  expect(torSupportOrigin()).toBe(`http://${ONION}`);
  setSupportsNetwork(false);
  expect(supportsNetwork()).toBe(false);
  expect(torSupportOrigin()).toBeNull();
  setSupportsNetwork(true);
  expect(torSupportOrigin()).toBe(`http://${ONION}`);
  expect(calls).toEqual([false, true]);
});
