// Utility for signing data using MetaMask or WalletConnect
// This implementation assumes MetaMask is available in the browser (window.ethereum)
// For WalletConnect, you would use a similar approach with the WC provider

import { isAddress, isHex, stringToHex } from 'viem';

export async function signWithWallet(data: string, address?: string): Promise<string> {
  const ethereum = typeof window === 'undefined' ? undefined
    : (window as Window & { ethereum?: import('viem').EIP1193Provider }).ethereum;
  if (!ethereum) {
    throw new Error('MetaMask (window.ethereum) is not available');
  }
  const accounts = await ethereum.request({ method: 'eth_requestAccounts' });
  const signer = address || accounts[0];
  if (!signer || !isAddress(signer)) throw new Error('A valid wallet address is required');
  const message = isHex(data) ? data : stringToHex(data);
  // personal_sign expects hex string or utf8 string
  const signature = await ethereum.request({
    method: 'personal_sign',
    params: [message, signer],
  });
  return signature;
}

// For WalletConnect support, you would import the WC provider and use its send method
// Example (pseudo-code):
// import WalletConnectProvider from '@walletconnect/web3-provider';
// const provider = new WalletConnectProvider(...);
// await provider.enable();
// const signature = await provider.send('personal_sign', [data, address]);
