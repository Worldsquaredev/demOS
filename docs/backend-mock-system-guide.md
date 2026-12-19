# Backend Mock System for Hybrid Decentralized Architecture

This document provides comprehensive guidance on using the mock system for testing and development with our hybrid decentralized architecture.

## Overview

The backend mock system provides a testing environment that simulates the behavior of our decentralized backend services without requiring a full network setup. It's designed to:

1. Enable isolated testing of UI components
2. Simulate P2P network behavior and edge cases
3. Provide consistent test data across development environments
4. Support integration testing without external dependencies

**Important**: All mock code is strictly isolated to test files and is never used in production code.

## Directory Structure

```
packages/mobile/src/tests/
├── mocks/
│   ├── mock-data/         # Mock data for testing
│   │   ├── events.ts
│   │   ├── polls.ts
│   │   ├── documents.ts
│   │   ├── users.ts
│   │   ├── achievements.ts
│   │   └── index.ts
│   ├── services/
│   │   └── api/           # Mock API client
│   │       ├── mock-client.ts
│   │       └── index.ts
│   ├── p2p/               # P2P network simulation
│   │   └── network-simulator.ts
│   ├── handlers.ts        # MSW request handlers
│   └── msw-setup.ts       # MSW server setup
└── utils/
    └── p2p-test-utils.ts  # Utilities for P2P testing
```

## Usage in Tests

### 1. Unit Testing Components

For unit testing components that depend on API data:

```typescript
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { mockApiClient } from '../tests/mocks/services/api';
import { ApiProvider } from '../services/api/ApiProvider';
import EventList from '../components/EventList';

// Mock the API client
jest.mock('../services/api', () => ({
  __esModule: true,
  default: mockApiClient,
  apiClient: mockApiClient,
}));

describe('EventList', () => {
  it('renders a list of events', async () => {
    render(
      <ApiProvider client={mockApiClient}>
        <EventList />
      </ApiProvider>
    );
    
    // Test component behavior with mock data
    expect(await screen.findByText('Town Hall Meeting')).toBeOnTheScreen();
  });
});
```

### 2. Integration Testing with MSW

For integration tests that need to mock API requests:

```typescript
import { server } from '../tests/mocks/msw-setup';
import { rest } from 'msw';

// Add this to your Jest setup file
beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

// In your test file
describe('EventsScreen integration', () => {
  it('handles API errors gracefully', async () => {
    // Override default handler to simulate an error
    server.use(
      rest.get('/api/events', (req, res, ctx) => {
        return res(ctx.status(500), ctx.json({ error: 'Server error' }));
      })
    );
    
    // Test component behavior with error response
  });
});
```

### 3. P2P Network Simulation

For testing decentralized network behavior:

```typescript
import { createTestNetwork, simulateNetworkPartition } from '../tests/utils/p2p-test-utils';

describe('P2P message propagation', () => {
  it('handles network partitions gracefully', async () => {
    // Create a test network with 10 nodes
    const network = await createTestNetwork(10);
    
    // Store data on a node
    network.storeData('node-0', 'test-key', { value: 'test-data' });
    
    // Simulate a network partition
    simulateNetworkPartition(network, 0.5);
    
    // Test data propagation across the partitioned network
    const broadcastResult = await network.broadcastData(
      'node-0', 
      'test-topic', 
      { message: 'Hello, decentralized world!' }
    );
    
    // Verify that data only propagated within the partition
    expect(broadcastResult.successCount).toBeLessThan(10);
  });
});
```

## Mock Data

The mock system includes realistic data for:

- **Events**: Community events with details like location, date, and attendees
- **Polls**: Active and completed polls with options and results
- **Documents**: Various document types with metadata
- **Users**: User profiles with achievements and preferences
- **Achievements**: Available achievements with criteria and rewards

All mock data is centralized in the `mock-data` directory for consistency and easy updates.

## Mock API Client

The mock API client (`mock-client.ts`) provides a simulated API interface that:

1. Returns consistent mock data
2. Simulates network latency and errors
3. Supports filtering and CRUD operations
4. Maintains proper TypeScript types

Example usage:

```typescript
import { mockApiClient } from '../tests/mocks/services/api';

// Get active polls
const { polls } = await mockApiClient.polls.getAll({ status: 'active' });

// Vote on a poll
const result = await mockApiClient.polls.vote('poll-001', 'Option 1', 'user-001');
```

## P2P Network Simulator

The P2P Network Simulator (`network-simulator.ts`) allows testing of decentralized network behaviors:

1. Node creation and connection management
2. Data storage and retrieval across the network
3. Message broadcasting with relay capabilities
4. Network partitions and node failures
5. Latency and packet loss simulation

The `p2p-test-utils.ts` file provides helper functions for common test scenarios.

## Best Practices

1. **Isolation**: Never import mock code in production files
2. **Consistency**: Use the centralized mock data for all tests
3. **Realism**: Simulate real-world conditions like latency and errors
4. **Edge Cases**: Test network partitions, node failures, and other edge cases
5. **Maintenance**: Keep mock data updated as the schema evolves

## Adding New Mock Data

To add new mock data:

1. Create a new file in `mock-data/` directory
2. Export the mock data as default
3. Import and add to the `mockData` object in `mock-data/index.ts`

Example:

```typescript
// mock-data/comments.ts
export const comments = [
  {
    id: 'comment-001',
    content: 'Great initiative!',
    author: 'user-001',
    createdAt: '2025-07-01T10:30:00',
    // Additional properties...
  },
  // More comments...
];

export default comments;

// Then in mock-data/index.ts
import comments from './comments';

export const mockData = {
  // Existing data...
  comments,
};
```

## Extending the Mock API Client

To add new API endpoints:

1. Add the new endpoint to the mock client in `mock-client.ts`
2. Add corresponding MSW handlers in `handlers.ts`

## Troubleshooting

### Common Issues

1. **Mock data not updating**: Make sure you're using `cloneData()` to avoid mutations affecting other tests
2. **Network simulation errors**: Check node connectivity in the simulator
3. **MSW not intercepting requests**: Verify the request URL matches exactly what your code is calling

### Debugging Tips

1. Use `console.log()` to inspect mock data and network behavior
2. Set `simulateLatency: false` for faster test execution
3. Use MSW's `server.printHandlers()` to debug request handling

## Further Resources

- [MSW Documentation](https://mswjs.io/docs/)
- [Testing Library Docs](https://testing-library.com/docs/react-native-testing-library/intro/)
- [Jest Documentation](https://jestjs.io/docs/getting-started)

## Contribution Guidelines

When contributing to the mock system:

1. Maintain strict isolation between test and production code
2. Follow the existing patterns for consistency
3. Add comprehensive documentation for new features
4. Write tests for your mock utilities

---

For questions or assistance with the mock system, contact the development team.
