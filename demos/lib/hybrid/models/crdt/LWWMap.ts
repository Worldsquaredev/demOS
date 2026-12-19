import { CRDTMetadata } from '../../types';

/**
 * Last-Write-Wins Map CRDT
 * A map that keeps the most recent value for each key based on timestamp
 */
export class LWWMap<K, V> {
  private map: Map<K, { value: V; metadata: CRDTMetadata }> = new Map();
  private timestamps: Map<string, number> = new Map(); // peerId -> timestamp

  /**
   * Set a value for a key with metadata
   * @param key The key to set
   * @param value The value to set
   * @param metadata The metadata including timestamp and author
   */
  set(key: K, value: V, metadata: CRDTMetadata): void {
    const { author, timestamp } = metadata;
    const currentTimestamp = this.timestamps.get(`${String(key)}:${author}`) || 0;
    
    // Only update if the new timestamp is more recent
    if (timestamp > currentTimestamp) {
      this.map.set(key, { value, metadata });
      this.timestamps.set(`${String(key)}:${author}`, timestamp);
    }
  }

  /**
   * Get the value for a key
   * @param key The key to get
   */
  get(key: K): V | undefined {
    return this.map.get(key)?.value;
  }

  /**
   * Get the metadata for a key
   * @param key The key to get metadata for
   */
  getMetadata(key: K): CRDTMetadata | undefined {
    return this.map.get(key)?.metadata;
  }

  /**
   * Check if the map has a key
   * @param key The key to check
   */
  has(key: K): boolean {
    return this.map.has(key);
  }

  /**
   * Delete a key from the map
   * @param key The key to delete
   * @param metadata The metadata for the delete operation
   */
  delete(key: K, metadata: CRDTMetadata): void {
    const { author, timestamp } = metadata;
    const currentTimestamp = this.timestamps.get(`${String(key)}:${author}`) || 0;
    
    // Only delete if the new timestamp is more recent
    if (timestamp > currentTimestamp) {
      this.map.delete(key);
      this.timestamps.set(`${String(key)}:${author}`, timestamp);
    }
  }

  /**
   * Get all entries in the map
   */
  entries(): IterableIterator<[K, V]> {
    const entries = Array.from(this.map.entries())
      .map(([key, { value }]) => [key, value] as [K, V]);
    return entries[Symbol.iterator]();
  }

  /**
   * Get all keys in the map
   */
  keys(): IterableIterator<K> {
    return this.map.keys();
  }

  /**
   * Get all values in the map
   */
  values(): IterableIterator<V> {
    return Array.from(this.map.values()).map(({ value }) => value)[Symbol.iterator]();
  }

  /**
   * Get the size of the map
   */
  get size(): number {
    return this.map.size;
  }

  /**
   * Clear the map
   */
  clear(): void {
    this.map.clear();
    this.timestamps.clear();
  }

  /**
   * Merge another LWWMap into this one
   * @param other The other LWWMap to merge
   */
  merge(other: LWWMap<K, V>): void {
    // Merge timestamps
    other.timestamps.forEach((timestamp, key) => {
      const currentTimestamp = this.timestamps.get(key) || 0;
      if (timestamp > currentTimestamp) {
        this.timestamps.set(key, timestamp);
      }
    });

    // Update values
    other.map.forEach(({ value, metadata }, key) => {
      const currentEntry = this.map.get(key);
      if (!currentEntry || metadata.timestamp > (currentEntry.metadata?.timestamp || 0)) {
        this.map.set(key, { value, metadata });
      }
    });
  }

  /**
   * Convert the map to a plain JavaScript object
   */
  toJSON(): Record<string, V> {
    const result: Record<string, V> = {};
    this.map.forEach(({ value }, key) => {
      result[String(key)] = value;
    });
    return result;
  }

  /**
   * Create a LWWMap from a plain JavaScript object
   * @param obj The object to create the map from
   * @param metadata Optional metadata for all entries
   */
  static fromJSON<K extends string | number | symbol, V>(
    obj: Record<string, V>,
    metadata?: CRDTMetadata
  ): LWWMap<K, V> {
    const map = new LWWMap<K, V>();
    Object.entries(obj).forEach(([key, value]) => {
      if (metadata) {
        map.set(key as unknown as K, value, metadata);
      }
    });
    return map;
  }
}
