/**
 * Identity Hook
 * React hook for interacting with the DID system
 */
import { useSession } from 'next-auth/react';
import { useState, useEffect, useCallback } from 'react';
import { IdentityService } from '../__mocks__/identity-service';
import { secureKeyStorage } from '../__mocks__/secure-key-storage';
import { DIDRecoveryService, RecoveryMethod } from '../__mocks__/did-recovery';

export function useIdentity() {
  const { data: session, status } = useSession();
  const [did, setDid] = useState<string | null>(null);
  const [profile, setProfile] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Load DID and profile on session change
  useEffect(() => {
    async function loadIdentity() {
      if (status === 'loading') {
        return;
      }

      setLoading(true);
      setError(null);

      try {
        if (status === 'authenticated' && session) {
          // Get DID from session
          const sessionDid = await IdentityService.getDIDFromSession(session);
          setDid(sessionDid);

          // Get profile if DID is available
          if (sessionDid) {
            const userProfile = await IdentityService.getUserProfile(sessionDid);
            setProfile(userProfile);
          } else {
            setProfile(null);
          }
        } else {
          setDid(null);
          setProfile(null);
        }
      } catch (err) {
        console.error('Error loading identity:', err);
        setError('Failed to load identity information');
      } finally {
        setLoading(false);
      }
    }

    loadIdentity();
  }, [session, status]);

  /**
   * Update the user profile
   * 
   * @param data Profile data to update
   * @returns Updated profile or null on error
   */
  const updateProfile = useCallback(async (data: any) => {
    if (!did) {
      setError('No DID available');
      return null;
    }

    try {
      const updatedProfile = await IdentityService.updateUserProfile(did, data);
      setProfile(updatedProfile);
      return updatedProfile;
    } catch (err) {
      console.error('Error updating profile:', err);
      setError('Failed to update profile');
      return null;
    }
  }, [did]);

  /**
   * Set up recovery methods for the current DID
   * 
   * @param methods Recovery methods to set up
   * @returns Boolean indicating success
   */
  const setupRecovery = useCallback(async (methods: { type: RecoveryMethod; data: any }[]) => {
    if (!did) {
      setError('No DID available');
      return false;
    }

    try {
      return await DIDRecoveryService.setupRecovery(did, methods);
    } catch (err) {
      console.error('Error setting up recovery:', err);
      setError('Failed to set up recovery methods');
      return false;
    }
  }, [did]);

  /**
   * Generate a backup phrase for recovery
   * 
   * @returns Backup phrase
   */
  const generateBackupPhrase = useCallback(() => {
    return DIDRecoveryService.generateBackupPhrase();
  }, []);

  /**
   * Recover DID using wallet verification
   * 
   * @param walletAddress Wallet address to verify
   * @returns Boolean indicating success
   */
  const recoverWithWallet = useCallback(async (walletAddress: string) => {
    if (!did) {
      setError('No DID available');
      return false;
    }

    try {
      const result = await DIDRecoveryService.recoverWithWallet(did, walletAddress);
      return !!result;
    } catch (err) {
      console.error('Error recovering with wallet:', err);
      setError('Failed to recover with wallet');
      return false;
    }
  }, [did]);

  /**
   * Recover DID using backup phrase
   * 
   * @param backupPhrase Backup phrase to verify
   * @returns Boolean indicating success
   */
  const recoverWithBackupPhrase = useCallback(async (backupPhrase: string) => {
    if (!did) {
      setError('No DID available');
      return false;
    }

    try {
      const result = await DIDRecoveryService.recoverWithBackupPhrase(did, backupPhrase);
      return !!result;
    } catch (err) {
      console.error('Error recovering with backup phrase:', err);
      setError('Failed to recover with backup phrase');
      return false;
    }
  }, [did]);

  /**
   * Check if the current user owns a specific DID
   * 
   * @param targetDid DID to check
   * @returns Boolean indicating ownership
   */
  const verifyDIDOwnership = useCallback(async (targetDid: string) => {
    if (!session) {
      return false;
    }

    try {
      return await IdentityService.verifyDIDOwnership(session, targetDid);
    } catch (err) {
      console.error('Error verifying DID ownership:', err);
      return false;
    }
  }, [session]);

  return {
    did,
    profile,
    loading,
    error,
    updateProfile,
    setupRecovery,
    generateBackupPhrase,
    recoverWithWallet,
    recoverWithBackupPhrase,
    verifyDIDOwnership,
  };
}
