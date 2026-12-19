// Ambient declarations for Tauri-injected globals.
// Tauri injects __TAURI__ (v2) and __TAURI_IPC__ (v1) into the webview window
// at runtime; platform-detection code checks for their presence.

interface Window {
  /** Present when running inside a Tauri v1 webview. */
  __TAURI_IPC__?: unknown;
  /** Present when running inside a Tauri v2 webview. */
  __TAURI__?: unknown;
}
