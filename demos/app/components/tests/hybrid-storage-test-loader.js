/**
 * HybridStorage Test Loader
 * 
 * This module dynamically loads and renders the HybridStorage test component
 * on the client side only, avoiding server-side rendering issues.
 */

// Variables for HybridStorage integration
let HybridStorageIntegration = null;
let hybridStorage = null;
let currentWalletAddress = null;
let isInitialized = false;
let storedCID = null;

// Create the test UI
const createTestUI = () => {
  // Determine platform
  const platform = window.__TAURI_IPC__ ? 'desktop' : 
                 (navigator.product === 'ReactNative' ? 'mobile' : 'web');
  
  // Create test UI
  return `
    <div style="padding: 20px; max-width: 800px; margin: 0 auto;">
      <div style="margin-bottom: 20px;">
        <p style="margin-bottom: 16px;">Current platform: <strong>${platform}</strong></p>
        <button id="connect-wallet-btn" style="background: #4CAF50; color: white; border: none; padding: 10px 20px; border-radius: 4px; cursor: pointer; margin-right: 10px;">Connect Wallet</button>
        <button id="disconnect-wallet-btn" style="background: #f44336; color: white; border: none; padding: 10px 20px; border-radius: 4px; cursor: pointer; display: none;">Disconnect Wallet</button>
      </div>
      
      <div id="wallet-status" style="margin-bottom: 20px; padding: 10px; background: #f5f5f5; border-radius: 4px;">
        <p>Wallet not connected</p>
      </div>
      
      <div id="test-form" style="margin-bottom: 20px; display: none;">
        <h3 style="margin-bottom: 10px;">Store Data</h3>
        <div style="margin-bottom: 10px;">
          <label style="display: block; margin-bottom: 5px;">Data Type:</label>
          <select id="data-type" style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px;">
            <option value="note">Note</option>
            <option value="profile">Profile</option>
            <option value="message">Message</option>
            <option value="document">Document</option>
          </select>
        </div>
        
        <div style="margin-bottom: 10px;">
          <label style="display: block; margin-bottom: 5px;">Content:</label>
          <textarea id="data-content" style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px; min-height: 100px;"></textarea>
        </div>
        
        <div style="margin-bottom: 10px;">
          <label style="display: block; margin-bottom: 5px;">Tags (comma-separated):</label>
          <input id="data-tags" type="text" style="width: 100%; padding: 8px; border: 1px solid #ddd; border-radius: 4px;" />
        </div>
        
        <button id="store-data-btn" style="background: #2196F3; color: white; border: none; padding: 10px 20px; border-radius: 4px; cursor: pointer;">Store Data</button>
      </div>
      
      <div id="data-operations" style="margin-bottom: 20px; display: none;">
        <h3 style="margin-bottom: 10px;">Data Operations</h3>
        <div id="stored-cid" style="margin-bottom: 10px; font-family: monospace; background: #f5f5f5; padding: 10px; border-radius: 4px; display: none;"></div>
        
        <div style="margin-bottom: 10px;">
          <button id="retrieve-data-btn" style="background: #2196F3; color: white; border: none; padding: 8px 16px; border-radius: 4px; cursor: pointer; margin-right: 10px;" disabled>Retrieve Data</button>
          <button id="query-data-btn" style="background: #2196F3; color: white; border: none; padding: 8px 16px; border-radius: 4px; cursor: pointer; margin-right: 10px;">Query Data</button>
          <button id="delete-data-btn" style="background: #f44336; color: white; border: none; padding: 8px 16px; border-radius: 4px; cursor: pointer; margin-right: 10px;" disabled>Delete Data</button>
          <button id="clear-all-btn" style="background: #f44336; color: white; border: none; padding: 8px 16px; border-radius: 4px; cursor: pointer;">Clear All Data</button>
        </div>
      </div>
      
      <div id="status-message" style="margin-bottom: 20px; padding: 10px; border-radius: 4px; display: none;"></div>
      
      <div id="results-container" style="margin-top: 20px;">
        <div id="retrieved-data" style="margin-bottom: 20px; display: none;">
          <h3 style="margin-bottom: 10px;">Retrieved Data:</h3>
          <pre style="background: #f5f5f5; padding: 10px; border-radius: 4px; overflow: auto;"></pre>
        </div>
        
        <div id="query-results" style="margin-bottom: 20px; display: none;">
          <h3 style="margin-bottom: 10px;">Query Results:</h3>
          <div class="results-list"></div>
        </div>
      </div>
    </div>
  `;
};

