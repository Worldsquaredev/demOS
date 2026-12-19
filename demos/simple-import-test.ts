// Simple test to check if we can import CoreP2PService
console.log('🔄 Starting simple import test...');

try {
  console.log('Attempting to import CoreP2PService...');
  const { CoreP2PService } = await import('./lib/hybrid/p2p/CoreP2PService');
  console.log('✅ Successfully imported CoreP2PService');
  console.log('CoreP2PService:', CoreP2PService);
} catch (error) {
  console.error('❌ Failed to import CoreP2PService:', error);
}
