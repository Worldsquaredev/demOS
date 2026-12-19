// Test script for ReliablePubSub functionality
import { CoreP2PService } from '../lib/hybrid/p2p/CoreP2PService';
import ReliablePubSub from '../lib/hybrid/p2p/ReliablePubSub';

// Mock the global WebSocket if in Node.js environment
if (typeof window === 'undefined') {
  (global as any).WebSocket = require('ws');
}

// Simple test runner for ReliablePubSub
async function runTests() {
  console.log('Starting ReliablePubSub tests...');
  
  // Initialize variables with default values to avoid 'used before being assigned' errors
  let p2pService1: CoreP2PService = null as unknown as CoreP2PService;
  let p2pService2: CoreP2PService = null as unknown as CoreP2PService;
  let reliablePubSub1: ReliablePubSub = null as unknown as ReliablePubSub;
  let reliablePubSub2: ReliablePubSub = null as unknown as ReliablePubSub;
  
  const testOptions = {
    ackTimeout: 1000,
    maxRetries: 3,
    deduplicate: true,
    debug: true
  };

  try {
    // Initialize P2P services
    console.log('Initializing P2P services...');
    p2pService1 = new CoreP2PService({
      listenAddresses: ['/ip4/0.0.0.0/tcp/0'],
      bootstrapPeers: [],
      enableDHT: false,
      enableMDNS: false,
      debug: true
    });

    p2pService2 = new CoreP2PService({
      listenAddresses: ['/ip4/0.0.0.0/tcp/0'],
      bootstrapPeers: [],
      enableDHT: false,
      enableMDNS: false,
      debug: true
    });

    // Start services
    console.log('Starting P2P services...');
    await p2pService1.start();
    await p2pService2.start();

    // Connect the nodes
    const peerInfo2 = await p2pService2.getPeerInfo();
    const multiaddrs2 = peerInfo2.multiaddrs;
    const addr2 = multiaddrs2[0];
    console.log(`Connecting to peer at ${addr2}...`);
    await p2pService1.connect(addr2);

    // Initialize reliable pubsub
    console.log('Initializing ReliablePubSub...');
    reliablePubSub1 = new ReliablePubSub(p2pService1, testOptions);
    reliablePubSub2 = new ReliablePubSub(p2pService2, testOptions);

    // Test 1: Basic publish/subscribe
    console.log('\n--- Test 1: Basic publish/subscribe ---');
    await testBasicPubSub(reliablePubSub1, reliablePubSub2);
    
    // Test 2: Message acknowledgment
    console.log('\n--- Test 2: Message acknowledgment ---');
    await testMessageAcknowledgment(reliablePubSub1, reliablePubSub2);
    
    // Test 3: Message retry
    console.log('\n--- Test 3: Message retry ---');
    await testMessageRetry(reliablePubSub1, reliablePubSub2);
    
    // Test 4: Message deduplication
    console.log('\n--- Test 4: Message deduplication ---');
    await testMessageDeduplication(reliablePubSub1, reliablePubSub2);
    
    // Test 5: Integration with CoreP2PService
    console.log('\n--- Test 5: Integration with CoreP2PService ---');
    await testCoreP2PIntegration(p2pService1, p2pService2);
    
    console.log('\nAll tests completed successfully!');
  } catch (error) {
    console.error('Test failed:', error);
    process.exit(1);
  } finally {
    // Cleanup
    console.log('\nCleaning up...');
    if (p2pService1) await p2pService1.stop();
    if (p2pService2) await p2pService2.stop();
    console.log('Cleanup complete.');
  }
}

