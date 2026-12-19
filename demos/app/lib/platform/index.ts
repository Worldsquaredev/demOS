/**
 * Platform detection utilities
 * This module provides functions to detect the current platform (desktop, web, mobile)
 */

/**
 * Check if the application is running in a Tauri environment
 * @returns {boolean} True if running in Tauri, false otherwise
 */
export const isTauri = (): boolean => {
  if (typeof window !== 'undefined') {
    // Check for Tauri-specific globals
    return window.__TAURI__ !== undefined || (window as any).__TAURI_METADATA__ !== undefined;
  }
  return false;
};

/**
 * Check if the application is running in a mobile environment
 * @returns {boolean} True if running on mobile, false otherwise
 */
export const isMobile = (): boolean => {
  if (typeof window !== 'undefined' && typeof navigator !== 'undefined') {
    const userAgent = navigator.userAgent || navigator.vendor || (window as any).opera;
    return /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(userAgent.toLowerCase());
  }
  return false;
};

/**
 * Check if the application is running in a web environment (not Tauri, not mobile)
 * @returns {boolean} True if running on web, false otherwise
 */
export const isWeb = (): boolean => {
  return !isTauri() && !isMobile();
};

/**
 * Get the current platform name
 * @returns {string} 'desktop', 'mobile', or 'web'
 */
export const getPlatform = (): 'desktop' | 'mobile' | 'web' => {
  if (isTauri()) return 'desktop';
  if (isMobile()) return 'mobile';
  return 'web';
};
