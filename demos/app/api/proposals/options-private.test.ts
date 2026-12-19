/** @jest-environment node */
// A proposal with options in a private consent community, through the real
// route, storage and engine (owner's PC, 2026-12-19: "bad-options").
import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import { getServerSession } from 'next-auth/next';
import { POST } from './route';
import { mkTestAccount, asAccount, seedCommunity, sessionFor, type TestAccount } from '../../test-utils/accounts';
import { writeRecord } from '../../lib/records/write';
import { serverView } from '../../lib/records/server-view';
import { NEW_COMMUNITY_RULES } from '../../../lib/core/records/rules';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));

let owner: TestAccount, member: TestAccount;
beforeAll(async () => {
  owner = await mkTestAccount('opts-owner');
  member = await mkTestAccount('opts-member');
});
const req = (body: unknown) => new Request('https://example.test/api/proposals', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

describe.each(['private', 'public'])('options in a %s consent community', (visibility) => {
  it('saves the proposal', async () => {
    const communityId = `opts-${visibility}`;
    await seedCommunity(owner, communityId, { visibility: visibility as any, members: [member] });
    asAccount(owner);
    // A consent rulebook, as the owner's group has (new-community defaults).
    const head = await serverView.head('community', communityId);
    await writeRecord({ ...head!.data, rules: { ...NEW_COMMUNITY_RULES, decisionMethod: 'consent' } }, { previousCid: head!.cid });
    const { effectiveRules } = await import('../../../lib/core/records/views');
    expect((await effectiveRules(serverView, communityId, Date.now())).decisionMethod).toBe('consent');
    jest.mocked(getServerSession).mockResolvedValue(sessionFor(owner) as any);
    const res = await POST(req({
      title: 'Pick a venue', description: 'd', communityId,
      sections: [{ id: 's1', title: 'S', content: 'text', order: 0 }],
      options: ['Hall', 'Park'],
    }) as any);
    const body = await res.json().catch(() => ({}));
    expect([res.status, body.error]).toEqual([201, undefined]);
  });
});

describe('options where the community votes For or Against', () => {
  it.each([['a classic community', 'opts-classic'], ['Global', 'global']])('in %s: a clear 400, nothing written', async (_label, communityId) => {
    if (communityId !== 'global') await seedCommunity(owner, communityId, { members: [member] });
    asAccount(owner);
    jest.mocked(getServerSession).mockResolvedValue(sessionFor(owner) as any);
    const res = await POST(req({
      title: 'Pick a venue', communityId, sections: [{ id: 's1', title: 'S', content: 'text', order: 0 }],
      options: ['Hall', 'Park'],
    }) as any);
    expect(res.status).toBe(400);
    expect(await res.text()).toMatch(/only available in communities that decide by consent or majority/);
    const { proposalStorage } = await import('@/lib/hybrid-storage-proposal');
    expect((await proposalStorage.getForUser(owner.accountId) as any[]).some((p) => p.title === 'Pick a venue' && p.communityId === communityId)).toBe(false);
  });
});
