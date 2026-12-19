/**
 * Mobile Storage Implementation
 * 
 * This module provides a storage implementation for React Native
 * that mimics the API of the hybrid-storage module used in web.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { v4 as uuidv4 } from 'uuid';

// Storage item interface
interface StorageItem {
  data: any;
  timestamp: number;
  signature: string;
  publicKey: string;
  cid: string;
}

class MobileStorage {
  // Storage keys prefix
  private prefix = 'socra_mobile_storage:';
  
  /**
   * Store an item in AsyncStorage
   * 
   * @param item Item to store
   * @returns The stored item with generated CID
   */
  async put(item: Omit<StorageItem, 'cid'> & { cid?: string }): Promise<StorageItem> {
    try {
      // Generate CID if not provided
      const cid = item.cid || `mobile:${uuidv4()}`;
      
      // Create storage item
      const storageItem: StorageItem = {
        ...item,
        cid,
      };
      
      // Store by type and CID
      const typeKey = `${this.prefix}type:${item.data.type}`;
      const cidKey = `${this.prefix}cid:${cid}`;
      
      // Get existing type index or create new one
      let typeIndex: string[] = [];
      try {
        const existingTypeIndex = await AsyncStorage.getItem(typeKey);
        if (existingTypeIndex) {
          typeIndex = JSON.parse(existingTypeIndex);
        }
      } catch (error) {
        console.warn('Error reading type index:', error);
      }
      
      // Add CID to type index if not already present
      if (!typeIndex.includes(cid)) {
        typeIndex.push(cid);
        await AsyncStorage.setItem(typeKey, JSON.stringify(typeIndex));
      }
      
      // Store the item
      await AsyncStorage.setItem(cidKey, JSON.stringify(storageItem));
      
      return storageItem;
    } catch (error) {
      console.error('Error storing item:', error);
      throw error;
    }
  }
  
  /**
   * Get an item by CID
   * 
   * @param cid Content identifier
   * @returns The stored item or null if not found
   */
  async get(cid: string): Promise<StorageItem | null> {
    try {
      const cidKey = `${this.prefix}cid:${cid}`;
      const itemJson = await AsyncStorage.getItem(cidKey);
      
      if (!itemJson) {
        return null;
      }
      
      return JSON.parse(itemJson) as StorageItem;
    } catch (error) {
      console.error('Error getting item:', error);
      return null;
    }
  }
  
  /**
   * Query items by type
   * 
   * @param query Query parameters (currently only supports type)
   * @returns Array of matching items
   */
  async query(query: { type: string }): Promise<StorageItem[]> {
    try {
      const typeKey = `${this.prefix}type:${query.type}`;
      const typeIndexJson = await AsyncStorage.getItem(typeKey);
      
      if (!typeIndexJson) {
        return [];
      }
      
      const typeIndex = JSON.parse(typeIndexJson) as string[];
      const items: StorageItem[] = [];
      
      // Get all items by CID
      for (const cid of typeIndex) {
        const item = await this.get(cid);
        if (item) {
          items.push(item);
        }
      }
      
      return items;
    } catch (error) {
      console.error('Error querying items:', error);
      return [];
    }
  }
  
  /**
   * Delete an item by CID
   * 
   * @param cid Content identifier
   * @returns True if deleted, false otherwise
   */
  async delete(cid: string): Promise<boolean> {
    try {
      const cidKey = `${this.prefix}cid:${cid}`;
      
      // Get the item to determine its type
      const item = await this.get(cid);
      if (!item) {
        return false;
      }
      
      // Remove from type index
      const typeKey = `${this.prefix}type:${item.data.type}`;
      const typeIndexJson = await AsyncStorage.getItem(typeKey);
      
      if (typeIndexJson) {
        const typeIndex = JSON.parse(typeIndexJson) as string[];
        const updatedTypeIndex = typeIndex.filter(c => c !== cid);
        await AsyncStorage.setItem(typeKey, JSON.stringify(updatedTypeIndex));
      }
      
      // Delete the item
      await AsyncStorage.removeItem(cidKey);
      
      return true;
    } catch (error) {
      console.error('Error deleting item:', error);
      return false;
    }
  }
  
  /**
   * Clear all storage (use with caution)
   */
  async clear(): Promise<void> {
    try {
      const keys = await AsyncStorage.getAllKeys();
      const storageKeys = keys.filter(key => key.startsWith(this.prefix));
      await AsyncStorage.multiRemove(storageKeys);
    } catch (error) {
      console.error('Error clearing storage:', error);
      throw error;
    }
  }
}

// Export default instance
const mobileStorage = new MobileStorage();
export default mobileStorage;
