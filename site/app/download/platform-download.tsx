'use client';

import { useEffect, useState } from 'react';
import { DOWNLOADS, detectPlatform, type Platform } from '../../src/lib/downloads';

export default function PlatformDownload() {
  const [platform, setPlatform] = useState<Platform | null>(null);
  useEffect(() => { setPlatform(detectPlatform(navigator)); }, []);
  if (!platform) return null;
  if (platform === 'other') {
    return <p className="muted">The demOS app is available for Windows and Android. See below for the separate Linux helper.</p>;
  }
  const mine = DOWNLOADS[platform];
  return (
    <>
      <p className="muted">This looks like a {mine.label} device.</p>
      <a href={mine.url} className="btn btn-brand btn-lg">Download for {mine.label}</a>
    </>
  );
}
