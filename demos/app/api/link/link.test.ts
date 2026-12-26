/** @jest-environment node */
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import { NextRequest } from 'next/server';
import { POST as requestPOST } from './request/route';
import { GET as statusGET } from './status/route';
import { POST as completePOST } from './complete/route';
import { POST as approvePOST } from './approve/route';
import { GET as uiStatusGET } from './ui-status/route';
jest.mock('next-auth/next', () => ({
  getServerSession: jest.fn(async () => ({ user: { id: 'did:demos:test' } })),
}));
import { startSession, endSession } from '../../lib/device/link-session';
import { linkMac, generateDeviceKey, createAccount } from '../../../lib/core/identity';
import { privateKeyToAccount } from 'viem/accounts';

const lan = (method: string, path: string, body?: unknown) =>
  new NextRequest(`http://192.168.1.5:43180${path}`, {
    method,
    headers: { 'x-demos-lan': '1', 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
const noLan = (method: string, path: string, body?: unknown) =>
  new NextRequest(`http://127.0.0.1:3150${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });

beforeEach(() => endSession());
afterEach(() => endSession());

async function macBody(secret: string, body: Record<string, unknown>) {
  return { ...body, mac: linkMac(secret, body) };
}

describe('link LAN routes', () => {
  it('rejects requests without x-demos-lan', async () => {
    const s = startSession('add-phone');
    const res = await requestPOST(noLan('POST', '/api/link/request', {}));
    expect(res.status).toBe(403);
    const res2 = await statusGET(noLan('GET', '/api/link/status?nonce=x'));
    expect(res2.status).toBe(403);
  });

  it('rejects when no live session', async () => {
    const res = await requestPOST(lan('POST', '/api/link/request', {}));
    expect(res.status).toBe(404);
  });

  it('rejects a bad MAC', async () => {
    const s = startSession('add-phone');
    const res = await requestPOST(
      lan('POST', '/api/link/request', { deviceAddress: '0x' + 'a'.repeat(40), mac: '0'.repeat(64) }),
    );
    expect(res.status).toBe(403);
  });

  it('add-phone: rejects wrongly typed or oversized fields', async () => {
    const s = startSession('add-phone');
    const good = { deviceAddress: generateDeviceKey().address, label: 'P', platform: 'android', nonce: 'n', sig: '0x1' };
    for (const patch of [{ label: 5 }, { nonce: 'n'.repeat(129) }, { deviceAddress: [good.deviceAddress] }, { sig: {} }]) {
      const res = await requestPOST(lan('POST', '/api/link/request', await macBody(s.secret, { ...good, ...patch })));
      expect(res.status).toBe(400);
    }
  });

  it('join-from-phone: rejects an oversized chain', async () => {
    const s = startSession('join-from-phone');
    const body = await macBody(s.secret, { links: Array(1001).fill({}), profile: null, displayName: 'D' });
    expect((await completePOST(lan('POST', '/api/link/complete', body))).status).toBe(400);
  });

  it('add-phone: accepts a signed request once, rejects replay', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'demos-link-'));
    process.env.DEMOS_DATA_DIR = dir;
    process.env.DEMOS_KEYSTORE = 'pin-only';
    const { createLocalAccount, getUnlocked } = await import('../../lib/device/keystore');
    await createLocalAccount({ displayName: 'D', deviceLabel: 'PC', pin: 'pin1234' });

    const s = startSession('add-phone');
    const phone = generateDeviceKey();
    const nonce = 'n-' + Date.now();
    const sig = await privateKeyToAccount(phone.privateKey).signMessage({
      message: `demos-link-request:${phone.address}:${nonce}`,
    });
    const body = await macBody(s.secret, {
      deviceAddress: phone.address,
      label: 'Pixel',
      platform: 'android',
      nonce,
      sig,
    });
    const res = await requestPOST(lan('POST', '/api/link/request', body));
    expect(res.status).toBe(200);
    // replay refused
    const res2 = await requestPOST(lan('POST', '/api/link/request', body));
    expect(res2.status).toBe(409);
    // status: pending then unknown-nonce
    const st = await statusGET(lan('GET', `/api/link/status?nonce=${nonce}`));
    expect(st.status).toBe(200);
    expect((await st.json()).state).toBe('pending');
    const bad = await statusGET(lan('GET', '/api/link/status?nonce=other'));
    expect(bad.status).toBe(404);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('add-phone: approve adds the device and the bundle becomes collectable', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'demos-link2-'));
    process.env.DEMOS_DATA_DIR = dir;
    process.env.DEMOS_KEYSTORE = 'pin-only';
    const { createLocalAccount, getUnlocked, listDevices } = await import('../../lib/device/keystore');
    await createLocalAccount({ displayName: 'D2', deviceLabel: 'PC', pin: 'pin1234' });

    const s = startSession('add-phone');
    const phone = generateDeviceKey();
    const nonce = 'n2';
    const sig = await privateKeyToAccount(phone.privateKey).signMessage({
      message: `demos-link-request:${phone.address}:${nonce}`,
    });
    await requestPOST(
      lan('POST', '/api/link/request', await macBody(s.secret, {
        deviceAddress: phone.address, label: 'P', platform: 'android', nonce, sig,
      })),
    );
    // wrong pin → 403
    const wrong = await approvePOST(
      new NextRequest('http://127.0.0.1/api/link/approve', { method: 'POST', body: JSON.stringify({ pin: 'nope99' }) }),
    );
    if(wrong.status!==403)console.log('wrong-pin err:',await wrong.json());
    expect(wrong.status).toBe(403);
    const ok = await approvePOST(
      new NextRequest('http://127.0.0.1/api/link/approve', { method: 'POST', body: JSON.stringify({ pin: 'pin1234' }) }),
    );
    expect(ok.status).toBe(200);
    const devices = await listDevices();
    expect(devices).toHaveLength(2);
    const st = await statusGET(lan('GET', `/api/link/status?nonce=${nonce}`));
    const json = await st.json();
    expect(json.state).toBe('approved');
    expect(json.links.length).toBeGreaterThanOrEqual(2);
    // MAC over the response verifies
    const { verifyLinkMac } = await import('../../../lib/core/identity');
    expect(verifyLinkMac(s.secret, json)).toBe(true);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('join-from-phone: request returns the desktop entry; complete finalizes', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'demos-link3-'));
    process.env.DEMOS_DATA_DIR = dir;
    process.env.DEMOS_KEYSTORE = 'pin-only';
    const { status } = await import('../../lib/device/keystore');
    expect((await status()).hasAccount).toBe(false);

    const desktop = generateDeviceKey();
    const s = startSession('join-from-phone', {
      pendingDevice: { privateKey: desktop.privateKey, address: desktop.address },
      pendingPin: 'deskpin1',
    });
    // phone asks for the desktop's entry
    const req = await requestPOST(
      lan('POST', '/api/link/request', await macBody(s.secret, { mode: 'join-from-phone', nonce: 'x' })),
    );
    const entry = await req.json();
    expect(entry.deviceAddress).toBe(desktop.address);

    // phone-side chain: genesis for a different account + addDevice(desktop)
    const { createAccount: mkAccount, addDevice, resolveSigchain } = await import('../../../lib/core/identity');
    const phoneKey = generateDeviceKey();
    const acc = await mkAccount({ label: 'phone', platform: 'android' });
    const st1 = await resolveSigchain([acc.genesis]);
    const add = await addDevice(st1, phoneKey === acc.device ? acc.device : acc.device, {
      address: desktop.address,
      label: 'Windows PC',
      platform: 'windows',
    });
    const complete = await completePOST(
      lan('POST', '/api/link/complete', await macBody(s.secret, {
        links: [acc.genesis, add],
        profile: null,
        displayName: 'Mobile User',
      })),
    );
    if (complete.status!==200) console.log('complete err:',await complete.json());
    expect(complete.status).toBe(200);
    const st2 = await status();
    expect(st2.hasAccount).toBe(true);
    expect(st2.unlocked).toBe(true);
    expect(st2.accountId).toBe(acc.accountId);
    // session is consumed
    const again = await completePOST(
      lan('POST', '/api/link/complete', await macBody(s.secret, { links: [acc.genesis, add], displayName: 'x' })),
    );
    expect(again.status).toBe(404);
    await fs.rm(dir, { recursive: true, force: true });
  });
});
