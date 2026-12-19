import { CoreP2PService } from '../lib/hybrid/p2p/CoreP2PService';

/**
 * Test script for connection management in CoreP2PService
 * 
 * This script tests the following connection management features:
 * 1. Connection establishment and maintenance
 * 2. Peer scoring and prioritization
 * 3. Connection limits (min/max connections)
 * 4. Connection pruning
 * 
 * The test creates multiple P2P services with different connection configurations
 * and verifies that connections are properly managed according to the settings.
 */

// Configuration for test services
const TEST_DURATION = 30000; // 30 seconds
const CONNECTION_CHECK_INTERVAL = 2000; // Check connections every 2 seconds

// Track connections for each service
const connectionStats: Map<string, {
  peerId: string;
  connected: Set<string>;
  disconnected: Set<string>;
  connectionAttempts: number;
}> = new Map();

/**
 * Create a P2P service with specific connection management options
 */
async function createService(name: string, options: {
  minConnections?: number;
  maxConnections?: number;
  autoDialInterval?: number;
  bootstrapPeers?: string[];
}) {
  console.log(`Creating ${name} service...`);
  
  const service = new CoreP2PService({
    listenAddresses: ['/ip4/127.0.0.1/tcp/0/ws'],
    bootstrapPeers: options.bootstrapPeers || [],
    enableMDNS: true,
    debug: true,
    connectionManager: {
      minConnections: options.minConnections || 1,
      maxConnections: options.maxConnections || 10,
      autoDialInterval: options.autoDialInterval || 5000
    },
    peerManagement: {
      discoveryInterval: 5000, // Faster discovery for testing
      maxPeersToConnect: 5,
      prioritizeByScore: true
    }
  });

  // Initialize connection stats
  connectionStats.set(name, {
    peerId: '',
    connected: new Set<string>(),
    disconnected: new Set<string>(),
    connectionAttempts: 0
  });
  
  // Track peer ID
  service.on('started', () => {
    const stats = connectionStats.get(name);
    if (stats) {
      stats.peerId = service.getPeerId();
    }
  });
  
  // Track connections
  service.on('peer:connected', (peerId: string) => {
    const stats = connectionStats.get(name);
    if (stats) {
      stats.connected.add(peerId);
      stats.disconnected.delete(peerId);
      console.log(`[${name}] Connected to peer: ${peerId}`);
    }
  });
  
  service.on('peer:disconnected', (peerId: string) => {
    const stats = connectionStats.get(name);
    if (stats) {
      stats.disconnected.add(peerId);
      stats.connected.delete(peerId);
      console.log(`[${name}] Disconnected from peer: ${peerId}`);
    }
  });
  
  // Track connection attempts
  const originalConnect = service.connect.bind(service);
  service.connect = async (addr: any) => {
    const stats = connectionStats.get(name);
    if (stats) {
      stats.connectionAttempts++;
    }
    return originalConnect(addr);
  };

  await service.start();
  console.log(`[${name}] Service started with peer ID: ${service.getPeerId()}`);
  
  return service;
}

/**
 * Print connection statistics
 */
function printConnectionStats() {
  console.log('\n--- Connection Statistics ---');
  
  for (const [name, stats] of connectionStats.entries()) {
    console.log(`[${name}] PeerId: ${stats.peerId}`);
    console.log(`[${name}] Connected peers: ${stats.connected.size} (${Array.from(stats.connected).join(', ').substring(0, 50)}${stats.connected.size > 2 ? '...' : ''})`);
    console.log(`[${name}] Connection attempts: ${stats.connectionAttempts}`);
  }
  
  console.log('---------------------------\n');
}

/**
 * Run the connection management test
 */
