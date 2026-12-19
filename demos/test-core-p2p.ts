// Enhanced P2P Test Script with detailed logging

// Make this a module
export {};

// Logging utility with timestamps
function log(message: string, data?: any) {
  const timestamp = new Date().toISOString();
  const logLine = `[${timestamp}] ${message}`;
  console.log(logLine);
  if (data !== undefined) {
    console.log(JSON.stringify(data, null, 2));
  }
}

// Error handling wrapper
async function withErrorHandling<T>(fn: () => Promise<T>, context: string): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    log(`❌ Error in ${context}`, {
      error: error instanceof Error ? {
        message: error.message,
        stack: error.stack
      } : String(error)
    });
    throw error;
  }
}

// Main test function
async function runP2PTest() {
  log('🚀 Starting P2P Test');
  log('Environment', {
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    cwd: process.cwd()
  });

  // Dynamic import of CoreP2PService
  log('🔍 Importing CoreP2PService...');
  let CoreP2PService: any;
  
  try {
    // Try to import using a simpler path
    const modulePath = './lib/hybrid/p2p/CoreP2PService.js';
    log(`Importing from: ${modulePath}`);
    log(`Current working directory: ${process.cwd()}`);
    
    // Try to import the module directly
    log('Attempting to import module...');
    const module = await import(modulePath);
    log('Module import completed, checking exports...');
    
    // Log all exports from the module
    log('Module exports:', Object.keys(module));
    
    // Try different ways to get the CoreP2PService
    CoreP2PService = module.CoreP2PService || module.default?.CoreP2PService || module.default;
    
    if (!CoreP2PService) {
      log('❌ CoreP2PService not found in module exports');
      log('Available exports:', Object.keys(module));
      if (module.default) {
        log('Default export keys:', Object.keys(module.default));
      }
      throw new Error('CoreP2PService not found in module exports');
    }
    
    log('✅ Successfully imported CoreP2PService');
    log('CoreP2PService constructor:', typeof CoreP2PService === 'function' ? 'Function found' : 'Not a function');
  } catch (importError) {
    log('❌ Failed to import CoreP2PService', {
      error: importError instanceof Error ? importError.message : String(importError)
    });
    throw importError;
  }

  // Initialize P2P service
  log('🔄 Initializing P2P service...');
  const p2pService = new CoreP2PService({
    // Basic configuration
    enableDHT: true,
    enableMDNS: true,
    debug: true,
    // Add any other required configuration options
  });

  // Set up event listeners
  p2pService.on('peer:discovery', (peerId: string) => {
    log(`🔍 Discovered peer: ${peerId}`);
  });

  p2pService.on('peer:connect', (peerId: string) => {
    log(`🔗 Connected to peer: ${peerId}`);
  });

  p2pService.on('peer:disconnect', (peerId: string) => {
    log(`🚫 Disconnected from peer: ${peerId}`);
  });

  p2pService.on('error', (error: Error) => {
    log('❌ P2P Service Error', {
      message: error.message,
      stack: error.stack
    });
  });

  // Start the service
  try {
    log('🚀 Starting P2P service...');
    await p2pService.start();
    log('✅ P2P service started successfully');
    
    // Log service info
    const peerId = p2pService.getPeerId ? p2pService.getPeerId() : 'unknown';
    const listenAddrs = p2pService.getListenAddresses ? p2pService.getListenAddresses() : [];
    
    log('📡 P2P Service Info', {
      peerId,
      listenAddresses: listenAddrs,
      // Add any other relevant service info
    });
    
    // Keep the service running for a while to observe peer discovery
    log('⏳ Running P2P service for 30 seconds...');
    await new Promise(resolve => setTimeout(resolve, 30000));
    
    // Stop the service
    log('🛑 Stopping P2P service...');
    await p2pService.stop();
    log('✅ P2P service stopped');
    
  } catch (error) {
    log('❌ Failed to start P2P service', {
      error: error instanceof Error ? error.message : String(error)
    });
    throw error;
  }
}

// Run the test with error handling
withErrorHandling(runP2PTest, 'P2P Test')
  .then(() => {
    log('✅ All tests completed successfully');
    process.exit(0);
  })
  .catch((error) => {
    log('❌ Test failed', {
      error: error instanceof Error ? error.message : String(error)
    });
    process.exit(1);
  });
