# DEMOS P2P Sync Service

A decentralized synchronization service for DEMOS that enables peer-to-peer data synchronization using CRDTs (Conflict-free Replicated Data Types).

## Features

- **Decentralized Synchronization**: Sync data directly between peers without relying on a central server
- **CRDT-based**: Built-in support for LWW (Last-Write-Wins) Register and Map CRDTs
- **Efficient Updates**: Only syncs changes, not entire datasets
- **Conflict Resolution**: Built-in conflict resolution for concurrent updates
- **Offline Support**: Works even when peers are temporarily disconnected
- **Type-Safe**: Fully typed with TypeScript

## Installation

```bash
npm install @demos/sync
```

## Usage

### Basic Setup

```typescript
import { createLibp2p } from 'libp2p';
import { SyncService } from '@demos/sync';

// Create a Libp2p node
const node = await createLibp2p({
  // Libp2p configuration
});

// Create a sync service instance
const syncService = new SyncService({
  libp2p: node,
  syncInterval: 30000, // 30 seconds
});

// Start the sync service
await syncService.start();

// Register a data store
const userProfiles = new Map<string, LWWRegister<UserProfile>>();
syncService.registerDataStore('user-profile', userProfiles);

// Handle updates
syncService.on('user-profile', async (data: UserProfile, from: PeerId) => {
  console.log(`Received update for user ${data.id} from ${from}`);
});

// Later, when your app shuts down
await syncService.stop();
```

### Data Model Registration

```typescript
// Register a simple CRDT (Last-Write-Wins Register)
const userProfile = new LWWRegister<UserProfile>({
  id: 'user-1',
  name: 'Alice',
  email: 'alice@example.com'
});

// Add it to a store
const userProfiles = new Map<string, LWWRegister<UserProfile>>();
userProfiles.set('user-1', userProfile);

// Register the store with the sync service
syncService.registerDataStore('user-profile', userProfiles);
```

### Sending Updates

```typescript
// Update a value
userProfile.set({
  ...userProfile.get(),
  name: 'Alice Smith'
});

// The sync service will automatically detect changes and sync them with peers
// You can also manually trigger a sync
await syncService.syncAll();
```

### Handling Conflicts

Conflicts are automatically resolved by the CRDTs:

- **LWWRegister**: The last write (by timestamp) wins
- **LWWMap**: Each key is updated independently based on timestamp

## Architecture

### Message Types

1. **Sync Request**: Request the current state of a data type
2. **Sync Response**: Response containing the current state
3. **Update**: Notification of a change to a data item
4. **Ack**: Acknowledgment of a received message
5. **Error**: Error response

### Sync Process

1. When a peer connects, it sends sync requests for all registered data types
2. Peers respond with their current state
3. The local CRDTs are updated with the received state
4. Subsequent changes are sent as updates to all connected peers
5. Peers acknowledge receipt of updates

## API Reference

### SyncService

#### Constructor

```typescript
new SyncService(options: SyncServiceOptions)
```

**Options:**

- `libp2p`: Libp2p node instance (required)
- `syncInterval`: Sync interval in milliseconds (default: 30000)
- `maxRetries`: Maximum number of retry attempts (default: 3)
- `retryDelay`: Delay between retries in milliseconds (default: 1000)

#### Methods

- `start()`: Start the sync service
- `stop()`: Stop the sync service
- `registerDataStore<T>(dataType: string, store: Map<string, CRDT<T>>)`: Register a data store
- `unregisterDataStore(dataType: string)`: Unregister a data store
- `syncAll()`: Sync all registered data stores with all peers
- `syncWithPeer(peerId: PeerId)`: Sync with a specific peer
- `on<T>(dataType: string, handler: (data: T, from: PeerId) => void)`: Register a handler for updates

#### Events

- `sync:start`: Fired when a sync starts
- `sync:complete`: Fired when a sync completes
- `sync:error`: Fired when a sync fails
- `update`: Fired when an update is received

## License

MIT
