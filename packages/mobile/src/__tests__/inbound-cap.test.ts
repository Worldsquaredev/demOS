/** ADR 046: inbound gpoll-answers charge the shared 'inbound:*' budget —
 *  once it's spent the node answers 'peer-budget' (transient). */
jest.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null, EventEmitter: class {} }));
jest.mock('@react-native-async-storage/async-storage', () => {
  const m = new Map<string, string>();
  return { __esModule: true, default: {
    getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); },
    removeItem: async (k: string) => { m.delete(k); }, getAllKeys: async () => [...m.keys()],
    multiRemove: async (ks: string[]) => { for (const k of ks) m.delete(k); },
  } };
});
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {} }));
jest.mock('expo-local-authentication', () => ({ hasHardwareAsync: async () => false, isEnrolledAsync: async () => false }));
jest.mock('../node/voting-duty', () => ({ startVotingDuty: () => null }));
// The inbound budget is exhausted — ingest must refuse cheaply.
jest.mock('../vendor/core/records/verify-budget', () => ({
  createVerifyBudget: (o?: { maxFailures?: number }) => ({
    allowed: (s: string) => !(o?.maxFailures === 500 && s === 'inbound:*'),
    noteFailure: () => {},
  }),
}));

import { GPOLL_RESET_AT } from '../vendor/core/gpolls';
import { ingest } from '../node/node';

it('gpoll-answer with inbound:true is refused once the inbound budget is spent', async () => {
  // Stamped after the 0.1.6 global poll restart (ADR 077).
  const forged: any = { cid: 'x1', data: { type: 'gpoll-answer', pollId: 'gpoll-01', tag: 't', choice: 0, seq: 1 },
    timestamp: GPOLL_RESET_AT + 1, vectorClock: {}, signature: '0x' + 'aa'.repeat(65) };
  await expect(ingest(forged, { inbound: true })).resolves.toBe('peer-budget');
  // A pulled answer (no source/inbound) is unaffected by the inbound cap.
  await expect(ingest(forged, {})).resolves.not.toBe('peer-budget');
});
