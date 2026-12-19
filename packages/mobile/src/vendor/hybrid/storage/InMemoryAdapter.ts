/**
 * In-memory storage adapter for HybridStorage
 * Used as a fallback when other storage adapters are not available
 */
import type { StorageAdapter, SignedObject, QueryOptions } from './types';

export class InMemoryAdapter implements StorageAdapter {
  private storage: Map<string, SignedObject<any>> = new Map();
  private syncStatus: Map<string, unknown> = new Map();
  private seqByCid: Map<string, number> = new Map();
  private recvSeq = 0;
  private id = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);

  constructor() {
    console.log('Initialized InMemoryAdapter');
  }

  async put<T>(signedObject: SignedObject<T>): Promise<string> {
    const cid = signedObject.cid || `mem-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const objectToStore = {
      ...signedObject,
      cid
    };
    this.storage.set(cid, objectToStore);
    if (!this.seqByCid.has(cid)) this.seqByCid.set(cid, ++this.recvSeq);
    return cid;
  }

  async listSince(seq: number, limit: number) {
    const rows: { s: number; o: SignedObject<any> }[] = [];
    for (const [cid, o] of this.storage) {
      const s = this.seqByCid.get(cid);
      if (s !== undefined && s > seq) rows.push({ s, o });
    }
    rows.sort((a, b) => a.s - b.s);
    const page = rows.slice(0, limit);
    return {
      records: page.map((r) => r.o),
      seqs: page.map((r) => r.s),
      nextSeq: page.length ? page[page.length - 1].s : seq,
    };
  }

  async headSeq() {
    return this.recvSeq;
  }

  async storeId() {
    return this.id;
  }
  
  async get<T>(cid: string): Promise<SignedObject<T> | undefined> {
    return this.storage.get(cid) as SignedObject<T> | undefined;
  }
  
  async query<T>(options: QueryOptions): Promise<SignedObject<T>[]> {
    let results: SignedObject<T>[] = [];

    for (const obj of this.storage.values()) {
      // Simple filtering based on type
      if (options.type && obj.data.type !== options.type) {
        continue;
      }
      if (options.authorId && (obj.data as { authorId?: string }).authorId !== options.authorId) {
        continue;
      }
      results.push(obj as SignedObject<T>);
    }

    if (options.sortBy === 'timestamp') {
      results.sort((a, b) =>
        options.sortOrder === 'desc' ? b.timestamp - a.timestamp : a.timestamp - b.timestamp
      );
    } else if (options.sortBy === 'cid') {
      results.sort((a, b) =>
        options.sortOrder === 'desc' ? b.cid.localeCompare(a.cid) : a.cid.localeCompare(b.cid)
      );
    }
    if (options.offset) results = results.slice(options.offset);
    if (options.limit !== undefined) results = results.slice(0, options.limit);

    return results;
  }
  
  async delete(cid: string): Promise<boolean> {
    this.seqByCid.delete(cid);
    return this.storage.delete(cid);
  }
  
  async clear(): Promise<void> {
    this.storage.clear();
    this.seqByCid.clear();
    this.recvSeq = 0;
    this.id = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  }
  
  async getSyncStatus(key: string): Promise<unknown> {
    return this.syncStatus.get(key);
  }
  
  async setSyncStatus(key: string, value: unknown): Promise<void> {
    this.syncStatus.set(key, value);
  }
}

export default InMemoryAdapter;
