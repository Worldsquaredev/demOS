'use client';

import { useEffect, useState } from 'react';
import { DOWNLOADS, LATEST_RELEASE_URL, detectPlatform, type Platform } from '../../src/lib/downloads';
import { TEAM_ONLY_TESTING, TESTING_NOTICE } from '../../src/lib/site-facts';

export default function DownloadPage() {
  const [platform, setPlatform] = useState<Platform | null>(null);
  useEffect(() => { setPlatform(detectPlatform(navigator)); }, []);
  const mine = platform && platform !== 'other' ? DOWNLOADS[platform] : null;

  return (
    <div className="download-page">
      <h1 style={{ marginTop: 0 }}>Download demOS Beta</h1>
      {TEAM_ONLY_TESTING && <p className="callout callout-warning">{TESTING_NOTICE}</p>}
      {mine ? (
        <>
          <p className="muted">This looks like a {mine.label} device.</p>
          <a href={mine.url} className="btn btn-brand btn-lg">Download for {mine.label}</a>
        </>
      ) : platform === 'other' ? (
        <p className="muted">
          demOS is available for Windows and Android. There is no version for this system yet, but you can
          download either one below.
        </p>
      ) : null}

      <section className="section">
        <h2>All downloads</h2>
        <ul className="download-list">
          {Object.values(DOWNLOADS).map((d) => (
            <li key={d.file}>
              <a href={d.url}>{d.label}</a> <span className="muted">({d.file})</span>
            </li>
          ))}
        </ul>
        <p className="muted">
          Release notes and SHA-256 checksums are on the <a href={LATEST_RELEASE_URL}>release page</a>.
        </p>
      </section>

      <section className="section">
        <h2>Installing</h2>
        <ul className="download-list">
          <li>
            <strong>Windows:</strong> the installer is not code-signed yet, so Windows may show a SmartScreen
            warning. If you downloaded the file from this page or the release page, choose &quot;More
            info&quot;, then &quot;Run anyway&quot;. You can compare the file with its SHA-256 checksum on the
            release page first. Don&apos;t do this for a file from anywhere else.
          </li>
          <li>
            <strong>Android:</strong> open the downloaded file and allow your browser to install apps when
            Android asks.
          </li>
        </ul>
      </section>
    </div>
  );
}
