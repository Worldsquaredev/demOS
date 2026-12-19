# Election Votes API Documentation

## Overview

This directory contains the API implementation for handling election votes in the DEMOS decentralized voting system. The API follows a modular architecture to improve maintainability, testability, and code organization.

## Architecture

The API is split into three main components:

1. **route.ts** - Main API route handlers for GET, POST, and DELETE operations
2. **handlers.ts** - Core business logic for each operation
3. **utils.ts** - Shared utilities, validation schemas, and helper functions

### Decentralized Storage

This API exclusively uses the hybrid decentralized storage system for all vote operations. There is no centralized database storage for votes. All votes are:

- Cryptographically signed
- Stored in a device-first approach
- Verifiable through the hybrid storage system
- Optionally synchronized through P2P and blockchain components

## API Endpoints

### GET /api/elections/[electionId]/votes

Retrieves votes for a specific election.

**Authentication**: Requires authenticated user session
**Response**: Returns the user's vote for the specified election

### POST /api/elections/[electionId]/votes

Casts a vote in the specified election.

**Authentication**: Requires authenticated user session
**Request Body**: Vote data conforming to the election type schema
**Response**: Confirmation of the vote being cast

### DELETE /api/elections/[electionId]/votes

Deletes a user's vote from the specified election (if allowed by election rules).

**Authentication**: Requires authenticated user session
**Response**: Confirmation of the vote being deleted

## Implementation Details

### Validation

- All vote data is validated using Zod schemas
- Election status and timing are verified before allowing votes
- User authentication and authorization are checked for all operations

### Security

- All votes are cryptographically signed using the user's identity
- Votes are stored in the hybrid decentralized storage system
- No centralized database is used for vote storage

### Error Handling

The API implements comprehensive error handling for:
- Authentication failures
- Invalid vote data
- Election timing/status issues
- Storage failures
- Duplicate votes

## Testing

The API is thoroughly tested with unit tests covering:
- Authentication checks
- Vote validation
- Vote casting
- Vote retrieval
- Vote deletion
- Error handling

## Usage Example

```typescript
// Example: Casting a vote
const response = await fetch(`/api/elections/${electionId}/votes`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    // For ranked choice voting
    rankings: [
      { candidateId: 'candidate-1', rank: 1 },
      { candidateId: 'candidate-2', rank: 2 },
    ]
  })
});

const result = await response.json();
```

## Related Components

- **Hybrid Storage**: `lib/hybrid-storage-election-vote.ts` - Handles decentralized storage for election votes
- **Crypto Utilities**: `lib/hybrid/crypto-utils.viem.ts` - Provides cryptographic functions for vote signing and verification
- **Results API**: `/api/elections/[electionId]/results` - Calculates and returns election results based on stored votes
