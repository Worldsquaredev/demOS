/**
 * M5a product data layer — Jest coverage over the real node:
 * community create/list/detail/join (+ invite-required and name-taken),
 * proposal list/get/read-gating, draft-poll visibility, and comments.
 * Every write goes through writeRecord — no optOutOfEngine anywhere.
 */
import type { SignedObject } from '../vendor/hybrid/storage/types';
import { createAccount, type DeviceKey } from '../vendor/core/identity';
import { _setUnlockedForTests } from '../node/account';
import { _storage, ingest } from '../node/node';
import { writeRecord, RecordRejected } from '../node/write';
import {
  listCommunities, getCommunity, joinCommunity, createCommunity,
  listProposals, getProposal, listVotes, getVote, listComments,
  createProposal, editProposal, proposalHistory, secondProposal,
  inviteCollaborator, answerCollaboratorInvite, revokeCollaborator,
  addAttachment, addComment, deleteComment, ApiError,
  castAnonVote, changeVote, withdrawMyVote, getMyAnonVote, verifyMyReceipt,
} from '../node/api';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { addLocalAttachment, attachmentExtension, shareLocalAttachment } from '../node/attachment-files';
import { restoreProposalRevision } from '../node/api/proposals';
import { updateElectionDetails } from '../node/api/elections';
import { createPublicTag, tagCatalog } from '../node/api/tags';
import { richTextToPlain } from '../vendor/core/rich-text';
import { createPoll, publishPoll, castAccountVote, getAccountBallot, advancePoll, openProposalVote } from '../node/api/votes';
import { delivery } from '../node/api/delivery';
import { createElection, nominateForElection, approveNominee, scheduleElection, electionManagement, updateElectionWindow, cancelElection } from '../node/api/elections';
import { homeContent } from '../node/api/home';
import { myProfile, saveProfile, leaveCommunity, updateCommunity, communityInvites, setCommunityInvite, proposeRuleChange,
  communityResources, saveCommunityResource } from '../node/api/workspace';
import { setCommunityMuted } from '../node/api/mutes';
import { resolveCommunityRules } from '../vendor/core/records/rules';
import { _addCandidateForTests } from '../node/node';
import { runVotingDuty, setDutyTimingsForTests } from '../node/voting-duty';
import { getVoteSecrets } from '../node/secrets';
import { clearRelayKeyCache } from '../node/relay';
import { issueCommunityKey } from '../node/envelopes';
import { nodeView } from '../node/node-view';
import { relayPubKey } from '../vendor/core/relay/onion';
import { pubKeyToAddress } from '../vendor/core/records/sealed';
import { bytesToHex, randomBytes } from '@noble/hashes/utils';

/* ------------------------------ mocks ------------------------------ */
jest.mock('@react-native-async-storage/async-storage', () => {
  const m = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: async (k: string) => m.get(k) ?? null,
      setItem: async (k: string, v: string) => { m.set(k, v); },
      removeItem: async (k: string) => { m.delete(k); },
      getAllKeys: async () => [...m.keys()],
      multiRemove: async (ks: string[]) => { for (const k of ks) m.delete(k); },
      __map: m,
    },
  };
});
jest.mock('expo-file-system/legacy', () => {
  const files = new Map<string, string>();
  return { __files: files, documentDirectory: 'file:///test/', EncodingType: { Base64: 'base64' },
    getInfoAsync: jest.fn(async (uri: string) => files.has(uri) ? { exists: true, isDirectory: false, size: Buffer.from(files.get(uri)!, 'base64').length } : { exists: false }),
    readAsStringAsync: jest.fn(async (uri: string) => files.get(uri)),
    writeAsStringAsync: jest.fn(async (uri: string, data: string) => { files.set(uri, data); }),
    makeDirectoryAsync: jest.fn(async () => {}),
    deleteAsync: jest.fn(async (uri: string) => { files.delete(uri); }),
  };
});
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(async () => true), shareAsync: jest.fn(async () => {}) }));
jest.mock('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
}));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: async () => false,
  isEnrolledAsync: async () => false,
}));

interface Acct { accountId: string; device: DeviceKey }
async function mkAcct(label: string): Promise<Acct> {
  const { accountId, device, genesis } = await createAccount({ label, platform: 'android' });
  await _storage.put(genesis as unknown as SignedObject<any>);
  return { accountId, device };
}
const asAccount = (a: Acct) =>
  _setUnlockedForTests({ device: a.device, accountId: a.accountId, displayName: a.accountId });

/** 5b: new communities decide by consent flow — tests of the classic
 *  manual-open path flip the rulebook back to 'classic'. */
async function makeClassic(communityId: string) {
  const rec = (await nodeView().head('community', communityId))!;
  await writeRecord({ ...rec.data, rules: { decisionMethod: 'classic' } }, { previousCid: rec.cid });
}

async function legacyAttributedPollFixture(communityId: string, input: Parameters<typeof createPoll>[1]) {
  const draft = await createPoll(communityId, { ...input, publish: false });
  const record = (await nodeView().head('poll', draft.id))!;
  // A legacy (0.1.5) attributed poll carries no `finality` flag —
  // sealed finality exists only on anonymous votes (5b/E).
  const { finality: _f, ...legacy } = record.data;
  await writeRecord({ ...legacy, anonymous: false }, { previousCid: record.cid });
  return input.publish ? publishPoll(draft.id) : getVote('poll', draft.id);
}

async function legacyAttributedElectionFixture(communityId: string, input: Parameters<typeof createElection>[1]) {
  const draft = await createElection(communityId, input);
  const record = (await nodeView().head('election', draft.id))!;
  const { finality: _f, ...legacy } = record.data;
  await writeRecord({ ...legacy, anonymous: false }, { previousCid: record.cid });
  return getVote('election', draft.id);
}

let A: Acct, B: Acct;

it('a new community is created on the consent rulebook', async () => {
  asAccount(await mkAcct('consent-defaults'));
  const community = await createCommunity('Consent defaults community');
  expect(community.rules?.decisionMethod).toBe('consent');
  expect(community.rules?.agendaBar).toBe('none');
  expect(community.rules?.responseWindowHours).toBe(72);
  expect(community.rules?.supermajorityPercent).toBe(67);
  expect(community.rules?.consensusRounds).toBe(2);
  const stored = (await nodeView().head('community', community.id))!.data as any;
  expect(stored.rules?.decisionMethod).toBe('consent');
});

it('creates anonymous-only decisions and rejects downgrading an anonymous election', async () => {
  asAccount(await mkAcct('anonymous-policy'));
  const community = await createCommunity('Anonymous creation policy');
  const poll = await createPoll(community.id, { title: 'Anonymous question', options: ['A', 'B'], anonymous: false });
  expect(poll.anonymous).toBe(true);
  const election = await createElection(community.id, { title: 'Anonymous coordinator', description: 'Synthetic anonymous election policy test.',
    terms: ['One year'], electionType: 'RANKED_CHOICE', anonymous: false,
    startDate: new Date(Date.now() + 3_600_000).toISOString(), endDate: new Date(Date.now() + 86_400_000).toISOString() });
  expect(election.anonymous).toBe(true);
  await expect(updateElectionDetails(election.id, 'Anonymous coordinator', 'Synthetic anonymous election policy test.', ['One year'], { anonymous: false })).rejects.toMatchObject({ code: 'invalid' });
});

beforeAll(async () => {
  A = await mkAcct('alice');
  B = await mkAcct('bob');
});

