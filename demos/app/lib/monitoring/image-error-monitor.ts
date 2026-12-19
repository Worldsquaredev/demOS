/**
 * Image Error Monitoring Utility
 * 
 * This utility helps track and log image loading errors across the application.
 * It provides consistent error handling and reporting for image components.
 */

// Track error counts by component
type ErrorCountMap = {
  [componentName: string]: number;
};

// Global error tracking state
const errorCounts: ErrorCountMap = {};
let totalErrors = 0;
let isEnabled = true;

/**
 * Handle an image error with consistent logging and tracking
 * @param componentName The name of the component where the error occurred
 * @param src The image source that failed to load
 * @param element Optional DOM element reference for styling adjustments
 */
export function handleImageError(
  componentName: string, 
  src: string | undefined | null,
  element?: HTMLImageElement
): void {
  if (!isEnabled) return;
  
  // Increment error counts
  totalErrors++;
  errorCounts[componentName] = (errorCounts[componentName] || 0) + 1;
  
  // Log detailed error information
  console.group(`🖼️ Image Error in ${componentName}`);
  console.log(`Source: ${src || 'undefined/null'}`);
  console.log(`Total errors: ${totalErrors}`);
  console.log(`Component errors: ${errorCounts[componentName]}`);
  console.groupEnd();
  
  // Hide the broken image if element is provided
  if (element) {
    element.style.display = 'none';
  }
}

/**
 * Validate an image source URL
 * @param src The image source URL to validate
 * @returns boolean indicating if the source is valid
 */
export function isValidImageSrc(src: string | undefined | null): boolean {
  if (!src) return false;
  if (typeof src !== 'string') return false;
  if (src.trim() === '') return false;
  if (src.startsWith('ipfs://')) return false;
  return true;
}

/**
 * Get current error statistics
 * @returns Object containing error statistics
 */
export function getErrorStats() {
  return {
    totalErrors,
    errorCounts: { ...errorCounts },
    timestamp: new Date().toISOString()
  };
}

/**
 * Enable or disable error monitoring
 * @param enable Whether to enable monitoring
 */
export function setMonitoringEnabled(enable: boolean): void {
  isEnabled = enable;
}

/**
 * Reset error counters
 */
export function resetErrorStats(): void {
  totalErrors = 0;
  Object.keys(errorCounts).forEach(key => {
    errorCounts[key] = 0;
  });
}
