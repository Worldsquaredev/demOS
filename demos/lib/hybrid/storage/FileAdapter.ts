/**
 * FileAdapter — durable, append-only JSONL storage for server-side use.
 *
 * Each SignedObject is appended to a single JSONL log. An in-memory index
 * (cid -> object) is rebuilt at boot; deletions append tombstones so the
 * log stays append-only. This is intentionally simple — it provides real
 * durability for development and small deployments without a database.
 */
import { promises as fs } from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';
import type { StorageAdapter, SignedObject, QueryOptions } from './types';

interface Tombstone {
  __tombstone: true;
  cid: string;
}

export class FileAdapter implements StorageAdapter {
  private filePath: string;
  private index: Map<string, SignedObject<unknown>> = new Map();
  private syncStatus: Map<string, unknown> = new Map();
  // Local receive sequence per cid — assigned on first store, rebuilt at
  // boot from first-occurrence append order (a tombstone clears the entry,
  // so a re-put gets a new seq, matching runtime).
  private seqByCid: Map<string, number> = new Map();
  private recvSeq = 0;
  private id: string | null = null;
  private ready: Promise<void>;
  private writeQueue: Promise<void> = Promise.resolve();

  private idPath: string;

  constructor(filePath = path.join(process.cwd(), '.data', 'hybrid-storage.jsonl')) {
    this.filePath = filePath;
    this.idPath = filePath.replace(/\.jsonl$/i, '') + '.id';
    this.ready = this.init();
  }

  private async init() {
    try {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const content = await fs.readFile(this.filePath, 'utf8').catch(() => '');
      for (const line of content.split('\n')) {
        if (!line.trim()) continue;
        try {
          const obj = JSON.parse(line);
          if (obj.__tombstone) {
            this.index.delete(obj.cid);
            // A re-put after delete gets a NEW receive seq — the rebuilt
            // numbering then matches what runtime assigns.
            this.seqByCid.delete(obj.cid);
          } else if (obj.cid) {
            this.index.set(obj.cid, obj);
            if (!this.seqByCid.has(obj.cid)) this.seqByCid.set(obj.cid, ++this.recvSeq);
          }
        } catch {
          // Corrupt line — skip; do not fail boot on a bad record.
        }
      }
      // Store identity — peers keep cursors per (origin, storeId) so a
      // wiped store is re-pulled from scratch instead of skipped.
      this.id = await fs.readFile(this.idPath, 'utf8').then((s) => s.trim()).catch(() => '');
      if (!this.id) {
        this.id = randomBytes(16).toString('hex');
        await fs.writeFile(this.idPath, this.id);
      }
      console.log(`[FileAdapter] Loaded ${this.index.size} objects from ${this.filePath}`);
    } catch (error) {
      console.error('[FileAdapter] Init failed:', error);
      throw error;
    }
  }

  private enqueueWrite<T>(write: () => Promise<T>): Promise<T> {
    const pending = this.writeQueue.then(write);
    this.writeQueue = pending.then(() => {}, () => {});
    return pending;
  }

  /** A failed append can leave half a line, which the next record would join. */
  private async appendLine(entry: object) {
    const { size } = await fs.stat(this.filePath).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
      return { size: 0 };
    });
    try {
      await fs.appendFile(this.filePath, JSON.stringify(entry) + '\n');
    } catch (error) {
      await fs.truncate(this.filePath, size).catch(() => {});
      throw error;
    }
  }

  async put<T>(signedObject: SignedObject<T>): Promise<string> {
    await this.ready;
    const cid = signedObject.cid || `file-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const obj = { ...signedObject, cid };
    await this.enqueueWrite(async () => {
      await this.appendLine(obj);
      this.index.set(cid, obj as SignedObject<unknown>);
      if (!this.seqByCid.has(cid)) this.seqByCid.set(cid, ++this.recvSeq);
    });
    return cid;
  }

  async listSince(seq: number, limit: number) {
    await this.ready;
    const rows: { s: number; o: SignedObject<unknown> }[] = [];
    for (const [cid, o] of this.index) {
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
    await this.ready;
    return this.recvSeq;
  }

  async get<T>(cid: string): Promise<SignedObject<T> | undefined> {
    await this.ready;
    return this.index.get(cid) as SignedObject<T> | undefined;
  }

  async query<T>(options: QueryOptions): Promise<SignedObject<T>[]> {
    await this.ready;
    let results: SignedObject<T>[] = [];
    for (const record of this.index.values()) {
      const data = record.data as { type?: string; authorId?: string };
      if (options.type && data.type !== options.type) continue;
      if (options.authorId && data.authorId !== options.authorId) continue;
      results.push(record as SignedObject<T>);
    }
    if (options.sortBy === 'timestamp') {
      results.sort((a, b) =>
        options.sortOrder === 'desc' ? b.timestamp - a.timestamp : a.timestamp - b.timestamp
      );
    }
    if (options.offset) results = results.slice(options.offset);
    if (options.limit) results = results.slice(0, options.limit);
    return results;
  }

  async delete(cid: string): Promise<boolean> {
    await this.ready;
    return this.enqueueWrite(async () => {
      if (!this.index.has(cid)) return false;
      const tombstone: Tombstone = { __tombstone: true, cid };
      await this.appendLine(tombstone);
      this.index.delete(cid);
      this.seqByCid.delete(cid);
      return true;
    });
  }

  async storeId() {
    await this.ready;
    return this.id!;
  }

  async clear(): Promise<void> {
    await this.ready;
    this.index.clear();
    this.seqByCid.clear();
    this.recvSeq = 0;
    this.id = randomBytes(16).toString('hex');
    await fs.writeFile(this.idPath, this.id);
    await fs.writeFile(this.filePath, '');
  }

  async getSyncStatus(key: string): Promise<unknown> {
    await this.ready;
    return this.syncStatus.get(key);
  }

  async setSyncStatus(key: string, value: unknown): Promise<void> {
    await this.ready;
    this.syncStatus.set(key, value);
  }
}

export default FileAdapter;
