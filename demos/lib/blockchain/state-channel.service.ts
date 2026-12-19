import { 
  type PublicClient, 
  type WalletClient,
  type Hash,
  type Address,
  encodeAbiParameters,
  parseAbiParameters,
  keccak256,
  recoverMessageAddress
} from 'viem';
import { BlockchainViemService } from './blockchain.viem.service';

/**
 * Transaction to be executed in a state channel
 */
interface ChannelTransaction {
  id: string;
  nonce: number;
  to: Address;
  data: `0x${string}`;
  value: bigint;
  timestamp: number;
  signature?: `0x${string}`;
}

/**
 * State channel configuration
 */
interface StateChannelConfig {
  counterpartyAddress: Address;
  channelId: string;
  timeout: number; // Timeout in blocks
  maxValue: bigint; // Maximum value that can be transferred in this channel
}

/**
 * Service for managing state channels to reduce on-chain transactions
 */
export class StateChannelService {
  private blockchainService: BlockchainViemService;
  private publicClient: PublicClient;
  private walletClient: WalletClient;
  private channels: Map<string, StateChannelConfig> = new Map();
  private pendingTransactions: Map<string, ChannelTransaction[]> = new Map();
  private executedTransactions: Map<string, ChannelTransaction[]> = new Map();
  private currentNonce: Map<string, number> = new Map();
  private userAddress: Address | undefined;

  constructor(blockchainService: BlockchainViemService) {
    this.blockchainService = blockchainService;
    this.publicClient = blockchainService.getPublicClient();
    this.walletClient = blockchainService.getWalletClient();
    
    // Load channels and transactions from local storage
    this.loadFromStorage();
  }

  /**
   * Load channels and transactions from local storage
   */
  private loadFromStorage(): void {
    if (typeof window === 'undefined') {
      return;
    }

    try {
      // Load channels
      const channelsJson = localStorage.getItem('state-channels');
      if (channelsJson) {
        const channelsData = JSON.parse(channelsJson);
        for (const [key, value] of Object.entries(channelsData)) {
          this.channels.set(key, {
            ...value as any,
            maxValue: BigInt((value as any).maxValue)
          });
        }
      }

      // Load pending transactions
      const pendingTxJson = localStorage.getItem('state-channels-pending-tx');
      if (pendingTxJson) {
        const pendingTxData = JSON.parse(pendingTxJson);
        for (const [key, value] of Object.entries(pendingTxData)) {
          this.pendingTransactions.set(key, (value as any[]).map(tx => ({
            ...tx,
            value: BigInt(tx.value)
          })));
        }
      }

      // Load executed transactions
      const executedTxJson = localStorage.getItem('state-channels-executed-tx');
      if (executedTxJson) {
        const executedTxData = JSON.parse(executedTxJson);
        for (const [key, value] of Object.entries(executedTxData)) {
          this.executedTransactions.set(key, (value as any[]).map(tx => ({
            ...tx,
            value: BigInt(tx.value)
          })));
        }
      }

      // Load nonces
      const noncesJson = localStorage.getItem('state-channels-nonces');
      if (noncesJson) {
        const noncesData = JSON.parse(noncesJson);
        for (const [key, value] of Object.entries(noncesData)) {
          this.currentNonce.set(key, value as number);
        }
      }
    } catch (error) {
      console.error('Error loading state channels from storage:', error);
    }
  }

