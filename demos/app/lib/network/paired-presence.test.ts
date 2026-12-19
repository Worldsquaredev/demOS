import { makePresenceResponder, samePrivateSubnet } from './paired-presence';
import {
  makePresenceProbe, verifyPresenceReply,
} from '../../../lib/core/records/paired-presence';

const key = 'ab'.repeat(32);
const otherKey = 'cd'.repeat(32);
const now = 1_800_000_000_000;
const ip = '192.168.1.7';

function fixture() {
  const pairing = { key };
  const state = { pairing: null as typeof pairing | null, locked: true, current: true };
  const respond = makePresenceResponder({
    read: async () => state.pairing,
    isLocked: () => state.locked,
    isCurrent: async () => state.current,
    now: () => now,
  });
  return { respond, pairing, state };
}

it('is silent by default and when unlocked or the pairing is revoked', async () => {
  const { respond, pairing, state } = fixture();
  const probe = makePresenceProbe(key, now);
  expect(await respond(probe)).toBeNull();
  state.pairing = pairing;
  state.locked = false;
  expect(await respond(probe)).toBeNull();
  state.locked = true;
  state.current = false;
  expect(await respond(probe)).toBeNull();
});

it('confirms only a fresh paired probe and never returns identity or sync metadata', async () => {
  const { respond, pairing, state } = fixture();
  state.pairing = pairing;
  expect(await respond(makePresenceProbe(otherKey, now))).toBeNull();
  expect(await respond(makePresenceProbe(key, now - 120_000))).toBeNull();
  const probe = makePresenceProbe(key, now);
  const reply = await respond(probe);
  expect(Object.keys(reply ?? {}).sort()).toEqual(['kind', 'mac', 'nonce', 'ts']);
  expect(verifyPresenceReply(key, probe, reply, now)).toBe(true);
  expect(verifyPresenceReply(key, makePresenceProbe(key, now), reply, now)).toBe(false);
  expect(verifyPresenceReply(otherKey, probe, reply, now)).toBe(false);
  expect(await respond(probe)).toBeNull();
});

it('does not reply after opt-out while a probe is being checked', async () => {
  const pairing = { key };
  let active: typeof pairing | null = pairing;
  const respond = makePresenceResponder({
    read: async () => active,
    isLocked: () => true,
    isCurrent: async () => { active = null; return true; },
    now: () => now,
  });
  expect(await respond(makePresenceProbe(key, now))).toBeNull();
});

it('only recognizes private addresses on the same local subnet', () => {
  expect(samePrivateSubnet(ip, '192.168.1.89', '255.255.255.0')).toBe(true);
  expect(samePrivateSubnet(ip, '192.168.2.89', '255.255.255.0')).toBe(false);
  expect(samePrivateSubnet('203.0.113.5', '203.0.113.8', '255.255.255.0')).toBe(false);
  expect(samePrivateSubnet('192.168.1.255', ip, '255.255.255.0')).toBe(false);
});
