# Optimized Blockchain Integration

This directory contains the optimized blockchain integration services for the Socra platform. These services provide a modern, efficient, and mobile-friendly way to interact with blockchain networks.

## Features

- **Viem-based Blockchain Client**: A modern, lightweight alternative to ethers.js
- **WalletConnect v2 Support**: Connect with mobile wallets via QR code
- **State Channels**: Reduce on-chain activity by batching transactions
- **Lightweight Client Mode**: Optimized for mobile with reduced data usage
- **Offline Transaction Queue**: Queue transactions when offline for later processing

## Services

### BlockchainViemService

The core blockchain service built on viem, providing:

- Public and wallet clients with HTTP and custom transports
- Contract address management
- Proposal contract instance creation
- Account management and wallet connection detection
- Network switching with wallet chain switching support

```typescript
import { BlockchainViemService } from './blockchain.viem.service';

const blockchainService = new BlockchainViemService();
await blockchainService.initialize();
const account = await blockchainService.connectWallet();
```

### WalletConnectService

Provides WalletConnect v2 integration:

- QR code modal support
- Event handling for connection lifecycle
- Chain switching and adding new chains to wallet
- Connection state and account info caching

```typescript
import { WalletConnectService } from './wallet-connect.service';
import { BlockchainViemService } from './blockchain.viem.service';

const blockchainService = new BlockchainViemService();
const walletConnectService = new WalletConnectService(blockchainService);
await walletConnectService.initialize();
await walletConnectService.connect();
```

### StateChannelService

Implements state channels for reduced on-chain activity:

- Create channels between two parties
- Add transactions to channels
- Execute batched transactions on-chain
- Verify transaction signatures
- Close channels and settle all pending transactions

```typescript
import { StateChannelService } from './state-channel.service';
import { BlockchainViemService } from './blockchain.viem.service';

const blockchainService = new BlockchainViemService();
const stateChannelService = new StateChannelService(blockchainService);
await stateChannelService.initialize();

const channelId = await stateChannelService.createChannel(
  counterpartyAddress,
  timeout,
  maxValue
);

await stateChannelService.addTransaction(
  channelId,
  to,
  data,
  value
);

await stateChannelService.executeTransactions(channelId);
```

### LightweightClientService

Provides optimized blockchain access for mobile devices:

- Caching blockchain data
- Reducing sync frequency when on battery
- Batching requests
- Using optimized RPC endpoints
- Data usage monitoring

```typescript
import { LightweightClientService } from './lightweight-client.service';
import { BlockchainViemService } from './blockchain.viem.service';

const blockchainService = new BlockchainViemService();
const lightweightClientService = new LightweightClientService(blockchainService);
lightweightClientService.start();

// Get data with caching
const blockNumber = await lightweightClientService.getLatestBlockNumber();
```

### OfflineTransactionQueueService

Manages transactions when offline:

- Queue transactions when offline
- Process queued transactions when online
- Retry failed transactions
- Transaction priority management
- Nonce management

```typescript
import { OfflineTransactionQueueService } from './offline-transaction-queue.service';
import { BlockchainViemService } from './blockchain.viem.service';

const blockchainService = new BlockchainViemService();
const offlineTransactionQueueService = new OfflineTransactionQueueService(blockchainService);
await offlineTransactionQueueService.initialize();

// Add transaction to queue
await offlineTransactionQueueService.addTransaction(
  {
    to: recipient,
    value: amount
  },
  priority
);

// Process queue when online
await offlineTransactionQueueService.processQueue();
```

### OptimizedBlockchainService

Unified service that integrates all optimization features:

- Combines all services into a single API
- Platform detection (mobile vs. desktop)
- Automatic optimization based on platform
- Consistent API for all blockchain interactions

```typescript
import { OptimizedBlockchainService } from './optimized-blockchain.service';

const service = new OptimizedBlockchainService();
await service.initialize();

// Connect wallet (automatically uses WalletConnect if specified)
await service.connectWallet(useWalletConnect);

// Send transaction (automatically uses offline queue when offline)
await service.sendTransaction(request);
```

