/** The durable phone store: reads after startup never go back to AsyncStorage. */
const mockData = new Map<string, string>();
const mockReads: string[] = [];
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (k: string) => { mockReads.push(k); return mockData.get(k) ?? null; },
    setItem: async (k: string, v: string) => { mockData.set(k, v); },
    removeItem: async (k: string) => { mockData.delete(k); },
    getAllKeys: async () => [...mockData.keys()],
    multiRemove: async (ks: string[]) => { for (const k of ks) mockData.delete(k); },
  },
}));

import { AsyncStorageAdapter } from '../node/asyncStorageAdapter';

const rec = (i: number, type = 'community-log-entry') =>
  ({ cid: `cid${i}`, data: { type, id: `e${i}`, seq: i }, timestamp: i, publicKey: 'k', signature: 's', vectorClock: {} }) as any;

beforeEach(() => { mockData.clear(); mockReads.length = 0; });

it('a type query after writes reads no stored object from AsyncStorage (lab phone: ~10 s per query)', async () => {
  const a = new AsyncStorageAdapter('t1.');
  for (let i = 0; i < 50; i++) await a.put(rec(i));
  mockReads.length = 0;
  expect(await a.query({ type: 'community-log-entry' })).toHaveLength(50);
  expect(await a.query({ type: 'community-log-entry' })).toHaveLength(50);
  expect(mockReads.filter((k) => k.includes('obj:'))).toEqual([]);
});

it('a restart loads each object once, then serves reads from memory; results stay fresh copies', async () => {
  const w = new AsyncStorageAdapter('t2.');
  for (let i = 0; i < 10; i++) await w.put(rec(i, i % 2 ? 'poll' : 'proposal'));
  mockReads.length = 0;
  const r = new AsyncStorageAdapter('t2.');
  expect(await r.query({ type: 'poll' })).toHaveLength(5);
  const startupReads = mockReads.filter((k) => k.includes('obj:')).length;
  expect(startupReads).toBe(10);
  const one = await r.get<any>('cid1');
  one!.data.id = 'mutated';
  expect((await r.get<any>('cid1'))!.data.id).toBe('e1');
  expect(mockReads.filter((k) => k.includes('obj:')).length).toBe(startupReads);
  expect(await r.delete('cid1')).toBe(true);
  expect(await r.get('cid1')).toBeUndefined();
  expect(await r.query({ type: 'poll' })).toHaveLength(4);
});

describe('receive order for serving sync (ADR 084)', () => {
  it('pages records in the order first stored, with stable seqs across deletes and restarts', async () => {
    const a = new AsyncStorageAdapter('t9.');
    for (let i = 1; i <= 5; i++) await a.put(rec(i));
    await a.put(rec(2)); // re-put keeps its first seq
    let page = await a.listSince(0, 3);
    expect(page.records.map((r) => r.cid)).toEqual(['cid1', 'cid2', 'cid3']);
    expect(page.seqs).toEqual([1, 2, 3]);
    expect(page.nextSeq).toBe(3);
    await a.delete('cid4');
    page = await a.listSince(3, 10);
    expect(page.records.map((r) => r.cid)).toEqual(['cid5']);
    expect(page.seqs).toEqual([5]);
    expect(await a.headSeq()).toBe(5);
    const id = await a.storeId();
    const again = new AsyncStorageAdapter('t9.');
    expect((await again.listSince(0, 10)).seqs).toEqual([1, 2, 3, 5]);
    expect(await again.storeId()).toBe(id);
    await again.put(rec(6));
    expect((await again.listSince(5, 10)).seqs).toEqual([6]);
  });

  it('a store from before the receive log keeps its existing order', async () => {
    mockData.set('t10.index:cids', JSON.stringify(['cidB', 'cidA']));
    mockData.set('t10.obj:cidB', JSON.stringify({ ...rec(0), cid: 'cidB' }));
    mockData.set('t10.obj:cidA', JSON.stringify({ ...rec(0), cid: 'cidA' }));
    const a = new AsyncStorageAdapter('t10.');
    expect((await a.listSince(0, 10)).records.map((r) => r.cid)).toEqual(['cidB', 'cidA']);
  });

  it('clearing the store gives it a new identity, so peers restart their cursors', async () => {
    const a = new AsyncStorageAdapter('t11.');
    await a.put(rec(1));
    const before = await a.storeId();
    await a.clear();
    expect(await a.storeId()).not.toBe(before);
    expect(await a.headSeq()).toBe(0);
  });
});
