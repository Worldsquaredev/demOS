/**
 * ADR 085 on the desktop: the onion address this node supports the network
 * on. Tor runs in the launcher (desktop/tor-node.cjs), which sets
 * DEMOS_TOR_DIR. The address is passed along by peer exchange under the
 * account-free network key (network-key.ts), never in an account-signed
 * record, so it says nothing about who runs this device.
 */
import fs from 'fs';
import path from 'path';

/** "Support the network" (app-data network-support.json; on by default). */
export function supportsNetwork(): boolean {
  try {
    const file = path.join(process.env.DEMOS_DATA_DIR || '.data', 'network-support.json');
    return JSON.parse(fs.readFileSync(file, 'utf8')).support !== false;
  } catch { return true; }
}

export function setSupportsNetwork(support: boolean): void {
  const dir = process.env.DEMOS_DATA_DIR || '.data';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'network-support.json'), JSON.stringify({ support }));
  (globalThis as { __demosTorNode?: { setPublish(p: boolean): void } }).__demosTorNode?.setPublish(support);
}

export function torSupportOrigin(): string | null {
  const dir = process.env.DEMOS_TOR_DIR;
  if (!dir || !supportsNetwork()) return null;
  try {
    const host = fs.readFileSync(path.join(dir, 'onion-service', 'hostname'), 'utf8').trim();
    return /^[a-z2-7]{56}\.onion$/.test(host) ? `http://${host}` : null;
  } catch { return null; }
}
