import { 
  type PublicClient, 
  type WalletClient,
  type Hash,
  type Address,
  type Transport,
  type Chain,
  createPublicClient,
  http
} from 'viem';
import { mainnet, sepolia, hardhat } from 'viem/chains';
import { BlockchainViemService } from './blockchain.viem.service';

/**
 * Configuration for the lightweight client mode
 */
interface LightClientConfig {
  enabled: boolean;
  syncInterval: number; // in milliseconds
  maxCacheAge: number; // in milliseconds
  batteryThreshold: number; // percentage (0-100)
  dataUsageLimit: number; // in bytes
}

/**
 * Cached blockchain data
 */
interface CachedData {
  key: string;
  data: any;
  timestamp: number;
  size: number; // Approximate size in bytes
}

/**
 * Service for managing lightweight client mode for mobile devices
 * This reduces network usage and battery consumption by:
 * 1. Caching blockchain data
 * 2. Reducing sync frequency when on battery
 * 3. Batching requests
 * 4. Using optimized RPC endpoints
 */
export class LightweightClientService {
  private blockchainService: BlockchainViemService;
  private publicClient: PublicClient;
  private config: LightClientConfig;
  private cache: Map<string, CachedData> = new Map();
  private syncIntervalId: ReturnType<typeof setInterval> | null = null;
  private totalDataUsage: number = 0;
  private isSyncing: boolean = false;
  private lastSyncTime: number = 0;
  private batteryLevel: number = 100;
  private isCharging: boolean = true;
  private network: string;
  private chain: Chain;

  constructor(blockchainService: BlockchainViemService) {
    this.blockchainService = blockchainService;
    this.publicClient = blockchainService.getPublicClient();
    this.network = process.env.NEXT_PUBLIC_NETWORK || 'hardhat';
    this.chain = this.getChainForNetwork(this.network);
    
    // Default configuration
    this.config = {
      enabled: true,
      syncInterval: 30000, // 30 seconds
      maxCacheAge: 5 * 60 * 1000, // 5 minutes
      batteryThreshold: 20, // 20%
      dataUsageLimit: 5 * 1024 * 1024 // 5MB
    };
    
    // Load configuration from storage
    this.loadConfig();
    
    // Load cache from storage
    this.loadCache();
    
    // Initialize battery monitoring
    this.initBatteryMonitoring();
  }

  /**
   * Get the chain object for a network name
   * @param network The network name
   * @returns The chain object
   */
  private getChainForNetwork(network: string): Chain {
    switch (network.toLowerCase()) {
      case 'mainnet':
        return mainnet;
      case 'sepolia':
        return sepolia;
      case 'hardhat':
      case 'localhost':
      default:
        return hardhat;
    }
  }

  /**
   * Load configuration from storage
   */
  private loadConfig(): void {
    if (typeof window === 'undefined') {
      return;
    }

    try {
      const configJson = localStorage.getItem('lightweight-client-config');
      if (configJson) {
        const storedConfig = JSON.parse(configJson);
        this.config = { ...this.config, ...storedConfig };
      }
    } catch (error) {
      console.error('Error loading lightweight client configuration:', error);
    }
  }

  /**
   * Save configuration to storage
   */
  private saveConfig(): void {
    if (typeof window === 'undefined') {
      return;
    }

    try {
      localStorage.setItem('lightweight-client-config', JSON.stringify(this.config));
    } catch (error) {
      console.error('Error saving lightweight client configuration:', error);
    }
  }

  /**
   * Load cache from storage
   */
  private loadCache(): void {
    if (typeof window === 'undefined') {
      return;
    }

    try {
      const cacheJson = localStorage.getItem('lightweight-client-cache');
      if (cacheJson) {
        const cacheData = JSON.parse(cacheJson);
        for (const [key, value] of Object.entries(cacheData)) {
          this.cache.set(key, value as CachedData);
        }
      }

      // Load data usage
      const dataUsageJson = localStorage.getItem('lightweight-client-data-usage');
      if (dataUsageJson) {
        this.totalDataUsage = JSON.parse(dataUsageJson);
      }
    } catch (error) {
      console.error('Error loading lightweight client cache:', error);
    }
  }

