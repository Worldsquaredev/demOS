-- Create Badge table
CREATE TABLE "Badge" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "icon" TEXT NOT NULL,
  "rarity" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "xpReward" INTEGER NOT NULL DEFAULT 0,
  "hidden" BOOLEAN NOT NULL DEFAULT false,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  
  CONSTRAINT "Badge_pkey" PRIMARY KEY ("id")
);

-- Create UserBadge table
CREATE TABLE "UserBadge" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "badgeId" TEXT NOT NULL,
  "progress" INTEGER NOT NULL DEFAULT 0,
  "required" INTEGER NOT NULL DEFAULT 1,
  "completed" BOOLEAN NOT NULL DEFAULT false,
  "achievedAt" TIMESTAMP(3),
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  
  CONSTRAINT "UserBadge_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "UserBadge_userId_badgeId_key" UNIQUE ("userId", "badgeId")
);

-- Create BadgeAward table
CREATE TABLE "BadgeAward" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "badgeId" TEXT NOT NULL,
  "awardedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "notified" BOOLEAN NOT NULL DEFAULT false,
  "metadata" JSONB,
  
  CONSTRAINT "BadgeAward_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BadgeAward_userId_badgeId_key" UNIQUE ("userId", "badgeId")
);

-- Create UserActivity table
CREATE TABLE "UserActivity" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "activityType" TEXT NOT NULL,
  "entityType" TEXT,
  "entityId" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  
  CONSTRAINT "UserActivity_pkey" PRIMARY KEY ("id")
);

-- Create indexes for better query performance
CREATE INDEX "UserBadge_userId_idx" ON "UserBadge"("userId");
CREATE INDEX "UserBadge_badgeId_idx" ON "UserBadge"("badgeId");
CREATE INDEX "BadgeAward_userId_idx" ON "BadgeAward"("userId");
CREATE INDEX "BadgeAward_badgeId_idx" ON "BadgeAward"("badgeId");
CREATE INDEX "UserActivity_userId_idx" ON "UserActivity"("userId");
CREATE INDEX "UserActivity_activityType_idx" ON "UserActivity"("activityType");
CREATE INDEX "UserActivity_createdAt_idx" ON "UserActivity"("createdAt");

-- Add foreign key constraints
ALTER TABLE "UserBadge" ADD CONSTRAINT "UserBadge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserBadge" ADD CONSTRAINT "UserBadge_badgeId_fkey" FOREIGN KEY ("badgeId") REFERENCES "Badge"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BadgeAward" ADD CONSTRAINT "BadgeAward_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BadgeAward" ADD CONSTRAINT "BadgeAward_badgeId_fkey" FOREIGN KEY ("badgeId") REFERENCES "Badge"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserActivity" ADD CONSTRAINT "UserActivity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Insert initial badge data
INSERT INTO "Badge" ("id", "name", "description", "icon", "rarity", "category", "xpReward", "hidden") VALUES
-- First Steps
('first_steps', 'First Steps', 'Complete your first activity in DEMOS', '👣', 'common', 'milestone', 10, false),

-- Proposal Badges
('proposal_creator', 'Idea Generator', 'Create your first proposal', '💡', 'uncommon', 'activity', 50, false),
('proposal_supporter', 'Supporter', 'Sign your first proposal', '✍️', 'common', 'activity', 10, false),

-- Engagement Badges
('active_commenter', 'Thought Leader', 'Leave 10 comments on proposals', '💬', 'uncommon', 'milestone', 30, false),

-- Streak Badges
('three_day_streak', 'Consistent Contributor', 'Be active for 3 days in a row', '🔥', 'uncommon', 'streak', 20, false),
('seven_day_streak', 'Dedicated Citizen', 'Be active for 7 days in a row', '🌟', 'rare', 'streak', 50, false),

-- Milestone Badges
('first_100_xp', 'Civic Observer', 'Earn 100 XP', '👀', 'common', 'milestone', 10, false),
('first_500_xp', 'Active Citizen', 'Earn 500 XP', '🏆', 'uncommon', 'milestone', 25, false),

-- Hidden Badges
('early_adopter', 'Early Adopter', 'Joined DEMOS during beta', '🚀', 'legendary', 'achievement', 100, true);
