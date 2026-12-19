# Goals System Documentation

The Goals System in DEMOS allows users to track their progress on various activities and earn rewards for completing objectives. This document provides an overview of the system and how to use it.

## Table of Contents
1. [Overview](#overview)
2. [Goal Types](#goal-types)
3. [Integration Guide](#integration-guide)
4. [API Reference](#api-reference)
5. [Testing](#testing)
6. [Best Practices](#best-practices)

## Overview

The Goals System is built around the following key concepts:

- **Goals**: Trackable objectives that users can complete
- **Activities**: User actions that contribute to goal progress
- **Rewards**: XP and other incentives for completing goals
- **Time Frames**: Goals can be one-time, daily, weekly, or monthly

## Goal Types

The system supports several types of goals:

1. **Proposal Interaction Goals**
   - Viewing proposals
   - Signing proposals
   - Commenting on proposals
   - Sharing proposals

2. **Engagement Goals**
   - Daily activity streaks
   - Weekly participation
   - Monthly milestones

3. **Achievement Goals**
   - Completing a certain number of activities
   - Reaching specific XP milestones
   - Earning badges

## Integration Guide

### 1. Setting Up the Goals Provider

Wrap your application with the `GoalsProvider` in your root layout:

```tsx
import { GoalsProvider } from '@/components/gamification/GoalsProvider';

function App({ children }) {
  return <GoalsProvider>{children}</GoalsProvider>;
}
```

### 2. Tracking Goal Progress

Use the `useProposalGoals` hook to track user interactions with proposals:

```tsx
import { useProposalGoals } from '@/hooks/useProposalGoals';

function ProposalViewer({ proposalId }) {
  useProposalGoals({
    proposalId,
    isViewing: true,
    hasCommented: false,
    hasSigned: false,
    hasShared: false,
  });

  return <ProposalContent />;
}
```

### 3. Displaying User Goals

Use the `UserGoals` component to show a user's current goals:

```tsx
import { UserGoals } from '@/components/profile/UserGoals';

function Dashboard() {
  return (
    <div>
      <h2>Your Goals</h2>
      <UserGoals />
    </div>
  );
}
```

## API Reference

### Hooks

#### `useGoals()`

Manages user goals and tracks progress.

**Returns:**
- `goals`: Array of user's current goals
- `isLoading`: Loading state
- `error`: Error object if any
- `updateGoalProgress`: Function to manually update goal progress
- `completedGoals`: Array of recently completed goals
- `clearCompleted`: Function to clear completed goals

#### `useProposalGoals(props)`

Tracks proposal-related goals.

**Props:**
- `proposalId`: ID of the current proposal
- `isViewing`: Whether the user is viewing the proposal
- `hasCommented`: Whether the user has commented
- `hasSigned`: Whether the user has signed
- `hasShared`: Whether the user has shared

### Components

#### `GoalsProvider`

Context provider for the goals system. Should wrap your application.

#### `UserGoals`

Displays a user's current goals with progress indicators.

#### `GoalCelebration`

Shows celebratory notifications when goals are completed.

## Testing

The goals system includes comprehensive tests. Run them with:

```bash
npm test
```

### Testing Your Integration

When testing components that use the goals system, mock the required hooks:

```tsx
import { useSession } from 'next-auth/react';
import { useTrackGoal } from '@/hooks/useGoals';

jest.mock('next-auth/react');
jest.mock('@/hooks/useGoals');

// In your test
mockUseSession.mockReturnValue({
  data: { user: { id: 'test-user' } },
  status: 'authenticated',
});
mockUseTrackGoal.mockReturnValue(jest.fn());
```

## Best Practices

1. **Track All Relevant Activities**
   - Always track when users view, sign, comment on, or share proposals
   - Consider tracking time spent on important pages

2. **Provide Feedback**
   - Show progress indicators for in-progress goals
   - Celebrate when goals are completed

3. **Be Mindful of Performance**
   - Batch updates when possible
   - Use `useCallback` for functions passed to child components

4. **Test Thoroughly**
   - Test all goal-tracking scenarios
   - Verify that goals are properly reset based on their time frames

5. **Monitor and Iterate**
   - Track which goals are most engaging
   - Adjust XP rewards and requirements based on user behavior
