export const MAX_TAG_NAME_LENGTH = 40;
export const MAX_TAGS_PER_PROPOSAL = 20;
export const tagSlug = (name: string): string => name.trim().toLowerCase()
  .replace(/[^\w\s-]/g, '').replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
