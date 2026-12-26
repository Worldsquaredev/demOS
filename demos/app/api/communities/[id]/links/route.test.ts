/** @jest-environment node */
// Exterior comms links through the real route, storage, engine and duty.
import { describe, it, expect, beforeAll, jest } from '@jest/globals';
import { getServerSession } from 'next-auth/next';
import { POST } from './route';
import { GET } from '../route';
import { mkTestAccount, asAccount, seedCommunity, sessionFor, type TestAccount } from '../../../../test-utils/accounts';
import { writeRecord } from '../../../../lib/records/write';
import { serverView } from '../../../../lib/records/server-view';
import { runVotingDuty } from '../../../../lib/voting/duty';
import { communityLinks } from '../../../../../lib/core/governance/links';
import { stagePollId } from '../../../../../lib/core/governance/flow';
import { NEW_COMMUNITY_RULES } from '../../../../../lib/core/records/rules';
import * as views from '../../../../../lib/core/records/views';

jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/api/auth/[...nextauth]/route', () => ({ authOptions: {} }));

const SLACK = 'https://maple.slack.com';
const WINDOW_PASSED = 30 * 86_400_000;

let owner: TestAccount, member: TestAccount, outsider: TestAccount;
beforeAll(async () => {
  owner = await mkTestAccount('links-owner');
  member = await mkTestAccount('links-member');
  outsider = await mkTestAccount('links-outsider');
});

async function community(id: string, rules?: object, visibility: 'public' | 'private' = 'public') {
  await seedCommunity(owner, id, { visibility, members: [member] });
  asAccount(owner);
  if (rules) {
    const head = await serverView.head('community', id);
    await writeRecord({ ...head!.data, rules }, { previousCid: head!.cid });
  }
}

function postLinks(id: string, init: RequestInit, who: TestAccount = owner) {
  asAccount(who);
  jest.mocked(getServerSession).mockResolvedValue(sessionFor(who) as any);
  return POST(new Request('https://example.test', { method: 'POST', ...init }),
    { params: Promise.resolve({ id }) });
}

function propose(id: string, body: unknown, who: TestAccount = owner) {
  return postLinks(id, { body: JSON.stringify(body) }, who);
}

describe.each([
  ['a new community', 'links-new', NEW_COMMUNITY_RULES],
  ['a classic community', 'links-classic', undefined],
])('a link change in %s', (_label, id, rules) => {
  it('is decided by consent and appears only once adopted', async () => {
    await community(id, rules as any);
    const res = await propose(id, { set: [{ url: SLACK }] });
    expect(res.status).toBe(201);
    const { id: proposalId } = await res.json();

    // A classic book keeps its own second bar before anything is decided.
    if (!rules) {
      asAccount(member);
      await writeRecord({ type: 'second', id: `${proposalId}|${member.accountId}`, proposalId, active: true });
    }
    const now = Date.now();
    expect(await communityLinks(serverView, id, now)).toMatchObject({ links: [], pending: [{ proposalId }] });

    asAccount(owner);
    await runVotingDuty(now);
    const poll = await serverView.head('poll', stagePollId(proposalId, 'consent', 1));
    expect(poll?.data.pollType).toBe('CONSENT');
    expect(await communityLinks(serverView, id, now)).toMatchObject({ links: [] });

    expect(await communityLinks(serverView, id, now + WINDOW_PASSED))
      .toEqual({ links: [{ url: SLACK }], pending: [] });
  });
});

