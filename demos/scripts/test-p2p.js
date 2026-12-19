// Simple test script to verify P2P service
import { CoreP2PService } from '../lib/hybrid/p2p/CoreP2PService.js';
import { TextEncoder, TextDecoder } from 'node:util';

async function runTest() {
  console.log('Starting P2P service test...');
  
  // Create two P2P services with different ports
  const service1 = new CoreP2PService({
    listenAddresses: ['/ip4/127.0.0.1/tcp/0/ws'],
    bootstrapPeers: [],
    enableDHT: false,
    debug: true
  });

  const service2 = new CoreP2PService({
    listenAddresses: ['/ip4/127.0.0.1/tcp/0/ws'],
    bootstrapPeers: [],
    enableDHT: false,
    debug: true
  });

  try {
    // Start both services
    console.log('Starting services...');
    await Promise.all([service1.start(), service2.start()]);
    
    console.log('Service 1 peer ID:', service1.getPeerId());
    console.log('Service 2 peer ID:', service2.getPeerId());

    // Connect service2 to service1
    // Get multiaddrs from service1
    const service1Info = service1.getPeerInfo();
    if (service1Info.multiaddrs.length > 0) {
      console.log('Connecting service2 to service1...');
      await service2.connect(service1Info.multiaddrs[0]);
      
      // Wait for connection to be established
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      // Test pubsub
      const testTopic = 'test-topic';
      const testMessage = new TextEncoder().encode('Hello, P2P!');
      
      console.log('Testing pubsub...');
      const receivedMessages = [];
      
      // Subscribe to test topic on service2
      const unsubscribe = await service2.subscribe(testTopic, (data, from) => {
        console.log('Received message from', from, ':', new TextDecoder().decode(data));
        receivedMessages.push(data);
      }, { includeFrom: true });
      
      // Publish message from service1
      await service1.publish(testTopic, testMessage);
      
      // Wait for message to be received
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      // Cleanup
      await unsubscribe();
      
      if (receivedMessages.length > 0) {
        console.log('✅ PubSub test passed!');
      } else {
        console.error('❌ PubSub test failed: No messages received');
      }
    } else {
      console.error('❌ Failed to get service1 addresses');
    }
  } catch (error) {
    console.error('Test failed:', error);
  } finally {
    // Stop services
    console.log('Stopping services...');
    await Promise.all([
      service1.stop(),
      service2.stop()
    ]);
    console.log('Test completed');
  }
}

// Add this line to make the script work with top-level await
await runTest().catch(console.error);
