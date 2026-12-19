import { communityStorage } from './hybrid-storage-community';
// engine enforcement covered by lib/core/records/engine.test.ts and m2b1.test.ts
import { optOutOfEngine } from '@/test-utils/engine-opt-out';
optOutOfEngine();

describe('communityStorage on hybrid storage', () => {
  it('creates and reads a community', async () => {
    await communityStorage.put('c1', {
      id: 'c1',
      name: 'Test Club',
      createdById: 'did:ethr:0xowner',
      memberIds: ['did:ethr:0xowner'],
      createdAt: new Date().toISOString(),
    });
    const c = await communityStorage.get('c1');
    expect(c).not.toBeNull();
    expect(c!.name).toBe('Test Club');
    expect(c!.memberIds).toEqual(['did:ethr:0xowner']);
  });

  it('joins idempotently and never loses a member to stale reads', async () => {
    await communityStorage.join('c1', 'did:ethr:0xmember1');
    await communityStorage.join('c1', 'did:ethr:0xmember1');
    await communityStorage.join('c1', 'did:ethr:0xmember2');
    const c = await communityStorage.get('c1');
    expect(c!.memberIds).toEqual(
      expect.arrayContaining(['did:ethr:0xowner', 'did:ethr:0xmember1', 'did:ethr:0xmember2'])
    );
    expect(c!.memberIds.length).toBe(3);
    expect(await communityStorage.isMember('c1', 'did:ethr:0xmember2')).toBe(true);
    expect(await communityStorage.isMember('c1', 'did:ethr:0xoutsider')).toBe(false);
  });

  it('updates deterministically (dominating vectorClock beats same-ms ties)', async () => {
    for (let i = 0; i < 5; i++) {
      await communityStorage.update('c1', { description: `rev-${i}` });
    }
    const c = await communityStorage.get('c1');
    expect(c!.description).toBe('rev-4');
  });

  it('returns null when joining a missing community', async () => {
    expect(await communityStorage.join('nope', 'did:ethr:0xx')).toBeNull();
  });
});