  /**
   * Save cache to storage
   */
  private saveCache(): void {
    if (typeof window === 'undefined') {
      return;
    }

    try {
      // Convert cache to a serializable format
      const cacheData: Record<string, CachedData> = {};
      for (const [key, value] of this.cache.entries()) {
        cacheData[key] = value;
      }
      localStorage.setItem('lightweight-client-cache', JSON.stringify(cacheData));

      // Save data usage
      localStorage.setItem('lightweight-client-data-usage', JSON.stringify(this.totalDataUsage));
    } catch (error) {
      console.error('Error saving lightweight client cache:', error);
    }
  }

  /**
   * Initialize battery monitoring
   */
  private async initBatteryMonitoring(): Promise<void> {
    if (typeof window === 'undefined' || !('getBattery' in navigator)) {
      return;
    }

    try {
      const battery = await (navigator as any).getBattery();
      
      // Update battery level and charging status
      this.batteryLevel = battery.level * 100;
      this.isCharging = battery.charging;
      
      // Listen for battery changes
      battery.addEventListener('levelchange', () => {
        this.batteryLevel = battery.level * 100;
        this.adjustSyncInterval();
      });
      
      battery.addEventListener('chargingchange', () => {
        this.isCharging = battery.charging;
        this.adjustSyncInterval();
      });
      
      // Initial adjustment
      this.adjustSyncInterval();
    } catch (error) {
      console.error('Error initializing battery monitoring:', error);
    }
  }

  /**
   * Adjust sync interval based on battery level and charging status
   */
  private adjustSyncInterval(): void {
    if (!this.config.enabled) {
      return;
    }

    let interval = this.config.syncInterval;
    
    // If battery is low and not charging, reduce sync frequency
    if (this.batteryLevel < this.config.batteryThreshold && !this.isCharging) {
      interval = this.config.syncInterval * 3; // Triple the interval
    } else if (!this.isCharging) {
      interval = this.config.syncInterval * 1.5; // 1.5x the interval when on battery
    }
    
    // Update sync interval
    if (this.syncIntervalId) {
      clearInterval(this.syncIntervalId);
    }
    
    this.syncIntervalId = setInterval(() => this.sync(), interval);
  }

  /**
   * Start the lightweight client
   */
  public start(): void {
    if (!this.config.enabled) {
      return;
    }

    // Start syncing
    this.adjustSyncInterval();
  }

  /**
   * Stop the lightweight client
   */
  public stop(): void {
    if (this.syncIntervalId) {
      clearInterval(this.syncIntervalId);
      this.syncIntervalId = null;
    }
  }

  /**
   * Sync with the blockchain
   */
  private async sync(): Promise<void> {
    if (this.isSyncing || !this.config.enabled) {
      return;
    }

    // Check if we've exceeded the data usage limit
    if (this.totalDataUsage > this.config.dataUsageLimit) {
      console.warn('Data usage limit exceeded. Skipping sync.');
      return;
    }

    this.isSyncing = true;
    this.lastSyncTime = Date.now();

    try {
      // Get the latest block
      const blockNumber = await this.publicClient.getBlockNumber();
      
      // Update cache with the latest block number
      this.updateCache('latestBlockNumber', blockNumber, 8); // 8 bytes for a bigint
      
      // Clean up old cache entries
      this.cleanCache();
      
      // Save cache to storage
      this.saveCache();
    } catch (error) {
      console.error('Error syncing with blockchain:', error);
    } finally {
      this.isSyncing = false;
    }
  }

  /**
   * Update the cache with new data
   * @param key The cache key
   * @param data The data to cache
   * @param size The approximate size of the data in bytes
   */
  private updateCache(key: string, data: any, size: number): void {
    this.cache.set(key, {
      key,
      data,
      timestamp: Date.now(),
      size
    });
    
    // Update data usage
    this.totalDataUsage += size;
  }

  /**
   * Clean up old cache entries
   */
  private cleanCache(): void {
    const now = Date.now();
    for (const [key, value] of this.cache.entries()) {
      if (now - value.timestamp > this.config.maxCacheAge) {
        this.cache.delete(key);
      }
    }
  }

