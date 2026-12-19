import { z } from 'zod';

// Common schemas used across multiple models

export const AuthorSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  avatar: z.string().optional(),
  timestamp: z.number()
});

export const AttachmentSchema = z.object({
  cid: z.string(),
  name: z.string(),
  mimeType: z.string(),
  size: z.number().int().positive()
});

export const CRDTMetadataSchema = z.object({
  cid: z.string(),
  author: z.string(),
  timestamp: z.number(),
  parents: z.array(z.string()),
  type: z.enum(['proposal', 'vote', 'poll', 'user', 'comment']),
  version: z.number()
});

export const SocialLinksSchema = z.record(z.string().url()).default({});

export const NotificationPreferencesSchema = z.object({
  email: z.boolean().default(true),
  push: z.boolean().default(true),
  frequency: z.enum(['immediate', 'hourly', 'daily', 'weekly']).default('immediate')
}).default({});

export const PrivacyPreferencesSchema = z.object({
  showEmail: z.boolean().default(false),
  showLocation: z.boolean().default(false),
  showActivity: z.boolean().default(true)
}).default({});

export const UserStatsSchema = z.object({
  proposals: z.number().int().min(0).default(0),
  votes: z.number().int().min(0).default(0),
  polls: z.number().int().min(0).default(0),
  followers: z.number().int().min(0).default(0),
  following: z.number().int().min(0).default(0)
}).default({});

export const VotingPeriodSchema = z.object({
  startsAt: z.number(),
  endsAt: z.number()
}).refine(data => data.endsAt > data.startsAt, {
  message: 'End time must be after start time'
});

export const TagSchema = z.string().min(1).max(50);

export type Author = z.infer<typeof AuthorSchema>;
export type Attachment = z.infer<typeof AttachmentSchema>;
export type CRDTMetadata = z.infer<typeof CRDTMetadataSchema>;
export type SocialLinks = z.infer<typeof SocialLinksSchema>;
export type NotificationPreferences = z.infer<typeof NotificationPreferencesSchema>;
export type PrivacyPreferences = z.infer<typeof PrivacyPreferencesSchema>;
export type UserStats = z.infer<typeof UserStatsSchema>;
export type VotingPeriod = z.infer<typeof VotingPeriodSchema>;
export type Tag = z.infer<typeof TagSchema>;
