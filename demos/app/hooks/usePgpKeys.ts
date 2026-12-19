'use client';

import { useState, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { useApiRequest } from './useApiRequest';
import { KeyStatus } from '../types/pgp';

export function usePgpKeys() {
  const { data: session, update } = useSession();
  const { request, isLoading } = useApiRequest();
  const [keyStatus, setKeyStatus] = useState<KeyStatus>(null);
  const [revocationCertificate, setRevocationCertificate] = useState<string>('');

  const fetchKeyStatus = useCallback(async () => {
    try {
      const data = await request<KeyStatus>({
        url: '/api/user/keys',
        method: 'GET',
      });
      
      if (data) {
        setKeyStatus(data);
      }
      
      return data;
    } catch (error) {
      console.error('Error fetching key status:', error);
      return null;
    }
  }, [request]);

  const generateKeys = useCallback(async (passphrase: string) => {
    try {
      const data = await request<{ revocationCertificate: string }>({
        url: '/api/user/keys',
        method: 'POST',
        body: { passphrase } as any, // Type assertion to fix the type error
        successMessage: 'PGP key pair generated successfully',
        errorMessage: 'Failed to generate PGP key pair',
      });

      if (data?.revocationCertificate) {
        setRevocationCertificate(data.revocationCertificate);
      }

      // Update the session to reflect the new keys
      await update();
      
      // Refresh the key status
      await fetchKeyStatus();
      
      return data;
    } catch (error) {
      console.error('Error generating keys:', error);
      throw error;
    }
  }, [request, update, fetchKeyStatus]);

  const revokeKeys = useCallback(async () => {
    if (!window.confirm('Are you sure you want to revoke your PGP keys? This action cannot be undone.')) {
      return false;
    }

    try {
      await request({
        url: '/api/user/keys',
        method: 'DELETE',
        successMessage: 'PGP keys have been revoked',
        errorMessage: 'Failed to revoke PGP keys',
      });

      // Update the session to reflect the key revocation
      await update();
      
      // Refresh the key status
      await fetchKeyStatus();
      
      return true;
    } catch (error) {
      console.error('Error revoking keys:', error);
      return false;
    }
  }, [request, update, fetchKeyStatus]);

  return {
    keyStatus,
    revocationCertificate,
    isLoading,
    fetchKeyStatus,
    generateKeys,
    revokeKeys,
  };
}
