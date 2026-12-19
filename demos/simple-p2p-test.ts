import { CoreP2PService } from './lib/hybrid/p2p/CoreP2PService';

async function runTest() {
  console.log('Starting P2P test...');
  
  try {
    // Create two P2P services
    const service1 = new CoreP2PService({
      listenAddresses: ['/ip4/0.0.0.0/tcp/0/ws'],
      bootstrapPeers: [],
      enableDHT: false,
      enableMDNS: true,
      debug: true
    });

    const service2 = new CoreP2PService({
      listenAddresses: ['/ip4/0.0.0.0/tcp/0/ws'],
      bootstrapPeers: [],
      enableDHT: false,
      enableMDNS: true,
      debug: true
    });

    console.log('Starting services...');
    await Promise.all([service1.start(), service2.start()]);
    
    console.log('Services started');
    console.log('Service 1 peer ID:', service1.getPeerId());
    console.log('Service 2 peer ID:', service2.getPeerId());

    // Set up message handler on service2
    const topic = 'test-topic';
    const unsubscribe = await service2.subscribe(
      topic,
      (data, from, topic) => {
        console.log('Service2 received message:', {
          data: new TextDecoder().decode(data),
          from,
          topic
        });
      },
      { includeFrom: true, includeTopic: true }
    );

    // Send a message from service1 to service2
    console.log('✉️ Sending message from service1...');
    const messageText = 'Hello from service1 at ' + new Date().toISOString();
    const message = new TextEncoder().encode(messageText);
    
    try {
      await service1.publish(topic, message);
      console.log('✅ Message published to topic:', messageText);
    } catch (error) {
      console.error('❌ Failed to publish message:', error);
      throw error;
    }

    console.log('⏳ Waiting for message delivery...');
    
    // Wait a bit for the message to be delivered
    await new Promise(resolve => setTimeout(resolve, 10000));
    console.log('ℹ️ Test timeout reached, proceeding to cleanup...');
    
    // Clean up
    console.log('Stopping services...');
    await unsubscribe();
    await service1.stop();
    await service2.stop();
    
    console.log('Test completed');
    
  } catch (error) {
    console.error('Test failed:', error);
  }
}

// Run the test
runTest().catch(console.error);
