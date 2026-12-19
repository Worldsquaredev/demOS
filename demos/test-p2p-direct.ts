// Test file for CoreP2PService using TypeScript
console.log('🔄 Test script starting...');
import { CoreP2PService } from './lib/hybrid/p2p/CoreP2PService';
console.log('✅ CoreP2PService imported');

// Declare variables at the top level
let service1: any;
let service2: any;

async function runTest() {
  console.log('🚀 Starting P2P test...');
  
  try {
    // Create two P2P services
    console.log('🔧 Creating P2P services...');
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
    
    console.log('✅ P2P services created');
    
    // Add error handlers
    service1.on('error', (error) => {
      console.error('🔴 Service 1 error:', error);
    });
    
    service2.on('error', (error) => {
      console.error('🔴 Service 2 error:', error);
    });

    console.log('🚀 Starting services...');
    
    try {
      console.log('Starting service 1...');
      await service1.start();
      console.log('✅ Service 1 started');
      
      console.log('Starting service 2...');
      await service2.start();
      console.log('✅ Service 2 started');
      
      console.log('🔍 Service 1 peer ID:', service1.getPeerId());
      console.log('🔍 Service 2 peer ID:', service2.getPeerId());
      
      // Log when peers are discovered
      service1.on('peer:discovered', (peerId) => {
        console.log(`🔍 Service 1 discovered peer: ${peerId}`);
      });
      
      service2.on('peer:discovered', (peerId) => {
        console.log(`🔍 Service 2 discovered peer: ${peerId}`);
      });
      
      // Log peer connections
      service1.on('peer:connected', (peerId) => {
        console.log(`🔗 Service 1 connected to peer: ${peerId}`);
      });
      
      service2.on('peer:connected', (peerId) => {
        console.log(`🔗 Service 2 connected to peer: ${peerId}`);
      });
      
      // Set up message handler on service2
      const topic = 'test-topic';
      console.log(`📡 Subscribing to topic: ${topic}`);
      
      const unsubscribe = await service2.subscribe(
        topic,
        (data, from, topic) => {
          console.log('📨 Service2 received message:', {
            data: new TextDecoder().decode(data),
            from,
            topic
          });
        },
        { includeFrom: true, includeTopic: true }
      );
      
      console.log('✅ Successfully subscribed to topic');
      
      // Wait a bit for subscription to be established
      await new Promise(resolve => setTimeout(resolve, 2000));
      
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
      console.log('🛑 Unsubscribing from topic...');
      await unsubscribe();
      
    } catch (error) {
      console.error('❌ Failed to start services:', error);
      throw error;
    }
    
  } catch (error) {
    console.error('❌ Test failed:', error);
  } finally {
    console.log('🛑 Stopping services...');
    if (service1) await service1.stop().catch(console.error);
    if (service2) await service2.stop().catch(console.error);
    console.log('✅ Test completed');
  }
}

// Run the test
runTest().catch(console.error);
