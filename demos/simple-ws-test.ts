console.log('🔍 Loading dependencies...');

// Log environment info
console.log('Node.js version:', process.version);
console.log('Platform:', process.platform);
console.log('Architecture:', process.arch);

// Try to load each dependency with error handling
let createLibp2p, webSockets, noise, mplex, createEd25519PeerId;

try {
  createLibp2p = (await import('libp2p')).createLibp2p;
  console.log('✅ Loaded libp2p');
} catch (e) {
  console.error('❌ Failed to load libp2p:', e);
  process.exit(1);
}

try {
  webSockets = (await import('@libp2p/websockets')).webSockets;
  console.log('✅ Loaded @libp2p/websockets');
} catch (e) {
  console.error('❌ Failed to load @libp2p/websockets:', e);
  process.exit(1);
}

try {
  noise = (await import('@chainsafe/libp2p-noise')).noise;
  console.log('✅ Loaded @chainsafe/libp2p-noise');
} catch (e) {
  console.error('❌ Failed to load @chainsafe/libp2p-noise:', e);
  process.exit(1);
}

try {
  mplex = (await import('@libp2p/mplex')).mplex;
  console.log('✅ Loaded @libp2p/mplex');
} catch (e) {
  console.error('❌ Failed to load @libp2p/mplex:', e);
  process.exit(1);
}

try {
  createEd25519PeerId = (await import('@libp2p/peer-id-factory')).createEd25519PeerId;
  console.log('✅ Loaded @libp2p/peer-id-factory');
} catch (e) {
  console.error('❌ Failed to load @libp2p/peer-id-factory:', e);
  process.exit(1);
}

async function runSimpleTest() {
  console.log('🚀 Starting simple WebSocket test...');

  try {
    // Create a peer ID
    const peerId = await createEd25519PeerId();
    console.log('📌 Generated Peer ID:', peerId.toString());
    
    // Create a simple libp2p node with WebSockets only
    const node = await createLibp2p({
      peerId,
      addresses: {
        listen: ['/ip4/0.0.0.0/tcp/0/ws']
      },
      transports: [webSockets()],
      connectionEncryption: [noise()],
      streamMuxers: [mplex()]
    });

    console.log('✅ Created libp2p node with WebSockets');
    
    // Log when the node starts listening
    node.addEventListener('self:peer:update', () => {
      console.log('🔊 Node is now listening');
    });

    // Log peer connections
    node.addEventListener('peer:connect', (evt) => {
      console.log('🔗 Connected to peer:', evt.detail.toString());
    });

    // Log listening addresses
    const addrs = node.getMultiaddrs();
    console.log('🔊 Listening on addresses:');
    if (addrs.length === 0) {
      console.log('⚠️  No listening addresses found');
    } else {
      addrs.forEach(addr => {
        console.log(`  - ${addr.toString()}/p2p/${node.peerId.toString()}`);
      });
    }

    // Add a small delay to ensure we can see the listening addresses
    await new Promise(resolve => setTimeout(resolve, 2000));

    console.log('\n🛑 Stopping node...');
    await node.stop();
    console.log('✅ Node stopped successfully');
  } catch (error) {
    console.error('❌ Test failed:');
    if (error instanceof Error) {
      console.error('Error name:', error.name);
      console.error('Error message:', error.message);
      if (error.stack) {
        console.error('Stack trace:', error.stack);
      }
    } else {
      console.error('Unknown error:', error);
    }
    process.exit(1);
  }
}

runSimpleTest();
