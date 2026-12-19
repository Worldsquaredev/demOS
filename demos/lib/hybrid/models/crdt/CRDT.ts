import { CRDTMetadata } from '../types';

/**
 * Base CRDT class that provides common functionality for all CRDT implementations
 */
export abstract class CRDT<T> {
  protected type: string;
  
  constructor(type: string) {
    this.type = type;
  }
  
  /**
   * Get the current value of the CRDT
   */
  abstract get value(): T | null;
  
  /**
   * Merge another CRDT of the same type into this one
   * @param other The other CRDT to merge
   * @returns Conflict resolution strategy if there's a conflict, or null if no conflict
   */
  abstract merge(other: CRDT<T>): ConflictResolution<T> | null;
  
  /**
   * Convert the CRDT to a plain JavaScript object
   */
  abstract toJSON(): any;
  
  /**
   * Create a CRDT from a plain JavaScript object
   * @param json The JSON representation of the CRDT
   */
  static fromJSON<T>(json: any): CRDT<T> {
    throw new Error('fromJSON must be implemented by subclasses');
  }
  
  /**
   * Get the type of the CRDT
   */
  getType(): string {
    return this.type;
  }
  
  /**
   * Check if the CRDT is empty
   */
  isEmpty(): boolean {
    return this.value === null;
  }
  
  /**
   * Create a deep copy of the CRDT
   */
  clone(): CRDT<T> {
    return (this.constructor as any).fromJSON(this.toJSON());
  }
}

export interface ConflictResolution<T> {
  strategy: 'last-write-wins' | 'merge' | 'custom';
  resolve?: (existing: T, incoming: T) => T;
}
