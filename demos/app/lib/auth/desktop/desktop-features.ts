/**
 * Desktop-Specific Wallet Features
 * 
 * This module provides desktop-specific wallet features such as:
 * - Local key storage
 * - System notifications
 * - Keyboard shortcuts
 * - System tray integration
 */

import { Store } from '@tauri-apps/plugin-store';
import { sendNotification } from '@tauri-apps/plugin-notification';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';
import { register, unregister } from '@tauri-apps/plugin-global-shortcut';
import { platform } from '@tauri-apps/plugin-os';

// Lazily-loaded Tauri store for non-secure key storage.
let storeInstance: Store | null = null;
const getStore = async (): Promise<Store> => {
  if (!storeInstance) {
    storeInstance = await Store.load('wallet-features.json');
  }
  return storeInstance;
};

// Types
export interface KeyStorageOptions {
  secure?: boolean;
  namespace?: string;
}

export interface NotificationOptions {
  title: string;
  body: string;
  icon?: string;
  onClick?: () => void;
}

export interface KeyboardShortcutOptions {
  shortcut: string;
  handler: () => void;
}

/**
 * Desktop Wallet Features Service
 * 
 * Provides desktop-specific features for wallet authentication
 */
export class DesktopWalletFeatures {
  private keyStorageNamespace: string = 'wallet-keys';
  private registeredShortcuts: string[] = [];
  
  /**
   * Initialize desktop features
   */
  public async initialize(): Promise<void> {
    try {
      // Check if system tray is available
      const hasTray = await this.checkSystemTraySupport();
      
      if (hasTray) {
        await this.setupSystemTray();
      }
    } catch (error) {
      console.error('Failed to initialize desktop features:', error);
    }
  }
  
  /**
   * Store a key securely
   * @param key Key name
   * @param value Key value
   * @param options Storage options
   */
  public async storeKey(key: string, value: string, options?: KeyStorageOptions): Promise<void> {
    try {
      const namespace = options?.namespace || this.keyStorageNamespace;
      const storageKey = `${namespace}:${key}`;
      
      if (options?.secure) {
        // Use secure storage if available
        await invoke('plugin:secure-storage|set', {
          key: storageKey,
          value: value
        });
      } else {
        // Use regular storage
        const store = await getStore();
        await store.set(storageKey, value);
      }
    } catch (error) {
      console.error('Failed to store key:', error);
      throw error;
    }
  }
  
  /**
   * Retrieve a stored key
   * @param key Key name
   * @param options Storage options
   * @returns Key value
   */
  public async getKey(key: string, options?: KeyStorageOptions): Promise<string | null> {
    try {
      const namespace = options?.namespace || this.keyStorageNamespace;
      const storageKey = `${namespace}:${key}`;
      
      if (options?.secure) {
        // Use secure storage if available
        return await invoke('plugin:secure-storage|get', {
          key: storageKey
        });
      } else {
        // Use regular storage
        const store = await getStore();
        return (await store.get<string>(storageKey)) ?? null;
      }
    } catch (error) {
      console.error('Failed to get key:', error);
      return null;
    }
  }
  
  /**
   * Delete a stored key
   * @param key Key name
   * @param options Storage options
   */
  public async deleteKey(key: string, options?: KeyStorageOptions): Promise<void> {
    try {
      const namespace = options?.namespace || this.keyStorageNamespace;
      const storageKey = `${namespace}:${key}`;
      
      if (options?.secure) {
        // Use secure storage if available
        await invoke('plugin:secure-storage|delete', {
          key: storageKey
        });
      } else {
        // Use regular storage
        const store = await getStore();
        await store.delete(storageKey);
      }
    } catch (error) {
      console.error('Failed to delete key:', error);
      throw error;
    }
  }
  
  /**
   * Show a system notification
   * @param options Notification options
   */
  public async showNotification(options: NotificationOptions): Promise<void> {
    try {
      await sendNotification({
        title: options.title,
        body: options.body,
        icon: options.icon,
      });
      
      // Handle click event if provided
      if (options.onClick) {
        // Note: This is a simplified implementation
        // In a real app, we would need to handle notification click events
        // through the Tauri notification API
      }
    } catch (error) {
      console.error('Failed to show notification:', error);
    }
  }
  
  /**
   * Register a keyboard shortcut
   * @param options Keyboard shortcut options
   */
  public async registerShortcut(options: KeyboardShortcutOptions): Promise<void> {
    try {
      await register(options.shortcut, options.handler);
      this.registeredShortcuts.push(options.shortcut);
    } catch (error) {
      console.error('Failed to register shortcut:', error);
      throw error;
    }
  }
  
  /**
   * Unregister a keyboard shortcut
   * @param shortcut Shortcut to unregister
   */
  public async unregisterShortcut(shortcut: string): Promise<void> {
    try {
      await unregister(shortcut);
      this.registeredShortcuts = this.registeredShortcuts.filter(s => s !== shortcut);
    } catch (error) {
      console.error('Failed to unregister shortcut:', error);
      throw error;
    }
  }
  
  /**
   * Unregister all keyboard shortcuts
   */
  public async unregisterAllShortcuts(): Promise<void> {
    try {
      for (const shortcut of this.registeredShortcuts) {
        await unregister(shortcut);
      }
      this.registeredShortcuts = [];
    } catch (error) {
      console.error('Failed to unregister all shortcuts:', error);
      throw error;
    }
  }
  
  /**
   * Check if system tray is supported
   */
  private async checkSystemTraySupport(): Promise<boolean> {
    try {
      const currentPlatform = platform();
      // System tray is supported on Windows, macOS, and Linux
      return ['windows', 'macos', 'linux'].includes(currentPlatform);
    } catch (error) {
      console.error('Failed to check system tray support:', error);
      return false;
    }
  }
  
  /**
   * Set up system tray
   */
  private async setupSystemTray(): Promise<void> {
    try {
      // This requires the Tauri system-tray plugin
      // https://github.com/tauri-apps/tauri-plugin-system-tray
      await invoke('plugin:system-tray|create', {
        icon: 'icon.png',
        menuItems: [
          {
            id: 'connect',
            text: 'Connect Wallet'
          },
          {
            id: 'disconnect',
            text: 'Disconnect Wallet'
          },
          {
            id: 'separator',
            text: '-'
          },
          {
            id: 'quit',
            text: 'Quit'
          }
        ]
      });
      
      // Listen for tray events
      await invoke('plugin:system-tray|on_menu_event', {
        handler: (event: { id: string }) => {
          switch (event.id) {
            case 'connect':
              // Handle connect
              break;
            case 'disconnect':
              // Handle disconnect
              break;
            case 'quit':
              getCurrentWindow().close();
              break;
          }
        }
      });
    } catch (error) {
      console.error('Failed to set up system tray:', error);
    }
  }
}

// Export singleton instance
export const desktopWalletFeatures = new DesktopWalletFeatures();

export default desktopWalletFeatures;