  /**
   * Save channels and transactions to local storage
   */
  private saveToStorage(): void {
    if (typeof window === 'undefined') {
      return;
    }

    try {
      // Convert channels to a serializable format
      const channelsData: Record<string, any> = {};
      for (const [key, value] of this.channels.entries()) {
        channelsData[key] = {
          ...value,
          maxValue: value.maxValue.toString()
        };
      }
      localStorage.setItem('state-channels', JSON.stringify(channelsData));

      // Convert pending transactions to a serializable format
      const pendingTxData: Record<string, any[]> = {};
      for (const [key, value] of this.pendingTransactions.entries()) {
        pendingTxData[key] = value.map(tx => ({
          ...tx,
          value: tx.value.toString()
        }));
      }
      localStorage.setItem('state-channels-pending-tx', JSON.stringify(pendingTxData));

      // Convert executed transactions to a serializable format
      const executedTxData: Record<string, any[]> = {};
      for (const [key, value] of this.executedTransactions.entries()) {
        executedTxData[key] = value.map(tx => ({
          ...tx,
          value: tx.value.toString()
        }));
      }
      localStorage.setItem('state-channels-executed-tx', JSON.stringify(executedTxData));

      // Save nonces
      const noncesData: Record<string, number> = {};
      for (const [key, value] of this.currentNonce.entries()) {
        noncesData[key] = value;
      }
      localStorage.setItem('state-channels-nonces', JSON.stringify(noncesData));
    } catch (error) {
      console.error('Error saving state channels to storage:', error);
    }
  }

  /**
   * Initialize the state channel service
   */
  public async initialize(): Promise<void> {
    try {
      // Get the user's address
      const address = await this.blockchainService.getCurrentAccount();
      this.userAddress = address;
    } catch (error) {
      console.error('Error initializing state channel service:', error);
    }
  }

  /**
   * Create a new state channel
   * @param counterpartyAddress The address of the counterparty
   * @param timeout Timeout in blocks
   * @param maxValue Maximum value that can be transferred in this channel
   * @returns The channel ID
   */
  public async createChannel(
    counterpartyAddress: Address,
    timeout: number,
    maxValue: bigint
  ): Promise<string> {
    if (!this.userAddress) {
      throw new Error('User address not set');
    }

    // Generate a unique channel ID
    const channelId = keccak256(
      encodeAbiParameters(
        parseAbiParameters('address, address, uint256'),
        [this.userAddress, counterpartyAddress, BigInt(Date.now())]
      )
    );

    // Create the channel configuration
    const channelConfig: StateChannelConfig = {
      counterpartyAddress,
      channelId,
      timeout,
      maxValue
    };

    // Store the channel
    this.channels.set(channelId, channelConfig);
    this.pendingTransactions.set(channelId, []);
    this.executedTransactions.set(channelId, []);
    this.currentNonce.set(channelId, 0);

    // Save to storage
    this.saveToStorage();

    return channelId;
  }

  /**
   * Add a transaction to a state channel
   * @param channelId The channel ID
   * @param to The recipient address
   * @param data The transaction data
   * @param value The transaction value
   * @returns The transaction ID
   */
  public async addTransaction(
    channelId: string,
    to: Address,
    data: `0x${string}`,
    value: bigint
  ): Promise<string> {
    if (!this.userAddress) {
      throw new Error('User address not set');
    }

    // Get the channel
    const channel = this.channels.get(channelId);
    if (!channel) {
      throw new Error(`Channel not found: ${channelId}`);
    }

    // Get the current nonce
    const nonce = this.currentNonce.get(channelId) || 0;

    // Create the transaction
    const transaction: ChannelTransaction = {
      id: keccak256(
        encodeAbiParameters(
          parseAbiParameters('address, address, uint256, bytes, uint256'),
          [this.userAddress, to, value, data, BigInt(nonce)]
        )
      ),
      nonce,
      to,
      data,
      value,
      timestamp: Date.now()
    };

    // Sign the transaction
    const messageHash = keccak256(
      encodeAbiParameters(
        parseAbiParameters('bytes32, address, address, uint256, bytes, uint256'),
        [channelId as `0x${string}`, this.userAddress, to, value, data, BigInt(nonce)]
      )
    );

    try {
      const signature = await this.walletClient.signMessage({
        account: this.userAddress,
        message: { raw: messageHash }
      });

      transaction.signature = signature;

      // Add the transaction to the pending list
      const pendingTx = this.pendingTransactions.get(channelId) || [];
      pendingTx.push(transaction);
      this.pendingTransactions.set(channelId, pendingTx);

      // Increment the nonce
      this.currentNonce.set(channelId, nonce + 1);

      // Save to storage
      this.saveToStorage();

      return transaction.id;
    } catch (error) {
      console.error('Error signing transaction:', error);
      throw new Error('Failed to sign transaction');
    }
  }

