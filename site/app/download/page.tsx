import { DOWNLOADS, HELPER_DOWNLOAD, LATEST_RELEASE_URL } from '../../src/lib/downloads';
import { hasHelperDownload } from '../../src/lib/publication';
import { releaseData } from '../../src/lib/releases';
import { TEAM_ONLY_TESTING, TESTING_NOTICE } from '../../src/lib/site-facts';
import PlatformDownload from './platform-download';

export default function DownloadPage() {
  const { latest, preview } = releaseData();
  const helperAvailable = hasHelperDownload(latest.version) && !latest.draft;

  return (
    <div className="download-page">
      <h1 style={{ marginTop: 0 }}>Download demOS Beta</h1>
      {TEAM_ONLY_TESTING && <p className="callout callout-warning">{TESTING_NOTICE}</p>}
      <PlatformDownload />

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
      <section className="section" id="helper-node">
        <h2>Run a helper node</h2>
        <p>
          Run an optional helper on a 64-bit Linux PC (x86-64) or a Raspberry Pi with 64-bit Raspberry Pi OS.
          The helper gives reachable devices another way to exchange records and find one another. It has
          no desktop interface and doesn&apos;t need an account.
        </p>
        {!helperAvailable && !preview && <p className="muted">The helper bundle isn&apos;t in the current public release yet.</p>}
        <ol className="download-list">
          <li>
            <strong>Get the bundle.</strong> {helperAvailable
              ? <>Download <a href={HELPER_DOWNLOAD}>demos-linux-helper.tar.gz</a> and compare its SHA-256 checksum with the <a href={LATEST_RELEASE_URL}>release page</a>.</>
              : <>The download will be named <code>demos-linux-helper.tar.gz</code>. Check its SHA-256 checksum against the release page before using it.</>}
          </li>
          <li>
            <strong>Or copy it offline.</strong> In a demOS app that includes the bundle, open Settings →
            Network → Updates &amp; sharing. Choose <strong>Save helper bundle for offline sharing</strong> on Windows,
            or <strong>Share helper bundle offline</strong> on Android. Copy it to the Linux device by USB or
            local file transfer. Only run a bundle from an official release or a trusted demOS app.
          </li>
          <li>
            <strong>Unpack and start.</strong> The bundle contains Node.js and the dependencies, so you don&apos;t
            need to install anything from the internet.
            <pre style={{ overflowX: 'auto' }}>{'tar -xzf demos-linux-helper.tar.gz\ncd demos-linux-helper\nsh run-helper.sh --data-dir "$HOME/.local/share/demos-helper"'}</pre>
            On the Linux device, run <code>curl --fail 127.0.0.1:43281/health</code> to check it&apos;s running.
          </li>
          <li>
            <strong>Start automatically (optional).</strong> If your Linux system uses systemd, stop the
            manual process with Ctrl+C and run <code>sudo sh install-helper.sh</code> from the unpacked folder.
            Check it with <code>systemctl status demos-helper</code>. See the bundled README for network setup and options.
          </li>
        </ol>
      </section>
    </div>
  );
}
