import { CoreP2PService } from '../lib/hybrid/p2p/CoreP2PService.js';
import { TextEncoder, TextDecoder } from 'node:util';

async function runTest() {
  console.log('Starting SimpleP2PService test...');
  
  // Create two P2P services with different ports
  const service1 = new CoreP2PService({
    listenAddresses: ['/ip4/127.0.0.1/tcp/0/ws'],
    bootstrapPeers: [],
    debug: true
  });

  const service2 = new CoreP2PService({
    listenAddresses: ['/ip4/127.0.0.1/tcp/0/ws'],
    bootstrapPeers: [],
    debug: true
  });

  try {
    // Start both services
    console.log('Starting services...');
    await Promise.all([service1.start(), service2.start()]);
    
    console.log('Service 1 peer ID:', service1.getPeerId());
    console.log('Service 2 peer ID:', service2.getPeerId());

    // Test pubsub
    const testTopic = 'test-topic';
    const testMessage = new TextEncoder().encode('Hello, Simple P2P!');
    
    console.log('Testing pubsub...');
    
    // Subscribe to test topic on service2
    const unsubscribe = await service2.subscribe(testTopic, (data, from, topic) => {
      console.log(`Service 2 received message on ${topic} from ${from}:`, new TextDecoder().decode(data));
    }, { includeFrom: true, includeTopic: true });
    
    // Publish message from service1
    await service1.publish(testTopic, testMessage);
    
    // Wait for message to be received
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    // Cleanup
    await unsubscribe();
    
    console.log('✅ Test completed successfully');
  } catch (error) {
    console.error('Test failed:', error);
  } finally {
    // Stop services
    console.log('Stopping services...');
    await Promise.all([
      service1.stop().catch(console.error),
      service2.stop().catch(console.error)
    ]);
    console.log('Test completed');
  }
}

// Run the test
runTest().catch(console.error);
