# Impact Score System

The Impact Score System is a gamification feature that measures and tracks the engagement and influence of proposals on the DEMOS platform. It provides a quantitative way to assess how much attention and interaction each proposal receives from the community.

## Features

- **Score Calculation**: Automatically calculates impact scores based on various engagement metrics
- **Historical Tracking**: Maintains a history of score changes with reasons and metadata
- **Trend Analysis**: Provides trend data to visualize how a proposal's impact changes over time
- **Ranking**: Allows comparison of proposal impact across the platform

## How It Works

### Score Calculation

The impact score is calculated using a weighted formula that considers various engagement metrics:

```typescript
// Example weights (configurable)
const DEFAULT_WEIGHTS = {
  VIEW_WEIGHT: 0.1,
  SIGNATURE_WEIGHT: 2.0,
  COMMENT_WEIGHT: 1.5,
  SHARE_WEIGHT: 2.5,
  EDIT_WEIGHT: 1.0,
  AUTHOR_REPUTATION_WEIGHT: 0.5,
  RECENCY_DECAY: 0.01, // 1% decay per day
};
```

### Score Updates

The score is automatically updated when certain activities occur:

- When a proposal is viewed
- When a proposal is signed
- When a comment is added
- When a proposal is shared
- When a proposal is edited

### Historical Data

Each score update is logged with:
- Timestamp
- Score value
- Score change
- Reason for the update
- Additional metadata

## Usage

### Getting the Current Score

```typescript
import { impactScoreService } from './impact-score.service';

const score = await impactScoreService.calculateProposalImpactScore(proposalId);
```

### Updating the Score

```typescript
await impactScoreService.updateProposalImpactScore(
  proposalId,
  'NEW_COMMENT',
  { commentId: '123' }
);
```

### Getting Score History

```typescript
const trend = await impactScoreService.getImpactScoreTrend(proposalId, 30); // Last 30 days
```

## Integration with Frontend

Use the `useImpactScore` hook to integrate with React components:

```typescript
import { useImpactScore } from './use-impact-score';
import { ActivityType } from './gamification.types';

function ProposalView({ proposalId }) {
  const { impactScoreService } = useImpactScore(
    proposalId,
    ActivityType.VIEWED_PROPOSAL,
    { duration: 5000, completed: true }
  );
  
  // ...
}
```

## Testing

Run the test suite with:

```bash
npm test impact-score.service.test.ts
```

## Configuration

You can adjust the impact score weights and behavior by modifying the `DEFAULT_WEIGHTS` constant in `impact-score.service.ts`.
