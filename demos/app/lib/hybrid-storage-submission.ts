import hybridStorage from './hybrid-storage';
import { pickHeads } from './crdt-merge';
import { v4 as uuidv4 } from 'uuid';

const unwrap = (r: any) => ({ ...(r.data ?? r), cid: r.cid });
const heads = async (type: string) =>
  pickHeads(await hybridStorage.query<any>(type)).map(unwrap);

export const submissionStorage = {
  async getAll() {
    return heads('submission');
  },
  async get(id: string) {
    return (await this.getAll()).find((s: any) => s.id === id) ?? null;
  },
  async put(id: string, submission: any) {
    return hybridStorage.store({ ...submission, type: 'submission', id });
  },
  async update(id: string, fields: Record<string, any>) {
    const existing = await this.get(id);
    if (!existing) return null;
    const { cid, ...data } = existing;
    const updated = { ...data, ...fields, id, updatedAt: new Date().toISOString() };
    await this.put(id, updated);
    return updated;
  },
  async delete(id: string) {
    const versions = (await hybridStorage.query<any>('submission'))
      .filter((o: any) => (o.data as any)?.id === id);
    const results = await Promise.all(versions.map((o: any) => hybridStorage.delete(o.cid)));
    return results.some(Boolean);
  },
  newId: uuidv4,
};
