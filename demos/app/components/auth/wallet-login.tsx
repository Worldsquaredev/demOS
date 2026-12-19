'use client';

import { useState } from 'react';
import { signIn } from 'next-auth/react';
import { Button } from '@/components/ui/button';

export default function WalletLogin({ onSuccess }: { onSuccess?: () => void }) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleWalletLogin() {
    setIsLoading(true);
    setError(null);
    try {
      if (!window.ethereum) {
        setError('MetaMask is not installed.');
        setIsLoading(false);
        return;
      }
      // Request wallet connection
      const [address] = await window.ethereum.request({ method: 'eth_requestAccounts' });
      if (!address) throw new Error('Wallet address not found.');
      // Create a nonce (challenge)
      const nonce = `Sign this message to login: ${Math.floor(Math.random() * 1e16)}`;
      // Ask user to sign the nonce
      const signature = await window.ethereum.request({
        method: 'personal_sign',
        params: [nonce, address],
      });
      // Call NextAuth signIn
      const result = await signIn('ethereum', {
        address,
        signature,
        nonce,
        redirect: false,
      });
      if (result?.ok) {
        if (onSuccess) onSuccess();
      } else {
        setError(result?.error || 'Wallet login failed.');
      }
    } catch (err: any) {
      setError(err.message || 'Wallet login failed.');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Button type="button" onClick={handleWalletLogin} disabled={isLoading} className="w-full">
        {isLoading ? 'Connecting...' : 'Sign in with Ethereum Wallet'}
      </Button>
      {error && <div className="text-red-500 text-sm text-center">{error}</div>}
    </div>
  );
}
