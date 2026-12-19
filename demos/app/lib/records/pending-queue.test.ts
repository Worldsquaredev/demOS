/** The drain must put each accepted record (via onAccept) BEFORE
 *  validating the next parked one: batching the puts to the end let
 *  two raced same-id roots both validate against a view holding
 *  neither — they then coexisted on that replica while another
 *  replica's sequential ingest resolved them canonically, and every
 *  derivation on top (ballot heads, tallies) diverged. Lab evidence:
 *  replicas disagreed on the counted set of one anonymous removal
 *  ballot id that had two raced versions. */
jest.mock('../../../lib/core/records/engine', () => ({
  validateRecord: jest.fn(),
}));
jest.mock('./server-view', () => ({ serverView: {} }));

import { pendingAdd, pendingDrain, _resetPendingForTests } from './pending-queue';
import { validateRecord } from '../../../lib/core/records/engine';
import type { SignedObject } from '../../../lib/hybrid/storage/types';

const validate = validateRecord as jest.Mock;
const rec = (id: string, cid: string) =>
  ({ cid, data: { type: 'anon-ballot', id }, timestamp: 1 }) as SignedObject<any>;

beforeEach(() => {
  _resetPendingForTests();
  validate.mockReset();
});

test('an accepted record is visible to the next parked record inside one drain', async () => {
  const id = 'poll:p1|removal|0xvoter';
  const winner = rec(id, 'bafkreiawinner');
  const loser = rec(id, 'bafkreizloser');
  const held = new Map<string, string>();
  // Emulate the engine's canonical raced-root check against what the
  // caller has actually stored so far.
  validate.mockImplementation(async (o: SignedObject<any>) =>
    held.get(o.data.id) === undefined ? { ok: true } : { ok: false, reason: 'id-exists' });

  const order: string[] = [];
  pendingAdd(winner);
  pendingAdd(loser);
  validate.mockImplementation(async (o: SignedObject<any>) => {
    order.push(`validate:${o.cid}`);
    return held.get(o.data.id) === undefined ? { ok: true } : { ok: false, reason: 'id-exists' };
  });

  const accepted = await pendingDrain(async (o) => {
    order.push(`accept:${o.cid}`);
    held.set(o.data.id, o.cid);
  });

  expect(accepted.map((o) => o.cid)).toEqual([winner.cid]);
  expect([...held.values()]).toEqual([winner.cid]);
  expect(order).toEqual([
    `validate:${winner.cid}`, `accept:${winner.cid}`, `validate:${loser.cid}`,
  ]);
});