## React Hooks

### useOptimizedBlockchain

React hook for using the optimized blockchain service:

```tsx
import { useOptimizedBlockchain } from '../../app/hooks/use-optimized-blockchain';

function MyComponent() {
  const blockchain = useOptimizedBlockchain();
  
  const handleConnect = async () => {
    await blockchain.connect();
  };
  
  return (
    <div>
      {blockchain.isConnected ? (
        <p>Connected: {blockchain.account}</p>
      ) : (
        <button onClick={handleConnect}>Connect</button>
      )}
    </div>
  );
}
```

### useWalletConnect

React hook specifically for WalletConnect integration:

```tsx
import { useWalletConnect } from '../../app/hooks/use-wallet-connect';

function MyComponent() {
  const walletConnect = useWalletConnect();
  
  const handleConnect = async () => {
    await walletConnect.connect();
  };
  
  return (
    <div>
      {walletConnect.uri && (
        <QRCode value={walletConnect.uri} />
      )}
      <button onClick={handleConnect}>Connect with WalletConnect</button>
    </div>
  );
}
```

## Components

### OptimizedWalletConnector

A component that demonstrates the optimized blockchain integration:

```tsx
import { OptimizedWalletConnector } from '../../app/components/blockchain/optimized-wallet-connector';

function MyPage() {
  return (
    <div>
      <h1>Blockchain Demo</h1>
      <OptimizedWalletConnector />
    </div>
  );
}
```

### WalletConnectModal

A modal component for WalletConnect QR code display:

```tsx
import { useState } from 'react';
import { WalletConnectModal } from '../../app/components/blockchain/wallet-connect-modal';
import { Button } from '../ui/button';

function MyComponent() {
  const [isOpen, setIsOpen] = useState(false);
  
  return (
    <div>
      <Button onClick={() => setIsOpen(true)}>
        Connect with WalletConnect
      </Button>
      
      <WalletConnectModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
      />
    </div>
  );
}
```

## Demo Page

A complete blockchain demo page is available at `/blockchain` that demonstrates all the optimized blockchain integration features.

## Environment Variables

The following environment variables are used by the blockchain services:

- `NEXT_PUBLIC_NETWORK`: The network to connect to (e.g., 'hardhat', 'mainnet', 'sepolia')
- `NEXT_PUBLIC_RPC_URL`: The RPC endpoint URL
- `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID`: The WalletConnect project ID
- `NEXT_PUBLIC_MAINNET_PROPOSAL_CONTRACT`: The proposal contract address on mainnet
- `NEXT_PUBLIC_SEPOLIA_PROPOSAL_CONTRACT`: The proposal contract address on Sepolia

## Migration from Ethers.js

If you're migrating from ethers.js to viem, refer to the migration guide:

```
docs/ethers-to-viem-migration-guide.md
```

You can also use the migration script to identify ethers.js usage in the codebase:

```bash
npx ts-node scripts/migrate-ethers-to-viem.ts [--fix] [--path=./path/to/scan]
```

## Best Practices

1. **Use the OptimizedBlockchainService** for all blockchain interactions to benefit from all optimizations.

2. **Mobile Considerations**:
   - Enable lightweight client mode on mobile devices
   - Monitor data usage and battery impact
   - Provide offline functionality with the transaction queue

3. **State Channels**:
   - Use for frequent, small transactions between the same parties
   - Execute transactions in batches to reduce gas costs
   - Close channels when no longer needed to settle on-chain

4. **Error Handling**:
   - Handle network disconnections gracefully
   - Provide feedback for queued transactions
   - Implement retry mechanisms for failed transactions

5. **Testing**:
   - Test with different network conditions (online/offline)
   - Test on actual mobile devices
   - Verify state channel functionality with multiple parties