// Show status message
const showStatus = (message, type = 'info') => {
  const statusMessage = document.getElementById('status-message');
  if (!statusMessage) return;
  
  statusMessage.style.display = 'block';
  statusMessage.style.background = type === 'error' ? '#f8d7da' : 
                                  type === 'success' ? '#d4edda' : '#fff3cd';
  statusMessage.style.color = type === 'error' ? '#721c24' : 
                             type === 'success' ? '#155724' : '#856404';
  statusMessage.style.border = `1px solid ${type === 'error' ? '#f5c6cb' : 
                               type === 'success' ? '#c3e6cb' : '#ffeeba'}`;
  statusMessage.innerHTML = `<p>${message}</p>`;
};

// Show error message
const showError = (container, error) => {
  if (!container) return;
  
  container.innerHTML = `
    <div style="color: red; padding: 20px; border: 1px solid red; border-radius: 4px;">
      <h3>Error Loading HybridStorage Test</h3>
      <p>${error.message || 'Unknown error'}</p>
      <pre style="background: #f5f5f5; padding: 10px; overflow: auto; margin-top: 10px;">${error.stack || ''}</pre>
    </div>
  `;
};

// Load the HybridStorageIntegration module
const loadHybridStorageIntegration = async () => {
  try {
    // Dynamically import the module
    const module = await import('../../lib/hybrid/hybrid-storage-integration');
    HybridStorageIntegration = module.default;
    console.log('HybridStorageIntegration loaded successfully');
    return true;
  } catch (error) {
    console.error('Error loading HybridStorageIntegration:', error);
    showStatus(`Error loading HybridStorageIntegration: ${error.message}. Check console for details.`, 'error');
    return false;
  }
};

