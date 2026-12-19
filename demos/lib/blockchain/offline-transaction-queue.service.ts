import { 
  type PublicClient, 
  type WalletClient,
  type Hash,
  type Address,
  type TransactionRequest,
  type TransactionReceipt,
  type Chain
} from 'viem';
import { BlockchainViemService } from './blockchain.viem.service';

/**
 * Transaction status
 */
enum TransactionStatus {
  PENDING = 'pending',
  QUEUED = 'queued',
  SENT = 'sent',
  CONFIRMED = 'confirmed',
  FAILED = 'failed'
}

/**
 * Offline transaction
 */
interface OfflineTransaction {
  id: string;
  request: TransactionRequest;
  status: TransactionStatus;
  createdAt: number;
  sentAt?: number;
  confirmedAt?: number;
  hash?: Hash;
  receipt?: TransactionReceipt;
  error?: string;
  retryCount: number;
  maxRetries: number;
  priority: number; // Higher number = higher priority
  nonce?: number;
}

/**
 * Service for managing offline transactions
 * This allows users to queue transactions when offline and execute them when online
 */
export class OfflineTransactionQueueService {
  private blockchainService: BlockchainViemService;
  private publicClient: PublicClient;
  private walletClient: WalletClient;
  private transactions: OfflineTransaction[] = [];
  private isProcessing: boolean = false;
  private processingIntervalId: ReturnType<typeof setInterval> | null = null;
  private isOnline: boolean = true;
  private userAddress: Address | undefined;
  private chain: Chain;
  private nextNonce: number | undefined;

  constructor(blockchainService: BlockchainViemService) {
    this.blockchainService = blockchainService;
    this.publicClient = blockchainService.getPublicClient();
    this.walletClient = blockchainService.getWalletClient();
    this.chain = blockchainService.getChain();
    
    // Load transactions from storage
    this.loadTransactions();
    
    // Initialize online status monitoring
    this.initOnlineStatusMonitoring();
  }

  /**
   * Load transactions from storage
   */
  private loadTransactions(): void {
    if (typeof window === 'undefined') {
      return;
    }

    try {
      const txJson = localStorage.getItem('offline-transactions');
      if (txJson) {
        this.transactions = JSON.parse(txJson);
      }
    } catch (error) {
      console.error('Error loading offline transactions:', error);
    }
  }

  /**
   * Save transactions to storage
   */
  private saveTransactions(): void {
    if (typeof window === 'undefined') {
      return;
    }

    try {
      localStorage.setItem('offline-transactions', JSON.stringify(this.transactions));
    } catch (error) {
      console.error('Error saving offline transactions:', error);
    }
  }

  /**
   * Initialize online status monitoring
   */
  private initOnlineStatusMonitoring(): void {
    if (typeof window === 'undefined') {
      return;
    }

    // Set initial online status
    this.isOnline = navigator.onLine;

    // Listen for online/offline events
    window.addEventListener('online', () => {
      console.log('Device is online');
      this.isOnline = true;
      this.processQueue();
    });

    window.addEventListener('offline', () => {
      console.log('Device is offline');
      this.isOnline = false;
    });
  }

  /**
   * Initialize the service
   */
  public async initialize(): Promise<void> {
    try {
      // Get the user's address
      const address = await this.blockchainService.getCurrentAccount();
      this.userAddress = address;

      // Start processing the queue
      this.startProcessing();
    } catch (error) {
      console.error('Error initializing offline transaction queue:', error);
    }
  }

  /**
   * Start processing the queue
   */
  private startProcessing(): void {
    if (this.processingIntervalId) {
      return;
    }

    // Process the queue every 30 seconds
    this.processingIntervalId = setInterval(() => this.processQueue(), 30000);

    // Process immediately
    this.processQueue();
  }

  /**
   * Stop processing the queue
   */
  private stopProcessing(): void {
    if (this.processingIntervalId) {
      clearInterval(this.processingIntervalId);
      this.processingIntervalId = null;
    }
  }