describe('Android workspace parity', () => {
  let owner: Acct, member: Acct, outsider: Acct;
  let communityId: string;
  beforeAll(async () => {
    owner = await mkAcct('workspace-owner'); member = await mkAcct('workspace-member'); outsider = await mkAcct('workspace-outsider');
    asAccount(owner);
    communityId = (await createCommunity('Workspace community', '', { visibility: 'private' })).id;
  });
  it('edits the signed public profile without changing account identity', async () => {
    asAccount(owner);
    await saveProfile('Workspace owner', 'A public bio');
    expect(await myProfile()).toEqual({ accountId: owner.accountId, name: 'Workspace owner', bio: 'A public bio' });
    await expect(saveProfile('', '')).rejects.toMatchObject({ code: 'invalid' });
    await expect(saveProfile('Name', 'x'.repeat(501))).rejects.toMatchObject({ code: 'invalid' });
  });
  it('supports member-managed invitations, joining, editing and leaving', async () => {
    asAccount(owner);
    await setCommunityInvite(communityId, member.accountId, true);
    expect(await communityInvites(communityId)).toContainEqual({ accountId: member.accountId, active: true });
    asAccount(outsider);
    await expect(setCommunityInvite(communityId, outsider.accountId, true)).rejects.toMatchObject({ code: 'members-only' });
    await expect(communityInvites(communityId)).rejects.toMatchObject({ code: 'members-only' });
    asAccount(member);
    await joinCommunity(communityId);
    asAccount(owner);
    const signer = { accountId: owner.accountId, privateKey: owner.device.privateKey, did: owner.device.did };
    await issueCommunityKey(_storage, nodeView(), communityId, signer, d => writeRecord(d));
    asAccount(member);
    expect((await updateCommunity(communityId, 'Updated workspace', 'Updated description')).name).toBe('Updated workspace');
    await leaveCommunity(communityId);
    await expect(updateCommunity(communityId, 'No longer member', '')).rejects.toMatchObject({ code: 'members-only' });
    asAccount(owner);
    await setCommunityInvite(communityId, member.accountId, false);
    asAccount(member);
    await expect(joinCommunity(communityId)).rejects.toMatchObject({ reason: 'invite-required' });
    await expect(leaveCommunity('global')).rejects.toMatchObject({ code: 'invalid' });
  });
  it('creates rule proposals rather than silently changing effective governance', async () => {
    asAccount(owner);
    const before = (await getCommunity(communityId)).rules;
    const proposal = await proposeRuleChange(communityId, { discussionPeriodDays: 0, quorumPercent: 25 });
    expect(proposal.stage).toBe('needs-second');
    expect((await nodeView().head('proposal', proposal.id))!.data.ruleChange).toEqual({ discussionPeriodDays: 0, quorumPercent: 25 });
    expect((await getCommunity(communityId)).rules).toEqual(before);
    await expect(proposeRuleChange(communityId, { votingPeriodDays: 0 })).rejects.toMatchObject({ code: 'invalid' });
  });
  it('uses canonical public tags, deduplicates names and keeps rich text readable without changing its saved source', async () => {
    const author = await mkAcct('tag-author'); asAccount(author);
    const group = await createCommunity('Tag catalog community');
    const tag = await createPublicTag('Shared Public Tag');
    expect(tag.id).toBe('shared-public-tag');
    const head = await nodeView().head('tag', tag.id);
    expect(head!.data.slug).toBe(tag.id);
    expect((await createPublicTag('shared public tag')).id).toBe(tag.id);
    expect((await nodeView().head('tag', tag.id))!.cid).toBe(head!.cid);
    expect(await tagCatalog()).toContainEqual(tag);
    const html = '<p>A &amp; B</p><ul><li>First item</li></ul>';
    const proposal = await createProposal(group.id, { title: 'A tagged proposal', description: html, tagIds: [tag.id] });
    expect(proposal.tagIds).toEqual([tag.id]);
    expect(proposal.summary).toBe(html);
    expect(richTextToPlain(proposal.summary, true)).toBe('A & B\n\n- First item');
    expect(richTextToPlain('<p>Visible</p><script>hidden</script>')).toBe('Visible');
    expect(richTextToPlain('<p>&#x41; &#39; &#1114112;</p>')).toBe("A ' \ufffd");
    await expect(createProposal(group.id, { title: 'Too many tags', tagIds: Array.from({ length: 21 }, (_, i) => `tag-${i}`) })).rejects.toMatchObject({ reason: 'bad-tags' });
  });

  it('restores revisions as new signed edits and numbers legacy snapshots without duplicate versions', async () => {
    const author = await mkAcct('revision-author'); asAccount(author);
    const group = await createCommunity('Revision restoration community');
    const original = await createProposal(group.id, { title: 'Original proposal text', sections: [{ title: 'Original', content: 'Original body' }] });
    await editProposal(original.id, { title: 'Revised proposal text' });
    const history = await proposalHistory(original.id);
    expect((await restoreProposalRevision(original.id, history.find(r => r.version === 1)!.id)).title).toBe(original.title);
    expect((await proposalHistory(original.id)).map(r => r.version)).toEqual([3, 2, 1]);
    const legacyId = 'legacy-revision-numbering';
    await writeRecord({ type: 'proposal', id: legacyId, communityId: group.id, title: 'An older draft', status: 'draft', createdById: author.accountId });
    await editProposal(legacyId, { title: 'A revised older draft' });
    expect((await proposalHistory(legacyId)).map(r => r.version)).toEqual([2, 1]);
    expect((await getProposal(original.id)).createdAt).toBe(original.createdAt);
  });

  it('stores bounded local attachment bytes, signs metadata, verifies hashes and keeps files scoped to account and proposal', async () => {
    const author = await mkAcct('file-author'); asAccount(author);
    const group = await createCommunity('Local file community');
    const proposal = await createProposal(group.id, { title: 'Proposal with a local file' });
    const files = (FileSystem as unknown as { __files: Map<string, string> }).__files;
    const encoded = Buffer.from('%PDF-1.7\nLocal test file').toString('base64');
    const asset = { uri: 'file:///picked.pdf', name: '../test.pdf', mimeType: 'application/pdf' };
    files.set(asset.uri, encoded);
    const attachments = await addLocalAttachment(proposal.id, asset);
    expect(attachments[0]).toMatchObject({ name: 'test.pdf', type: 'application/pdf' });
    expect(attachments[0].contentHash).toMatch(/^[a-f0-9]{64}$/);
    const stored = await nodeView().head('proposal-attachment', attachments[0].id);
    expect(JSON.stringify(stored!.data)).not.toContain(asset.uri);
    expect(JSON.stringify(stored!.data)).not.toContain(encoded);
    await shareLocalAttachment(proposal.id, attachments[0].id);
    const localUri = (Sharing.shareAsync as jest.Mock).mock.calls.at(-1)![0] as string;
    expect(localUri).not.toBe(asset.uri);
    files.set(localUri, Buffer.from('corrupt file').toString('base64'));
    await expect(shareLocalAttachment(proposal.id, attachments[0].id)).rejects.toThrow('does not match');
    files.set(localUri, encoded);
    const another = await createProposal(group.id, { title: 'Another local file proposal' });
    const copied = await addAttachment(another.id, { name: 'misleading.pdf', storageName: attachments[0].storageName, contentHash: attachments[0].contentHash });
    await expect(shareLocalAttachment(another.id, copied[0].id)).rejects.toThrow('does not hold');
    expect(() => attachmentExtension(Uint8Array.from([0, 1, 2]), 'application/pdf')).toThrow('contents');
    expect(() => attachmentExtension(new Uint8Array(), 'text/plain')).toThrow('non-empty');
    expect(() => attachmentExtension(Uint8Array.from([1]), 'application/x-msdownload')).toThrow('supported');
    await expect(addAttachment(proposal.id, { name: 'bad.pdf', storageName: '../../private.pdf' })).rejects.toMatchObject({ reason: 'bad-storage-name' });
    asAccount(await mkAcct('file-outsider'));
    await expect(shareLocalAttachment(proposal.id, attachments[0].id)).rejects.toBeInstanceOf(ApiError);
  });

  it('opens a proposal decision only after discussion, without leaving a failed draft, and archives closed decisions', async () => {
    const author = await mkAcct('decision-author'), seconder = await mkAcct('decision-seconder');
    asAccount(author);
    const group = await createCommunity('Decision handoff community');
    await makeClassic(group.id);
    const proposal = await createProposal(group.id, { title: 'A complete proposal journey', status: 'published' });
    asAccount(seconder); await joinCommunity(group.id); await secondProposal(proposal.id);
    asAccount(author);
    expect((await getProposal(proposal.id)).canOpenVote).toBe(false);
    await expect(openProposalVote(proposal.id, false)).rejects.toMatchObject({ reason: 'discussion-open' });
    expect(await nodeView().heads('poll', d => d.proposalId === proposal.id)).toHaveLength(0);
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 8 * 86400000);
    try {
      expect((await getProposal(proposal.id)).canOpenVote).toBe(true);
      const vote = await openProposalVote(proposal.id, false);
      expect(vote.options.map(o => o.text)).toEqual(['For', 'Against']);
      expect(vote.anonymous).toBe(true);
      await expect(editProposal(proposal.id, { title: proposal.title, status: 'archived' })).rejects.toMatchObject({ reason: 'frozen' });
      await expect(advancePoll(vote.id, 'CLOSED')).rejects.toMatchObject({ code: 'invalid' });
      clock.mockReturnValue(Date.parse((await nodeView().head('poll', vote.id))!.data.endDate) + 1);
      await advancePoll(vote.id, 'CLOSED');
      expect((await editProposal(proposal.id, { title: proposal.title, status: 'archived' })).stage).toBe('archived');
      expect((await getProposal(proposal.id)).createdAt).toBe(proposal.createdAt);
    } finally { clock.mockRestore(); }
  });

  it('uses canonical signed institutions and per-account submission approvals with a real deadline', async () => {
    asAccount(owner);
    const api = delivery();
    const institution = await api.saveInstitution(communityId, { name: 'Community office', deliveryType: 'manual', target: 'Hand to the secretary' });
    const poll = await legacyAttributedPollFixture(communityId, { title: 'Completed decision', options: ['For', 'Against'], anonymous: false, publish: true });
    await castAccountVote('poll', poll.id, { selections: [poll.options[0].id] });
    await expect(api.suggest({ sourceType: 'poll', sourceId: poll.id, institutionId: institution.id })).rejects.toThrow('still open');
    await advancePoll(poll.id, 'CLOSED');
    const submission = await api.suggest({ sourceType: 'poll', sourceId: poll.id, institutionId: institution.id });
    const submissionHead = (await nodeView().head('submission', submission.id))!;
    expect(submissionHead.data.content.results.ballotsCast).toBe(1);
    await expect(writeRecord({ ...submissionHead.data, id: 'forged-approved-package', status: 'approved' })).rejects.toMatchObject({ reason: 'bad-submission-status' });
    await expect(writeRecord({ ...submissionHead.data, status: 'submitted', submittedAt: new Date().toISOString(), submittedById: owner.accountId, deliveryNote: 'Premature' }, { previousCid: submissionHead.cid })).rejects.toMatchObject({ reason: 'submission-not-approved' });
    expect(submission.myApproval).toBeNull();
    await api.vote(submission.id, false);
    expect((await api.get(submission.id)).myApproval).toBe(false);
    await api.vote(submission.id, true);
    expect((await api.get(submission.id)).myApproval).toBe(true);
    expect((await api.get(submission.id)).votes).toHaveLength(1);
    await api.saveInstitution(communityId, { name: 'Changed destination', deliveryType: 'manual', target: 'Different address' }, institution.id);
    expect((await api.get(submission.id)).institution.target).toBe('Hand to the secretary');
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse(submission.voteEndsAt) + 1000);
    try {
      expect((await api.get(submission.id)).status).toBe('approved');
      for (const patch of [
        { content: { ...submissionHead.data.content, fullText: 'Text nobody approved' } },
        { institutionSnapshot: { ...submissionHead.data.institutionSnapshot, target: 'An unapproved destination' } },
        { electorate: [], ruleSnapshot: { ...submissionHead.data.ruleSnapshot, quorumPercent: 100 } },
      ]) await expect(writeRecord({ ...submissionHead.data, ...patch }, { previousCid: submissionHead.cid })).rejects.toMatchObject({ reason: 'submission-payload-frozen' });
      await expect(api.vote(submission.id, false)).rejects.toThrow('closed');
      const previousApproval = await nodeView().head('submission-vote', `${submission.id}|${owner.accountId}`);
      await expect(writeRecord({ type: 'submission-vote', id: `${submission.id}|${owner.accountId}`, submissionId: submission.id, approve: false }, { previousCid: previousApproval!.cid })).rejects.toMatchObject({ reason: 'vote-closed' });
      expect((await api.markSubmitted(submission.id, 'Delivered in the test fixture')).status).toBe('submitted');
    } finally { clock.mockRestore(); }
    asAccount(outsider);
    await expect(delivery().get(submission.id)).rejects.toMatchObject({ status: 404 });
  });

  it('writes signed documents and meetings, preserves dates and protects edits', async () => {
    asAccount(owner);
    const doc = await saveCommunityResource(communityId, 'document', { title: 'Meeting minutes', body: 'An actual local record' });
    const startDate = new Date(Date.now() + 86400000).toISOString();
    await saveCommunityResource(communityId, 'event', { title: 'Community meeting', startDate, link: 'https://example.com/meeting' });
    expect((await communityResources(communityId, 'document'))[0]).toMatchObject({ id: doc, mine: true, body: 'An actual local record' });
    expect((await communityResources(communityId, 'event'))[0]).toMatchObject({ startDate, endDate: startDate });
    await expect(saveCommunityResource(communityId, 'document', { title: 'Unsafe URL', url: 'javascript:alert(1)' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(saveCommunityResource(communityId, 'event', { title: 'Bad meeting', startDate: 'invalid' })).rejects.toMatchObject({ code: 'invalid' });
    asAccount(outsider);
    await expect(communityResources(communityId, 'document')).rejects.toMatchObject({ code: 'members-only' });
    await expect(saveCommunityResource(communityId, 'document', { title: 'Overwrite' }, doc)).rejects.toMatchObject({ code: 'members-only' });
  });
});

describe('Android parity', () => {
  let A: Acct, B: Acct;
  beforeAll(async () => {
    A = await mkAcct('parity-alice');
    B = await mkAcct('parity-bob');
  });

  it('uses the approved alpha cooldown default without overriding explicit rules', () => {
    expect(resolveCommunityRules(2).votingCooldownDays).toBe(0);
    expect(resolveCommunityRules(2, { votingCooldownDays: 7 }).votingCooldownDays).toBe(7);
  });

  it('opens a decision vote on a status-less legacy (0.1.5 Windows) proposal', async () => {
    asAccount(A);
    const community = await createCommunity('Status-less proposal community');
    await makeClassic(community.id);
    asAccount(B);
    await joinCommunity(community.id);
    // The record a 0.1.5 Windows node wrote: no status field at all.
    asAccount(A);
    await writeRecord({
      type: 'proposal', id: 'legacy-nos', communityId: community.id,
      title: 'Legacy proposal', description: 'x',
    });
    asAccount(B);
    await secondProposal('legacy-nos');
    // Discussion (default 7 days) measured from first publication.
    jest.useFakeTimers({ now: Date.now() + 10 * 86_400_000 });
    try {
      const vote = await openProposalVote('legacy-nos');
      expect(vote.status).toBe('open');
    } finally {
      jest.useRealTimers();
    }
  });

  it('creates and casts a regular poll, replaces the ballot, and respects feed muting', async () => {
    asAccount(A);
    const community = await createCommunity('Android parity community');
    const vote = await legacyAttributedPollFixture(community.id, {
      title: 'Where should we meet?', options: ['Library', 'Park'], anonymous: false,
      pollType: 'SINGLE_CHOICE', publish: true,
    });
    expect(vote.votingOpen).toBe(true);
    expect(vote.eligibleCount).toBe(1);
    const first = await castAccountVote('poll', vote.id, { selections: [vote.options[0].id] });
    expect(first.receipt).toBeTruthy();
    await castAccountVote('poll', vote.id, { selections: [vote.options[1].id] });
    expect(await getAccountBallot('poll', vote.id)).toEqual([vote.options[1].id]);
    expect((await homeContent()).votes.some(v => v.id === vote.id)).toBe(true);
    await setCommunityMuted(community.id, true);
    expect((await homeContent()).votes.some(v => v.id === vote.id)).toBe(false);
    await setCommunityMuted(community.id, false);
    asAccount(B);
    await expect(castAccountVote('poll', vote.id, { selections: [vote.options[0].id] }))
      .rejects.toMatchObject({ code: 'not-eligible' });
  });

  it('publishes drafts and validates multi-choice and ranked ballots without duplicates', async () => {
    asAccount(A);
    const community = await createCommunity('Android multiple choice');
    const draft = await legacyAttributedPollFixture(community.id, { title: 'Choose activities', options: ['Walk', 'Read', 'Cook'], anonymous: false, pollType: 'MULTIPLE_CHOICE' });
    expect(draft.status).toBe('draft');
    await expect(castAccountVote('poll', draft.id, { selections: [draft.options[0].id] })).rejects.toMatchObject({ code: 'voting-closed' });
    const open = await publishPoll(draft.id);
    await castAccountVote('poll', open.id, { selections: open.options.slice(0, 2).map(o => o.id) });
    expect(await getAccountBallot('poll', open.id)).toHaveLength(2);
    await expect(castAccountVote('poll', open.id, { selections: [open.options[0].id, open.options[0].id] })).rejects.toMatchObject({ code: 'invalid' });
    const ranked = await legacyAttributedPollFixture(community.id, { title: 'Rank activities', options: ['Walk', 'Read', 'Cook'], anonymous: false, pollType: 'RANKED_CHOICE', publish: true });
    const ranking = ranked.options.map(o => o.id).reverse();
    await castAccountVote('poll', ranked.id, { ranking });
    expect(await getAccountBallot('poll', ranked.id)).toEqual(ranking);
    asAccount(B);
    await expect(publishPoll(draft.id)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('runs election nominations, creator approvals and electorate snapshots', async () => {
    asAccount(A);
    const community = await createCommunity('Android election lifecycle');
    asAccount(B);
    await joinCommunity(community.id);
    asAccount(A);
    const vote = await legacyAttributedElectionFixture(community.id, {
      title: 'Community coordinator', description: 'Choose our next community coordinator.', terms: ['Serve for one year'],
      electionType: 'RANKED_CHOICE', anonymous: false,
      startDate: new Date(Date.now() + 3_600_000).toISOString(), endDate: new Date(Date.now() + 86_400_000).toISOString(),
    });
    await nominateForElection(vote.id, 'Alice statement');
    await approveNominee(vote.id, A.accountId, true);
    await expect(scheduleElection(vote.id)).rejects.toMatchObject({ code: 'invalid' });
    asAccount(B);
    await nominateForElection(vote.id, 'Bob statement');
    await expect(approveNominee(vote.id, B.accountId, true)).rejects.toMatchObject({ code: 'invalid' });
    await expect(scheduleElection(vote.id)).rejects.toMatchObject({ code: 'invalid' });
    asAccount(A);
    await approveNominee(vote.id, B.accountId, true);
    expect((await electionManagement(vote.id)).nominees).toHaveLength(2);
    await scheduleElection(vote.id);
    const scheduled = await getVote('election', vote.id);
    expect(scheduled.status).toBe('scheduled');
    expect(scheduled.options).toHaveLength(2);
    expect(scheduled.eligibleCount).toBe(2);
    await expect(nominateForElection(vote.id, 'Too late')).rejects.toMatchObject({ code: 'invalid' });
    await expect(castAccountVote('election', vote.id, { ranking: [A.accountId] })).rejects.toMatchObject({ code: 'voting-closed' });
    const clock = jest.spyOn(Date, 'now');
    try {
      clock.mockReturnValue(Date.parse(scheduled.startDate!) + 1000);
      await castAccountVote('election', vote.id, { ranking: [A.accountId, B.accountId] });
      expect(await getAccountBallot('election', vote.id)).toEqual([A.accountId, B.accountId]);
      clock.mockReturnValue(Date.parse(scheduled.endDate!) + 1000);
      const closed = await getVote('election', vote.id);
      expect(closed.results?.total).toBe(1);
      expect(closed.results?.tally.method).toBe('ranked-choice');
      expect(closed.results?.tally.winners).toEqual([A.accountId]);
      expect(closed.results?.tally.rounds?.length).toBeGreaterThan(0);
      await expect(castAccountVote('election', vote.id, { ranking: [A.accountId] })).rejects.toMatchObject({ code: 'voting-closed' });
    } finally { clock.mockRestore(); }
  });

  it('reads Windows 0.1.5 term objects as strings on the management card (F15/F16)', async () => {
    asAccount(A);
    const community = await createCommunity('Windows election town');
    await writeRecord({
      type: 'election', id: 'win-el-1', communityId: community.id,
      title: 'Windows election', description: 'Created on the Windows app.',
      electionType: 'FIRST_PAST_THE_POST',
      startDate: new Date(Date.now() + 3_600_000).toISOString(),
      endDate: new Date(Date.now() + 86_400_000).toISOString(),
      terms: [{ id: 't1', content: 'Serve for one year', version: 1 }, 'A string term'],
      anonymous: true, isPublic: true, status: 'DRAFT', createdBy: A.accountId, nominationOpen: true,
    });
    const mgmt = await electionManagement('win-el-1');
    expect(mgmt.terms).toEqual(['Serve for one year', 'A string term']);
  });

  it('shows the account profile name, not a typed candidacy name, on ballots (F25)', async () => {
    asAccount(A);
    const community = await createCommunity('Profile-named election');
    asAccount(B);
    await joinCommunity(community.id);
    await saveProfile('Profile Bob', '');
    asAccount(A);
    const vote = await legacyAttributedElectionFixture(community.id, {
      title: 'Coordinator', description: 'Choose our next community coordinator.', terms: ['Serve for one year'],
      electionType: 'FIRST_PAST_THE_POST', anonymous: false,
      startDate: new Date(Date.now() + 3_600_000).toISOString(), endDate: new Date(Date.now() + 86_400_000).toISOString(),
    });
    asAccount(B);
    // A 0.1.5-Windows-style candidacy entry carrying a typed name.
    await writeRecord({
      type: 'candidacy', id: `${vote.id}|${B.accountId}`, electionId: vote.id,
      accountId: B.accountId, name: 'Typed Bob', statement: 's', status: 'nominated',
    });
    asAccount(A);
    await approveNominee(vote.id, B.accountId, true);
    expect((await electionManagement(vote.id)).nominees.find(n => n.accountId === B.accountId)?.name).toBe('Profile Bob');
    const scheduled = await getVote('election', vote.id);
    expect(scheduled.options.find(o => o.id === B.accountId)?.text).toBe('Profile Bob');
  });

  it('allows only a creator to change a draft window or cancel an election', async () => {
    asAccount(A);
    const community = await createCommunity('Android election changes');
    const vote = await createElection(community.id, { title: 'Another coordinator', description: 'Choose another community coordinator.', terms: ['One year'],
      electionType: 'MAJORITY', anonymous: false, startDate: new Date(Date.now() + 3_600_000).toISOString(), endDate: new Date(Date.now() + 86_400_000).toISOString() });
    await expect(updateElectionWindow(vote.id, 'bad-date', 'bad-date')).rejects.toMatchObject({ code: 'invalid' });
    const start = new Date(Date.now() + 7_200_000).toISOString();
    await updateElectionWindow(vote.id, start, new Date(Date.now() + 172_800_000).toISOString());
    expect((await getVote('election', vote.id)).startDate).toBe(start);
    await updateElectionDetails(vote.id, 'Updated coordinator election', 'Updated coordinator responsibilities.', ['Six months'], { electionType: 'RANKED_CHOICE', anonymous: true });
    expect(await electionManagement(vote.id)).toMatchObject({ title: 'Updated coordinator election', terms: ['Six months'], electionType: 'RANKED_CHOICE', anonymous: true });
    asAccount(B);
    await joinCommunity(community.id);
    await expect(cancelElection(vote.id)).rejects.toMatchObject({ code: 'invalid' });
    asAccount(A);
    await cancelElection(vote.id);
    expect((await getVote('election', vote.id)).status).toBe('cancelled');
    await expect(scheduleElection(vote.id)).rejects.toMatchObject({ code: 'invalid' });
  });

  it('does not expose a private community poll through the new account-ballot path', async () => {
    asAccount(A);
    const community = await createCommunity('Android private poll', '', { visibility: 'private' });
    const vote = await legacyAttributedPollFixture(community.id, { title: 'Private meeting venue', options: ['Library', 'Park'], anonymous: false, publish: true });
    await castAccountVote('poll', vote.id, { selections: [vote.options[0].id] });
    asAccount(B);
    await expect(getVote('poll', vote.id)).rejects.toMatchObject({ code: 'not-found' });
    await expect(getAccountBallot('poll', vote.id)).rejects.toMatchObject({ code: 'not-found' });
    await expect(castAccountVote('poll', vote.id, { selections: [vote.options[0].id] })).rejects.toMatchObject({ code: 'not-found' });
    expect((await homeContent()).votes.some(v => v.id === vote.id)).toBe(false);
  });

  it('rejects invalid polls and keeps anonymous ballots on their separate path', async () => {
    asAccount(A);
    const community = await createCommunity('Android anonymous parity');
    await expect(createPoll(community.id, { title: 'Bad', options: ['Only one'] }))
      .rejects.toMatchObject({ code: 'invalid' });
    const vote = await createPoll(community.id, { title: 'Private choice', options: ['A', 'B'], publish: true });
    await expect(castAccountVote('poll', vote.id, { selections: [vote.options[0].id] }))
      .rejects.toMatchObject({ code: 'invalid' });
    await expect(createPoll(community.id, { title: 'Duplicate choices', options: ['A', ' A '] }))
      .rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('communities', () => {
  let publicId: string, privateId: string;

  it('creates a public community (community + owner membership)', async () => {
    asAccount(A);
    const c = await createCommunity('Harbor Watch', 'A test harbor', { visibility: 'public' });
    publicId = c.id;
    expect(c.myRole).toBe('owner');
    expect(c.memberCount).toBe(1);
    expect(c.public).toBe(true);
    expect(c.members?.[0]?.accountId).toBe(A.accountId);
  });

  it('dedupes on normalized name with name-taken + existing', async () => {
    asAccount(A);
    await expect(createCommunity('  harbor   WATCH ')).rejects.toMatchObject({
      code: 'name-taken', existing: { id: publicId },
    });
  });

  it('lists mine first, joinable public after', async () => {
    asAccount(A);
    const before = await listCommunities();
    expect(before.some((c) => c.id === publicId && c.myRole === 'owner')).toBe(true);
    asAccount(B);
    const b = await listCommunities();
    const pub = b.find((c) => c.id === publicId);
    expect(pub?.myRole).toBeNull();
    expect(pub?.public).toBe(true);
  });

  it('join: a second account becomes a member', async () => {
    asAccount(B);
    const c = await joinCommunity(publicId);
    expect(c.myRole).toBe('member');
    expect(c.memberCount).toBe(2);
    expect(c.members?.map((m) => m.accountId)).toContain(B.accountId);
    // idempotent rejoin
    const again = await joinCommunity(publicId);
    expect(again.memberCount).toBe(2);
  });

  it('private community: creation seals keys; join rejects invite-required', async () => {
    asAccount(A);
    const p = await createCommunity('Secret Cabal', '', { visibility: 'private' });
    privateId = p.id;
    expect(p.public).toBe(false);
    asAccount(B);
    // Private + not invited: hidden from the list entirely.
    expect((await listCommunities()).some((c) => c.id === privateId)).toBe(false);
    // Join attempt surfaces the engine's invite-required rejection.
    await expect(joinCommunity(privateId)).rejects.toMatchObject({ code: 'rejected', reason: 'invite-required' });
  });
});

describe('round three: place groups (ADR 079)', () => {
  it('creates a place group: public, fixed advisory rulebook, notice on detail and results', async () => {
    asAccount(A);
    const c = await createCommunity('Riverton Forum', '', { visibility: 'public', place: { name: 'Riverton' } });
    expect(c.place).toMatchObject({ name: 'Riverton', via: 'claim' });
    expect(c.place?.notice).toBe('Advisory: this shows the views of members who took part. It does not decide anything for Riverton.');
    expect(c.rules?.decisionEffect).toBe('advisory');
    expect(c.rules?.decisionMethod).toBe('majority');
    const stored = (await nodeView().head('community', c.id))!.data as any;
    expect(stored.place).toEqual({ name: 'Riverton' });
    // Only the reminder settings can change.
    await expect(proposeRuleChange(c.id, { quorumPercent: 10 }, { title: 'q', description: '' }))
      .rejects.toMatchObject({ reason: 'place-rules-fixed' });
  });

  it('refuses a private place group and an unnamed place', async () => {
    asAccount(A);
    await expect(createCommunity('Hidden Riverton', '', { visibility: 'private', place: { name: 'Riverton' } }))
      .rejects.toMatchObject({ code: 'invalid' });
    await expect(createCommunity('Nameless Place', '', { visibility: 'public', place: { name: ' ' } }))
      .rejects.toMatchObject({ code: 'invalid' });
  });

  it('a member reports a group for claiming a place; members get a review vote', async () => {
    asAccount(A);
    const c = await createCommunity('Riverton Residents', '', { visibility: 'public' });
    expect(c.place).toBeNull();
    asAccount(B);
    await joinCommunity(c.id);
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { reportContent, reportSummary } = require('../node/api/moderation') as typeof import('../node/api/moderation');
    await expect(reportContent(c.id, 'community', 'spam')).rejects.toMatchObject({ code: 'invalid' });
    const r = await reportContent(c.id, 'community', 'place-claim');
    expect(r.reviewPollId).toBe(`moderation|community|${c.id}`);
    const poll = (await nodeView().head('poll', `moderation|community|${c.id}`))!.data as any;
    expect(poll.communityId).toBe(c.id);
    expect(poll.title).toBe('Does this group speak for everyone in a place with its own government?');
    expect(await reportSummary(c.id, 'community')).toMatchObject({ count: 1, reviewOpen: true, place: null });
  });
});

describe('proposals + comments', () => {
  let communityId: string, proposalId: string;

  beforeAll(async () => {
    asAccount(A);
    communityId = (await createCommunity('Proposal Town', '', { visibility: 'public' })).id;
    const p = await writeRecord({
      type: 'proposal', id: 'prop-1', communityId,
      title: 'Paint the lighthouse', description: 'Teal or coral?',
      sections: [{ title: 'Main', content: 'Paint it teal.', order: 0 }],
      status: 'published',
    });
    proposalId = p.data.id;
  });

  it('lists proposals for the community with stage label', async () => {
    asAccount(A);
    const list = await listProposals(communityId);
    expect(list.map((x) => x.id)).toContain(proposalId);
    expect(list.find((x) => x.id === proposalId)?.stageLabel).toBeTruthy();
    // ADR 078: the author by name, never a raw account id (lab: "by did:demos:aa02…").
    const row = list.find((x) => x.id === proposalId)!;
    expect(row.authorName).toBeTruthy();
    expect(row.authorName).not.toMatch(/did:demos/);
  });

  it('gets a proposal detail (sections, version count)', async () => {
    asAccount(A);
    const p = await getProposal(proposalId);
    expect(p.title).toBe('Paint the lighthouse');
    expect(p.sections[0]?.content).toBe('Paint it teal.');
    expect(p.versionCount).toBeGreaterThanOrEqual(1);
  });

  it('comments assemble with replies; tombstones hidden', async () => {
    asAccount(B);
    await joinCommunity(communityId);
    await writeRecord({
      type: 'comment', id: 'c1', targetType: 'proposal', targetId: proposalId,
      proposalId, body: 'Teal, obviously.',
    });
    await writeRecord({
      type: 'comment', id: 'c2', targetType: 'proposal', targetId: proposalId,
      proposalId, body: 'Second that.',
    });
    await writeRecord({
      type: 'comment', id: 'c3', targetType: 'proposal', targetId: proposalId,
      proposalId, body: 'Deleted opinion.', deleted: true,
    });
    const list = await listComments(proposalId);
    // Oldest first; the tombstone is hidden.
    expect(list.map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(list[0].body).toBe('Teal, obviously.');
  });

  it('a status-less proposal record (Windows 0.1.5) reads as published, not draft', async () => {
    asAccount(A);
    const cid = (await createCommunity('Windows Record Town', '', { visibility: 'public' })).id;
    await writeRecord({
      type: 'proposal', id: 'win-prop-1', communityId: cid,
      title: 'Written by the Windows app',
      sections: [{ title: 'Main', content: 'No status field at all.', order: 0 }],
    });
    const row = (await listProposals(cid)).find((x) => x.id === 'win-prop-1');
    // Consent communities have no seconding stage (agenda bar 'none'),
    // so a published proposal reads 'ready' straight away.
    expect(row?.stage).toBe('ready');
    expect(row?.status).toBe('published');
    const detail = await getProposal('win-prop-1');
    expect(detail.stage).toBe('ready');
    expect(detail.discussionEndsAt).toBeTruthy();
  });
});

describe('M5b authoring lifecycle', () => {
  let communityId: string, proposalId: string;

  it('A creates a draft proposal in a community (v1 revision written)', async () => {
    asAccount(A);
    communityId = (await createCommunity('Writers Room', '', { visibility: 'public' })).id;
    const p = await createProposal(communityId, {
      title: 'Fix the ferry schedule',
      description: 'Winter sailings are too sparse.',
      sections: [{ title: 'Problem', content: 'Two boats a day is not enough.' }],
    });
    proposalId = p.id;
    expect(p.stage).toBe('draft');
    expect(p.authorId).toBe(A.accountId);
    const hist = await proposalHistory(proposalId);
    expect(hist[0]?.version).toBe(1);
    expect(hist[0]?.title).toBe('Fix the ferry schedule');
  });

  it('non-member cannot create in the community (members-only)', async () => {
    asAccount(B);
    await expect(createProposal(communityId, { title: 'Sneaky' }))
      .rejects.toMatchObject({ code: 'members-only' });
  });

  it('edit appends a revision (v2) and updates the head', async () => {
    asAccount(A);
    const p = await editProposal(proposalId, {
      title: 'Fix the ferry schedule',
      description: 'Winter sailings are too sparse — add a third boat.',
      sections: [{ title: 'Problem', content: 'Two boats a day is not enough.' },
        { title: 'Proposal', content: 'Charter a relief boat.' }],
      status: 'published',
    });
    expect(p.status).toBe('published');
    expect(p.stageLabel).toBeTruthy();
    const hist = await proposalHistory(proposalId);
    expect(hist.map((h) => h.version)).toEqual([2, 1]);
    expect(hist[0].sections[1]?.title).toBe('Proposal');
    expect(p.versionCount).toBe(2);
  });

  it('non-author edit is refused (not-author)', async () => {
    asAccount(B);
    await joinCommunity(communityId);
    await expect(editProposal(proposalId, { title: 'Hijacked' }))
      .rejects.toMatchObject({ code: 'rejected', reason: 'not-author' });
  });

  it('B seconds the proposal; toggle off removes it', async () => {
    asAccount(B);
    const r = await secondProposal(proposalId);
    expect(r.seconded).toBe(true);
    expect(r.seconds).toBe(1);
    const p = await getProposal(proposalId);
    expect(p.secondedByMe).toBe(true);
    const off = await secondProposal(proposalId);
    expect(off.seconded).toBe(false);
    expect(off.seconds).toBe(0);
    // Second again so the proposal keeps support for later checks.
    await secondProposal(proposalId);
  });

  it('author cannot second their own proposal (owner-second)', async () => {
    asAccount(A);
    await expect(secondProposal(proposalId))
      .rejects.toMatchObject({ code: 'rejected', reason: 'owner-second' });
  });

  it('comment + reply write own records; delete tombstones', async () => {
    asAccount(A);
    let list = await addComment(proposalId, 'Strongly in favour.');
    expect(list).toHaveLength(1);
    const top = list[0];
    expect(top.mine).toBe(true);
    asAccount(B);
    list = await addComment(proposalId, 'Same here — reply from B.', top.id);
    expect(list[0].replies).toHaveLength(1);
    expect(list[0].replies[0].body).toBe('Same here — reply from B.');
    await deleteComment(list[0].replies[0].id);
    list = await listComments(proposalId);
    expect(list[0].replies).toHaveLength(0);
    expect(list[0].body).toBe('Strongly in favour.');
  });

  it('comment on a missing proposal is refused (missing-target)', async () => {
    asAccount(B);
    await expect(addComment('no-such-proposal', 'hello'))
      .rejects.toMatchObject({ code: 'rejected', reason: 'missing-target' });
  });

  it('collaborator invite → accept grants edit role', async () => {
    asAccount(A);
    const collabs = await inviteCollaborator(proposalId, B.accountId, 'editor');
    expect(collabs.find((c) => c.userId === B.accountId)?.status).toBe('pending');
    asAccount(B);
    const p = await getProposal(proposalId);
    expect(p.invitedByMe).toBe(true);
    const after = await answerCollaboratorInvite(proposalId, true);
    expect(after.myRole).toBe('editor');
    expect(after.canEdit).toBe(true);
    // B can now edit; the revision log grows.
    await editProposal(proposalId, { title: 'Fix the ferry schedule', description: 'Co-edited by B.' });
    expect((await proposalHistory(proposalId))[0].version).toBe(3);
    // Revoke returns the entry to history.
    asAccount(A);
    const p2 = await revokeCollaborator(proposalId, B.accountId);
    expect(p2.collaborators.some((c) => c.userId === B.accountId)).toBe(false);
  });

  it('collaborator on the owner is refused (owner-cannot-collaborate)', async () => {
    asAccount(A);
    await expect(inviteCollaborator(proposalId, A.accountId))
      .rejects.toMatchObject({ code: 'rejected', reason: 'owner-cannot-collaborate' });
  });

  it('attachment records are metadata-only and capped by role', async () => {
    asAccount(A);
    const list = await addAttachment(proposalId, { name: 'budget.pdf', type: 'application/pdf', size: 2048 });
    expect(list[0]?.name).toBe('budget.pdf');
    const p = await getProposal(proposalId);
    expect(p.attachments.map((a) => a.name)).toContain('budget.pdf');
    // A third member with no collaborator role and no authored versions
    // may not attach (web: 403). B legitimately can — having co-edited,
    // the engine sees B's role as owner (head authorId = latest editor).
    const C = await mkAcct('carol');
    asAccount(C);
    await joinCommunity(communityId);
    await expect(addAttachment(proposalId, { name: 'x.txt' }))
      .rejects.toMatchObject({ code: 'rejected', reason: 'not-author' });
  });
});

describe('votes (read-only)', () => {
  let communityId: string;

  beforeAll(async () => {
    asAccount(A);
    communityId = (await createCommunity('Ballot Burg', '', { visibility: 'public' })).id;
    await writeRecord({
      type: 'poll', id: 'poll-1', communityId, title: 'Lunch?',
      status: 'DRAFT', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'Soup' }, { id: 'o2', text: 'Salad' }],
    });
  });

  it('draft poll: visible to its creator, hidden from other members', async () => {
    asAccount(A);
    const mine = await listVotes(communityId);
    expect(mine.map((v) => v.id)).toContain('poll-1');
    expect(mine[0].status).toBe('draft');
    asAccount(B);
    await joinCommunity(communityId);
    expect((await listVotes(communityId)).some((v) => v.id === 'poll-1')).toBe(false);
  });

  it('getVote returns options and a results note, no counts while open/draft', async () => {
    asAccount(A);
    const v = await getVote('poll', 'poll-1');
    expect(v.title).toBe('Lunch?');
    expect(v.options.map((o) => o.text)).toEqual(['Soup', 'Salad']);
    expect(v.results).toBeNull();
    expect(v.resultsNote).toBeTruthy();
    expect(v.anonymous).toBe(false);
  });

  it('unknown vote id is not-found (indistinguishable from hidden)', async () => {
    asAccount(A);
    await expect(getVote('poll', 'nope')).rejects.toMatchObject({ code: 'not-found' });
  });
});

/* ---------------- M5c: anonymous voting from the phone ---------------- */
describe('M5c anonymous voting (cast → submitted → change → withdraw → receipts)', () => {
  const DAY = 86400000;
  const accts: Acct[] = [];
  const realFetch = global.fetch;
  const CID = 'm5c-priv';
  const POLL = 'm5c-poll';

  async function seedPrivate(owner: Acct, id: string, members: Acct[]) {
    asAccount(owner);
    await writeRecord({ type: 'community', id, name: id, visibility: 'private' });
    await writeRecord({
      type: 'membership', id: `${id}|${owner.accountId}`,
      communityId: id, accountId: owner.accountId, status: 'joined',
    });
    for (const m of members) {
      asAccount(owner);
      await writeRecord({
        type: 'invite', id: `${id}|${m.accountId}`, communityId: id,
        inviteeId: m.accountId, status: 'active',
      });
      asAccount(m);
      await writeRecord({
        type: 'membership', id: `${id}|${m.accountId}`,
        communityId: id, accountId: m.accountId, status: 'joined',
      });
    }
    asAccount(owner);
    await issueCommunityKey(
      _storage, nodeView(), id,
      { accountId: owner.accountId, privateKey: owner.device.privateKey, did: owner.device.did },
      (d) => writeRecord(d),
    );
  }

  async function dutyAll() { for (const a of accts) { asAccount(a); await runVotingDuty(); } }
  async function returnOutbox(kind: 'poll' | 'election', id: string) {
    for (const a of accts) {
      asAccount(a);
      const sec = await getVoteSecrets(kind, id).catch(() => null);
      for (const o of sec?.voter?.outbox ?? []) await ingest(o.record as SignedObject<any>);
    }
  }
  function twoHops() {
    const hops = [0, 1].map((i) => {
      const priv = bytesToHex(randomBytes(32));
      const pub = relayPubKey(priv);
      return { pub, did: `did:ethr:${pubKeyToAddress(pub)}`, origin: `http://m5chop${i}:9${i}` };
    });
    for (const h of hops) _addCandidateForTests({ origin: h.origin, did: h.did, source: 'bootstrap', lastSeen: Date.now() });
    const posted: string[] = [];
    global.fetch = (async (url: any) => {
      const u = String(url);
      for (const h of hops) {
        if (u === `${h.origin}/api/relay/key`) return { ok: true, json: async () => ({ did: h.did, publicKey: h.pub }) } as any;
        if (u === `${h.origin}/api/relay/onion`) { posted.push(u); return { ok: true } as any; }
      }
      return { ok: false } as any;
    }) as any;
    return { posted };
  }

  beforeAll(async () => {
    for (const l of 'abcdef') accts.push(await mkAcct(`m5c-${l}`));
    setDutyTimingsForTests({ anonDelayMs: 0, anonLogDelayMs: 0, tokenTimeoutMs: 0 });
    await seedPrivate(accts[0], CID, accts.slice(1));
    asAccount(accts[0]);
    await writeRecord({
      type: 'poll', id: POLL, title: 'Anon lunch', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'Soup' }, { id: 'o2', text: 'Salad' }],
      status: 'PUBLISHED', communityId: CID, anonymous: true,
      eligibleVoterIds: accts.map((a) => a.accountId),
      startDate: new Date(Date.now() - DAY).toISOString(),
      endDate: new Date(Date.now() + DAY).toISOString(),
    });
    await dutyAll(); // panel keys
  }, 240000);

  afterEach(() => { clearRelayKeyCache(); global.fetch = realFetch; });

  it('withdraw before anything is cast → no-ballot (web: "No ballot found")', async () => {
    asAccount(accts[1]);
    await expect(withdrawMyVote('poll', POLL)).rejects.toMatchObject({ code: 'no-ballot', reason: 'No ballot found' });
  });

  it('cast validates with the web error strings', async () => {
    asAccount(accts[1]);
    await expect(castAnonVote('poll', POLL, { selections: ['o1', 'o2'] }))
      .rejects.toMatchObject({ code: 'invalid', reason: 'This vote allows only one option' });
    await expect(castAnonVote('poll', POLL, { selections: ['zz'] }))
      .rejects.toMatchObject({ code: 'invalid', reason: 'Invalid option IDs: zz' });
    // Attributed votes are never written through the anonymous path.
    await expect(castAnonVote('poll', 'poll-1', { selections: ['o1'] })).rejects.toBeInstanceOf(ApiError);
    // Outsider: not visible → not-found.
    const outsider = await mkAcct('m5c-out0');
    asAccount(outsider);
    await expect(castAnonVote('poll', POLL, { selections: ['o1'] })).rejects.toMatchObject({ code: 'not-found' });
  });

  let firstReceipt = '';
  let secondReceipt = '';

  it('cast → awaiting-token → waiting-for-relays → relaying → submitted, receipt counted', async () => {
    const voter = accts[1];
    asAccount(voter);
    const st0 = await castAnonVote('poll', POLL, { selections: ['o1'] });
    expect(st0.state).toBe('awaiting-token');
    expect(st0.withdrawn).toBe(false);
    expect(st0.choice).toEqual({ selections: ['o1'] });
    for (let i = 0; i < 5; i++) await dutyAll();
    asAccount(voter);
    expect((await getMyAnonVote('poll', POLL))!.state).toBe('waiting-for-relays');
    const { posted } = twoHops();
    asAccount(voter); await runVotingDuty();
    expect(posted.length).toBeGreaterThan(0);
    expect((await getMyAnonVote('poll', POLL))!.state).toBe('relaying');
    await returnOutbox('poll', POLL);
    asAccount(voter); await runVotingDuty();
    const st = (await getMyAnonVote('poll', POLL))!;
    expect(st.state).toBe('submitted');
    expect(st.receipt).toBeTruthy();
    firstReceipt = st.receipt!;
    // List summary carries progress but never receipt/choice.
    const list = await listVotes(CID);
    const row = list.find((x) => x.id === POLL)!;
    expect(row.my?.state).toBe('submitted');
    expect((row.my as any).receipt).toBeUndefined();
    expect((row.my as any).choice).toBeUndefined();
    const r = await verifyMyReceipt(firstReceipt);
    expect(r.found).toBe(true);
    expect(r.status).toBe('counted');
    expect(r.signatureValid).toBe(true);
    expect(r.verified).toBe(true);
    expect(r.summary).toMatch(/^This ballot is counted/);
    expect(r.optionIds).toEqual([]); // sealed until close
  }, 240000);

  it('change vote → new outbox version under the same ballot key; old receipt shows replaced', async () => {
    const voter = accts[1];
    asAccount(voter);
    const before = (await getVoteSecrets('poll', POLL))!.voter!;
    const st = await changeVote('poll', POLL, { selections: ['o2'] });
    expect(st.choice).toEqual({ selections: ['o2'] });
    asAccount(voter); await runVotingDuty();
    const after = (await getVoteSecrets('poll', POLL))!.voter!;
    expect(after.ballotKey).toBe(before.ballotKey);
    expect(after.token).toEqual(before.token);
    expect(after.ballotCids.length).toBe(before.ballotCids.length + 1);
    const newCid = after.ballotCids[after.ballotCids.length - 1];
    const ob = (after.outbox ?? []).find((o) => o.cid === newCid)!;
    expect(ob).toBeTruthy();
    expect((ob.record as any).data.ballotKey).toBe(before.ballotKey);
    expect((ob.record as any).data.withdrawn).toBeUndefined();
    expect((ob.record as any).previousCid).toBe(firstReceipt);
    twoHops();
    asAccount(voter); await runVotingDuty();
    await returnOutbox('poll', POLL);
    asAccount(voter); await runVotingDuty();
    const now = (await getMyAnonVote('poll', POLL))!;
    expect(now.state).toBe('submitted');
    secondReceipt = now.receipt!;
    expect(secondReceipt).not.toBe(firstReceipt);
    expect((await verifyMyReceipt(firstReceipt)).status).toBe('replaced');
    expect((await verifyMyReceipt(firstReceipt)).summary)
      .toBe('This ballot was replaced by a newer ballot — check the latest receipt.');
    expect((await verifyMyReceipt(secondReceipt)).status).toBe('counted');
  }, 240000);

  it('withdraw → withdrawn flag, receipt shows withdrawn after the relay returns it', async () => {
    const voter = accts[1];
    asAccount(voter);
    const st = await withdrawMyVote('poll', POLL);
    expect(st.withdrawn).toBe(true);
    asAccount(voter); await runVotingDuty();
    twoHops();
    asAccount(voter); await runVotingDuty();
    await returnOutbox('poll', POLL);
    asAccount(voter); await runVotingDuty();
    const now = (await getMyAnonVote('poll', POLL))!;
    expect(now.withdrawn).toBe(true);
    expect(now.state).toBe('submitted');
    const r = await verifyMyReceipt(now.receipt!);
    expect(r.status).toBe('withdrawn');
    expect(r.summary).toBe('This ballot was withdrawn and is not counted.');
    expect(r.verified).toBe(false);
    // Older version now reads withdrawn too (the head is withdrawn).
    expect((await verifyMyReceipt(secondReceipt)).status).toBe('withdrawn');
    const row = (await listVotes(CID)).find((x) => x.id === POLL)!;
    expect(row.my?.withdrawn).toBe(true);
    // Voting again after a withdrawal clears the flag.
    const again = await castAnonVote('poll', POLL, { selections: ['o1'] });
    expect(again.withdrawn).toBe(false);
  }, 240000);

  it('unknown receipt → not-found with the web reason', async () => {
    asAccount(accts[2]);
    const r = await verifyMyReceipt('bafy-not-a-real-receipt');
    expect(r).toEqual({
      found: false, verified: false,
      reason: 'No vote with this receipt was found. Check the receipt for typos — or the vote may not have been recorded.',
    });
  });

  it('private community: a non-member holding the record gets not-found', async () => {
    const outsider = await mkAcct('m5c-out1');
    asAccount(outsider);
    // The anon-ballot record is plaintext and held on this node…
    expect(await _storage.get(secondReceipt)).toBeTruthy();
    // …but the receipt check refuses to answer for a community it holds no key for.
    expect((await verifyMyReceipt(secondReceipt)).found).toBe(false);
    // A member gets the real answer.
    asAccount(accts[3]);
    expect((await verifyMyReceipt(secondReceipt)).found).toBe(true);
  });

  it('getVote exposes the cast gate, electorate and closed-gated results', async () => {
    asAccount(accts[2]);
    const v = await getVote('poll', POLL);
    expect(v.votingOpen).toBe(true);
    expect(v.eligible).toBe(true);
    expect(v.results).toBeNull();
    expect(v.resultsNote).toMatch(/^Results appear when voting closes\. Ballots so far: \d+ · Voting tokens issued: \d+\.$/);
  });
});
