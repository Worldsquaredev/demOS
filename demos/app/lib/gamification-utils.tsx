import React from 'react';
import { ActivityType } from './gamification/gamification.types';
import { Trophy, Flame, Award, Zap, MessageSquare, ThumbsUp, FileText, Users, Star, CheckCircle } from 'lucide-react';

// Only include ActivityType keys that exist in the enum. This mapping is partial and intentionally omits some activities.
export const ACTIVITY_XP_VALUES: Partial<Record<ActivityType, number>> = {
  [ActivityType.CREATED_PROPOSAL]: 50,
  [ActivityType.SIGNED_PROPOSAL]: 30,
  [ActivityType.COMMENTED_ON_PROPOSAL]: 20,
  [ActivityType.SHARED_PROPOSAL]: 15,
  [ActivityType.COMPLETED_PROFILE]: 25,
  [ActivityType.DAILY_VISIT]: 10,
  [ActivityType.ACHIEVED_STREAK]: 25,
  [ActivityType.EARNED_BADGE]: 50,
  [ActivityType.COMPLETED_GOAL]: 40,
  // The following are omitted as they do not exist in the enum:
  // MILESTONE_REACHED, COMMUNITY, CONTENT_CREATED, CONTENT_SHARED, FEEDBACK_PROVIDED, REFERRAL, MODERATION_ACTION, OTHER
};

export const XP_LEVELS = [
  0,      // Level 1
  1000,   // Level 2 (1,000 XP)
  3000,   // Level 3 (2,000 more XP)
  6000,   // Level 4 (3,000 more XP)
  10000,  // Level 5 (4,000 more XP)
  15000,  // Level 6 (5,000 more XP)
  21000,  // Level 7 (6,000 more XP)
  28000,  // Level 8 (7,000 more XP)
  36000,  // Level 9 (8,000 more XP)
  45000,  // Level 10 (9,000 more XP)
  55000,  // Level 11 (10,000 more XP)
  66000,  // Level 12 (11,000 more XP)
  78000,  // Level 13 (12,000 more XP)
  91000,  // Level 14 (13,000 more XP)
  105000, // Level 15 (14,000 more XP)
  120000, // Level 16 (15,000 more XP)
  136000, // Level 17 (16,000 more XP)
  153000, // Level 18 (17,000 more XP)
  171000, // Level 19 (18,000 more XP)
  190000, // Level 20 (19,000 more XP)
  210000, // Level 21 (20,000 more XP)
  231000, // Level 22 (21,000 more XP)
];

export function getActivityIcon(activityType: ActivityType) {
  switch (activityType) {
    case ActivityType.CREATED_PROPOSAL:
      return <FileText className="h-3.5 w-3.5 text-blue-500" />;
    case ActivityType.SIGNED_PROPOSAL:
      return <CheckCircle className="h-3.5 w-3.5 text-green-500" />;
    case ActivityType.COMMENTED_ON_PROPOSAL:
      return <MessageSquare className="h-3.5 w-3.5 text-amber-500" />;
    case ActivityType.VOTED_IN_POLL:
      return <ThumbsUp className="h-3.5 w-3.5 text-purple-500" />;
    case ActivityType.DAILY_VISIT:
      return <Flame className="h-3.5 w-3.5 text-orange-500" />;
    case ActivityType.EARNED_BADGE:
      return <Award className="h-3.5 w-3.5 text-yellow-500" />;
    case ActivityType.ACHIEVED_STREAK:
      return <Trophy className="h-3.5 w-3.5 text-amber-500" />;
    default:
      return <Zap className="h-3.5 w-3.5 text-gray-500" />;
  }
}

export function formatNumber(num: number): string {
  if (num >= 1000000) {
    return (num / 1000000).toFixed(1) + 'M';
  }
  if (num >= 1000) {
    return (num / 1000).toFixed(1) + 'K';
  }
  return num.toString();
}
