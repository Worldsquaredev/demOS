// Integration utility for P2P PubSub <-> HybridStorage sync for proposals, polls, votes
import { CoreP2PService } from '../hybrid/p2p/CoreP2PService';
import hybridStorage from '../../app/lib/hybrid-storage';
import { pollStorage, voteStorage } from '../../app/lib/hybrid-storage-poll-vote';
import { TextEncoder, TextDecoder } from 'util';

// Helper function to handle proposal storage
// This is needed because the app's hybridStorage.put has a different signature than the core implementation
async function storeProposal(id: string, data: any): Promise<void> {
  try {
    // @ts-ignore - The app's hybridStorage.put accepts 3 parameters
    await hybridStorage.put('proposal', id, data);
  } catch (e) {
    console.error('Failed to store proposal:', e);
  }
}

// Topics
const TOPICS = {
  proposal: 'demos-proposal',
  poll: 'demos-poll',
  vote: 'demos-vote',
};

// Message handler for incoming PubSub messages
async function handlePubSubMessage(topic: string, msg: Uint8Array) {
  try {
    const data = JSON.parse(new TextDecoder().decode(msg));
    switch (topic) {
      case TOPICS.proposal:
        await storeProposal(data.id, data);
        break;
      case TOPICS.poll:
        await pollStorage.put(data.id, data);
        break;
      case TOPICS.vote:
        await voteStorage.put(data.id, data);
        break;
    }
  } catch (e) {
    // Log and ignore malformed messages
    console.error('PubSub message handling error:', e);
  }
}

// Subscribe to all core topics and persist incoming data
export async function subscribeToCoreTopics(p2p: CoreP2PService) {
  for (const [key, topic] of Object.entries(TOPICS)) {
    await p2p.subscribe(topic, (msg: Uint8Array, from?: string) => {
      // Only pass the message to handlePubSubMessage, as it expects just the topic and message
      handlePubSubMessage(topic, msg);
    }, { includeFrom: true });
  }
}

// Publish local entity changes to PubSub
export async function publishEntityChange(p2p: CoreP2PService, type: 'proposal' | 'poll' | 'vote', entity: any) {
  const topic = TOPICS[type];
  await p2p.publish(topic, new TextEncoder().encode(JSON.stringify(entity)));
}