async function testBasicPubSub(rps1: ReliablePubSub, rps2: ReliablePubSub) {
  const testTopic = 'test-topic';
  const testMessage = new TextEncoder().encode('Hello, ReliablePubSub!');
  
  console.log(`Testing basic publish/subscribe on topic ${testTopic}...`);
  
  // Set up subscription on rps2
  const receivedPromise = new Promise<Uint8Array>((resolve) => {
    const handler = (data: Uint8Array, from: string, topic: string) => {
      console.log(`Received message on topic ${topic} from ${from}`);
      resolve(data);
    };
    
    rps2.subscribe(testTopic, handler).then(unsubscribe => {
      // Store unsubscribe function for cleanup
      (receivedPromise as any).unsubscribe = unsubscribe;
    });
  });
  
  // Wait a bit for subscription to propagate
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Publish message from rps1
  console.log('Publishing message...');
  await rps1.publish(testTopic, testMessage);
  
  // Wait for message to be received
  const receivedData = await receivedPromise;
  
  // Cleanup
  if ((receivedPromise as any).unsubscribe) {
    await (receivedPromise as any).unsubscribe();
  }
  
  // Verify message content
  const receivedText = new TextDecoder().decode(receivedData);
  const sentText = new TextDecoder().decode(testMessage);
  
  if (receivedText !== sentText) {
    throw new Error(`Message content mismatch. Expected: ${sentText}, Got: ${receivedText}`);
  }
  
  console.log('✅ Test 1 passed: Basic publish/subscribe working as expected');
}

async function testMessageAcknowledgment(rps1: ReliablePubSub, rps2: ReliablePubSub) {
  const testTopic = 'test-ack-topic';
  const testMessage = new TextEncoder().encode('Acknowledgment test message');
  
  console.log(`Testing message acknowledgment on topic ${testTopic}...`);
  
  // Set up subscription on rps2
  const receivedPromise = new Promise<void>((resolve) => {
    const handler = (data: Uint8Array, from: string, topic: string) => {
      console.log(`Received message on topic ${topic} from ${from}`);
      resolve();
    };
    
    rps2.subscribe(testTopic, handler).then(unsubscribe => {
      // Store unsubscribe function for cleanup
      (receivedPromise as any).unsubscribe = unsubscribe;
    });
  });
  
  // Wait a bit for subscription to propagate
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Spy on the acknowledgment process
  const originalSendAck = (rps2 as any).sendAcknowledgment;
  let ackSent = false;
  
  (rps2 as any).sendAcknowledgment = function(messageId: string, peerId: string) {
    console.log(`Sending acknowledgment for message ${messageId} to ${peerId}`);
    ackSent = true;
    return originalSendAck.call(this, messageId, peerId);
  };
  
  // Publish message from rps1
  console.log('Publishing message with acknowledgment...');
  await rps1.publish(testTopic, testMessage);
  
  // Wait for message to be received
  await receivedPromise;
  
  // Wait a bit for acknowledgment to be processed
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Restore original function
  (rps2 as any).sendAcknowledgment = originalSendAck;
  
  // Cleanup
  if ((receivedPromise as any).unsubscribe) {
    await (receivedPromise as any).unsubscribe();
  }
  
  if (!ackSent) {
    throw new Error('No acknowledgment was sent');
  }
  
  console.log('✅ Test 2 passed: Message acknowledgment working as expected');
}

async function testMessageRetry(rps1: ReliablePubSub, rps2: ReliablePubSub) {
  const testTopic = 'test-retry-topic';
  const testMessage = new TextEncoder().encode('Retry test message');
  
  console.log(`Testing message retry on topic ${testTopic}...`);
  
  // Set up subscription on rps2
  let messageReceiveCount = 0;
  const receivedPromise = new Promise<number>((resolve) => {
    const handler = (data: Uint8Array, from: string, topic: string) => {
      messageReceiveCount++;
      console.log(`Received message attempt ${messageReceiveCount} on topic ${topic} from ${from}`);
      
      // Only acknowledge after the second receive to test retry
      if (messageReceiveCount >= 2) {
        resolve(messageReceiveCount);
      }
    };
    
    rps2.subscribe(testTopic, handler).then(unsubscribe => {
      // Store unsubscribe function for cleanup
      (receivedPromise as any).unsubscribe = unsubscribe;
    });
  });
  
  // Wait a bit for subscription to propagate
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Temporarily disable acknowledgments to force retries
  const originalSendAck = (rps2 as any).sendAcknowledgment;
  (rps2 as any).sendAcknowledgment = function(messageId: string, peerId: string) {
    if (messageReceiveCount < 2) {
      console.log(`Skipping acknowledgment for message ${messageId} to force retry`);
      return Promise.resolve();
    }
    console.log(`Sending acknowledgment for message ${messageId} after retry`);
    return originalSendAck.call(this, messageId, peerId);
  };
  
  // Publish message from rps1 with short timeout to trigger retries faster
  console.log('Publishing message with retry...');
  const originalTimeout = (rps1 as any).options.ackTimeout;
  (rps1 as any).options.ackTimeout = 500; // Short timeout to speed up test
  
  await rps1.publish(testTopic, testMessage);
  
  // Wait for message to be received multiple times
  const receiveCount = await receivedPromise;
  
  // Restore original functions and values
  (rps2 as any).sendAcknowledgment = originalSendAck;
  (rps1 as any).options.ackTimeout = originalTimeout;
  
  // Cleanup
  if ((receivedPromise as any).unsubscribe) {
    await (receivedPromise as any).unsubscribe();
  }
  
  if (receiveCount < 2) {
    throw new Error(`Expected at least 2 message receives due to retry, got ${receiveCount}`);
  }
  
  console.log('✅ Test 3 passed: Message retry working as expected');
}

