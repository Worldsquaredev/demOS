'use client';

import React, { createContext, useContext, ReactNode } from 'react';
import { usePgpKeys } from '../hooks/usePgpKeys';
import { KeyStatus } from '../types/pgp';

interface PgpContextType {
  keyStatus: KeyStatus;
  revocationCertificate: string;
  isLoading: boolean;
  generateKeys: (passphrase: string) => Promise<void>;
  revokeKeys: () => Promise<boolean>;
  refreshKeyStatus: () => Promise<void>;
}

const PgpContext = createContext<PgpContextType | undefined>(undefined);

export const PgpProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const {
    keyStatus,
    revocationCertificate,
    isLoading,
    generateKeys: generateKeysHook,
    revokeKeys: revokeKeysHook,
    fetchKeyStatus: refreshKeyStatus,
  } = usePgpKeys();

  const generateKeys = async (passphrase: string) => {
    await generateKeysHook(passphrase);
    await refreshKeyStatus();
  };

  const revokeKeys = async (): Promise<boolean> => {
    const result = await revokeKeysHook();
    await refreshKeyStatus();
    return result;
  };

  return (
    <PgpContext.Provider
      value={{
        keyStatus,
        revocationCertificate,
        isLoading,
        generateKeys,
        revokeKeys,
        refreshKeyStatus,
      }}
    >
      {children}
    </PgpContext.Provider>
  );
};

export const usePgp = (): PgpContextType => {
  const context = useContext(PgpContext);
  if (context === undefined) {
    throw new Error('usePgp must be used within a PgpProvider');
  }
  return context;
};
