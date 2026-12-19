import hybridStorage from './hybrid-storage';
import { pickHeads } from './crdt-merge';
import { StorageTransaction } from './storage-transaction';
import { v4 as uuidv4 } from 'uuid';
import { tagSlug, MAX_TAG_NAME_LENGTH, MAX_TAGS_PER_PROPOSAL } from '../../lib/core/tags';
export { tagSlug, MAX_TAG_NAME_LENGTH, MAX_TAGS_PER_PROPOSAL };

// Tag records in HybridStorage — same adapter seam as the other stores.
// A tag's logical id is derived from its slug (`tag-<slug>`), so two
// writers creating "Foo" and "foo" land on the same logical record and
// pickHeads collapses them to one — dedupe by slug is structural, not
// just a lookup-time nicety.
const TYPE = 'tag';
const unwrap = (r: any) => ({ ...(r.data ?? r), cid: r.cid });
const heads = async () =>
  pickHeads(await hybridStorage.query<any>(TYPE)).map(unwrap);

export interface StoredTag {
  id: string;
  type: 'tag';
  name: string;
  slug: string;
  createdBy: string;
  createdAt: string;
}

export const tagStorage = {
  async getAll(): Promise<StoredTag[]> {
    return heads() as Promise<StoredTag[]>;
  },
  async get(id: string): Promise<StoredTag | null> {
    return ((await heads()) as StoredTag[]).find((t) => t.id === id) ?? null;
  },
  async findBySlug(slug: string): Promise<StoredTag | null> {
    return ((await heads()) as StoredTag[]).find((t) => t.slug === slug) ?? null;
  },
  async create(name: string, createdBy: string, writeToken?: string): Promise<StoredTag> {
    const trimmed = name.trim();
    const tag: StoredTag = {
      id: tagSlug(trimmed),
      type: TYPE,
      name: trimmed,
      slug: tagSlug(trimmed),
      createdBy,
      createdAt: new Date().toISOString(),
    };
    await hybridStorage.store({ ...tag, ...(writeToken ? { writeToken } : {}) });
    if (!(await this.get(tag.id))) throw new Error('Tag persistence not confirmed');
    return tag;
  },
  /** Resolve-or-create by name; slug dedupe is case-insensitive. */
  async findOrCreate(name: string, createdBy: string): Promise<StoredTag | null> {
    const slug = tagSlug(name);
    if (!slug) return null;
    const existing = await this.findBySlug(slug);
    if (existing) return existing;
    return this.create(name, createdBy);
  },
};

/** Public tag shape — never internal storage metadata. */
export const publicTag = (t: StoredTag) => ({ id: t.id, name: t.name, slug: t.slug });

/** Resolve stored tagIds to public shapes, dropping dangling ids. */
export async function resolveTagRefs(tagIds: unknown): Promise<{ id: string; name: string }[]> {
  if (!Array.isArray(tagIds)) return [];
  const tags: { id: string; name: string }[] = [];
  const seen = new Set<string>();
  for (const id of tagIds) {
    if (typeof id !== 'string' || seen.has(id)) continue;
    const tag = await tagStorage.get(id);
    if (tag) {
      seen.add(id);
      tags.push({ id: tag.id, name: tag.name });
    }
  }
  return tags;
}

/**
 * The proposal tag contract is split into two phases so a rejected save
 * can never leave catalog records behind:
 *
 *   planTagIds   — pure: validates the whole list, resolves existing
 *                  ids and slugs, and computes which new tags WOULD be
 *                  created. Returns null on ANY invalid item, before a
 *                  single write happens.
 *   commitTagPlan — creates only the planned catalog records (with
 *                  best-effort rollback if a write fails mid-commit)
 *                  and returns the final tagIds.
 *
 * Routes must run planTagIds BEFORE auth/freeze checks pass — actually
 * before the commit point — and call commitTagPlan only once every
 * other validation has succeeded.
 */
export interface TagPlan {
  /** Ids of tags that already exist in the catalog. */
  resolvedIds: string[];
  /** New names to create, deduped by slug. */
  create: { name: string; slug: string }[];
}

