import { MAX_TAG_NAME_LENGTH, tagSlug } from '../../vendor/core/tags';
import { writeRecord } from '../write';
import { ApiError, me, view } from './common';

export interface PublicTag { id: string; name: string }
export async function tagCatalog(): Promise<PublicTag[]> {
  return (await view().heads('tag')).filter(t => typeof t.data.name === 'string').map(t => ({ id: t.data.id, name: t.data.name.slice(0, MAX_TAG_NAME_LENGTH) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
export async function createPublicTag(name: string): Promise<PublicTag> {
  if (!me()) throw new ApiError('device-locked');
  const trimmed = name.trim(), slug = tagSlug(name);
  if (!trimmed || trimmed.length > MAX_TAG_NAME_LENGTH || !slug) throw new ApiError('invalid', 'Use a name of up to 40 characters containing letters or numbers.');
  const existing = await view().head('tag', slug);
  if (existing) return { id: existing.data.id, name: existing.data.name };
  try { await writeRecord({ type: 'tag', id: slug, slug, name: trimmed, createdBy: me() }); }
  catch (e) { if (!(await view().head('tag', slug))) throw e; }
  return { id: slug, name: (await view().head('tag', slug))!.data.name };
}
