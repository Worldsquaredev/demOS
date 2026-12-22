import { removedReason, REMOVED_ACCOUNTS, REMOVED_RECORD_IDS, isRetiredGeoId } from './removed';

const FIXTURE_A = 'did:demos:8ab7822450692b1452f5eb1b5140056806afc2d041fbff1bbd1e7b68d6bcc709';
const QA = '2427aea0-8f93-488e-86af-c81163e055a6';
const rec = (data: Record<string, unknown>, cid = 'bafkreiexample') => ({ cid, data });

describe('ADR 077 removal list', () => {
  it('lists the eight accounts and never the kept people', () => {
    expect(REMOVED_ACCOUNTS.size).toBe(8);
    for (const a of REMOVED_ACCOUNTS) {
      expect(a).toMatch(/^did:demos:[0-9a-f]{64}$/);
      expect(a.startsWith('did:demos:57453334')).toBe(false); // Joe
      expect(a.startsWith('did:demos:528e4fda')).toBe(false); // Kat
    }
    expect([...REMOVED_RECORD_IDS]).toEqual([QA, '1d2e8073-2d24-47fe-9b5b-a219fd766a63']);
  });

  it('catches records authored by, about, or keyed on a removed account', () => {
    expect(removedReason(rec({ type: 'profile', id: FIXTURE_A, authorId: FIXTURE_A }))).toBe('removed-test-data');
    expect(removedReason(rec({ type: 'sigchain-link', accountId: FIXTURE_A, op: 'genesis' }))).toBe('removed-test-data');
    expect(removedReason(rec({ type: 'membership', id: `c1|${FIXTURE_A}`, communityId: 'c1', accountId: FIXTURE_A, authorId: 'did:demos:other' }))).toBe('removed-test-data');
    expect(removedReason(rec({ type: 'poll-key', id: `poll-key|${FIXTURE_A}`, authorId: FIXTURE_A }))).toBe('removed-test-data');
  });

  it('catches the QA proposal and anything referencing it', () => {
    expect(removedReason(rec({ type: 'proposal', id: QA }))).toBe('removed-test-data');
    expect(removedReason(rec({ type: 'comment', id: 'x', targetId: QA }))).toBe('removed-test-data');
    expect(removedReason(rec({ type: 'poll', id: `${QA}|consent|1`, proposalId: QA }))).toBe('removed-test-data');
    expect(removedReason(rec({ type: 'proposal', id: 'p' }, 'bafkreiacytj6wl25qkqtqfmzpfiru6xcgptwtrpwvk5jkjunaew2vsse3y'))).toBe('removed-test-data');
  });

  it('catches the retired country groups and records inside them', () => {
    expect(isRetiredGeoId('geo:country:france')).toBe(true);
    expect(removedReason(rec({ type: 'community', id: 'geo:country:france' }))).toBe('removed-built-in');
    expect(removedReason(rec({ type: 'membership', id: 'geo:country:japan|did:demos:abc', communityId: 'geo:country:japan' }))).toBe('removed-built-in');
  });

  it('leaves everything else alone', () => {
    expect(removedReason(rec({ type: 'profile', id: 'did:demos:57453334aaaa', authorId: 'did:demos:57453334aaaa', name: 'Joe' }))).toBeNull();
    expect(removedReason(rec({ type: 'comment', id: 'c', body: `mentions ${QA} in text`, authorId: 'did:demos:k' }))).toBeNull();
    expect(removedReason(rec({ type: 'community', id: 'geography-club', name: 'geo:country:x fans' }))).toBeNull();
    expect(removedReason(rec({ type: 'comment', id: 'c2', body: FIXTURE_A, authorId: 'did:demos:k' }))).toBeNull();
    expect(removedReason(null)).toBeNull();
  });
});

it("removes the owner's test group of 2026-12-21 and everything in it", () => {
  const g = '1d2e8073-2d24-47fe-9b5b-a219fd766a63';
  expect(removedReason({ cid: 'x', data: { type: 'community', id: g, name: 'zdsflvbSfb' } } as never)).toBe('removed-test-data');
  expect(removedReason({ cid: 'y', data: { type: 'membership', id: `${g}|did:demos:abc`, communityId: g } } as never)).toBe('removed-test-data');
  expect(removedReason({ cid: 'z', data: { type: 'community', id: 'another-group', name: g } } as never)).toBeNull();
});
