/**
 * Platform detection utilities
 */

/**
 * Get the current platform
 * @returns Platform name (web, mobile, desktop)
 */
export function getPlatform(): string {
  // Check if we're in a browser environment
  const isBrowser = typeof window !== 'undefined';
  
  if (!isBrowser) {
    // Server-side rendering
    return 'server';
  }
  
  // Check for React Native
  const isReactNative = typeof navigator !== 'undefined' && navigator.product === 'ReactNative';
  
  if (isReactNative) {
    return 'mobile';
  }
  
  // Check for Tauri
  const isTauri = typeof window !== 'undefined' && 'window' in globalThis && 
    // @ts-ignore - Tauri specific property
    typeof window.__TAURI_IPC__ !== 'undefined';
  
  if (isTauri) {
    return 'desktop';
  }
  
  // Default to web
  return 'web';
}

/**
 * Check if the current platform is web
 */
export function isWeb(): boolean {
  return getPlatform() === 'web';
}

/**
 * Check if the current platform is mobile
 */
export function isMobile(): boolean {
  return getPlatform() === 'mobile';
}

/**
 * Check if the current platform is desktop
 */
export function isDesktop(): boolean {
  return getPlatform() === 'desktop';
}

/**
 * Check if the current platform is server
 */
export function isServer(): boolean {
  return getPlatform() === 'server';
}

export default {
  getPlatform,
  isWeb,
  isMobile,
  isDesktop,
  isServer
};
