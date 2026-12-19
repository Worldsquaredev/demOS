'use client';

/** Manual UI for exercising wallet-authenticated local and P2P storage. */
import React, { useState, useEffect, useRef } from 'react';
import { useWalletAuth } from '../../hooks/use-wallet-auth';
import HybridStorageIntegration from '../../lib/hybrid/hybrid-storage-integration';

const getPlatform = () => {
  if (typeof window === 'undefined') return 'unknown';
  if ('__TAURI_IPC__' in window) return 'desktop';
  if (navigator.product === 'ReactNative') return 'mobile';
  return 'web';
};

type TestData = {
  id: string;
  type: string;
  content: string;
  timestamp: number;
  tags?: string[];
};

export default function HybridStorageTest() {
  const platform = getPlatform();
  const { address, isConnected, connect, disconnect } = useWalletAuth();
  const integrationRef = useRef<HybridStorageIntegration | null>(null);
  const [isInitialized, setIsInitialized] = useState(false);
  const [currentDID, setCurrentDID] = useState<string | null>(null);
  const [testContent, setTestContent] = useState('');
  const [testType, setTestType] = useState('note');
  const [testTags, setTestTags] = useState('');
  const [storedCID, setStoredCID] = useState<string | null>(null);
  const [retrievedData, setRetrievedData] = useState<TestData | null>(null);
  const [queryResults, setQueryResults] = useState<TestData[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    integrationRef.current = new HybridStorageIntegration({
      debug: true,
      namespace: 'demOS-test',
      enableP2P: true,
      autoInitialize: false,
    });
    return () => { integrationRef.current = null; };
  }, []);

  useEffect(() => {
    const integration = integrationRef.current;
    let cancelled = false;
    setIsInitialized(false);
    setCurrentDID(null);
    if (isConnected && address && integration) {
      const initialize = async () => {
        setIsLoading(true);
        setStatusMessage('Initializing HybridStorage...');
        try {
          await integration.initialize();
          await integration.setWalletAddress(address);
          if (cancelled) return;
          setCurrentDID(integration.getCurrentDID());
          setIsInitialized(true);
          setStatusMessage('HybridStorage initialized');
          setError(null);
        } catch (err) {
          if (cancelled) return;
          setError(`Error initializing storage: ${err}`);
          setStatusMessage('');
        } finally {
          if (!cancelled) setIsLoading(false);
        }
      };
      void initialize();
    } else {
      setIsLoading(false);
    }
    return () => { cancelled = true; };
  }, [isConnected, address]);

  const runOperation = async (
    status: string,
    operation: (integration: HybridStorageIntegration) => Promise<void>,
  ) => {
    const integration = integrationRef.current;
    if (!isInitialized || !integration) {
      setError('Storage not initialized');
      return;
    }
    setIsLoading(true);
    setStatusMessage(status);
    setError(null);
    try {
      await operation(integration);
    } catch (err) {
      console.error('HybridStorage test operation failed:', err);
      setError(`Storage operation failed: ${err}`);
      setStatusMessage('');
    } finally {
      setIsLoading(false);
    }
  };

  const storeTestData = () => runOperation('Storing data...', async integration => {
    const testData: TestData = {
      id: `test-${Date.now()}`,
      type: testType,
      content: testContent,
      timestamp: Date.now(),
      tags: testTags.split(',').map(tag => tag.trim()).filter(Boolean),
    };
    const cid = await integration.storeData(testData);
    setStoredCID(cid);
    setStatusMessage(`Data stored with CID: ${cid}`);
  });

  const retrieveTestData = () => runOperation('Retrieving data...', async integration => {
    if (!storedCID) throw new Error('No CID available');
    const data = await integration.getData<TestData>(storedCID);
    setRetrievedData(data ?? null);
    setStatusMessage(data ? 'Data retrieved successfully' : 'No verified data found');
  });

  const queryTestData = () => runOperation('Querying data...', async integration => {
    const results = await integration.queryData<TestData>({ type: testType });
    setQueryResults(results);
    setStatusMessage(`Found ${results.length} items`);
  });

  const deleteTestData = () => runOperation('Deleting data...', async integration => {
    if (!storedCID) throw new Error('No CID available');
    if (!await integration.deleteData(storedCID)) throw new Error('Data could not be deleted');
    setStoredCID(null);
    setRetrievedData(null);
    setQueryResults(await integration.queryData<TestData>({ type: testType }));
    setStatusMessage('Data deleted successfully');
  });

  const clearAllData = () => runOperation('Clearing all data...', async integration => {
    await integration.clearData();
    setStoredCID(null);
    setRetrievedData(null);
    setQueryResults([]);
    setStatusMessage('All data cleared successfully');
  });

  const disabled = !isInitialized || isLoading;
  const buttonClass = 'rounded border px-3 py-2 disabled:opacity-50';
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4">
      <h1 className="text-2xl font-bold">HybridStorage Test ({platform})</h1>
      <section className="space-y-2 rounded border p-4" aria-label="Wallet authentication">
        <h2 className="text-lg font-semibold">Wallet Authentication</h2>
        {isConnected ? (
          <>
            <p>Connected: {address}</p>
            {currentDID && <p>DID: {currentDID}</p>}
            <button className={buttonClass} onClick={() => void disconnect()}>Disconnect</button>
          </>
        ) : (
          <button className={buttonClass} onClick={() => void connect()}>Connect Wallet</button>
        )}
      </section>
      <section className="space-y-3 rounded border p-4" aria-label="Test data">
        <h2 className="text-lg font-semibold">Test Data</h2>
        <label className="block">Data type
          <select className="ml-2 rounded border p-2" value={testType} onChange={e => setTestType(e.target.value)}>
            <option value="note">Note</option>
            <option value="profile">Profile</option>
            <option value="message">Message</option>
            <option value="document">Document</option>
          </select>
        </label>
        <label className="block">Content
          <textarea className="block w-full rounded border p-2" value={testContent} onChange={e => setTestContent(e.target.value)} placeholder="Enter test content" />
        </label>
        <label className="block">Tags
          <input className="block w-full rounded border p-2" value={testTags} onChange={e => setTestTags(e.target.value)} placeholder="Enter tags (comma-separated)" />
        </label>
        <button className={buttonClass} onClick={() => void storeTestData()} disabled={disabled || !testContent}>Store Data</button>
      </section>
      <section className="space-y-3 rounded border p-4" aria-label="Data operations">
        <h2 className="text-lg font-semibold">Data Operations</h2>
        {storedCID && <p>Stored CID: <code>{storedCID}</code></p>}
        <div className="flex flex-wrap gap-3">
          <button className={buttonClass} onClick={() => void retrieveTestData()} disabled={disabled || !storedCID}>Retrieve Data</button>
          <button className={buttonClass} onClick={() => void queryTestData()} disabled={disabled}>Query Data</button>
          <button className={buttonClass} onClick={() => void deleteTestData()} disabled={disabled || !storedCID}>Delete Data</button>
          <button className={buttonClass} onClick={() => void clearAllData()} disabled={disabled}>Clear All Data</button>
        </div>
      </section>
      <section className="space-y-3 rounded border p-4" aria-label="Status and results" aria-busy={isLoading}>
        <h2 className="text-lg font-semibold">Status and Results</h2>
        <p role="status">{isLoading ? 'Working: ' : ''}{statusMessage}</p>
        {error && <p role="alert" className="text-red-600">{error}</p>}
        {retrievedData && (
          <div><h3 className="font-semibold">Retrieved Data:</h3><pre className="overflow-auto">{JSON.stringify(retrievedData, null, 2)}</pre></div>
        )}
        {queryResults.length > 0 && (
          <div className="space-y-2">
            <h3 className="font-semibold">Query Results ({queryResults.length}):</h3>
            {queryResults.map((result, index) => (
              <div key={`${result.id}-${index}`} className="rounded border p-2">
                <p className="font-bold">{result.type}: {result.id}</p>
                <p>{result.content}</p>
                {result.tags?.map((tag, i) => <code key={i} className="mr-2 text-xs">{tag}</code>)}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