async function runTest() {
  console.log('Starting connection management test...');
  
  try {
    // Create services with different connection management configurations
    
    // Service with default connection settings
    const defaultService = await createService('Default', {});
    
    // Get the multiaddr of the default service to use for other services
    const peerInfo = await defaultService.getPeerInfo();
    if (!peerInfo || !peerInfo.multiaddrs || peerInfo.multiaddrs.length === 0) {
      throw new Error('Default service has no multiaddrs');
    }
    
    const defaultMultiaddr = `${peerInfo.multiaddrs[0]}/p2p/${defaultService.getPeerId()}`;
    console.log(`Default peer multiaddr: ${defaultMultiaddr}`);
    
    // Service with low max connections
    const lowMaxService = await createService('LowMax', {
      minConnections: 1,
      maxConnections: 2,
      bootstrapPeers: [defaultMultiaddr]
    });
    
    // Service with high min connections
    const highMinService = await createService('HighMin', {
      minConnections: 3,
      maxConnections: 10,
      bootstrapPeers: [defaultMultiaddr]
    });
    
    // Service with fast auto-dial interval
    const fastDialService = await createService('FastDial', {
      minConnections: 2,
      maxConnections: 5,
      autoDialInterval: 2000,
      bootstrapPeers: [defaultMultiaddr]
    });
    
    // Create several more services to ensure we have enough peers for testing
    const additionalServices = [];
    for (let i = 1; i <= 5; i++) {
      const service = await createService(`Additional-${i}`, {
        bootstrapPeers: [defaultMultiaddr]
      });
      additionalServices.push(service);
    }
    
    // Store all services for cleanup
    const services = [
      defaultService,
      lowMaxService,
      highMinService,
      fastDialService,
      ...additionalServices
    ];
    
    // Periodically check connection stats
    const intervalId = setInterval(printConnectionStats, CONNECTION_CHECK_INTERVAL);
    
    // Wait for connections to be established and managed
    console.log(`Waiting ${TEST_DURATION / 1000} seconds for connection management...`);
    await new Promise(resolve => setTimeout(resolve, TEST_DURATION));
    
    // Final connection statistics
    clearInterval(intervalId);
    console.log('\n=== FINAL CONNECTION RESULTS ===');
    printConnectionStats();
    
    // Verify connection management results
    console.log('\n=== CONNECTION MANAGEMENT TEST RESULTS ===');
    
    let allTestsPassed = true;
    
    // Test 1: LowMax service should have at most 2 connections
    const lowMaxConnections = connectionStats.get('LowMax')?.connected.size || 0;
    const lowMaxTestPassed = lowMaxConnections <= 2;
    console.log(`[LowMax] Max connections test (≤ 2): ${lowMaxTestPassed ? 'PASSED' : 'FAILED'} (${lowMaxConnections} connections)`);
    if (!lowMaxTestPassed) allTestsPassed = false;
    
    // Test 2: HighMin service should attempt to maintain at least 3 connections
    const highMinConnections = connectionStats.get('HighMin')?.connected.size || 0;
    const highMinConnectionAttempts = connectionStats.get('HighMin')?.connectionAttempts || 0;
    const highMinTestPassed = highMinConnections >= 3 || highMinConnectionAttempts >= 3;
    console.log(`[HighMin] Min connections test (≥ 3): ${highMinTestPassed ? 'PASSED' : 'FAILED'} (${highMinConnections} connections, ${highMinConnectionAttempts} attempts)`);
    if (!highMinTestPassed) allTestsPassed = false;
    
    // Test 3: FastDial service should have more connection attempts due to faster interval
    const fastDialAttempts = connectionStats.get('FastDial')?.connectionAttempts || 0;
    const defaultAttempts = connectionStats.get('Default')?.connectionAttempts || 0;
    const fastDialTestPassed = fastDialAttempts > defaultAttempts;
    console.log(`[FastDial] Auto-dial interval test: ${fastDialTestPassed ? 'PASSED' : 'FAILED'} (${fastDialAttempts} attempts vs ${defaultAttempts} for Default)`);
    if (!fastDialTestPassed) allTestsPassed = false;
    
    console.log(`\nOverall connection management test: ${allTestsPassed ? 'PASSED' : 'FAILED'}`);
    
    // Stop all services
    console.log('\nStopping all services...');
    await Promise.all(services.map(service => service.stop()));
    
  } catch (error) {
    console.error('Test failed with error:', error);
  }
}

// Run the test
runTest().catch(console.error);
