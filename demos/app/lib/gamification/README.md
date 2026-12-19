# Gamification Module

This module provides gamification features for the DEMOS platform, including:

- **Experience Points (XP)**: Users earn XP for various activities
- **Levels**: Users level up as they earn more XP
- **Impact Scores**: Measures the influence of proposals
- **Badges**: Awards for achievements and milestones
- **Goals**: Trackable objectives with rewards

## Features

### XP System
- Users earn XP for platform engagement
- Level progression based on XP thresholds
- Streak bonuses for consistent activity

### Impact Scores
- Tracks proposal engagement metrics
- Calculates influence based on views, comments, and signatures
- Historical tracking of score changes

### Badges
- Achievement-based rewards
- Milestone recognition
- Special event badges

### Goals System
- Track user progress towards objectives
- Time-based and activity-based goals
- Automatic progress tracking
- Reward completion with XP and badges

## Usage

### Goals System

#### Tracking Goal Progress

```typescript
import { goalService } from './goal.service';

// Update progress for a specific goal type
await goalService.updateGoalProgress({
  userId: 'user-123',
  goalType: 'PROPOSALS_SIGNED',
  increment: 1,
  activityType: 'SIGNED_PROPOSAL'
});

// Using the React hook
const { updateGoalProgress } = useGoals();

// In a component
effect(() => {
  if (proposalSigned) {
    updateGoalProgress({
      goalType: 'PROPOSALS_SIGNED',
      increment: 1,
      activityType: 'SIGNED_PROPOSAL'
    });
  }
}, [proposalSigned]);
```

#### Displaying User Goals

```tsx
import { GoalsDashboard } from '@/components/gamification/GoalsDashboard';

function UserDashboard() {
  return (
    <div>
      <h2>Your Goals</h2>
      <GoalsDashboard />
    </div>
  );
}
```

#### Goal Completion Notifications

The `GoalCompletionToast` component will automatically show notifications when goals are completed.

### Adding XP

```typescript
import { addXP } from './gamification';

// Add XP for an activity
await addXP(userId, ActivityType.VIEWED_PROPOSAL, { proposalId });
```

### Getting User Stats

```typescript
import { getUserStats } from './gamification';

const stats = await getUserStats(userId);
console.log(`Level ${stats.level} (${stats.xp} XP)`);
```

### Working with Impact Scores

```typescript
import { impactScoreService } from './gamification';

// Get current impact score
const score = await impactScoreService.calculateProposalImpactScore(proposalId);

// Update impact score for an activity
await impactScoreService.updateProposalImpactScore(
  proposalId,
  'NEW_COMMENT',
  { commentId: '123' }
);

// Get score trend
const trend = await impactScoreService.getImpactScoreTrend(proposalId, 30);
```

## Configuration

### Environment Variables

```env
# XP configuration
NEXT_PUBLIC_XP_LEVEL_MULTIPLIER=1.5
NEXT_PUBLIC_BASE_XP=100

# Impact Score Weights
IMPACT_VIEW_WEIGHT=0.1
IMPACT_SIGNATURE_WEIGHT=2.0
IMPACT_COMMENT_WEIGHT=1.5
IMPACT_SHARE_WEIGHT=2.5

# Goals Configuration
GOAL_RESET_CRON="0 0 * * *"  # Reset daily goals at midnight
```

## Testing

Run the test suite:

```bash
npm test gamification
```

## Architecture

- **xp-service.ts**: Core XP and level logic
- **impact-score.service.ts**: Impact score calculation and tracking
- **badge.service.ts**: Badge management
- **goal.service.ts**: Goal tracking and management
- **goal.types.ts**: Goal-related types and interfaces
- **gamification.types.ts**: Shared types and enums
- **gamification-utils.ts**: Utility functions

## Best Practices

1. Always use the provided service methods instead of direct database access
2. Log all XP and impact score changes with appropriate metadata
3. Track goal progress at appropriate user interaction points
4. Use the `useTrackGoal` hook for consistent goal tracking in components
5. Define clear, achievable goals with appropriate rewards
6. Consider performance when implementing goal tracking in high-frequency events
3. Use the ActivityType enum for consistency
4. Consider performance when implementing new features that trigger score updates
