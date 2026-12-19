'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { DOWNLOADS, detectPlatform, type Platform } from '../lib/downloads';

/** Downloads the build for this visitor's OS (Windows or Android); on any
 *  other system, and before detection runs, it opens /download instead. */
export function DownloadButton({ className = 'btn btn-brand btn-lg', label = 'Download Beta', onClick }: {
  className?: string; label?: string; onClick?: () => void;
}) {
  const [platform, setPlatform] = useState<Platform>('other');
  useEffect(() => { setPlatform(detectPlatform(navigator)); }, []);
  if (platform === 'other') {
    return <Link href="/download" className={className} onClick={onClick}>{label}</Link>;
  }
  const d = DOWNLOADS[platform];
  return (
    <a href={d.url} className={className} onClick={onClick} title={`Download demOS for ${d.label}`}>
      {label}
    </a>
  );
}
