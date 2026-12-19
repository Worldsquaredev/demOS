# Impact Score System

The Impact Score is a metric that measures the engagement and influence of proposals in the DEMOS platform. It provides users with a quick way to gauge the reach and impact of civic proposals.

## How It Works

The Impact Score is calculated based on various engagement metrics, each with different weights:

| Metric               | Weight | Description                                      |
|----------------------|--------|--------------------------------------------------|
| Unique Visitors      | 1.0    | Number of unique users who viewed the proposal   |
| Signatures           | 3.0    | Number of signatures the proposal received       |
| Comments             | 2.0    | Number of comments on the proposal               |
| Shares               | 1.5    | Number of times the proposal was shared          |
| Edits               | 1.0    | Number of edits made to the proposal            |
| Time Spent          | 0.01/s | Total time users spent reading the proposal      |
| Return Visitors     | 2.0    | Users who viewed the proposal multiple times     |
| Discussion Depth    | 1.5    | Average number of replies per comment            |
| Completion Rate     | 1.0    | Percentage of users who read to the end          |


## Impact Tiers

Impact scores are categorized into tiers for easier understanding:

| Tier         | Score Range | Color    | Description                                      |
|--------------|-------------|----------|--------------------------------------------------|
| Emerging    | 0-20        | Gray     | New or low-engagement proposal                  |
| Growing     | 21-50       | Blue     | Gaining traction and engagement                  |
| Notable     | 51-100      | Green    | Well-engaged with active discussion             |
| Influential | 101-200     | Yellow   | High impact with significant reach               |
| Viral       | 201+        | Red      | Exceptional engagement and reach                 |

## Implementation

### 1. Tracking Views

Wrap your proposal content with the `ViewTracker` component to automatically track views and engagement:

```tsx
import { ViewTracker } from '@/components/proposals/view-tracker';

function ProposalPage({ proposal }) {
  return (
    <ViewTracker proposalId={proposal.id}>
      <ProposalContent content={proposal.content} />
    </ViewTracker>
  );
}
```

### 2. Displaying Impact Score

Use the `ImpactScore` component to show the impact score with an optional detailed breakdown:

```tsx
import { ImpactScore } from '@/components/proposals/impact-score';

function ProposalHeader({ proposal }) {
  return (
    <div className="proposal-header">
      <h1>{proposal.title}</h1>
      <ImpactScore 
        proposalId={proposal.id} 
        showBreakdown={true} 
      />
    </div>
  );
}
```

### 3. Adding Impact Badges to Lists

Use the `ImpactTooltip` to show impact information on hover in lists:

```tsx
import { ImpactTooltip } from '@/components/proposals/impact-tooltip';

function ProposalCard({ proposal }) {
  return (
    <div className="proposal-card">
      <h3>{proposal.title}</h3>
      <ImpactTooltip proposalId={proposal.id}>
        <button className="impact-badge">
          <Info size={16} />
          <span>View Impact</span>
        </button>
      </ImpactTooltip>
    </div>
  );
}
```

## API Endpoints

### Get Impact Score

```
GET /api/proposals/[id]/impact
```

**Response:**
```json
{
  "score": 78.5,
  "metrics": {
    "views": 150,
    "uniqueVisitors": 120,
    "signatures": 45,
    "comments": 23,
    "shares": 18,
    "edits": 5,
    "timeSpent": 4520,
    "returnVisitors": 32,
    "discussionDepth": 2.1,
    "completionRate": 0.65
  },
  "weights": {
    "views": 0.5,
    "uniqueVisitors": 1.0,
    "signatures": 3.0,
    "comments": 2.0,
    "shares": 1.5,
    "edits": 1.0,
    "timeSpent": 0.01,
    "returnVisitors": 2.0,
    "discussionDepth": 1.5,
    "completionRate": 1.0
  },
  "normalizedScores": {
    "views": 0.15,
    "uniqueVisitors": 0.24,
    "signatures": 0.45,
    "comments": 0.46,
    "shares": 0.36,
    "edits": 0.25,
    "timeSpent": 0.87,
    "returnVisitors": 0.64,
    "discussionDepth": 0.42,
    "completionRate": 0.65
  },
  "rank": 24,
  "percentile": 12,
  "totalProposals": 200
}
```

### Track View

```
POST /api/proposals/[id]/impact/track-view
```

**Body:**
```json
{
  "duration": 30,
  "completed": false
}
```

## Best Practices

1. **Performance**: The impact score is calculated on-demand but cached for performance.
2. **Privacy**: User-specific data is anonymized in the aggregation.
3. **Transparency**: The scoring algorithm and weights are documented and can be adjusted.
4. **Feedback**: Users can provide feedback on the impact score accuracy.

## Customization

You can customize the impact score calculation by adjusting the weights in `types/impact-score.ts`. The default weights are optimized for civic engagement but can be modified based on your specific needs.

## Troubleshooting

- **Score not updating**: Ensure the `ViewTracker` is properly wrapping your content.
- **Incorrect metrics**: Verify that all relevant actions (views, signatures, etc.) are being tracked and recorded.
- **Performance issues**: For high-traffic sites, consider implementing caching or background processing for impact score calculations.