  /**
   * Get data from cache or fetch from the blockchain
   * @param key The cache key
   * @param fetchFn Function to fetch the data if not in cache
   * @param estimatedSize Estimated size of the data in bytes
   * @returns The cached or fetched data
   */
  public async getData<T>(
    key: string,
    fetchFn: () => Promise<T>,
    estimatedSize: number
  ): Promise<T> {
    // Check if we have the data in cache
    const cachedData = this.cache.get(key);
    if (cachedData && Date.now() - cachedData.timestamp < this.config.maxCacheAge) {
      return cachedData.data as T;
    }
    
    // Fetch the data
    try {
      const data = await fetchFn();
      
      // Update cache
      this.updateCache(key, data, estimatedSize);
      
      // Save cache to storage
      this.saveCache();
      
      return data;
    } catch (error) {
      console.error(`Error fetching data for key ${key}:`, error);
      
      // If we have stale data, return it
      if (cachedData) {
        console.warn(`Returning stale data for key ${key}`);
        return cachedData.data as T;
      }
      
      throw error;
    }
  }

  /**
   * Get the latest block number
   * @returns The latest block number
   */
  public async getLatestBlockNumber(): Promise<bigint> {
    return this.getData<bigint>(
      'latestBlockNumber',
      () => this.publicClient.getBlockNumber(),
      8 // 8 bytes for a bigint
    );
  }

  /**
   * Get a block by number
   * @param blockNumber The block number
   * @returns The block
   */
  public async getBlock(blockNumber: bigint): Promise<any> {
    return this.getData<any>(
      `block-${blockNumber.toString()}`,
      () => this.publicClient.getBlock({ blockNumber }),
      2048 // Estimated size of a block
    );
  }

  /**
   * Get the balance of an address
   * @param address The address
   * @returns The balance
   */
  public async getBalance(address: Address): Promise<bigint> {
    return this.getData<bigint>(
      `balance-${address}`,
      () => this.publicClient.getBalance({ address }),
      8 // 8 bytes for a bigint
    );
  }

  /**
   * Create an optimized public client for mobile
   * @returns A public client with optimized settings for mobile
   */
  public createOptimizedPublicClient(): PublicClient {
    // Use a more efficient transport with batching and caching
    const transport = http(process.env.NEXT_PUBLIC_RPC_URL || 'http://localhost:8545', {
      batch: true,
      fetchOptions: {
        cache: 'force-cache'
      },
      retryCount: 3,
      retryDelay: 1000
    });
    
    return createPublicClient({
      chain: this.chain,
      transport
    });
  }

  /**
   * Get the total data usage
   * @returns The total data usage in bytes
   */
  public getDataUsage(): number {
    return this.totalDataUsage;
  }

  /**
   * Reset the data usage counter
   */
  public resetDataUsage(): void {
    this.totalDataUsage = 0;
    this.saveCache();
  }

  /**
   * Get the current configuration
   * @returns The current configuration
   */
  public getConfig(): LightClientConfig {
    return { ...this.config };
  }

  /**
   * Update the configuration
   * @param config The new configuration
   */
  public updateConfig(config: Partial<LightClientConfig>): void {
    this.config = { ...this.config, ...config };
    this.saveConfig();
    
    // Adjust sync interval based on new config
    this.adjustSyncInterval();
  }

  /**
   * Enable or disable the lightweight client
   * @param enabled Whether to enable the lightweight client
   */
  public setEnabled(enabled: boolean): void {
    this.config.enabled = enabled;
    this.saveConfig();
    
    if (enabled) {
      this.start();
    } else {
      this.stop();
    }
  }

  /**
   * Get the battery level
   * @returns The battery level (0-100)
   */
  public getBatteryLevel(): number {
    return this.batteryLevel;
  }

  /**
   * Check if the device is charging
   * @returns True if the device is charging
   */
  public isDeviceCharging(): boolean {
    return this.isCharging;
  }

  /**
   * Force a sync with the blockchain
   */
  public async forceSync(): Promise<void> {
    if (this.isSyncing) {
      return;
    }
    
    await this.sync();
  }

  /**
   * Clear the cache
   */
  public clearCache(): void {
    this.cache.clear();
    this.saveCache();
  }
}

// Add type definitions for the Battery API
declare global {
  interface Navigator {
    getBattery?: () => Promise<{
      level: number;
      charging: boolean;
      addEventListener: (event: string, callback: () => void) => void;
    }>;
  }
}
