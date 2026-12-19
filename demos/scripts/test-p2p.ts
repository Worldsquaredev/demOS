import { CoreP2PService } from '../lib/hybrid/p2p/CoreP2PService';

async function runTest() {
  console.log('Starting P2P test...');

  // Create two services with different ports
  const service1 = new CoreP2PService({
    listenAddresses: ['/ip4/127.0.0.1/tcp/0/ws'],
    bootstrapPeers: []
  });

  const service2 = new CoreP2PService({
    listenAddresses: ['/ip4/127.0.0.1/tcp/0/ws'],
    bootstrapPeers: []
  });

  try {
    console.log('Starting services...');
    await Promise.all([service1.start(), service2.start()]);
    console.log('Services started');

    // Log peer IDs
    console.log('Service 1 peer ID:', service1.getPeerId().toString());
    console.log('Service 2 peer ID:', service2.getPeerId().toString());

    // Test message passing
    const topic = 'test-topic';
    const testMessage = new TextEncoder().encode('Hello from service1');
    
    // Set up subscription on service2
    await service2.subscribe(topic, (msg) => {
      console.log('Service2 received message:', new TextDecoder().decode(msg));
    });

    // Publish from service1
    console.log('Publishing message from service1...');
    await service1.publish(topic, testMessage);

    // Wait a bit for the message to be delivered
    await new Promise(resolve => setTimeout(resolve, 2000));

  } catch (error) {
    console.error('Error during test:', error);
  } finally {
    console.log('Stopping services...');
    await Promise.all([service1?.stop(), service2?.stop()]);
    console.log('Test completed');
  }
}

runTest().catch(console.error);
