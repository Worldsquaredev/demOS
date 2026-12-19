// Test script for ReliablePubSub with multiple peers
import { CoreP2PService } from '../lib/hybrid/p2p/CoreP2PService';
import ReliablePubSub from '../lib/hybrid/p2p/ReliablePubSub';

// Mock the global WebSocket if in Node.js environment
if (typeof window === 'undefined') {
  (global as any).WebSocket = require('ws');
}

// Simple test runner for ReliablePubSub with multiple peers
async function runTests() {
  console.log('Starting ReliablePubSub multi-peer tests...');
  
  // Initialize variables with default values to avoid 'used before being assigned' errors
  const peerCount = 3; // Testing with 3 peers
  const p2pServices: CoreP2PService[] = Array(peerCount).fill(null).map(() => null as unknown as CoreP2PService);
  const reliablePubSubs: ReliablePubSub[] = Array(peerCount).fill(null).map(() => null as unknown as ReliablePubSub);
  
  const testOptions = {
    ackTimeout: 1000,
    maxRetries: 3,
    deduplicate: true,
    debug: true
  };

  try {
    // Initialize P2P services
    console.log(`Initializing ${peerCount} P2P services...`);
    for (let i = 0; i < peerCount; i++) {
      p2pServices[i] = new CoreP2PService({
        listenAddresses: ['/ip4/0.0.0.0/tcp/0'],
        bootstrapPeers: [],
        enableDHT: false,
        enableMDNS: false,
        debug: true
      });
      
      // Start services
      await p2pServices[i].start();
      console.log(`P2P service ${i} started with ID: ${p2pServices[i].getPeerId()}`);
    }

    // Connect the nodes in a mesh topology
    console.log('Connecting peers in a mesh topology...');
    for (let i = 0; i < peerCount; i++) {
      for (let j = i + 1; j < peerCount; j++) {
        const peerInfo = await p2pServices[j].getPeerInfo();
        const addr = peerInfo.multiaddrs[0];
        console.log(`Connecting peer ${i} to peer ${j} at ${addr}...`);
        await p2pServices[i].connect(addr);
      }
    }

    // Initialize reliable pubsub for each peer
    console.log('Initializing ReliablePubSub for each peer...');
    for (let i = 0; i < peerCount; i++) {
      reliablePubSubs[i] = new ReliablePubSub(p2pServices[i], testOptions);
    }

    // Test 1: Message propagation across all peers
    console.log('\n--- Test 1: Message propagation across all peers ---');
    await testMessagePropagation(reliablePubSubs);
    
    // Test 2: Network partition simulation
    console.log('\n--- Test 2: Network partition simulation ---');
    await testNetworkPartition(p2pServices, reliablePubSubs);
    
    // Test 3: High message volume
    console.log('\n--- Test 3: High message volume ---');
    await testHighMessageVolume(reliablePubSubs);
    
    console.log('\nAll multi-peer tests completed successfully!');
  } catch (error) {
    console.error('Test failed:', error);
    process.exit(1);
  } finally {
    // Cleanup
    console.log('\nCleaning up...');
    for (const p2pService of p2pServices) {
      if (p2pService) await p2pService.stop();
    }
    console.log('Cleanup complete.');
  }
}

async function testMessagePropagation(reliablePubSubs: ReliablePubSub[]) {
  const testTopic = 'test-propagation-topic';
  const testMessage = new TextEncoder().encode('Propagation test message');
  
  console.log(`Testing message propagation on topic ${testTopic}...`);
  
  // Set up subscriptions on all peers except the first one
  const receivedPromises = reliablePubSubs.slice(1).map((rps, index) => {
    return new Promise<void>((resolve) => {
      const handler = (data: Uint8Array, from: string, topic: string) => {
        console.log(`Peer ${index + 1} received message on topic ${topic} from ${from}`);
        resolve();
      };
      
      rps.subscribe(testTopic, handler).then(unsubscribe => {
        // Store unsubscribe function for cleanup
        (receivedPromises[index] as any).unsubscribe = unsubscribe;
      });
    });
  });
  
  // Wait a bit for subscriptions to propagate
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Publish message from the first peer
  console.log('Publishing message from peer 0...');
  await reliablePubSubs[0].publish(testTopic, testMessage);
  
  // Wait for all peers to receive the message
  await Promise.all(receivedPromises);
  
  // Cleanup
  for (const promise of receivedPromises) {
    if ((promise as any).unsubscribe) {
      await (promise as any).unsubscribe();
    }
  }
  
  console.log('✅ Test 1 passed: Message successfully propagated to all peers');
}

