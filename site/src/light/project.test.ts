import { verifyRecords } from './verify';
import { project } from './project';
import { mkAccount, sign, publicCommunityFixture } from './fixtures';

describe('projection over verified records', () => {
  it('projects a public community with member and proposal counts', async () => {
    const account = await mkAccount();
    const records = await publicCommunityFixture(account, 'town', 'Townsville');
    records.push(await sign(account, {
      type: 'proposal', id: 'p1', communityId: 'town',
      ownerId: account.accountId, title: 'A public idea', status: 'published',
    }));
    const { accepted, dropped } = await verifyRecords(records);
    expect(dropped).toEqual([]);
    const p = await project(accepted);
    const town = p.communities.find((c) => c.id === 'town');
    expect(town?.name).toBe('Townsville');
    expect(town?.members).toBe(1);
    expect(town?.proposals.map((x) => x.title)).toContain('A public idea');
  });

  it('never projects a private community into the browse UI', async () => {
    const account = await mkAccount();
    const records = [
      account.genesis,
      await sign(account, { type: 'community', id: 'secret', name: 'Secret club', visibility: 'private', ownerId: account.accountId }),
      await sign(account, { type: 'community', id: 'open', name: 'Open hall', visibility: 'public', ownerId: account.accountId }),
    ];
    const { accepted } = await verifyRecords(records);
    const p = await project(accepted);
    expect(p.communities.map((c) => c.id)).toContain('open');
    expect(p.communities.map((c) => c.id)).not.toContain('secret');
  });

  it('an empty verified set yields an empty projection (honest empty state)', async () => {
    const p = await project([]);
    expect(p.communities).toEqual([]);
    expect(p.counts.communities).toBe(0);
  });
});

describe('memory-only guarantee', () => {
  it('touches no web storage, no IndexedDB and no cookies', async () => {
    const storageSpy = jest.fn(() => { throw new Error('storage must not be used'); });
    (globalThis as any).localStorage = { getItem: storageSpy, setItem: storageSpy };
    (globalThis as any).sessionStorage = { getItem: storageSpy, setItem: storageSpy };
    (globalThis as any).indexedDB = { open: storageSpy };
    (globalThis as any).document = { cookie: '' };
    Object.defineProperty((globalThis as any).document, 'cookie', {
      get: storageSpy, set: storageSpy,
    });

    const account = await mkAccount();
    const records = await publicCommunityFixture(account);
    const { accepted } = await verifyRecords(records);
    await project(accepted);

    expect(storageSpy).not.toHaveBeenCalled();
    delete (globalThis as any).localStorage;
    delete (globalThis as any).sessionStorage;
    delete (globalThis as any).indexedDB;
    delete (globalThis as any).document;
  });
});
