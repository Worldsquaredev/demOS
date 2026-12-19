# P2P-Based Real-Time Collaboration Implementation

This document describes the decentralized, P2P-based real-time collaboration system implemented for the SOCRA platform's proposal editing feature.

## Architecture Overview

The real-time collaboration system follows SOCRA's core architecture principles:

1. **Fully Decentralized**: No central servers required for collaboration
2. **Local-First**: Data stored locally with P2P synchronization
3. **Offline Support**: Changes persisted locally and synced when reconnected
4. **Data Integrity**: All content changes cryptographically signed

## Key Components

### 1. P2PCollaborationService

The `P2PCollaborationService` (`app/lib/proposals/p2p-collaboration.service.ts`) is the core service that manages real-time collaboration. It:

- Uses the existing `P2PService` for peer-to-peer communication
- Implements CRDT-based conflict resolution using Yjs
- Stores data locally in IndexedDB for persistence
- Manages user presence, section locks, content updates, and cursor positions

```typescript
export class P2PCollaborationService {
  // Singleton pattern for per-proposal instances
  private static instances: Map<string, P2PCollaborationService>;
  
  // Core dependencies
  private p2pService: P2PService;
  private yDoc: Y.Doc;
  private persistence: IndexeddbPersistence;
  
  // Shared data structures (CRDTs)
  private yUsers: Y.Map<ActiveUser>;
  private yLocks: Y.Map<SectionLock>;
  private yContent: Y.Map<ContentUpdate>;
  private yCursors: Y.Map<CursorPosition>;
  
  // Topic-based communication
  private readonly usersTopic: string;  // proposal/{id}/users
  private readonly locksTopic: string;  // proposal/{id}/locks
  private readonly contentTopic: string; // proposal/{id}/content
  private readonly cursorsTopic: string; // proposal/{id}/cursors
  
  // Methods for collaboration features
  public async connect(): Promise<boolean>;
  public disconnect(): void;
  public async lockSection(sectionId: string): Promise<boolean>;
  public async unlockSection(sectionId: string): Promise<boolean>;
  public updateContent(sectionId: string, content: string): void;
  public updateCursorPosition(sectionId: string, position): void;
  // ...and more
}
```

### 2. React Hook for P2P Collaboration

The `useP2PCollaboration` hook (`app/lib/proposals/use-p2p-collaboration.tsx`) provides a React-friendly interface to the collaboration service:

```typescript
export function useP2PCollaboration(proposalId: string, currentUser: User | null) {
  // State for collaboration data
  const [activeUsers, setActiveUsers] = useState<ActiveUser[]>([]);
  const [sectionLocks, setSectionLocks] = useState<SectionLock[]>([]);
  const [contentUpdates, setContentUpdates] = useState<Map<string, ContentUpdate>>();
  const [cursorPositions, setCursorPositions] = useState<Map<string, CursorPosition>>();
  
  // Connection state
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  
  // Service reference
  const serviceRef = useRef<P2PCollaborationService | null>(null);
  
  // Methods exposed to components
  const connect = async (): Promise<boolean>;
  const disconnect = (): void;
  const updateContent = (sectionId: string, content: string): void;
  const updateCursorPosition = (sectionId: string, position): void;
  const lockSection = async (sectionId: string): Promise<boolean>;
  const unlockSection = async (sectionId: string): Promise<boolean>;
  // ...and more
}
```

## How It Works

### Initialization and Connection

1. When a user opens a proposal for editing:
   - The `P2PCollaborationService` is initialized with the proposal ID
   - The service connects to the P2P network via the existing `P2PService`
   - Local data is loaded from IndexedDB via Yjs persistence
   - The user's presence is published to other peers

### Real-Time Collaboration Features

#### 1. User Presence

- Active users are tracked in the `yUsers` CRDT map
- Users publish their status (active, idle, offline) to the `proposal/{id}/users` topic
- A heartbeat mechanism maintains presence information
- The UI displays active users with their status and last active time

#### 2. Section Locking

- Section locks are managed in the `yLocks` CRDT map
- Users request locks via the `lockSection` method
- Lock requests are published to the `proposal/{id}/locks` topic
- Other users receive lock updates and update their UI accordingly
- The UI disables editing for sections locked by other users

#### 3. Content Synchronization

- Content updates are stored in the `yContent` CRDT map
- Changes are published to the `proposal/{id}/content` topic
- Yjs handles conflict resolution automatically
- The UI updates to reflect changes from other users

#### 4. Cursor Tracking

- Cursor positions are tracked in the `yCursors` CRDT map
- Positions are published to the `proposal/{id}/cursors` topic
- The UI displays other users' cursors in the editor
- Cursor positions include user information for display

### Conflict Resolution

Conflict resolution is handled through Yjs CRDTs (Conflict-free Replicated Data Types):

1. All operations are stored as a sequence of changes
2. Changes are merged automatically without conflicts
3. All peers eventually reach the same state
4. No central authority is needed to resolve conflicts

### Offline Support

The system supports offline editing through:

1. Local persistence in IndexedDB
2. Automatic synchronization when peers reconnect
3. CRDT-based merging of changes made while offline

## Integration with Proposal Editor

The collaboration service integrates with the proposal editor through:

1. The `useP2PCollaboration` React hook
2. Event listeners for real-time updates
3. UI components for displaying presence, locks, and cursors

## Security Considerations

1. All users must be authenticated with valid DIDs
2. Content updates include user signatures for verification
3. Section locks include timestamps to prevent stale locks

## Performance Optimizations

1. Debounced content updates to reduce network traffic
2. Binary serialization for efficient data transfer
3. Selective updates to minimize data transfer
4. Local-first approach to reduce latency

## Future Enhancements

1. Enhanced conflict visualization for concurrent edits
2. Improved offline editing capabilities
3. Optimized P2P discovery for larger collaboration groups
4. Integration with bridge nodes for improved availability

---

This implementation ensures that SOCRA's proposal editing system is fully decentralized, secure, and provides a seamless collaborative experience without relying on any centralized servers.
