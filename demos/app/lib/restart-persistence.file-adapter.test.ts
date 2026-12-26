/**
 * restart-persistence.file-adapter.test.ts — jest-level fallback for the
 * restart durability check.
 *
 * The REAL two-process evidence lives in scripts/restart-persistence-check.mjs
 * (write phase and verify phase in separate node processes sharing one
 * scratch DEMOS_DATA_DIR). This file approximates a reopen inside a single
 * jest process: it writes SignedObjects through a real FileAdapter into a
 * scratch JSONL under os.tmpdir(), drops that adapter entirely, then opens
 * a SECOND fresh FileAdapter on the same file and asserts the records —
 * including a revoked-collaborator proposal — survived. A second describe
 * block reopens once more to confirm tombstones stay deleted.
 */
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FileAdapter } from '../../lib/hybrid/storage/FileAdapter';

const mkObj = (cid: string, data: Record<string, unknown>) => ({
  cid,
  data,
  signature: 'sig-' + cid,
  publicKey: 'pk-' + cid,
  timestamp: Date.now(),
});

const proposal = mkObj('prop-cid', {
  type: 'proposal',
  id: 'restart-fallback-proposal',
  title: 'Restart v2',
  tagIds: ['tag-restart-new'],
  collaborators: [{ id: 'collab-1', userId: 'restart-invitee', role: 'viewer', status: 'revoked' }],
});
const version1 = mkObj('ver-1', {
  type: 'proposalVersion', id: 'ver-1', proposalId: 'restart-fallback-proposal', version: 1, title: 'Restart v1',
});
const version2 = mkObj('ver-2', {
  type: 'proposalVersion', id: 'ver-2', proposalId: 'restart-fallback-proposal', version: 2, title: 'Restart v2',
});
const tag = mkObj('tag-cid', { type: 'tag', id: 'tag-restart-new', name: 'Restart New' });
const stray = mkObj('stray-cid', { type: 'proposal', id: 'to-delete', title: 'gone' });

let dir: string;
let file: string;

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'demos-restart-adapter-'));
  file = path.join(dir, 'hybrid-storage.jsonl');
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterAll(async () => {
  jest.restoreAllMocks();
  await fs.rm(dir, { recursive: true, force: true });
});

describe('FileAdapter durability — write then reopen (same-process approximation)', () => {
  it('publishes only successful appends and keeps writing after an append fails', async () => {
    const failureFile = path.join(dir, 'append-failure.jsonl');
    const writer = new FileAdapter(failureFile);
    const first = { ...stray, data: { type: 'proposal', authorId: 'author' } };
    const second = { ...tag, data: { type: 'tag', authorId: 'author' } };
    const error = new Error('Transient append failure');
    const append = jest.spyOn(fs, 'appendFile').mockRejectedValueOnce(error);
    try {
      await expect(writer.put(first)).rejects.toBe(error);
      expect(await writer.get(first.cid)).toBeUndefined();
      expect(await writer.headSeq()).toBe(0);
      await expect(writer.put(second)).resolves.toBe(second.cid);
      expect(await writer.get(second.cid)).toEqual(second);
      expect(await new FileAdapter(failureFile).listSince(0, 10)).toMatchObject({
        records: [second], seqs: [1],
      });
    } finally {
      append.mockRestore();
    }
  });

  it('drops the half line a failed append left behind', async () => {
    const partialFile = path.join(dir, 'partial-append.jsonl');
    const writer = new FileAdapter(partialFile);
    await writer.put(stray as any);
    const realAppend = fs.appendFile;
    const append = jest.spyOn(fs, 'appendFile').mockImplementationOnce(async (file, data) => {
      await realAppend(file, String(data).slice(0, 10));
      throw new Error('Disk full');
    });
    try {
      await expect(writer.put(proposal as any)).rejects.toThrow('Disk full');
      await writer.put(tag as any);
      expect(await new FileAdapter(partialFile).listSince(0, 10))
        .toMatchObject({ records: [stray, tag] });
    } finally {
      append.mockRestore();
    }
  });

  it('applies overlapping puts and deletes in log order', async () => {
    const orderedFile = path.join(dir, 'ordered-writes.jsonl');
    const writer = new FileAdapter(orderedFile);
    const record = { ...tag, data: { type: 'tag', authorId: 'author' } };
    const put = writer.put(record);
    const remove = writer.delete(record.cid);
    await expect(Promise.all([put, remove])).resolves.toEqual([record.cid, true]);
    expect(await writer.get(record.cid)).toBeUndefined();
    expect(await new FileAdapter(orderedFile).get(record.cid)).toBeUndefined();
  });

  it('persists proposal, versions, tags and a revoked collaborator record', async () => {
    const writer = new FileAdapter(file);
    for (const obj of [proposal, version1, version2, tag, stray]) await writer.put(obj as any);
    await writer.delete('stray-cid');
    // Writer adapter is dropped — nothing but the JSONL log carries over.

    const reopened = new FileAdapter(file);
    const proposals = await reopened.query<any>({ type: 'proposal' });
    expect(proposals).toHaveLength(1);
    expect(proposals[0].data).toMatchObject({
      id: 'restart-fallback-proposal',
      title: 'Restart v2',
      collaborators: [expect.objectContaining({ userId: 'restart-invitee', status: 'revoked' })],
    });
    const versions = await reopened.query<any>({ type: 'proposalVersion' });
    expect(versions.map(v => v.data?.version).sort()).toEqual([1, 2]);
    const tags = await reopened.query<any>({ type: 'tag' });
    expect(tags.map(t => t.data?.id)).toEqual(['tag-restart-new']);
  });
});

