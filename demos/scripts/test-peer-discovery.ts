import { CoreP2PService } from '../lib/hybrid/p2p/CoreP2PService';

/**
 * Test script for peer discovery mechanisms in CoreP2PService
 * 
 * This script tests the following discovery mechanisms:
 * 1. mDNS discovery (local network)
 * 2. DHT discovery (distributed hash table)
 * 3. Bootstrap peers (pre-configured peers)
 * 
 * The test creates multiple P2P services with different discovery configurations
 * and verifies that peers can discover each other through the various mechanisms.
 */

// Configuration for test services
const TEST_DURATION = 30000; // 30 seconds
const DISCOVERY_CHECK_INTERVAL = 2000; // Check discovered peers every 2 seconds

// Bootstrap peer multiaddrs (we'll use the first peer as bootstrap for others)
let bootstrapMultiaddr: string;

// Track discovered peers for each service
const discoveredPeers: Map<string, Set<string>> = new Map();

/**
 * Create a P2P service with specific discovery options
 */
async function createService(name: string, options: {
  enableMDNS?: boolean;
  enableDHT?: boolean;
  bootstrapPeers?: string[];
}) {
  console.log(`Creating ${name} service...`);
  
  const service = new CoreP2PService({
    listenAddresses: ['/ip4/127.0.0.1/tcp/0/ws'],
    bootstrapPeers: options.bootstrapPeers || [],
    enableMDNS: options.enableMDNS !== undefined ? options.enableMDNS : true,
    enableDHT: options.enableDHT !== undefined ? options.enableDHT : false,
    debug: true,
    dht: options.enableDHT ? {
      enabled: true,
      mode: 'server',
      queryTimeout: 10000,
      bootstrapDHT: true
    } : undefined,
    mdns: options.enableMDNS ? {
      enabled: true,
      queryInterval: 5000 // Faster discovery for testing
    } : undefined,
    peerManagement: {
      discoveryInterval: 5000, // Faster discovery for testing
      maxPeersToConnect: 10
    }
  });

  // Set up peer discovery tracking
  discoveredPeers.set(name, new Set<string>());
  
  // Listen for peer discovery events
  service.on('peer:discovered', (peer: any) => {
    const peerId = typeof peer === 'string' ? peer : peer.id;
    discoveredPeers.get(name)?.add(peerId);
    console.log(`[${name}] Discovered peer: ${peerId}`);
  });

  await service.start();
  console.log(`[${name}] Service started with peer ID: ${service.getPeerId()}`);
  
  return service;
}

/**
 * Print discovery statistics
 */
function printDiscoveryStats() {
  console.log('\n--- Discovery Statistics ---');
  
  for (const [name, peers] of discoveredPeers.entries()) {
    console.log(`[${name}] Discovered ${peers.size} peers: ${Array.from(peers).join(', ').substring(0, 100)}${peers.size > 3 ? '...' : ''}`);
  }
  
  console.log('---------------------------\n');
}

/**
 * Run the peer discovery test
 */
async function runTest() {
  console.log('Starting peer discovery test...');
  
  try {
    // Create the bootstrap peer (with all discovery mechanisms enabled)
    const bootstrapService = await createService('Bootstrap', {
      enableMDNS: true,
      enableDHT: true,
      bootstrapPeers: []
    });
    
    // Get the multiaddr of the bootstrap peer to use for other services
    // Access the node's multiaddrs through the getPeerInfo method
    const peerInfo = await bootstrapService.getPeerInfo();
    if (!peerInfo || !peerInfo.multiaddrs || peerInfo.multiaddrs.length === 0) {
      throw new Error('Bootstrap service has no multiaddrs');
    }
    
    bootstrapMultiaddr = `${peerInfo.multiaddrs[0]}/p2p/${bootstrapService.getPeerId()}`;
    console.log(`Bootstrap peer multiaddr: ${bootstrapMultiaddr}`);
    
    // Create a service that only uses mDNS for discovery
    const mdnsService = await createService('mDNS-only', {
      enableMDNS: true,
      enableDHT: false,
      bootstrapPeers: []
    });
    
    // Create a service that only uses DHT for discovery
    const dhtService = await createService('DHT-only', {
      enableMDNS: false,
      enableDHT: true,
      bootstrapPeers: []
    });
    
    // Create a service that only uses bootstrap peers for discovery
    const bootstrapOnlyService = await createService('Bootstrap-only', {
      enableMDNS: false,
      enableDHT: false,
      bootstrapPeers: [bootstrapMultiaddr]
    });
    
    // Create a service with all discovery mechanisms enabled
    const allDiscoveryService = await createService('All-discovery', {
      enableMDNS: true,
      enableDHT: true,
      bootstrapPeers: [bootstrapMultiaddr]
    });
    
    // Store all services for cleanup
    const services = [
      bootstrapService,
      mdnsService,
      dhtService,
      bootstrapOnlyService,
      allDiscoveryService
    ];
    
    // Periodically check discovered peers
    const intervalId = setInterval(printDiscoveryStats, DISCOVERY_CHECK_INTERVAL);
    
    // Wait for discovery to happen
    console.log(`Waiting ${TEST_DURATION / 1000} seconds for peer discovery...`);
    await new Promise(resolve => setTimeout(resolve, TEST_DURATION));
    
    // Final discovery statistics
    clearInterval(intervalId);
    console.log('\n=== FINAL DISCOVERY RESULTS ===');
    printDiscoveryStats();
    
    // Verify discovery results
    console.log('\n=== DISCOVERY TEST RESULTS ===');
    
    // Each service should discover at least some of the other services
    let allTestsPassed = true;
    
    for (const [name, peers] of discoveredPeers.entries()) {
      // Each service should discover at least 1 other peer (except itself)
      const testPassed = peers.size > 0;
      console.log(`[${name}] Discovery test: ${testPassed ? 'PASSED' : 'FAILED'}`);
      
      if (!testPassed) {
        allTestsPassed = false;
      }
    }
    
    // Special test for bootstrap-only service - it should discover the bootstrap peer
    const bootstrapOnlyPeers = discoveredPeers.get('Bootstrap-only') || new Set();
    const foundBootstrap = bootstrapOnlyPeers.has(bootstrapService.getPeerId());
    console.log(`[Bootstrap-only] Found bootstrap peer: ${foundBootstrap ? 'PASSED' : 'FAILED'}`);
    
    if (!foundBootstrap) {
      allTestsPassed = false;
    }
    
    console.log(`\nOverall discovery test: ${allTestsPassed ? 'PASSED' : 'FAILED'}`);
    
    // Stop all services
    console.log('\nStopping all services...');
    await Promise.all(services.map(service => service.stop()));
    
  } catch (error) {
    console.error('Test failed with error:', error);
  }
}

// Run the test
runTest().catch(console.error);
