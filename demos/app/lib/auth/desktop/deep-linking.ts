/**
 * Desktop Wallet Deep Linking
 * 
 * This module provides functionality for deep linking with desktop wallet applications.
 * It handles URL scheme registration, launching external wallet apps, and processing
 * callback URLs when the wallet app returns control to our application.
 */

import { open } from '@tauri-apps/plugin-shell';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { platform } from '@tauri-apps/plugin-os';

// Types
export interface DeepLinkOptions {
  scheme: string;
  host?: string;
  path?: string;
  parameters?: Record<string, string>;
}

export interface DeepLinkCallbackHandler {
  (url: string): void;
}

/**
 * Deep Linking Service for Desktop Wallet Applications
 */
export class DesktopWalletDeepLinking {
  private callbackHandlers: Map<string, DeepLinkCallbackHandler> = new Map();
  private customProtocol: string = 'demOS';
  private isListening: boolean = false;
  
  /**
   * Initialize deep linking
   * Sets up event listeners for deep link callbacks
   */
  public async initialize(): Promise<void> {
    if (this.isListening) return;
    
    try {
      // Listen for deep link events from Tauri
      await listen('deep-link', (event) => {
        const url = event.payload as string;
        this.handleDeepLinkCallback(url);
      });
      
      // Register custom protocol with OS (requires Tauri plugin)
      await this.registerProtocolHandler();
      
      this.isListening = true;
      console.log('Deep linking initialized');
    } catch (error) {
      console.error('Failed to initialize deep linking:', error);
      throw error;
    }
  }
  
  /**
   * Register protocol handler with the operating system
   * This allows our app to be launched when a URL with our custom protocol is clicked
   */
  private async registerProtocolHandler(): Promise<void> {
    try {
      // This requires the Tauri protocol-handler plugin to be installed
      // https://github.com/tauri-apps/tauri-plugin-deep-link
      await invoke('plugin:deep-link|register', { 
        protocol: this.customProtocol 
      });
    } catch (error) {
      console.error('Failed to register protocol handler:', error);
      throw error;
    }
  }
  
  /**
   * Open a wallet app using deep linking
   * @param options Deep link options
   * @returns Promise that resolves when the link is opened
   */
  public async openWalletApp(options: DeepLinkOptions): Promise<void> {
    try {
      const url = this.buildDeepLinkUrl(options);
      await open(url);
    } catch (error) {
      console.error('Failed to open wallet app:', error);
      throw error;
    }
  }
  
  /**
   * Build a deep link URL from options
   * @param options Deep link options
   * @returns Deep link URL
   */
  private buildDeepLinkUrl(options: DeepLinkOptions): string {
    const { scheme, host = '', path = '', parameters = {} } = options;
    
    // Build base URL
    let url = `${scheme}://${host}${path}`;
    
    // Add parameters as query string
    const queryParams = Object.entries(parameters)
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
      .join('&');
    
    if (queryParams) {
      url += `?${queryParams}`;
    }
    
    return url;
  }
  
  /**
   * Register a callback handler for deep link callbacks
   * @param action Action identifier
   * @param handler Callback handler function
   */
  public registerCallbackHandler(action: string, handler: DeepLinkCallbackHandler): void {
    this.callbackHandlers.set(action, handler);
  }
  
  /**
   * Unregister a callback handler
   * @param action Action identifier
   */
  public unregisterCallbackHandler(action: string): void {
    this.callbackHandlers.delete(action);
  }
  
  /**
   * Handle deep link callback
   * @param url Callback URL
   */
  private handleDeepLinkCallback(url: string): void {
    try {
      // Parse URL to extract action and parameters
      const parsedUrl = new URL(url);
      const action = parsedUrl.pathname.split('/').pop() || '';
      
      // Find and call the appropriate handler
      const handler = this.callbackHandlers.get(action);
      
      if (handler) {
        handler(url);
      } else {
        console.warn(`No handler registered for action: ${action}`);
      }
    } catch (error) {
      console.error('Failed to handle deep link callback:', error);
    }
  }
  
  /**
   * Generate a callback URL for wallet apps to return to our application
   * @param action Action identifier
   * @param parameters Additional parameters
   * @returns Callback URL
   */
  public generateCallbackUrl(action: string, parameters: Record<string, string> = {}): string {
    return this.buildDeepLinkUrl({
      scheme: this.customProtocol,
      path: `/${action}`,
      parameters
    });
  }
  
  /**
   * Check if deep linking is supported on the current platform
   * @returns Promise that resolves to true if deep linking is supported
   */
  public async isSupported(): Promise<boolean> {
    try {
      const currentPlatform = platform();
      // Deep linking is supported on Windows, macOS, and Linux
      return ['windows', 'macos', 'linux'].includes(currentPlatform);
    } catch (error) {
      console.error('Failed to check platform support:', error);
      return false;
    }
  }
}

// Export singleton instance
export const desktopWalletDeepLinking = new DesktopWalletDeepLinking();

export default desktopWalletDeepLinking;