describe('FileAdapter durability — second reopen keeps tombstones', () => {
  it('the deleted record stays deleted after yet another fresh adapter', async () => {
    const thirdOpen = new FileAdapter(file);
    expect(await thirdOpen.get('stray-cid')).toBeUndefined();
    expect(await thirdOpen.get('prop-cid')).toMatchObject({ data: expect.objectContaining({ title: 'Restart v2' }) });
  });
});

describe('FileAdapter receive sequence + store identity', () => {
  let seqDir: string;
  let seqFile: string;

  beforeAll(async () => {
    seqDir = await fs.mkdtemp(path.join(os.tmpdir(), 'demos-seq-adapter-'));
    seqFile = path.join(seqDir, 'hybrid-storage.jsonl');
  });
  afterAll(async () => {
    await fs.rm(seqDir, { recursive: true, force: true });
  });

  it('delete then re-put assigns a NEW seq, identically after reload', async () => {
    const a = new FileAdapter(seqFile);
    await a.put(mkObj('s1', { type: 'tag', id: 's1' }) as any);
    await a.put(mkObj('s2', { type: 'tag', id: 's2' }) as any);
    const first = await a.listSince(0, 100);
    expect(first.seqs).toEqual([1, 2]);
    await a.delete('s1');
    expect(await a.headSeq()).toBe(2);
    // Re-put gets seq 3, not its old slot — a peer whose cursor passed 1
    // is served the record again.
    await a.put(mkObj('s1', { type: 'tag', id: 's1' }) as any);
    const second = await a.listSince(0, 100);
    expect(second.records.map(r => r.cid)).toEqual(['s2', 's1']);
    expect(second.seqs).toEqual([2, 3]);
    expect(await a.listSince(2, 100)).toMatchObject({ seqs: [3] });
    // Reload: the tombstone must produce the same numbering.
    const b = new FileAdapter(seqFile);
    const rebuilt = await b.listSince(0, 100);
    expect(rebuilt.records.map(r => r.cid)).toEqual(['s2', 's1']);
    expect(rebuilt.seqs).toEqual([2, 3]);
    expect(await b.headSeq()).toBe(3);
  });

  it('storeId persists across reopen and changes on clear()', async () => {
    const a = new FileAdapter(seqFile);
    const id1 = await a.storeId();
    expect(id1).toMatch(/^[0-9a-f]{32}$/);
    const b = new FileAdapter(seqFile);
    expect(await b.storeId()).toBe(id1);
    await a.clear();
    const id2 = await a.storeId();
    expect(id2).not.toBe(id1);
    expect(await a.headSeq()).toBe(0);
    // The sidecar survives a fresh adapter too.
    expect(await new FileAdapter(seqFile).storeId()).toBe(id2);
  });
});