async function testMessageDeduplication(rps1: ReliablePubSub, rps2: ReliablePubSub) {
  const testTopic = 'test-dedup-topic';
  const testMessage = new TextEncoder().encode('Deduplication test message');
  
  console.log(`Testing message deduplication on topic ${testTopic}...`);
  
  // Set up subscription on rps2
  let messageReceiveCount = 0;
  const receivedPromise = new Promise<number>((resolve) => {
    const handler = (data: Uint8Array, from: string, topic: string) => {
      messageReceiveCount++;
      console.log(`Received message on topic ${topic} from ${from}, count: ${messageReceiveCount}`);
      
      // Wait a bit to ensure no duplicates arrive
      setTimeout(() => {
        resolve(messageReceiveCount);
      }, 1000);
    };
    
    rps2.subscribe(testTopic, handler).then(unsubscribe => {
      // Store unsubscribe function for cleanup
      (receivedPromise as any).unsubscribe = unsubscribe;
    });
  });
  
  // Wait a bit for subscription to propagate
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Publish the same message multiple times in quick succession
  console.log('Publishing duplicate messages...');
  const publishPromises = [
    rps1.publish(testTopic, testMessage),
    rps1.publish(testTopic, testMessage),
    rps1.publish(testTopic, testMessage)
  ];
  
  await Promise.all(publishPromises);
  
  // Wait for message processing
  const receiveCount = await receivedPromise;
  
  // Cleanup
  if ((receivedPromise as any).unsubscribe) {
    await (receivedPromise as any).unsubscribe();
  }
  
  if (receiveCount !== 1) {
    throw new Error(`Expected exactly 1 message after deduplication, got ${receiveCount}`);
  }
  
  console.log('✅ Test 4 passed: Message deduplication working as expected');
}

async function testCoreP2PIntegration(p2pService1: CoreP2PService, p2pService2: CoreP2PService) {
  const testTopic = 'test-integration-topic';
  const testMessage = { text: 'Integration test message' };
  
  console.log(`Testing CoreP2PService integration with reliable pubsub on topic ${testTopic}...`);
  
  // Set up subscription on p2pService2 with reliable option
  const receivedPromise = new Promise<any>((resolve) => {
    const handler = (data: Uint8Array, from: string, topic: string) => {
      console.log(`Received message on topic ${topic} from ${from}`);
      const decoded = JSON.parse(new TextDecoder().decode(data));
      resolve(decoded);
    };
    
    p2pService2.subscribe(testTopic, handler, { reliable: true }).then(unsubscribe => {
      // Store unsubscribe function for cleanup
      (receivedPromise as any).unsubscribe = unsubscribe;
    });
  });
  
  // Wait a bit for subscription to propagate
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Publish message from p2pService1 with reliable option
  console.log('Publishing message through CoreP2PService with reliable option...');
  await p2pService1.publish(testTopic, testMessage, { reliable: true });
  
  // Wait for message to be received
  const receivedData = await receivedPromise;
  
  // Cleanup
  if ((receivedPromise as any).unsubscribe) {
    await (receivedPromise as any).unsubscribe();
  }
  
  // Verify message content
  if (receivedData.text !== testMessage.text) {
    throw new Error(`Message content mismatch. Expected: ${testMessage.text}, Got: ${receivedData.text}`);
  }
  
  console.log('✅ Test 5 passed: CoreP2PService integration with reliable pubsub working as expected');
}

// Run the tests
runTests().catch(console.error);
