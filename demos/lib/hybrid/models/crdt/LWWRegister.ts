import { CRDT } from './CRDT';
import { CRDTMetadata } from '../types';

/**
 * Last-Write-Wins Register CRDT
 * Keeps the most recently written value based on timestamp
 */
export class LWWRegister<T> {
  private value: T | null = null;
  private metadata: CRDTMetadata | null = null;
  private timestamps: Map<string, number> = new Map(); // peerId -> timestamp

  /**
   * Set a new value with metadata
   * @param value The value to set
   * @param metadata The metadata including timestamp and author
   */
  set(value: T, metadata: CRDTMetadata): void {
    const { author, timestamp } = metadata;
    const currentTimestamp = this.timestamps.get(author) || 0;
    
    // Only update if the new timestamp is more recent
    if (timestamp > currentTimestamp) {
      this.value = value;
      this.metadata = metadata;
      this.timestamps.set(author, timestamp);
    }
  }

  /**
   * Get the current value
   */
  get(): T | null {
    return this.value;
  }

  /**
   * Get the current metadata
   */
  getMetadata(): CRDTMetadata | null {
    return this.metadata;
  }

  /**
   * Merge another LWWRegister into this one
   * @param other The other LWWRegister to merge
   */
  merge(other: LWWRegister<T>): void {
    // Merge timestamps
    other.timestamps.forEach((timestamp, peerId) => {
      const currentTimestamp = this.timestamps.get(peerId) || 0;
      if (timestamp > currentTimestamp) {
        this.timestamps.set(peerId, timestamp);
      }
    });

    // Update value if the other register has a more recent update
    if (other.metadata) {
      const currentTimestamp = this.metadata?.timestamp || 0;
      if (other.metadata.timestamp > currentTimestamp) {
        this.value = other.value;
        this.metadata = other.metadata;
      }
    }
  }

  /**
   * Check if the register is empty
   */
  isEmpty(): boolean {
    return this.value === null;
  }

  /**
   * Convert the register to a plain JavaScript object
   */
  toJSON(): { value: T | null; metadata: CRDTMetadata | null } {
    return {
      value: this.value,
      metadata: this.metadata
    };
  }

  /**
   * Create a LWWRegister from a plain JavaScript object
   * @param json The JSON representation of the register
   */
  static fromJSON<T>(json: any): LWWRegister<T> {
    const register = new LWWRegister<T>();
    if (json.value !== null && json.metadata) {
      register.set(json.value, json.metadata);
    }
    return register;
  }
}