export async function planTagIds(raw: unknown): Promise<TagPlan | null> {
  if (!Array.isArray(raw) || raw.length > MAX_TAGS_PER_PROPOSAL) return null;
  const resolvedIds: string[] = [];
  const create: { name: string; slug: string }[] = [];
  const plannedSlugs = new Set<string>();
  for (const item of raw) {
    let id: unknown;
    let name: unknown;
    if (typeof item === 'string') {
      name = item;
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      id = (item as any).id;
      name = (item as any).name;
    } else {
      return null;
    }
    if (id !== undefined && typeof id !== 'string') return null;
    if (name !== undefined && typeof name !== 'string') return null;

    if (typeof id === 'string' && id.length > 0) {
      const existing = await tagStorage.get(id);
      if (existing) {
        resolvedIds.push(existing.id);
        continue;
      }
      if (typeof name !== 'string') return null; // unknown id, nothing to fall back on
    }
    if (typeof name === 'string') {
      const trimmed = name.trim();
      if (trimmed.length < 1 || trimmed.length > MAX_TAG_NAME_LENGTH) return null;
      const slug = tagSlug(trimmed);
      if (!slug) return null;
      const existing = await tagStorage.findBySlug(slug);
      if (existing) {
        resolvedIds.push(existing.id);
        continue;
      }
      if (!plannedSlugs.has(slug)) {
        plannedSlugs.add(slug);
        create.push({ name: trimmed, slug });
      }
      continue;
    }
    return null; // neither id nor name supplied
  }
  return { resolvedIds: [...new Set(resolvedIds)], create };
}

/** Remove every stored record of a logical tag id — rollback helper. */
async function deleteTagRecords(tagId: string): Promise<void> {
  const records = (await hybridStorage.query<any>(TYPE))
    .filter((o: any) => (o.data as any)?.id === tagId);
  await Promise.all(records.map((o: any) => hybridStorage.delete(o.cid).catch(() => false)));
}

/** Best-effort rollback for tags a failed save committed. */
export async function deleteTagsByIds(tagIds: string[]): Promise<void> {
  await Promise.all(tagIds.map((id) => deleteTagRecords(id).catch(() => {})));
}

/**
 * Create the planned tags and return the final tagIds plus which tag
 * ids this commit actually created (so a later failure can roll back).
 * On a mid-commit storage error the records it already wrote are
 * deleted best-effort before the error propagates.
 */
export async function commitTagPlan(
  plan: TagPlan,
  createdBy: string,
  transaction?: StorageTransaction
): Promise<{ tagIds: string[]; createdIds: string[] }> {
  const createdIds: string[] = [];
  const extra: string[] = [];
  try {
    for (const item of plan.create) {
      // findOrCreate re-checks the slug — a concurrent commit dedupes
      // instead of writing a duplicate record.
      const before = await tagStorage.findBySlug(item.slug);
      const token = uuidv4();
      if (!before && transaction) transaction.undo(async () => {
        const owned = (await hybridStorage.query<any>(TYPE)).filter(r => r.data?.writeToken === token);
        for (const record of owned) {
          if (!(await hybridStorage.delete(record.cid))) throw new Error('Tag rollback deletion failed');
        }
        if ((await hybridStorage.query<any>(TYPE)).some(r => r.data?.writeToken === token)) {
          throw new Error('Tag rollback not confirmed');
        }
      });
      const tag = before ?? await tagStorage.create(item.name, createdBy, transaction ? token : undefined);
      if (!tag) throw new Error(`Could not create tag "${item.name}"`);
      if (!before) createdIds.push(tag.id);
      extra.push(tag.id);
    }
  } catch (error) {
    if (!transaction) await deleteTagsByIds(createdIds);
    throw error;
  }
  return { tagIds: [...new Set([...plan.resolvedIds, ...extra])], createdIds };
}

/** Convenience: plan + commit in one call. Prefer the split phases in
    routes so validation can run before the point of no return. */
export async function resolveTagIds(raw: unknown, createdBy: string): Promise<string[] | null> {
  const plan = await planTagIds(raw);
  if (!plan) return null;
  const { tagIds } = await commitTagPlan(plan, createdBy);
  return tagIds;
}
