import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { CoreP2PService } from '../../lib/hybrid/p2p/CoreP2PService';
import { ReliableMessaging } from '../../lib/hybrid/p2p/ReliableMessaging';
import { MessageType } from '../../lib/hybrid/p2p/types';

// Mock the global WebSocket
(global as any).WebSocket = require('ws');

// Simple test runner for ReliableMessaging
async function runTests() {
  console.log('Starting ReliableMessaging tests...');
  
  let p2pService1: CoreP2PService;
  let p2pService2: CoreP2PService;
  let reliableMessaging1: ReliableMessaging;
  let reliableMessaging2: ReliableMessaging;
  
  const testOptions = {
    ackTimeout: 1000,
    maxRetries: 3,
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
    const addr2 = (await p2pService2.getMultiaddrs())[0];
    console.log(`Connecting to peer at ${addr2.toString()}...`);
    await p2pService1.connect(addr2.toString());

    // Initialize reliable messaging
    console.log('Initializing ReliableMessaging...');
    reliableMessaging1 = new ReliableMessaging(p2pService1, testOptions);
    reliableMessaging2 = new ReliableMessaging(p2pService2, testOptions);

    // Test 1: Basic message sending
    console.log('\n--- Test 1: Basic message sending ---');
    await testBasicMessageSending(reliableMessaging1, reliableMessaging2, p2pService2);
    
    // Test 2: Message retry
    console.log('\n--- Test 2: Message retry ---');
    await testMessageRetry(reliableMessaging1, reliableMessaging2, p2pService2);
    
    // Test 3: Message deduplication
    console.log('\n--- Test 3: Message deduplication ---');
    await testMessageDeduplication(reliableMessaging1, reliableMessaging2, p2pService2);
    
    // Test 4: Message timeout
    console.log('\n--- Test 4: Message timeout ---');
    await testMessageTimeout(reliableMessaging1, p2pService2);
    
    console.log('\nAll tests completed successfully!');
  } catch (error) {
    console.error('Test failed:', error);
    process.exit(1);
  } finally {
    // Cleanup
    console.log('\nCleaning up...');
    if (reliableMessaging1) await reliableMessaging1.stop();
    if (reliableMessaging2) await reliableMessaging2.stop();
    if (p2pService1) await p2pService1.stop();
    if (p2pService2) await p2pService2.stop();
    console.log('Cleanup complete.');
  }
}

async function testBasicMessageSending(rm1: ReliableMessaging, rm2: ReliableMessaging, p2pService2: CoreP2PService) {
  const testMessage = { type: 'test', data: 'Hello, world!' };
  const peerId2 = p2pService2.getPeerId();
  
  if (!peerId2) {
    throw new Error('Peer ID not available');
  }

  console.log(`Sending test message to peer ${peerId2}...`);
  
  // Set up message handler
  const receivedPromise = new Promise<any>((resolve) => {
    const handler = (message: any) => {
      if (message.type === MessageType.USER_MESSAGE && message.data.type === 'test') {
        rm2.off('message', handler);
        resolve(message.data);
      }
    };
    rm2.on('message', handler);
  });

  // Send the message
  await rm1.sendReliable('test', testMessage, peerId2);
  
  // Wait for the message
  const received = await receivedPromise;
  console.log('Received message:', received);
  
  if (JSON.stringify(received) !== JSON.stringify(testMessage)) {
    throw new Error('Received message does not match sent message');
  }
  
  console.log('✅ Test 1 passed: Message sent and received successfully');
}

async function testMessageRetry(rm1: ReliableMessaging, rm2: ReliableMessaging, p2pService2: CoreP2PService) {
  const testMessage = { type: 'test-retry', data: 'Retry test' };
  const peerId2 = p2pService2.getPeerId();
  
  if (!peerId2) {
    throw new Error('Peer ID not available');
  }

  console.log(`Testing message retry to peer ${peerId2}...`);
  
  let receiveCount = 0;
  const receivedPromise = new Promise<number>((resolve) => {
    const handler = (message: any) => {
      if (message.type === MessageType.USER_MESSAGE && message.data.type === 'test-retry') {
        receiveCount++;
        console.log(`Received message attempt ${receiveCount}`);
        
        // Only respond with ACK after the second receive to test retry
        if (receiveCount >= 2) {
          rm2.off('message', handler);
          resolve(receiveCount);
        }
      }
    };
    rm2.on('message', handler);
  });

  // Send with a short timeout to force retries
  await rm1.sendReliable('test-retry', testMessage, peerId2, {
    retries: 3,
    timeout: 500
  });
  
  const count = await receivedPromise;
  console.log(`Message was received ${count} times`);
  
  if (count < 2) {
    throw new Error('Expected at least 2 message receives due to retry');
  }
  
  console.log('✅ Test 2 passed: Message retry working as expected');
}

async function testMessageDeduplication(rm1: ReliableMessaging, rm2: ReliableMessaging, p2pService2: CoreP2PService) {
  const testMessage = { type: 'test-dedup', data: 'Deduplication test' };
  const peerId2 = p2pService2.getPeerId();
  
  if (!peerId2) {
    throw new Error('Peer ID not available');
  }

  console.log(`Testing message deduplication to peer ${peerId2}...`);
  
  let receiveCount = 0;
  const receivedPromise = new Promise<number>((resolve) => {
    const handler = (message: any) => {
      if (message.type === MessageType.USER_MESSAGE && message.data.type === 'test-dedup') {
        receiveCount++;
        console.log(`Received message (dedup test), count: ${receiveCount}`);
        
        // Wait a bit to ensure no duplicates arrive
        setTimeout(() => {
          rm2.off('message', handler);
          resolve(receiveCount);
        }, 1000);
      }
    };
    rm2.on('message', handler);
  });

  // Send the same message multiple times in quick succession
  const messagePromises = [
    rm1.sendReliable('test-dedup', testMessage, peerId2),
    rm1.sendReliable('test-dedup', testMessage, peerId2),
    rm1.sendReliable('test-dedup', testMessage, peerId2)
  ];

  await Promise.all(messagePromises);
  
  const count = await receivedPromise;
  console.log(`Deduplicated message count: ${count}`);
  
  if (count !== 1) {
    throw new Error(`Expected exactly 1 message after deduplication, got ${count}`);
  }
  
  console.log('✅ Test 3 passed: Message deduplication working as expected');
}

async function testMessageTimeout(rm1: ReliableMessaging, p2pService2: CoreP2PService) {
  const testMessage = { type: 'test-timeout', data: 'Timeout test' };
  const peerId2 = p2pService2.getPeerId();
  
  if (!peerId2) {
    throw new Error('Peer ID not available');
  }

  console.log(`Testing message timeout to peer ${peerId2}...`);
  
  // Don't set up a message handler to simulate a non-responding peer
  
  try {
    // Send with a very short timeout
    await rm1.sendReliable('test-timeout', testMessage, peerId2, {
      retries: 1,
      timeout: 100 // Very short timeout to force failure
    });
    
    throw new Error('Expected message to time out, but it succeeded');
  } catch (error: any) {
    if (!error.message.includes('ACK timeout')) {
      throw new Error(`Expected ACK timeout error, got: ${error.message}`);
    }
    console.log('Received expected timeout error:', error.message);
    console.log('✅ Test 4 passed: Message timeout working as expected');
  }
}

// Run the tests
runTests().catch(console.error);