// Initialize event listeners
const initializeEventListeners = () => {
  // Get UI elements
  const connectWalletBtn = document.getElementById('connect-wallet-btn');
  const disconnectWalletBtn = document.getElementById('disconnect-wallet-btn');
  const walletStatus = document.getElementById('wallet-status');
  const testForm = document.getElementById('test-form');
  const dataOperations = document.getElementById('data-operations');
  const storeDataBtn = document.getElementById('store-data-btn');
  const retrieveDataBtn = document.getElementById('retrieve-data-btn');
  const queryDataBtn = document.getElementById('query-data-btn');
  const deleteDataBtn = document.getElementById('delete-data-btn');
  const clearAllBtn = document.getElementById('clear-all-btn');
  
  // Connect wallet button
  connectWalletBtn.addEventListener('click', async () => {
    try {
      // First, make sure HybridStorageIntegration is loaded
      if (!HybridStorageIntegration) {
        const loaded = await loadHybridStorageIntegration();
        if (!loaded) return;
      }
      
      // Simulate wallet connection
      currentWalletAddress = '0x' + Math.random().toString(16).substring(2, 10) + '...' + 
                            Math.random().toString(16).substring(2, 10);
      
      showStatus('Connecting wallet and initializing HybridStorage...', 'info');
      
      // Create HybridStorageIntegration instance
      hybridStorage = new HybridStorageIntegration({
        debug: true,
        namespace: 'socra-test',
        enableP2P: true,
        autoInitialize: false,
        encryptData: false
      });
      
      // Initialize and set wallet address
      await hybridStorage.initialize();
      await hybridStorage.setWalletAddress(currentWalletAddress);
      
      // Update UI
      connectWalletBtn.style.display = 'none';
      disconnectWalletBtn.style.display = 'inline-block';
      walletStatus.innerHTML = `<p>Wallet connected: <strong>${currentWalletAddress}</strong></p>`;
      testForm.style.display = 'block';
      dataOperations.style.display = 'block';
      
      // Get DID
      const did = hybridStorage.getCurrentDID();
      if (did) {
        walletStatus.innerHTML += `<p>DID: <strong>${did}</strong></p>`;
      }
      
      isInitialized = true;
      showStatus('Wallet connected and HybridStorage initialized successfully', 'success');
    } catch (error) {
      console.error('Error connecting wallet:', error);
      showStatus(`Error connecting wallet: ${error.message}`, 'error');
    }
  });
  
  // Disconnect wallet button
  disconnectWalletBtn.addEventListener('click', () => {
    // Reset state
    currentWalletAddress = null;
    isInitialized = false;
    storedCID = null;
    
    // Update UI
    disconnectWalletBtn.style.display = 'none';
    connectWalletBtn.style.display = 'inline-block';
    walletStatus.innerHTML = '<p>Wallet not connected</p>';
    testForm.style.display = 'none';
    dataOperations.style.display = 'none';
    document.getElementById('stored-cid').style.display = 'none';
    document.getElementById('retrieved-data').style.display = 'none';
    document.getElementById('query-results').style.display = 'none';
    retrieveDataBtn.disabled = true;
    deleteDataBtn.disabled = true;
    
    showStatus('Wallet disconnected', 'info');
  });
  
  // Store data button
  storeDataBtn.addEventListener('click', async () => {
    if (!isInitialized || !hybridStorage) {
      showStatus('HybridStorage not initialized. Please connect wallet first.', 'error');
      return;
    }
    
    try {
      const dataType = document.getElementById('data-type').value;
      const content = document.getElementById('data-content').value;
      const tags = document.getElementById('data-tags').value.split(',')
        .map(tag => tag.trim())
        .filter(tag => tag);
      
      if (!content) {
        showStatus('Please enter content to store', 'error');
        return;
      }
      
      // Prepare data object
      const data = {
        type: dataType,
        content,
        tags,
        timestamp: Date.now()
      };
      
      showStatus('Storing data...', 'info');
      
      // Store data using HybridStorage
      storedCID = await hybridStorage.storeData(data);
      
      // Update UI
      const storedCIDElement = document.getElementById('stored-cid');
      storedCIDElement.style.display = 'block';
      storedCIDElement.innerHTML = `<strong>Stored CID:</strong> ${storedCID}`;
      retrieveDataBtn.disabled = false;
      deleteDataBtn.disabled = false;
      
      showStatus('Data stored successfully', 'success');
    } catch (error) {
      console.error('Error storing data:', error);
      showStatus(`Error storing data: ${error.message}`, 'error');
    }
  });
  
  // Retrieve data button
  retrieveDataBtn.addEventListener('click', async () => {
    if (!isInitialized || !hybridStorage) {
      showStatus('HybridStorage not initialized. Please connect wallet first.', 'error');
      return;
    }
    
    if (!storedCID) {
      showStatus('No data CID available. Please store data first.', 'error');
      return;
    }
    
    try {
      showStatus('Retrieving data...', 'info');
      
      // Retrieve data using HybridStorage
      const retrievedData = await hybridStorage.retrieveData(storedCID);
      
      // Update UI
      const retrievedDataElement = document.getElementById('retrieved-data');
      retrievedDataElement.style.display = 'block';
      retrievedDataElement.querySelector('pre').textContent = JSON.stringify(retrievedData, null, 2);
      
      showStatus('Data retrieved successfully', 'success');
    } catch (error) {
      console.error('Error retrieving data:', error);
      showStatus(`Error retrieving data: ${error.message}`, 'error');
    }
  });
  
  // Query data button
  queryDataBtn.addEventListener('click', async () => {
    if (!isInitialized || !hybridStorage) {
      showStatus('HybridStorage not initialized. Please connect wallet first.', 'error');
      return;
    }
    
    try {
      showStatus('Querying data...', 'info');
      
      // Get selected data type for query
      const dataType = document.getElementById('data-type').value;
      
      // Query data using HybridStorage
      const queryResults = await hybridStorage.queryData({ type: dataType });
      
      // Update UI
      const queryResultsElement = document.getElementById('query-results');
      const resultsListElement = queryResultsElement.querySelector('.results-list');
      
      if (queryResults && queryResults.length > 0) {
        // Clear previous results
        resultsListElement.innerHTML = '';
        
        // Display results
        queryResults.forEach((item, index) => {
          const resultItem = document.createElement('div');
          resultItem.style.padding = '10px';
          resultItem.style.margin = '5px 0';
          resultItem.style.background = '#f5f5f5';
          resultItem.style.borderRadius = '4px';
          resultItem.style.cursor = 'pointer';
          
          // Create summary view
          const summary = document.createElement('div');
          summary.innerHTML = `
            <strong>Item ${index + 1}</strong> - 
            Type: ${item.type || 'unknown'}, 
            CID: ${item.cid || 'N/A'}, 
            Tags: ${(item.tags && item.tags.join(', ')) || 'none'}
          `;
          
          // Create details view (hidden initially)
          const details = document.createElement('pre');
          details.style.display = 'none';
          details.style.marginTop = '10px';
          details.style.padding = '10px';
          details.style.background = '#e9e9e9';
          details.style.borderRadius = '4px';
          details.style.overflow = 'auto';
          details.textContent = JSON.stringify(item, null, 2);
          
          // Toggle details on click
          resultItem.addEventListener('click', () => {
            details.style.display = details.style.display === 'none' ? 'block' : 'none';
          });
          
          // Add to DOM
          resultItem.appendChild(summary);
          resultItem.appendChild(details);
          resultsListElement.appendChild(resultItem);
        });
        
        queryResultsElement.style.display = 'block';
        showStatus(`Found ${queryResults.length} items matching type '${dataType}'`, 'success');
      } else {
        resultsListElement.innerHTML = '<p>No results found</p>';
        queryResultsElement.style.display = 'block';
        showStatus(`No items found matching type '${dataType}'`, 'info');
      }
    } catch (error) {
      console.error('Error querying data:', error);
      showStatus(`Error querying data: ${error.message}`, 'error');
    }
  });
  
  // Delete data button
  deleteDataBtn.addEventListener('click', async () => {
    if (!isInitialized || !hybridStorage) {
      showStatus('HybridStorage not initialized. Please connect wallet first.', 'error');
      return;
    }
    
    if (!storedCID) {
      showStatus('No data CID available. Please store data first.', 'error');
      return;
    }
    
    try {
      showStatus('Deleting data...', 'info');
      
      // Delete data using HybridStorage
      await hybridStorage.deleteData(storedCID);
      
      // Update UI
      document.getElementById('stored-cid').style.display = 'none';
      document.getElementById('retrieved-data').style.display = 'none';
      retrieveDataBtn.disabled = true;
      deleteDataBtn.disabled = true;
      storedCID = null;
      
      showStatus('Data deleted successfully', 'success');
    } catch (error) {
      console.error('Error deleting data:', error);
      showStatus(`Error deleting data: ${error.message}`, 'error');
    }
  });
  
  // Clear all data button
  clearAllBtn.addEventListener('click', async () => {
    if (!isInitialized || !hybridStorage) {
      showStatus('HybridStorage not initialized. Please connect wallet first.', 'error');
      return;
    }
    
    if (confirm('Are you sure you want to clear all data? This action cannot be undone.')) {
      try {
        showStatus('Clearing all data...', 'info');
        
        // Clear all data using HybridStorage
        await hybridStorage.clearAllData();
        
        // Update UI
        document.getElementById('stored-cid').style.display = 'none';
        document.getElementById('retrieved-data').style.display = 'none';
        document.getElementById('query-results').style.display = 'none';
        retrieveDataBtn.disabled = true;
        deleteDataBtn.disabled = true;
        storedCID = null;
        
        showStatus('All data cleared successfully', 'success');
      } catch (error) {
        console.error('Error clearing data:', error);
        showStatus(`Error clearing data: ${error.message}`, 'error');
      }
    }
  });
};

// Load the test component
const loadTestComponent = async () => {
  try {
    // Get the container element
    const container = document.getElementById('hybrid-storage-test-container');
    if (!container) {
      console.error('HybridStorage test container not found');
      return;
    }

    // Create and insert the test UI
    container.innerHTML = createTestUI();
    console.log('HybridStorage test UI created');
    
    // Initialize event listeners
    initializeEventListeners();
    
    // Try to load HybridStorageIntegration in the background
    loadHybridStorageIntegration().then(loaded => {
      if (loaded) {
        showStatus('HybridStorage integration loaded successfully. Connect your wallet to begin testing.', 'success');
      } else {
        showStatus('HybridStorage integration could not be loaded. Some features may not work.', 'error');
      }
    });
    
  } catch (error) {
    console.error('Error rendering HybridStorage test component:', error);
    showError(document.getElementById('hybrid-storage-test-container'), error);
  }
};

// Execute the loader
loadTestComponent();

export default loadTestComponent;