describe('who can propose, and what', () => {
  beforeAll(() => community('links-guard', NEW_COMMUNITY_RULES, 'private'));

  it('refuses a non-member', async () => {
    expect((await propose('links-guard', { set: [{ url: SLACK }] }, outsider)).status).toBe(403);
  });

  it('refuses new link proposals in an archived community', async () => {
    const id = 'links-archived';
    await community(id, NEW_COMMUNITY_RULES);
    await writeRecord({
      type: 'proposal', id: 'archive-links', communityId: id, title: 'Archive the group',
      status: 'published', ruleChange: { archived: true },
    });
    const real = views.effectiveRules;
    const rules = jest.spyOn(views, 'effectiveRules').mockImplementation(async (v, cid, at) => ({
      ...(await real(v, cid, at)), archived: cid === id,
    }));
    try {
      const res = await propose(id, { set: [{ url: SLACK }] });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'This community is closed' });
      expect(await communityLinks(serverView, id)).toEqual({ links: [], pending: [] });
    } finally {
      rules.mockRestore();
    }
  });

  it.each([
    ['a script address', { set: [{ url: 'javascript:alert(1)' }] }],
    ['plain http', { set: [{ url: 'http://maple.slack.com' }] }],
    ['embedded credentials', { set: [{ url: 'https://a:b@maple.slack.com' }] }],
    ['an empty change', {}],
    ['removing a link that is not there', { remove: [SLACK] }],
  ])('refuses %s', async (_label, body) => {
    expect((await propose('links-guard', body)).status).toBe(400);
  });

  it('rejects a declared body over 16 KiB before reading it', async () => {
    const res = await postLinks('links-guard', {
      headers: { 'Content-Length': String(16 * 1024 + 1) }, body: '{',
    });
    expect(res.status).toBe(413);
  });

  it('rejects streamed bytes over 16 KiB without a Content-Length', async () => {
    const cancel = jest.fn();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(16 * 1024));
        controller.enqueue(new Uint8Array(1));
      },
      cancel() { cancel(); },
    });
    const init = { body, duplex: 'half' };
    expect((await postLinks('links-guard', init)).status).toBe(413);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('rejects malformed JSON', async () => {
    const res = await postLinks('links-guard', { body: '{' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Malformed body' });
  });

  it('is enforced by the engine, not only the route', async () => {
    asAccount(owner);
    await expect(writeRecord({
      type: 'proposal', id: 'links-forged', title: 't', communityId: 'links-guard', status: 'published',
      linksChange: { set: [{ url: 'javascript:alert(1)' }] },
    })).rejects.toThrow('bad-links');
  });

  it('never gives the Global community links', async () => {
    asAccount(owner);
    expect((await propose('global', { set: [{ url: SLACK }] })).status).toBe(404);
    await expect(writeRecord({
      type: 'proposal', id: 'links-global', title: 't', communityId: 'global', status: 'published',
      linksChange: { set: [{ url: SLACK }] },
    })).rejects.toThrow('bad-links');
    jest.mocked(getServerSession).mockResolvedValue(sessionFor(owner) as any);
    const res = await GET(new Request('https://example.test'), { params: Promise.resolve({ id: 'global' }) });
    expect((await res.json()).links).toBeUndefined();
  });

  it('refuses a description that hides what would change', async () => {
    asAccount(owner);
    await expect(writeRecord({
      type: 'proposal', id: 'links-misleading', title: 't', communityId: 'links-guard', status: 'published',
      description: 'Just tidying up', linksChange: { set: [{ url: SLACK }] },
    })).rejects.toThrow('bad-links');
  });

  it('refuses a vote opened by hand on a link change, even in a classic community', async () => {
    await community('links-hand');
    const { id: proposalId } = await (await propose('links-hand', { set: [{ url: SLACK }] })).json();
    await expect(writeRecord({
      type: 'poll', id: 'links-hand-poll', communityId: 'links-hand', proposalId, title: 't',
      pollType: 'SINGLE_CHOICE', status: 'PUBLISHED', anonymous: true, finality: 'sealed',
      options: [{ id: 'f', text: 'For' }, { id: 'a', text: 'Against' }],
      eligibleVoterIds: [owner.accountId],
    })).rejects.toThrow('stage-required');
  });

  it('keeps a private community’s links from outsiders', async () => {
    const read = async (who: TestAccount) => {
      jest.mocked(getServerSession).mockResolvedValue(sessionFor(who) as any);
      return (await GET(new Request('https://example.test'), { params: Promise.resolve({ id: 'links-guard' }) })).json();
    };
    expect((await read(member)).links).toEqual({ links: [], pending: expect.any(Array) });
    expect((await read(outsider)).links).toBeUndefined();
  });
});
