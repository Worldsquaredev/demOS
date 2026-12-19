/** @jest-environment node */
// M4a receipt lookup through the real route: the receipt is the signed
// ballot version's cid; statuses counted / replaced / withdrawn; private
// communities resolve for members only and indistinguishably for
// outsiders; no response ever carries a voter id.
import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import { getServerSession } from 'next-auth/next';
import { GET } from './route';
import { mkTestAccount, asAccount, seedCommunity, sessionFor, type TestAccount } from '../../../test-utils/accounts';
import { writeRecord } from '../../../lib/records/write';
import { serverView } from '../../../lib/records/server-view';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

const DAY = 86400000;
let owner: TestAccount, voter: TestAccount, outsider: TestAccount;
let seq = 0;

beforeAll(async () => {
  owner = await mkTestAccount('vr-owner');
  voter = await mkTestAccount('vr-voter');
  outsider = await mkTestAccount('vr-outsider');
});

const get = (receipt: string) =>
  GET(new Request(`https://example.test/api/votes/verify?receipt=${encodeURIComponent(receipt)}`) as any);
const as = (acct: TestAccount | null) => {
  void jest.mocked(getServerSession).mockResolvedValue(sessionFor(acct));
  if (acct) asAccount(acct);
};
const receiptOf = (signed: any) => signed.cid;

async function openPoll() {
  const id = `vr-poll-${++seq}`;
  const communityId = `vr-c-${seq}`;
  await seedCommunity(owner, communityId, { visibility: 'private', members: [voter] });
  asAccount(owner);
  await writeRecord({
    type: 'poll', id, title: 'Q', options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }],
    pollType: 'SINGLE_CHOICE', minSelections: 1, maxSelections: 1, status: 'PUBLISHED', communityId,
    eligibleVoterIds: [owner.accountId, voter.accountId],
    startDate: new Date(Date.now() - DAY).toISOString(),
    endDate: new Date(Date.now() + DAY).toISOString(),
  });
  return { id, communityId };
}

it('a counted ballot verifies: counted status, log position, no voter id', async () => {
  const { id } = await openPoll();
  asAccount(voter);
  const signed = await writeRecord({ type: 'ballot', id: `${id}|${voter.accountId}`, pollId: id, selections: ['a'] });
  as(voter);
  const res = await get(receiptOf(signed));
  const body = await res.json();
  expect(body.found).toBe(true);
  expect(body.kind).toBe('poll');
  expect(body.status).toBe('counted');
  expect(body.verified).toBe(true);
  expect(body.signatureValid).toBe(true);
  expect(body.optionIds).toEqual(['a']);
  expect(body.summary).toMatch(/counted/);
  expect(JSON.stringify(body)).not.toMatch(/"(authorId|voterId|userId|accountId)":/);
});

it('a changed vote leaves the old receipt replaced and the new one counted', async () => {
  const { id } = await openPoll();
  asAccount(voter);
  const b1 = await writeRecord({ type: 'ballot', id: `${id}|${voter.accountId}`, pollId: id, selections: ['a'] });
  const b2 = await writeRecord({ type: 'ballot', id: `${id}|${voter.accountId}`, pollId: id, selections: ['b'] }, { previousCid: b1.cid });
  as(voter);
  const old = await (await get(receiptOf(b1))).json();
  expect(old.status).toBe('replaced');
  expect(old.verified).toBe(false);
  const cur = await (await get(receiptOf(b2))).json();
  expect(cur.status).toBe('counted');
  expect(cur.optionIds).toEqual(['b']);
});

it('a withdrawn ballot reports withdrawn', async () => {
  const { id } = await openPoll();
  asAccount(voter);
  const b1 = await writeRecord({ type: 'ballot', id: `${id}|${voter.accountId}`, pollId: id, selections: ['a'] });
  await writeRecord({ type: 'ballot', id: `${id}|${voter.accountId}`, pollId: id, withdrawn: true }, { previousCid: b1.cid });
  as(voter);
  const body = await (await get(receiptOf(b1))).json();
  expect(body.status).toBe('withdrawn');
  // This version's own selections are reported — it isn't a withdrawal.
  expect(body.optionIds).toEqual(['a']);
  expect(body.verified).toBe(false);
});

it('an unknown receipt and an outsider on a private ballot get the same not-found', async () => {
  const { id } = await openPoll();
  asAccount(voter);
  const signed = await writeRecord({ type: 'ballot', id: `${id}|${voter.accountId}`, pollId: id, selections: ['a'] });
  const receipt = receiptOf(signed);

  as(outsider);
  const out = await (await get(receipt)).json();
  expect(out.found).toBe(false);
  expect(out.verified).toBe(false);

  as(voter);
  const unknown = await (await get('bafkreinotarealreceiptcid0000000000000000000000000000')).json();
  expect(unknown.found).toBe(false);
  // The member resolves it — privacy is per-caller, not per-record.
  const inside = await (await get(receipt)).json();
  expect(inside.found).toBe(true);
});

it('400s without a receipt param', async () => {
  const res = await GET(new Request('https://example.test/api/votes/verify') as any);
  expect(res.status).toBe(400);
});
