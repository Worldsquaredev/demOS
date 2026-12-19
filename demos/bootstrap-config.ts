import { multiaddr } from '@multiformats/multiaddr';
import { peerIdFromString } from '@libp2p/peer-id';

// Bootstrap configuration for DEMOS network

// Mainnet bootstrap nodes (production)
export const MAINNET_BOOTSTRAP_NODES = [
  // Add your production bootstrap nodes here
  // Format: '/ip4/<public-ip>/tcp/4001/p2p/<peer-id>',
  // Format: '/dns4/your-domain.com/tcp/4001/p2p/<peer-id>'
];

// Testnet bootstrap nodes (development)
export const TESTNET_BOOTSTRAP_NODES = [
  // Default local bootstrap node (will be replaced if env var is set)
  '/ip4/127.0.0.1/tcp/4001/p2p/12D3KooWA8EXV3KjBxEU5EnsPfneLx8v7HtW3eDrPp6dD2aTPX9R'
];

// Get bootstrap nodes based on environment
export function getBootstrapNodes(env: 'mainnet' | 'testnet' = 'testnet'): string[] {
  // Allow overriding bootstrap nodes via environment variable
  const envNodes = process.env.DEMOS_BOOTSTRAP_NODES;
  if (envNodes) {
    return envNodes.split(',').filter(Boolean);
  }

  return env === 'mainnet' ? MAINNET_BOOTSTRAP_NODES : TESTNET_BOOTSTRAP_NODES;
}

// Get environment from NODE_ENV
export function getEnvironment() {
  return process.env.NODE_ENV === 'production' ? 'mainnet' : 'testnet';
}

// Export default bootstrap nodes for the current environment
export const DEFAULT_BOOTSTRAP_NODES = getBootstrapNodes(getEnvironment());

// Helper function to validate a multiaddr
export function isValidBootstrapNode(addr: string): boolean {
  try {
    const ma = multiaddr(addr);
    const peerIdStr = ma.getPeerId();
    if (!peerIdStr) return false;
    
    // This will throw if the peer ID is invalid
    peerIdFromString(peerIdStr);
    
    // Check for required protocols
    const protocols = ma.protoNames();
    const hasValidTransport = protocols.includes('tcp') || protocols.includes('ws') || protocols.includes('wss');
    const hasValidAddress = protocols.includes('ip4') || protocols.includes('ip6') || protocols.includes('dns4');
    const hasPeerId = protocols.includes('p2p');
    
    return hasValidTransport && hasValidAddress && hasPeerId;
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.warn(`Invalid bootstrap node format (${addr}):`, errorMessage);
    return false;
  }
}

// Helper to format bootstrap node info for logging
export function formatBootstrapNode(addr: string): string {
  try {
    const ma = multiaddr(addr);
    const peerId = ma.getPeerId();
    const shortId = peerId ? `${peerId.substring(0, 8)}...` : 'unknown';
    
    // Extract the address part (everything before /p2p/)
    const addrParts = addr.split('/p2p/');
    const baseAddr = addrParts[0] || addr;
    
    return `${baseAddr} (${shortId})`;
  } catch (error) {
    return addr;
  }
}
