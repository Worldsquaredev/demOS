// Jest stub for @prisma/client — components import enum objects at
// runtime (z.nativeEnum, label maps). Types are compile-time only.
// PrismaClient is a no-op class: runtime storage is HybridStorage.
const toEnum = (names) => Object.fromEntries(names.map(n => [n, n]));

module.exports = {
  PrismaClient: class PrismaClient {},
  Role: toEnum(['USER', 'EDITOR', 'ADMIN', 'SUPER_ADMIN']),
  PollType: toEnum(['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'RANKED_CHOICE', 'SCALE', 'OPEN_ENDED']),
  PollStatus: toEnum(['DRAFT', 'PUBLISHED', 'CLOSED', 'ARCHIVED', 'ACTIVE', 'COMPLETED', 'EXPIRED']),
  ProposalStatus: toEnum(['DRAFT', 'PUBLISHED', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'ARCHIVED']),
  DocumentType: toEnum(['PASSPORT', 'DRIVERS_LICENSE', 'NATIONAL_ID', 'PROOF_OF_ADDRESS', 'SELFIE', 'OTHER']),
  VerificationStatus: toEnum(['PENDING', 'IN_REVIEW', 'VERIFIED', 'REJECTED']),
  BadgeType: toEnum(['FIRST_SIGN', 'FIRST_COMMENT', 'FIRST_PROPOSAL', 'WEEKLY_STREAK', 'COMMUNITY_BUILDER', 'DEDICATED_CITIZEN', 'PROPOSAL_MASTER', 'COMMENT_CONTRIBUTOR', 'EARLY_ADOPTER', 'COMMUNITY_LEADER']),
  BadgeTier: toEnum(['BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'DIAMOND']),
  ElectionStatus: toEnum(['DRAFT', 'NOMINATION', 'VOTING', 'COMPLETED', 'CANCELLED', 'IN_PROGRESS']),
  ElectionType: toEnum(['FIRST_PAST_THE_POST', 'RANKED_CHOICE', 'MAJORITY', 'PROPORTIONAL_REPRESENTATION']),
  ActivityType: toEnum(['VIEWED_PROPOSAL', 'SIGNED_PROPOSAL', 'CREATED_PROPOSAL', 'COMMENTED_ON_PROPOSAL', 'FIRST_COMMENT_ON_PROPOSAL', 'EDITED_PROPOSAL', 'SHARED_PROPOSAL', 'DAILY_VISIT', 'COMPLETED_GOAL', 'ACHIEVED_STREAK', 'INVITED_FRIEND', 'VERIFIED_IDENTITY', 'CREATE_INITIATIVE', 'SIGN_INITIATIVE', 'CREATE_POLL', 'RESPOND_POLL', 'CREATE_ELECTION', 'VOTE_ELECTION', 'LOGIN', 'COMPLETE_PROFILE', 'EARN_BADGE', 'VOTE', 'COMMENT', 'SHARE', 'DAILY_LOGIN', 'COMMENTED']),
  QuestionType: toEnum(['TEXT', 'MULTIPLE_CHOICE', 'CHECKBOX', 'DROPDOWN', 'SCALE']),
  GoalStatus: toEnum(['ACTIVE', 'COMPLETED', 'ARCHIVED']),
  GoalType: toEnum(['PROPOSALS_SIGNED', 'COMMENTS_MADE', 'DAYS_ACTIVE', 'STREAK_MAINTAINED', 'PROPOSALS_CREATED', 'IMPACT_POINTS_EARNED']),
  GoalTimeFrame: toEnum(['DAILY', 'WEEKLY', 'MONTHLY', 'LIFETIME']),
  GoalDifficulty: toEnum(['EASY', 'MEDIUM', 'HARD', 'EPIC']),
  TagType: toEnum(['COUNTRY', 'STATE', 'CITY', 'ORGANIZATION', 'CUSTOM']),
  InitiativeStatus: toEnum(['DRAFT', 'PUBLISHED', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'ARCHIVED']),
  SubmissionStatus: toEnum(['DRAFT', 'SUBMITTED', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'DELETED']),
};
