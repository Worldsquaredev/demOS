// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2025-2026 Josef Sellers and demOS contributors
/**
 * QR scanning through the local DemosQrScanner module (modules/qr-scanner,
 * zxing-android-embedded, Apache-2.0). It replaced expo-camera, whose
 * barcode scanning bundled Google's proprietary ML Kit, which also reports
 * usage metrics to Google. Decoding happens on the device.
 */
import { requireOptionalNativeModule } from 'expo-modules-core';

type QrScannerModule = { scan(prompt: string): Promise<string | null> };

const native = requireOptionalNativeModule<QrScannerModule>('DemosQrScanner');

/** False in builds without the native module (Jest, Expo Go). */
export function qrScanAvailable(): boolean {
  return native !== null;
}

/** Opens the scanner. Resolves with the code text, or null if the person
 *  backed out, the camera permission was refused, or no code was read. */
export async function scanQrCode(prompt = 'Point the camera at the QR code on the other device'): Promise<string | null> {
  if (!native) throw new Error('scanner-unavailable');
  const text = await native.scan(prompt);
  return typeof text === 'string' && text.length > 0 ? text : null;
}
