# DEMOS - Decentralized Engagement for Meaningful Organized Solutions

A decentralized civic engagement platform built with Next.js, Hardhat, and IPFS.

## Prerequisites

- Node.js (v16 or later)
- npm or yarn
- IPFS Desktop or IPFS daemon
- MetaMask browser extension

## Getting Started

### 1. Install Dependencies

```bash
# Install project dependencies
npm install

# Install IPFS (if not already installed)
npm install -g ipfs
```

### 2. Set Up Environment Variables

Copy the example environment file and update the values:

```bash
cp .env.local.example .env.local
```

### 3. Start Local Blockchain

In a new terminal, start a local Hardhat node:

```bash
npx hardhat node
```

### 4. Deploy Smart Contracts

In a new terminal, deploy the contracts to the local network:

```bash
npx hardhat run scripts/deploy.ts --network localhost
```

### 5. Start IPFS Daemon

In a new terminal, start the IPFS daemon:

```bash
ipfs daemon
```

### 6. Start Development Server

In a new terminal, start the Next.js development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Project Structure

- `/app` - Next.js application
- `/contracts` - Smart contracts
- `/scripts` - Deployment and utility scripts
- `/test` - Smart contract tests
- `/lib` - Shared utilities and services

## Development

### Compile Contracts

```bash
npx hardhat compile
```

### Run Tests

```bash
npx hardhat test
```

### Generate TypeChain Types

```bash
npx hardhat typechain
```

## License

MIT
