# Ethers.js to Viem Migration Guide

This guide provides instructions for migrating from ethers.js to viem in the Socra platform. Viem is a modern TypeScript interface for Ethereum that offers improved performance, better typing, and a more modular architecture.

## Why Migrate to Viem?

- **Performance**: Viem is significantly more performant than ethers.js, with optimizations for bundle size and runtime efficiency.
- **TypeScript Support**: Viem is built from the ground up with TypeScript, offering better type safety and developer experience.
- **Modularity**: Viem's modular design allows for tree-shaking and importing only what you need.
- **Modern Architecture**: Viem uses modern JavaScript patterns and has a cleaner API design.
- **Active Development**: Viem is actively maintained and regularly updated.

## Key Differences Between Ethers.js and Viem

### Providers vs. Clients

**Ethers.js** uses the concept of "providers" to interact with the Ethereum network:

```typescript
// Ethers.js
import { ethers } from 'ethers';
const provider = new ethers.providers.JsonRpcProvider('https://rpc.example.com');
```

**Viem** uses "clients" instead, with separate clients for reading from and writing to the blockchain:

```typescript
// Viem
import { createPublicClient, http } from 'viem';
import { mainnet } from 'viem/chains';
const publicClient = createPublicClient({
  chain: mainnet,
  transport: http('https://rpc.example.com')
});
```

### Signers vs. Wallet Clients

**Ethers.js** uses "signers" to send transactions:

```typescript
// Ethers.js
import { ethers } from 'ethers';
const provider = new ethers.providers.Web3Provider(window.ethereum);
const signer = provider.getSigner();
```

**Viem** uses "wallet clients" for transaction signing and sending:

```typescript
// Viem
import { createWalletClient, custom } from 'viem';
import { mainnet } from 'viem/chains';
const walletClient = createWalletClient({
  chain: mainnet,
  transport: custom(window.ethereum)
});
```

### Contract Interaction

**Ethers.js** creates contract instances:

```typescript
// Ethers.js
import { ethers } from 'ethers';
const contract = new ethers.Contract(address, abi, signerOrProvider);
const result = await contract.someFunction(arg1, arg2);
```

**Viem** uses the `getContract` function:

```typescript
// Viem
import { getContract } from 'viem';
const contract = getContract({
  address,
  abi,
  publicClient,
  walletClient
});
const result = await contract.read.someFunction([arg1, arg2]);
const hash = await contract.write.someOtherFunction([arg1, arg2]);
```

### BigNumber vs. bigint

**Ethers.js** uses its own `BigNumber` class:

```typescript
// Ethers.js
import { ethers } from 'ethers';
const value = ethers.BigNumber.from('1000000000000000000');
const formatted = ethers.utils.formatEther(value);
```

**Viem** uses native JavaScript `bigint`:

```typescript
// Viem
import { formatEther, parseEther } from 'viem';
const value = 1000000000000000000n; // or BigInt('1000000000000000000')
const formatted = formatEther(value);
```

## Migration Steps

### 1. Update Dependencies

```bash
npm uninstall ethers
npm install viem
```

### 2. Replace Provider Initialization

**Before (ethers.js):**

```typescript
import { ethers } from 'ethers';

// JSON RPC Provider
const provider = new ethers.providers.JsonRpcProvider(rpcUrl);

// Web3 Provider (for browser wallets)
const web3Provider = new ethers.providers.Web3Provider(window.ethereum);
```

**After (viem):**

```typescript
import { createPublicClient, createWalletClient, http, custom } from 'viem';
import { mainnet } from 'viem/chains';

// Public client (for reading)
const publicClient = createPublicClient({
  chain: mainnet,
  transport: http(rpcUrl)
});

// Wallet client (for browser wallets)
const walletClient = createWalletClient({
  chain: mainnet,
  transport: custom(window.ethereum)
});
```

### 3. Update Contract Interactions

**Before (ethers.js):**

```typescript
import { ethers } from 'ethers';

const contract = new ethers.Contract(address, abi, provider);
const readResult = await contract.readFunction();

const signerContract = contract.connect(signer);
const tx = await signerContract.writeFunction(arg1, arg2);
const receipt = await tx.wait();
```

**After (viem):**

