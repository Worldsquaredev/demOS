// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2025-2026 Josef Sellers and demOS contributors
package expo.modules.qrscanner

import com.journeyapps.barcodescanner.ScanIntentResult
import com.journeyapps.barcodescanner.ScanOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Opens a full-screen QR scanner (zxing-android-embedded) and resolves with
 * the decoded text, or null when the person backs out or the camera is
 * unavailable. Everything runs on the device; nothing is sent anywhere.
 * The library asks for the camera permission itself.
 */
class QrScannerModule : Module() {
  private var pending: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("DemosQrScanner")

    AsyncFunction("scan") { prompt: String, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("E_NO_ACTIVITY", "demOS is not in the foreground", null)
        return@AsyncFunction
      }
      if (pending != null) {
        promise.reject("E_BUSY", "A scan is already open", null)
        return@AsyncFunction
      }
      pending = promise
      val options = ScanOptions()
        .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
        .setPrompt(prompt)
        .setBeepEnabled(false)
        .setOrientationLocked(false)
      activity.startActivityForResult(options.createScanIntent(activity), REQUEST_CODE)
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode != REQUEST_CODE) return@OnActivityResult
      val promise = pending ?: return@OnActivityResult
      pending = null
      // Backing out of the scanner gives no contents (a null Java String).
      // Typed as String? so Kotlin passes null on instead of throwing a
      // NullPointerException that would crash demOS (found on the lab
      // emulator, 2026-12-17).
      val contents: String? = ScanIntentResult.parseActivityResult(payload.resultCode, payload.data).contents
      promise.resolve(contents as Any?)
    }
  }

  companion object {
    private const val REQUEST_CODE = 0x5143 // "QC"
  }
}
