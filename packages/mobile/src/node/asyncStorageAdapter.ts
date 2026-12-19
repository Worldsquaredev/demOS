/**
 * Durable StorageAdapter for React Native, backed by AsyncStorage.
 * Mirrors the desktop FileAdapter role: every SignedObject is persisted
 * under its CID and indexed by type so node data survives app restarts.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type {
  SignedObject,
  QueryOptions,
  StorageAdapter,
} from '../vendor/hybrid/storage/types';

const DEFAULT_PREFIX = 'demos.node.v1.';
const CID_KEY = (prefix: string, cid: string) => `${prefix}obj:${cid}`;
const TYPE_KEY = (prefix: string, type: string) => `${prefix}type:${type}`;

export class AsyncStorageAdapter implements StorageAdapter {
  private typeIndex = new Map<string, Set<string>>();
  private allCids = new Set<string>();
  // Raw JSON per cid, write-through. Startup already reads every object to
  // build the type index; keeping the string makes later reads a parse, not
  // a native-bridge call. The hybrid store drops its query cache on every
  // write, so a type query re-read every object of that type from
  // AsyncStorage: ~10 s for the log-entry list on the lab phone, paid by
  // each stored record. get() still returns a fresh object every time.
  private raw = new Map<string, string>();
  private ready: Promise<void>;
  private indexKey: string;
  /** ADR 084: receive order for serving sync. Append-only list of cids in
   *  the order first stored; a record's receive seq is its position + 1.
   *  Deleted records leave their slot (skipped when served), so seqs never
   *  shift under a peer's cursor. */
  private recvLog: string[] = [];
  private seqByCid = new Map<string, number>();
  private recvKey: string;
  private storeIdKey: string;
  private id = '';

  // prefix isolates record-store generations (M1c uses 'demos.node.v2.',
  // leaving v1 data untouched); default keeps previous behavior.
  constructor(private readonly prefix = DEFAULT_PREFIX) {
    this.indexKey = `${prefix}index:cids`;
    this.recvKey = `${prefix}index:recvlog`;
    this.storeIdKey = `${prefix}index:storeId`;
    this.ready = this.loadIndexes();
  }

  private async loadIndexes(): Promise<void> {
    this.id = (await AsyncStorage.getItem(this.storeIdKey)) ?? '';
    if (!this.id) {
      this.id = `phone-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      await AsyncStorage.setItem(this.storeIdKey, this.id);
    }
    const raw = await AsyncStorage.getItem(this.indexKey);
    const log = await AsyncStorage.getItem(this.recvKey);
    this.recvLog = log ? (JSON.parse(log) as string[]) : [];
    this.recvLog.forEach((cid, i) => this.seqByCid.set(cid, i + 1));
    if (!raw) return;
    const cids = JSON.parse(raw) as string[];
    // Stores from before the receive log: existing records keep their
    // index order (the order they were stored in).
    let added = false;
    for (const cid of cids) if (!this.seqByCid.has(cid)) { this.recvLog.push(cid); this.seqByCid.set(cid, this.recvLog.length); added = true; }
    if (added) await AsyncStorage.setItem(this.recvKey, JSON.stringify(this.recvLog));
    for (const cid of cids) this.allCids.add(cid);
    for (const cid of cids) {
      const objRaw = await AsyncStorage.getItem(CID_KEY(this.prefix, cid));
      if (!objRaw) continue;
      this.raw.set(cid, objRaw);
      const type = (JSON.parse(objRaw) as SignedObject<{ type?: string }>).data?.type;
      if (!type) continue;
      const set = this.typeIndex.get(type) ?? new Set<string>();
      set.add(cid);
      this.typeIndex.set(type, set);
    }
  }

  private async persistIndex(): Promise<void> {
    await AsyncStorage.setItem(this.indexKey, JSON.stringify([...this.allCids]));
  }

  async put<T>(data: SignedObject<T>): Promise<string> {
    await this.ready;
    if (!data?.cid) throw new Error('Object missing cid');
    const json = JSON.stringify(data);
    await AsyncStorage.setItem(CID_KEY(this.prefix, data.cid), json);
    this.raw.set(data.cid, json);
    this.allCids.add(data.cid);
    const type = (data.data as { type?: string } | undefined)?.type;
    if (type) {
      const set = this.typeIndex.get(type) ?? new Set<string>();
      set.add(data.cid);
      this.typeIndex.set(type, set);
    }
    if (!this.seqByCid.has(data.cid)) {
      this.recvLog.push(data.cid);
      this.seqByCid.set(data.cid, this.recvLog.length);
      await AsyncStorage.setItem(this.recvKey, JSON.stringify(this.recvLog));
    }
    await this.persistIndex();
    return data.cid;
  }

  /** Records stored after receive seq `seq`, in receive order. */
  async listSince(seq: number, limit: number) {
    await this.ready;
    const records: SignedObject<unknown>[] = [];
    const seqs: number[] = [];
    let i = Math.max(0, Math.floor(seq));
    for (; i < this.recvLog.length && records.length < limit; i++) {
      const cid = this.recvLog[i];
      if (!this.allCids.has(cid)) continue;
      const obj = await this.get(cid);
      if (!obj) continue;
      records.push(obj);
      seqs.push(i + 1);
    }
    return { records, seqs, nextSeq: seqs.length ? seqs[seqs.length - 1] : (i > seq ? i : seq) };
  }

  async headSeq(): Promise<number> {
    await this.ready;
    return this.recvLog.length;
  }

  async storeId(): Promise<string> {
    await this.ready;
    return this.id;
  }

  /** Index-only membership check: no read of the stored object. The pull
   *  loop skips already-held records with this (a full read costs ~0.5 s
   *  per record on a busy phone). */
  async has(cid: string): Promise<boolean> {
    await this.ready;
    return this.allCids.has(cid);
  }

  async get<T>(cid: string): Promise<SignedObject<T> | undefined> {
    await this.ready;
    let raw = this.raw.get(cid) ?? null;
    if (raw === null && this.allCids.has(cid)) {
      raw = await AsyncStorage.getItem(CID_KEY(this.prefix, cid));
      if (raw) this.raw.set(cid, raw);
    }
    return raw ? (JSON.parse(raw) as SignedObject<T>) : undefined;
  }

  async query<T>(options: QueryOptions): Promise<SignedObject<T>[]> {
    await this.ready;
    const cids = options.type
      ? [...(this.typeIndex.get(options.type) ?? [])]
      : [...this.allCids];
    const results: SignedObject<T>[] = [];
    for (const cid of cids) {
      const obj = await this.get<T>(cid);
      if (!obj) continue;
      if (options.authorId && obj.data?.authorId !== options.authorId) continue;
      results.push(obj);
    }
    const order = options.sortOrder === 'asc' ? 1 : -1;
    results.sort((a, b) =>
      options.sortBy === 'cid' ? order * a.cid.localeCompare(b.cid) : order * (a.timestamp - b.timestamp)
    );
    const start = options.offset ?? 0;
    return results.slice(start, options.limit ? start + options.limit : undefined);
  }

  async delete(cid: string): Promise<boolean> {
    await this.ready;
    const obj = await this.get(cid);
    if (!obj) return false;
    const type = (obj.data as { type?: string } | undefined)?.type;
    if (type) this.typeIndex.get(type)?.delete(cid);
    this.allCids.delete(cid);
    this.raw.delete(cid);
    await AsyncStorage.removeItem(CID_KEY(this.prefix, cid));
    await this.persistIndex();
    return true;
  }

  async clear(): Promise<void> {
    await this.ready;
    const keys = await AsyncStorage.getAllKeys();
    await AsyncStorage.multiRemove(keys.filter(k => k.startsWith(this.prefix)));
    this.typeIndex.clear();
    this.allCids.clear();
    this.raw.clear();
    this.recvLog = [];
    this.seqByCid.clear();
    // A wiped store is a new store: peers restart their cursors.
    this.id = `phone-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    await AsyncStorage.setItem(this.storeIdKey, this.id);
  }

  async count(): Promise<number> {
    await this.ready;
    return this.allCids.size;
  }
  async getSyncStatus(key: string): Promise<unknown> {
    await this.ready;
    const raw = await AsyncStorage.getItem(`${this.prefix}sync:${key}`);
    return raw ? JSON.parse(raw) : null;
  }

  async setSyncStatus(key: string, value: unknown): Promise<void> {
    await this.ready;
    await AsyncStorage.setItem(`${this.prefix}sync:${key}`, JSON.stringify(value));
  }
}