```typescript
import { getContract } from 'viem';

const contract = getContract({
  address,
  abi,
  publicClient,
  walletClient
});

// Reading
const readResult = await contract.read.readFunction();

// Writing
const hash = await contract.write.writeFunction([arg1, arg2]);
const receipt = await publicClient.waitForTransactionReceipt({ hash });
```

### 4. Update Event Handling

**Before (ethers.js):**

```typescript
contract.on('EventName', (param1, param2, event) => {
  console.log(param1, param2, event);
});

// Or filter
const filter = contract.filters.EventName(param1);
const events = await contract.queryFilter(filter, startBlock, endBlock);
```

**After (viem):**

```typescript
// Watch for events
const unwatch = publicClient.watchContractEvent({
  address,
  abi,
  eventName: 'EventName',
  onLogs: (logs) => {
    for (const log of logs) {
      console.log(log.args);
    }
  },
});

// Later: stop watching
unwatch();

// Query past events
const logs = await publicClient.getContractEvents({
  address,
  abi,
  eventName: 'EventName',
  fromBlock: startBlock,
  toBlock: endBlock,
  args: {
    param1: expectedValue
  }
});
```

### 5. Update Transaction Sending

**Before (ethers.js):**

```typescript
const tx = await signer.sendTransaction({
  to: recipient,
  value: ethers.utils.parseEther('1.0')
});
const receipt = await tx.wait();
```

**After (viem):**

```typescript
import { parseEther } from 'viem';

const account = await walletClient.requestAddresses();
const hash = await walletClient.sendTransaction({
  account: account[0],
  to: recipient,
  value: parseEther('1.0')
});
const receipt = await publicClient.waitForTransactionReceipt({ hash });
```

### 6. Update Utility Functions

**Before (ethers.js):**

```typescript
import { ethers } from 'ethers';

const weiValue = ethers.utils.parseEther('1.0');
const etherValue = ethers.utils.formatEther(weiValue);
const formattedGwei = ethers.utils.formatUnits(gasPrice, 'gwei');
const bytes = ethers.utils.arrayify('0x1234');
const hex = ethers.utils.hexlify([0x12, 0x34]);
```

**After (viem):**

```typescript
import { 
  parseEther, 
  formatEther, 
  parseGwei, 
  formatGwei,
  toBytes,
  toHex
} from 'viem';

const weiValue = parseEther('1.0');
const etherValue = formatEther(weiValue);
const gweiValue = parseGwei('20');
const formattedGwei = formatGwei(gweiValue);
const bytes = toBytes('0x1234');
const hex = toHex([0x12, 0x34]);
```

## Socra-Specific Migration Notes

### Blockchain Service

The Socra platform has migrated from `blockchain.service.ts` (using ethers.js) to `blockchain.viem.service.ts`. The new service maintains a similar API surface to minimize changes required in consuming components.

Key differences:
- Uses `publicClient` and `walletClient` instead of `provider` and `signer`
- Uses native `bigint` for numeric values
- Contract interactions follow the viem pattern with separate read and write methods

### WalletConnect Integration

WalletConnect v2 support has been added with `wallet-connect.service.ts`, which integrates with viem's wallet client.

### Mobile Optimizations

The migration to viem enables several mobile-specific optimizations:
- Lightweight client mode with data usage monitoring
- Offline transaction queue
- State channels for reduced on-chain activity

## Testing Your Migration

After migrating your code:

1. Test read operations (getting balances, contract state, etc.)
2. Test write operations (sending transactions, contract interactions)
3. Test event subscriptions
4. Test error handling
5. Verify gas estimation and transaction receipts

## Common Migration Issues

### Type Errors

Viem uses TypeScript more extensively than ethers.js. You may encounter type errors, especially with:
- ABI definitions
- Function arguments (viem expects arrays for function arguments)
- Return types (viem uses more specific types)

### BigNumber to bigint

Ethers.js `BigNumber` operations must be converted to native `bigint` operations:

```typescript
// Ethers.js
const sum = value1.add(value2);

// Viem
const sum = value1 + value2;
```

### Event Handling

Viem's event handling is significantly different. Pay special attention to event subscriptions and filters.

## Resources

- [Viem Documentation](https://viem.sh/docs/getting-started.html)
- [Viem GitHub Repository](https://github.com/wagmi-dev/viem)
- [Ethers.js to Viem Migration Guide (Official)](https://viem.sh/docs/ethers-migration)
- [Socra Optimized Blockchain Service Documentation](../lib/blockchain/README.md)
