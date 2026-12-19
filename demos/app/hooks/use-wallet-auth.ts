/**
 * Wallet Authentication Hook
 * 
 * This hook provides wallet authentication functionality that works
 * across web, mobile, and desktop platforms.
 */

import { useState, useEffect, useCallback } from 'react';
import { getPlatform } from '../lib/utils/platform';

/**
 * Wallet Authentication Hook Result
 */
interface UseWalletAuthResult {
  address: string | null;
  isConnected: boolean;
  isConnecting: boolean;
  error: Error | null;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  signMessage: (message: string) => Promise<string | null>;
}

/**
 * Wallet Authentication Hook
 * @returns Wallet authentication state and methods
 */
export function useWalletAuth(): UseWalletAuthResult {
  // Platform detection
  const platform = getPlatform();
  
  // State
  const [address, setAddress] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  /**
   * Connect to wallet
   */
  const connect = useCallback(async () => {
    try {
      setIsConnecting(true);
      setError(null);
      
      // Implementation depends on the platform
      if (platform === 'web') {
        // Web implementation using window.ethereum
        if (typeof window !== 'undefined' && 'ethereum' in window) {
          // @ts-ignore - ethereum is not in the window type
          const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
          if (accounts && accounts.length > 0) {
            setAddress(accounts[0]);
            setIsConnected(true);
          } else {
            throw new Error('No accounts found');
          }
        } else {
          throw new Error('No Ethereum provider found');
        }
      } else if (platform === 'mobile') {
        // Mobile implementation would use a mobile wallet connector
        // For now, return a mock address
        const mockAddress = `0x${Math.random().toString(16).substring(2, 42)}`;
        setAddress(mockAddress);
        setIsConnected(true);
      } else if (platform === 'desktop') {
        // Desktop implementation would use Tauri's API
        // For now, return a mock address
        const mockAddress = `0x${Math.random().toString(16).substring(2, 42)}`;
        setAddress(mockAddress);
        setIsConnected(true);
      } else {
        throw new Error(`Unsupported platform: ${platform}`);
      }
    } catch (err) {
      console.error('Error connecting to wallet:', err);
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setIsConnecting(false);
    }
  }, [platform]);

  /**
   * Disconnect from wallet
   */
  const disconnect = useCallback(async () => {
    try {
      setAddress(null);
      setIsConnected(false);
      setError(null);
      
      // Implementation depends on the platform
      if (platform === 'web') {
        // Web implementation
        // Nothing to do, just clear the state
      } else if (platform === 'mobile') {
        // Mobile implementation
        // Nothing to do, just clear the state
      } else if (platform === 'desktop') {
        // Desktop implementation
        // Nothing to do, just clear the state
      }
    } catch (err) {
      console.error('Error disconnecting from wallet:', err);
      setError(err instanceof Error ? err : new Error(String(err)));
    }
  }, [platform]);

  /**
   * Sign a message
   * @param message Message to sign
   * @returns Signature or null if error
   */
  const signMessage = useCallback(async (message: string): Promise<string | null> => {
    try {
      if (!isConnected || !address) {
        throw new Error('Not connected to wallet');
      }
      
      // Implementation depends on the platform
      if (platform === 'web') {
        // Web implementation using window.ethereum
        if (typeof window !== 'undefined' && 'ethereum' in window) {
          // @ts-ignore - ethereum is not in the window type
          const signature = await window.ethereum.request({
            method: 'personal_sign',
            params: [message, address]
          });
          return signature;
        } else {
          throw new Error('No Ethereum provider found');
        }
      } else if (platform === 'mobile') {
        // Mobile implementation would use a mobile wallet connector
        // For now, return a mock signature
        return `mock-mobile-signature-${Date.now()}-${address.substring(0, 8)}`;
      } else if (platform === 'desktop') {
        // Desktop implementation would use Tauri's API
        // For now, return a mock signature
        return `mock-desktop-signature-${Date.now()}-${address.substring(0, 8)}`;
      } else {
        throw new Error(`Unsupported platform: ${platform}`);
      }
    } catch (err) {
      console.error('Error signing message:', err);
      setError(err instanceof Error ? err : new Error(String(err)));
      return null;
    }
  }, [platform, isConnected, address]);

  // Initialize
  useEffect(() => {
    // Check if already connected
    const checkConnection = async () => {
      try {
        if (platform === 'web') {
          // Web implementation using window.ethereum
          if (typeof window !== 'undefined' && 'ethereum' in window) {
            // @ts-ignore - ethereum is not in the window type
            const accounts = await window.ethereum.request({ method: 'eth_accounts' });
            if (accounts && accounts.length > 0) {
              setAddress(accounts[0]);
              setIsConnected(true);
            }
          }
        }
        // For mobile and desktop, we don't auto-connect
      } catch (err) {
        console.error('Error checking wallet connection:', err);
      }
    };
    
    checkConnection();
  }, [platform]);

  // Listen for account changes
  useEffect(() => {
    if (platform === 'web') {
      // Web implementation using window.ethereum
      if (typeof window !== 'undefined' && 'ethereum' in window) {
        const handleAccountsChanged = (accounts: string[]) => {
          if (accounts.length === 0) {
            // Disconnected
            setAddress(null);
            setIsConnected(false);
          } else {
            // Connected or changed account
            setAddress(accounts[0]);
            setIsConnected(true);
          }
        };
        
        // @ts-ignore - ethereum is not in the window type
        window.ethereum.on('accountsChanged', handleAccountsChanged);
        
        return () => {
          // @ts-ignore - ethereum is not in the window type
          window.ethereum.removeListener('accountsChanged', handleAccountsChanged);
        };
      }
    }
  }, [platform]);

  return {
    address,
    isConnected,
    isConnecting,
    error,
    connect,
    disconnect,
    signMessage
  };
}

export default useWalletAuth;
