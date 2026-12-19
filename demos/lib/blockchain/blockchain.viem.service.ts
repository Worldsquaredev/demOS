import { 
  createPublicClient, 
  createWalletClient, 
  http, 
  custom, 
  type PublicClient, 
  type WalletClient,
  type Account,
  type Chain
} from 'viem';
import { mainnet, sepolia, hardhat } from 'viem/chains';
// The unused ProposalContract prototype was removed (ADR 034). No
// contract is deployed; the ABI below is a stub so this dormant service
// still type-checks — any real call fails as 'not-deployed' anyway.
const ProposalContract__factory = { abi: [] as const };
import { getContract } from 'viem';

type ContractAddresses = {
  proposalContract: string;
};

const CONTRACT_ADDRESSES: Record<string, ContractAddresses> = {
  hardhat: {
    proposalContract: '0x5FbDB2315678afecb367f032d93F642f64180aa3', // Default Hardhat address
  },
  localhost: {
    proposalContract: '0x5FbDB2315678afecb367f032d93F642f64180aa3', // Default Hardhat address
  },
  mainnet: {
    proposalContract: process.env.NEXT_PUBLIC_MAINNET_PROPOSAL_CONTRACT || '',
  },
  sepolia: {
    proposalContract: process.env.NEXT_PUBLIC_SEPOLIA_PROPOSAL_CONTRACT || '',
  }
};

// Map network names to viem chain objects
const CHAIN_MAP: Record<string, Chain> = {
  hardhat,
  localhost: hardhat, // Use hardhat chain for localhost
  mainnet,
  sepolia
};

export class BlockchainViemService {
  private publicClient: PublicClient;
  private walletClient: WalletClient;
  private network: string;
  private chain: Chain;
  private account: Account | undefined;

  constructor() {
    this.network = process.env.NEXT_PUBLIC_NETWORK || 'hardhat';
    const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL || 'http://localhost:8545';
    
    // Get the appropriate chain for the network
    this.chain = CHAIN_MAP[this.network] || hardhat;
    
    // Create the public client for reading from the blockchain
    this.publicClient = createPublicClient({
      chain: this.chain,
      transport: http(rpcUrl)
    });
    
    // Create a wallet client for transactions
    // If window.ethereum is available, use it as the transport
    if (typeof window !== 'undefined' && window.ethereum) {
      this.walletClient = createWalletClient({
        chain: this.chain,
        transport: custom(window.ethereum)
      });
    } else {
      // Fallback to HTTP transport for non-browser environments
      this.walletClient = createWalletClient({
        chain: this.chain,
        transport: http(rpcUrl)
      });
    }
  }

  private getContractAddress(contract: keyof ContractAddresses): string {
    const addresses = CONTRACT_ADDRESSES[this.network];
    if (!addresses) {
      throw new Error(`No contract addresses found for network: ${this.network}`);
    }
    return addresses[contract];
  }

  /**
   * Get the proposal contract instance
   * @returns The proposal contract instance
   */
  public async getProposalContract() {
    const address = this.getContractAddress('proposalContract');
    const account = await this.getCurrentAccount();
    
    // Get the contract ABI from the factory
    const abi = ProposalContract__factory.abi;
    
    // Create a contract instance with viem
    return getContract({
      address: address as `0x${string}`,
      abi,
      publicClient: this.publicClient,
      walletClient: this.walletClient
    });
  }

  /**
   * Get the current connected account
   * @returns The current account address
   */
  public async getCurrentAccount(): Promise<`0x${string}`> {
    if (!this.account) {
      try {
        const [address] = await this.walletClient.requestAddresses();
        this.account = {
          address,
          type: 'json-rpc'
        };
        return address;
      } catch (error) {
        console.error('Error getting current account:', error);
        throw new Error('Failed to get current account');
      }
    }
    return this.account.address;
  }

  /**
   * Check if a wallet is connected
   * @returns True if a wallet is connected
   */
  public async isWalletConnected(): Promise<boolean> {
    if (typeof window === 'undefined' || !window.ethereum) {
      return false;
    }
    
    try {
      const addresses = await this.walletClient.getAddresses();
      return addresses.length > 0;
    } catch (error) {
      console.error('Error checking wallet connection:', error);
      return false;
    }
  }

  /**
   * Get the public client
   * @returns The public client
   */
  public getPublicClient(): PublicClient {
    return this.publicClient;
  }

  /**
   * Get the wallet client
   * @returns The wallet client
   */
  public getWalletClient(): WalletClient {
    return this.walletClient;
  }

  /**
   * Get the current chain
   * @returns The current chain
   */
  public getChain(): Chain {
    return this.chain;
  }

  /**
   * Switch to a different network
   * @param networkName The name of the network to switch to
   */
  public async switchNetwork(networkName: string): Promise<void> {
    if (!CONTRACT_ADDRESSES[networkName]) {
      throw new Error(`Unsupported network: ${networkName}`);
    }

    this.network = networkName;
    this.chain = CHAIN_MAP[networkName] || hardhat;
    
    // Update the clients with the new chain
    const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL || 'http://localhost:8545';
    
    this.publicClient = createPublicClient({
      chain: this.chain,
      transport: http(rpcUrl)
    });
    
    if (typeof window !== 'undefined' && window.ethereum) {
      this.walletClient = createWalletClient({
        chain: this.chain,
        transport: custom(window.ethereum)
      });
      
      // Request the chain switch in the wallet
      try {
        await window.ethereum.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: `0x${this.chain.id.toString(16)}` }],
        });
      } catch (error: any) {
        // If the chain doesn't exist in the wallet, add it
        if (error.code === 4902) {
          await window.ethereum.request({
            method: 'wallet_addEthereumChain',
            params: [
              {
                chainId: `0x${this.chain.id.toString(16)}`,
                chainName: this.chain.name,
                nativeCurrency: this.chain.nativeCurrency,
                rpcUrls: [rpcUrl],
              },
            ],
          });
        } else {
          throw error;
        }
      }
    } else {
      this.walletClient = createWalletClient({
        chain: this.chain,
        transport: http(rpcUrl)
      });
    }
    
    // Clear the cached account
    this.account = undefined;
  }
}

// Add window.ethereum type definition
declare global {
  interface Window {
    ethereum?: any;
  }
}
