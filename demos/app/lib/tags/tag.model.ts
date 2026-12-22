import { z } from 'zod';

// Base tag schema
export const tagSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  color: z.string().optional(),
  description: z.string().optional(),
  category: z.enum([
    'topic',       // General topic/subject tags
    'location',    // Geographic locations (cities, countries, regions)
    'interest',    // User interests
    'skill',       // Skills and expertise
    'governance',  // Governance-related tags
    'technical',   // Technical topics
    'social',      // Social aspects
    'status',      // Status indicators
    'custom',      // User-defined custom tags
  ]).default('topic'),
  metadata: z.record(z.string(), z.any()).optional(),
  createdAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional(),
});

export type Tag = z.infer<typeof tagSchema>;

// Tag reference schema (for attaching to entities)
export const tagReferenceSchema = z.object({
  id: z.string(),
  entityType: z.enum([
    'user',
    'proposal',
    'poll',
    'event',
    'comment',
    'document',
    'project',
    'organization',
    'other'
  ]),
  entityId: z.string(),
  tagId: z.string(),
  createdAt: z.string().datetime(),
  createdBy: z.string().optional(),
});

export type TagReference = z.infer<typeof tagReferenceSchema>;

// Tag category definitions with predefined tags
export const TAG_CATEGORIES = {
  TOPICS: [
    { id: 'governance', name: 'Governance', color: 'bg-blue-100 text-blue-800' },
    { id: 'finance', name: 'Finance', color: 'bg-green-100 text-green-800' },
    { id: 'community', name: 'Community', color: 'bg-yellow-100 text-yellow-800' },
    { id: 'technical', name: 'Technical', color: 'bg-red-100 text-red-800' },
    { id: 'infrastructure', name: 'Infrastructure', color: 'bg-purple-100 text-purple-800' },
    { id: 'education', name: 'Education', color: 'bg-pink-100 text-pink-800' },
    { id: 'research', name: 'Research', color: 'bg-indigo-100 text-indigo-800' },
    { id: 'social', name: 'Social', color: 'bg-gray-100 text-gray-800' },
    { id: 'environmental', name: 'Environmental', color: 'bg-emerald-100 text-emerald-800' },
    { id: 'policy', name: 'Policy', color: 'bg-cyan-100 text-cyan-800' },
  ],
  LOCATIONS: [
    { id: 'north-america', name: 'North America', category: 'location' },
    { id: 'europe', name: 'Europe', category: 'location' },
    { id: 'asia', name: 'Asia', category: 'location' },
    { id: 'africa', name: 'Africa', category: 'location' },
    { id: 'south-america', name: 'South America', category: 'location' },
    { id: 'oceania', name: 'Oceania', category: 'location' },
  ],
  INTERESTS: [
    { id: 'blockchain', name: 'Blockchain', category: 'interest' },
    { id: 'democracy', name: 'Democracy', category: 'interest' },
    { id: 'civic-tech', name: 'Civic Tech', category: 'interest' },
    { id: 'sustainability', name: 'Sustainability', category: 'interest' },
    { id: 'urban-planning', name: 'Urban Planning', category: 'interest' },
    { id: 'public-policy', name: 'Public Policy', category: 'interest' },
  ],
  STATUS: [
    { id: 'urgent', name: 'Urgent', color: 'bg-rose-100 text-rose-800', category: 'status' },
    { id: 'long-term', name: 'Long-term', color: 'bg-amber-100 text-amber-800', category: 'status' },
    { id: 'active', name: 'Active', color: 'bg-green-100 text-green-800', category: 'status' },
    { id: 'completed', name: 'Completed', color: 'bg-blue-100 text-blue-800', category: 'status' },
  ]
};

// Helper function to create a slug from a tag name
export function createTagSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-');
}

// Helper function to create a new tag
export function createTag(
  name: string, 
  category: Tag['category'] = 'topic',
  color?: string,
  description?: string
): Tag {
  const id = `tag-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
  const now = new Date().toISOString();
  
  return {
    id,
    name,
    slug: createTagSlug(name),
    category,
    color: color || getDefaultColorForCategory(category),
    description,
    createdAt: now,
    updatedAt: now,
  };
}

// Helper function to get a default color for a tag category
function getDefaultColorForCategory(category: Tag['category']): string {
  switch (category) {
    case 'topic':
      return 'bg-blue-100 text-blue-800';
    case 'location':
      return 'bg-emerald-100 text-emerald-800';
    case 'interest':
      return 'bg-purple-100 text-purple-800';
    case 'skill':
      return 'bg-amber-100 text-amber-800';
    case 'governance':
      return 'bg-indigo-100 text-indigo-800';
    case 'technical':
      return 'bg-red-100 text-red-800';
    case 'social':
      return 'bg-pink-100 text-pink-800';
    case 'status':
      return 'bg-gray-100 text-gray-800';
    case 'custom':
    default:
      return 'bg-gray-100 text-gray-800';
  }
}

// Helper function to create a tag reference
export function createTagReference(
  entityType: TagReference['entityType'],
  entityId: string,
  tagId: string,
  createdBy?: string
): TagReference {
  return {
    id: `tagref-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
    entityType,
    entityId,
    tagId,
    createdAt: new Date().toISOString(),
    createdBy,
  };
}