  /**
   * Process the transaction queue
   */
  public async processQueue(): Promise<void> {
    if (this.isProcessing || !this.isOnline || !this.userAddress) {
      return;
    }

    this.isProcessing = true;

    try {
      // Get the next nonce if not already set
      if (this.nextNonce === undefined) {
        this.nextNonce = Number(await this.publicClient.getTransactionCount({
          address: this.userAddress
        }));
      }

      // Sort transactions by priority (higher first) and then by creation time (older first)
      const sortedTransactions = [...this.transactions]
        .filter(tx => tx.status === TransactionStatus.QUEUED)
        .sort((a, b) => {
          if (a.priority !== b.priority) {
            return b.priority - a.priority;
          }
          return a.createdAt - b.createdAt;
        });

      // Process each transaction
      for (const tx of sortedTransactions) {
        try {
          // Skip if we've reached the maximum retry count
          if (tx.retryCount >= tx.maxRetries) {
            tx.status = TransactionStatus.FAILED;
            tx.error = 'Maximum retry count reached';
            continue;
          }

          // Set the nonce if not already set
          if (tx.nonce === undefined) {
            tx.nonce = this.nextNonce!;
            this.nextNonce = this.nextNonce! + 1;
          }

          // Update the transaction request with the nonce
          const request: TransactionRequest = {
            ...tx.request,
            nonce: tx.nonce
          };

          // Send the transaction
          const hash = await this.walletClient.sendTransaction({
            ...request,
            account: this.userAddress
          } as unknown as Parameters<WalletClient['sendTransaction']>[0]);

          // Update the transaction
          tx.status = TransactionStatus.SENT;
          tx.sentAt = Date.now();
          tx.hash = hash;
          tx.retryCount++;

          // Wait for the transaction to be confirmed
          const receipt = await this.publicClient.waitForTransactionReceipt({
            hash,
            timeout: 60_000 // 60 seconds
          });

          // Update the transaction
          tx.status = TransactionStatus.CONFIRMED;
          tx.confirmedAt = Date.now();
          tx.receipt = receipt;
        } catch (error: any) {
          console.error('Error processing transaction:', error);

          // Update the transaction
          tx.retryCount++;
          tx.error = error.message || 'Unknown error';

          // If the error is related to the nonce, reset the nonce
          if (
            error.message?.includes('nonce') ||
            error.message?.includes('already known')
          ) {
            this.nextNonce = undefined;
          }
        }
      }

      // Save transactions to storage
      this.saveTransactions();
    } catch (error) {
      console.error('Error processing transaction queue:', error);
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * Add a transaction to the queue
   * @param request The transaction request
   * @param priority The transaction priority (higher = higher priority)
   * @param maxRetries Maximum number of retry attempts
   * @returns The transaction ID
   */
  public async addTransaction(
    request: TransactionRequest,
    priority: number = 1,
    maxRetries: number = 5
  ): Promise<string> {
    // Generate a unique ID
    const id = `tx-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

    // Create the transaction
    const transaction: OfflineTransaction = {
      id,
      request,
      status: this.isOnline ? TransactionStatus.QUEUED : TransactionStatus.PENDING,
      createdAt: Date.now(),
      retryCount: 0,
      maxRetries,
      priority
    };

    // Add to the queue
    this.transactions.push(transaction);

    // Save transactions to storage
    this.saveTransactions();

    // Process the queue if online
    if (this.isOnline) {
      this.processQueue();
    }

    return id;
  }

  /**
   * Get a transaction by ID
   * @param id The transaction ID
   * @returns The transaction or undefined if not found
   */
  public getTransaction(id: string): OfflineTransaction | undefined {
    return this.transactions.find(tx => tx.id === id);
  }

  /**
   * Get all transactions
   * @returns All transactions
   */
  public getAllTransactions(): OfflineTransaction[] {
    return [...this.transactions];
  }

  /**
   * Get transactions by status
   * @param status The transaction status
   * @returns Transactions with the specified status
   */
  public getTransactionsByStatus(status: TransactionStatus): OfflineTransaction[] {
    return this.transactions.filter(tx => tx.status === status);
  }

  /**
   * Cancel a transaction
   * @param id The transaction ID
   * @returns True if the transaction was cancelled
   */
  public cancelTransaction(id: string): boolean {
    const index = this.transactions.findIndex(tx => tx.id === id);
    if (index === -1) {
      return false;
    }

    const tx = this.transactions[index];
    if (tx.status === TransactionStatus.PENDING || tx.status === TransactionStatus.QUEUED) {
      // Remove the transaction
      this.transactions.splice(index, 1);
      this.saveTransactions();
      return true;
    }

    return false;
  }

  /**
   * Retry a failed transaction
   * @param id The transaction ID
   * @returns True if the transaction was queued for retry
   */
  public retryTransaction(id: string): boolean {
    const tx = this.transactions.find(tx => tx.id === id);
    if (!tx || tx.status !== TransactionStatus.FAILED) {
      return false;
    }

    // Reset the transaction
    tx.status = TransactionStatus.QUEUED;
    tx.error = undefined;
    tx.nonce = undefined;
    tx.retryCount = 0;

    // Save transactions to storage
    this.saveTransactions();

    // Process the queue if online
    if (this.isOnline) {
      this.processQueue();
    }

    return true;
  }

  /**
   * Clear all completed transactions
   */
  public clearCompletedTransactions(): void {
    this.transactions = this.transactions.filter(
      tx => tx.status !== TransactionStatus.CONFIRMED && tx.status !== TransactionStatus.FAILED
    );
    this.saveTransactions();
  }

  /**
   * Check if the device is online
   * @returns True if the device is online
   */
  public isDeviceOnline(): boolean {
    return this.isOnline;
  }

  /**
   * Force process the queue
   */
  public async forceProcessQueue(): Promise<void> {
    await this.processQueue();
  }

  /**
   * Get the count of pending transactions
   * @returns The count of pending transactions
   */
  public getPendingTransactionCount(): number {
    return this.transactions.filter(
      tx => tx.status === TransactionStatus.PENDING || tx.status === TransactionStatus.QUEUED
    ).length;
  }
}
