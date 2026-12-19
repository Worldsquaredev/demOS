# HybridStorage Test Page Documentation

## Overview

The HybridStorage Test Page provides an interactive interface for testing and validating the HybridStorage system, a decentralized local-first persistence layer that enables secure data storage across multiple platforms (web, mobile, desktop). This documentation covers how to use the test page, understand its architecture, troubleshoot common issues, and integrate HybridStorage into your own applications.

## Table of Contents

1. [Accessing the Test Page](#accessing-the-test-page)
2. [Test Page Features](#test-page-features)
3. [Usage Instructions](#usage-instructions)
4. [Architecture Overview](#architecture-overview)
5. [Troubleshooting](#troubleshooting)
6. [Developer Integration Guide](#developer-integration-guide)
7. [API Reference](#api-reference)

## Accessing the Test Page

The HybridStorage Test Page is available at `/hybrid-storage-test` in the application. You can access it directly through the URL or from the home page navigation.

## Test Page Features

The HybridStorage Test Page offers the following features:

- **Platform Detection**: Automatically detects whether you're on web, mobile, or desktop platforms
- **Wallet Connection**: Simulates wallet connection to initialize the HybridStorage system
- **Data Operations**:
  - Store data with customizable type, content, and tags
  - Retrieve data using Content Identifiers (CIDs)
  - Query data based on type and other criteria
  - Delete specific data items
  - Clear all stored data

## Usage Instructions

### 1. Connect Wallet

1. Open the HybridStorage Test Page
2. Click the "Connect Wallet" button to simulate a wallet connection
3. The system will initialize HybridStorage and display your simulated wallet address and DID

### 2. Store Data

1. Select a data type from the dropdown (note, profile, message, document)
2. Enter content in the text area
3. Add optional tags (comma-separated)
4. Click "Store Data"
5. Upon successful storage, a CID will be displayed

### 3. Retrieve Data

1. After storing data, the "Retrieve Data" button will become enabled
2. Click "Retrieve Data" to fetch the data associated with the most recently stored CID
3. The retrieved data will be displayed in JSON format

### 4. Query Data

1. Select a data type from the dropdown
2. Click "Query Data" to search for all items of that type
3. Results will be displayed as a list of items
4. Click on any item to expand and view its full details

### 5. Delete Data

1. After storing data, the "Delete Data" button will become enabled
2. Click "Delete Data" to remove the data associated with the most recently stored CID

### 6. Clear All Data

1. Click "Clear All Data" to remove all data from storage
2. Confirm the action when prompted

## Architecture Overview

The HybridStorage Test Page is built using a client-only approach to avoid server-side rendering (SSR) issues with browser-specific APIs. Here's how it works:

1. **Server-Side**: The page renders a minimal HTML structure with a container element
2. **Client-Side**: A JavaScript loader dynamically imports and initializes the HybridStorage components
3. **Integration Layer**: The `HybridStorageIntegration` class connects the UI with the underlying storage system

### Key Components

- **hybrid-storage-test-loader.js**: Client-side loader that initializes the test UI and HybridStorage
- **HybridStorageIntegration**: Core class that integrates wallet authentication, DID management, and storage adapters
- **Storage Adapters**: LocalStorageAdapter and P2PStorageAdapter for different storage mechanisms

## Troubleshooting

### Common Issues

#### "HybridStorageIntegration could not be loaded"

**Cause**: The module path may be incorrect or the module may not be available.  
**Solution**: Check that the HybridStorageIntegration class exists at the expected path (`../../lib/hybrid/hybrid-storage-integration`).

#### "Error connecting wallet"

**Cause**: Issues initializing the HybridStorage system.  
**Solution**: Check the browser console for detailed error messages. Ensure all dependencies are properly installed.

#### "Error storing/retrieving/querying data"

**Cause**: Issues with the storage adapters or data format.  
**Solution**: Verify that the data format is correct and that the storage adapters are properly configured.

## Developer Integration Guide

### Integrating HybridStorage into Your Application

To integrate HybridStorage into your own application, follow these steps:

1. **Import the HybridStorageIntegration class**:

```javascript
import HybridStorageIntegration from '../path/to/hybrid-storage-integration';
```

2. **Create an instance with configuration**:

```javascript
const hybridStorage = new HybridStorageIntegration({
  debug: true,               // Enable debug logging
  namespace: 'your-app-name', // Namespace for storage
  enableP2P: true,           // Enable P2P storage adapter
  autoInitialize: false,     // Control initialization timing
  encryptData: true          // Enable data encryption
});
```

3. **Initialize and set wallet address**:

```javascript
await hybridStorage.initialize();
await hybridStorage.setWalletAddress(walletAddress);
```

4. **Perform data operations**:

```javascript
// Store data
const cid = await hybridStorage.storeData({
  type: 'note',
  content: 'Hello, world!',
  tags: ['example', 'test'],
  timestamp: Date.now()
});

// Retrieve data
const data = await hybridStorage.retrieveData(cid);

// Query data
const results = await hybridStorage.queryData({ type: 'note' });

// Delete data
await hybridStorage.deleteData(cid);

// Clear all data
await hybridStorage.clearAllData();
```

### Best Practices

1. **Error Handling**: Always wrap HybridStorage operations in try/catch blocks
2. **Platform Detection**: Use platform-specific adapters for optimal performance
3. **Data Validation**: Validate data before storing to ensure compatibility
4. **User Authentication**: Always authenticate users before allowing data operations
5. **Offline Support**: Implement proper offline handling with the local-first approach

## API Reference

### HybridStorageIntegration

#### Constructor

```javascript
new HybridStorageIntegration(config)
```

**Parameters**:
- `config` (Object):
  - `debug` (Boolean): Enable debug logging
  - `namespace` (String): Namespace for storage
  - `enableP2P` (Boolean): Enable P2P storage adapter
  - `autoInitialize` (Boolean): Control initialization timing
  - `encryptData` (Boolean): Enable data encryption

#### Methods

##### `initialize()`

Initializes the HybridStorage system.

**Returns**: Promise<void>

##### `setWalletAddress(address)`

Sets the wallet address for the current session.

**Parameters**:
- `address` (String): Ethereum wallet address

**Returns**: Promise<void>

##### `getCurrentDID()`

Gets the DID associated with the current wallet.

**Returns**: String | null

##### `storeData(data)`

Stores data in the HybridStorage system.

**Parameters**:
- `data` (Object): Data to store

**Returns**: Promise<String> - Content Identifier (CID)

##### `retrieveData(cid)`

Retrieves data from the HybridStorage system.

**Parameters**:
- `cid` (String): Content Identifier

**Returns**: Promise<Object> - Retrieved data

##### `queryData(query)`

Queries data based on criteria.

**Parameters**:
- `query` (Object): Query criteria

**Returns**: Promise<Array<Object>> - Matching data items

##### `deleteData(cid)`

Deletes data from the HybridStorage system.

**Parameters**:
- `cid` (String): Content Identifier

**Returns**: Promise<void>

##### `clearAllData()`

Clears all data from the HybridStorage system.

**Returns**: Promise<void>