  /**
   * Execute a batch of pending transactions on-chain
   * @param channelId The channel ID
   * @returns The transaction hash
   */
  public async executeTransactions(channelId: string): Promise<Hash | undefined> {
    if (!this.userAddress) {
      throw new Error('User address not set');
    }

    // Get the channel
    const channel = this.channels.get(channelId);
    if (!channel) {
      throw new Error(`Channel not found: ${channelId}`);
    }

    // Get pending transactions
    const pendingTx = this.pendingTransactions.get(channelId) || [];
    if (pendingTx.length === 0) {
      return undefined;
    }

    // TODO: Implement the actual on-chain transaction to execute the batch
    // This would require a smart contract that handles state channels
    // For now, we'll simulate the execution by moving transactions from pending to executed

    // Move transactions from pending to executed
    const executedTx = this.executedTransactions.get(channelId) || [];
    executedTx.push(...pendingTx);
    this.executedTransactions.set(channelId, executedTx);
    this.pendingTransactions.set(channelId, []);

    // Save to storage
    this.saveToStorage();

    // Return a simulated transaction hash
    return `0x${Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}` as Hash;
  }

  /**
   * Verify a transaction signature
   * @param channelId The channel ID
   * @param transaction The transaction to verify
   * @returns True if the signature is valid
   */
  public async verifyTransaction(
    channelId: string,
    transaction: ChannelTransaction
  ): Promise<boolean> {
    if (!transaction.signature) {
      return false;
    }

    // Get the channel
    const channel = this.channels.get(channelId);
    if (!channel) {
      throw new Error(`Channel not found: ${channelId}`);
    }

    // Recreate the message hash
    const messageHash = keccak256(
      encodeAbiParameters(
        parseAbiParameters('bytes32, address, address, uint256, bytes, uint256'),
        [
          channelId as `0x${string}`,
          this.userAddress as Address,
          transaction.to,
          transaction.value,
          transaction.data,
          BigInt(transaction.nonce)
        ]
      )
    );

    try {
      // Match the EIP-191 prefix applied by walletClient.signMessage.
      const recoveredAddress = await recoverMessageAddress({
        message: { raw: messageHash },
        signature: transaction.signature
      });

      // Check if the recovered address matches the expected signer
      return recoveredAddress === this.userAddress || recoveredAddress === channel.counterpartyAddress;
    } catch (error) {
      console.error('Error verifying transaction signature:', error);
      return false;
    }
  }

  /**
   * Get all channels
   * @returns All channels
   */
  public getChannels(): StateChannelConfig[] {
    return Array.from(this.channels.values());
  }

  /**
   * Get pending transactions for a channel
   * @param channelId The channel ID
   * @returns Pending transactions
   */
  public getPendingTransactions(channelId: string): ChannelTransaction[] {
    return this.pendingTransactions.get(channelId) || [];
  }

  /**
   * Get executed transactions for a channel
   * @param channelId The channel ID
   * @returns Executed transactions
   */
  public getExecutedTransactions(channelId: string): ChannelTransaction[] {
    return this.executedTransactions.get(channelId) || [];
  }

  /**
   * Close a channel and settle all pending transactions
   * @param channelId The channel ID
   * @returns The transaction hash
   */
  public async closeChannel(channelId: string): Promise<Hash | undefined> {
    // Execute any pending transactions
    const txHash = await this.executeTransactions(channelId);

    // Remove the channel
    this.channels.delete(channelId);
    this.pendingTransactions.delete(channelId);
    this.executedTransactions.delete(channelId);
    this.currentNonce.delete(channelId);

    // Save to storage
    this.saveToStorage();

    return txHash;
  }
}