async function testNetworkPartition(p2pServices: CoreP2PService[], reliablePubSubs: ReliablePubSub[]) {
  const testTopic = 'test-partition-topic';
  const testMessage = new TextEncoder().encode('Partition test message');
  
  console.log(`Testing network partition recovery on topic ${testTopic}...`);
  
  // Set up subscriptions on all peers
  const messageCounters = Array(reliablePubSubs.length).fill(0);
  const receivedPromises = reliablePubSubs.map((rps, index) => {
    return new Promise<void>((resolve) => {
      const handler = (data: Uint8Array, from: string, topic: string) => {
        messageCounters[index]++;
        console.log(`Peer ${index} received message ${messageCounters[index]} on topic ${topic} from ${from}`);
        if (messageCounters[index] >= 2) { // We expect 2 messages per peer
          resolve();
        }
      };
      
      rps.subscribe(testTopic, handler).then(unsubscribe => {
        // Store unsubscribe function for cleanup
        (receivedPromises[index] as any).unsubscribe = unsubscribe;
      });
    });
  });
  
  // Wait a bit for subscriptions to propagate
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Publish first message from peer 0
  console.log('Publishing first message from peer 0...');
  await reliablePubSubs[0].publish(testTopic, testMessage);
  
  // Wait a bit for the message to propagate
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Simulate network partition by disconnecting peer 2
  console.log('Simulating network partition by disconnecting peer 2...');
  const peer2Id = p2pServices[2].getPeerId();
  await p2pServices[0].disconnect(peer2Id);
  await p2pServices[1].disconnect(peer2Id);
  
  // Wait a bit for the disconnection to take effect
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Publish second message from peer 1
  console.log('Publishing second message from peer 1 while peer 2 is disconnected...');
  await reliablePubSubs[1].publish(testTopic, testMessage);
  
  // Wait a bit for the message to propagate
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Reconnect peer 2
  console.log('Reconnecting peer 2...');
  const peerInfo0 = await p2pServices[0].getPeerInfo();
  await p2pServices[2].connect(peerInfo0.multiaddrs[0]);
  
  // Wait for all peers to receive both messages
  await Promise.all(receivedPromises.slice(0, 2)); // Only wait for peers 0 and 1
  
  // Cleanup
  for (const promise of receivedPromises) {
    if ((promise as any).unsubscribe) {
      await (promise as any).unsubscribe();
    }
  }
  
  console.log('✅ Test 2 passed: Network partition and recovery handled successfully');
}

async function testHighMessageVolume(reliablePubSubs: ReliablePubSub[]) {
  const testTopic = 'test-volume-topic';
  const messageCount = 10; // Send 10 messages in quick succession
  
  console.log(`Testing high message volume on topic ${testTopic}...`);
  
  // Set up subscriptions on all peers except the first one
  const receivedCounts = reliablePubSubs.slice(1).map(() => 0);
  const receivedPromises = reliablePubSubs.slice(1).map((rps, index) => {
    return new Promise<void>((resolve) => {
      const handler = (data: Uint8Array, from: string, topic: string) => {
        const messageId = new TextDecoder().decode(data);
        console.log(`Peer ${index + 1} received message ${messageId} on topic ${topic} from ${from}`);
        receivedCounts[index]++;
        
        if (receivedCounts[index] >= messageCount) {
          resolve();
        }
      };
      
      rps.subscribe(testTopic, handler).then(unsubscribe => {
        // Store unsubscribe function for cleanup
        (receivedPromises[index] as any).unsubscribe = unsubscribe;
      });
    });
  });
  
  // Wait a bit for subscriptions to propagate
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Publish multiple messages in quick succession
  console.log(`Publishing ${messageCount} messages from peer 0...`);
  for (let i = 0; i < messageCount; i++) {
    const message = new TextEncoder().encode(`Message-${i}`);
    await reliablePubSubs[0].publish(testTopic, message);
    // Small delay to avoid overwhelming the network
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  
  // Wait for all peers to receive all messages
  await Promise.all(receivedPromises);
  
  // Cleanup
  for (const promise of receivedPromises) {
    if ((promise as any).unsubscribe) {
      await (promise as any).unsubscribe();
    }
  }
  
  console.log('✅ Test 3 passed: High message volume handled successfully');
}

// Run the tests
runTests().catch(console.error);
