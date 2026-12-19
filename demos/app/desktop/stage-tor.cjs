// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2025-2026 Josef Sellers and demOS contributors
// ADR 084: stage Tor for Windows into the desktop runtime. The Tor Expert
// Bundle is fetched from the Tor Project's distribution server, checked
// against a pinned SHA-256 (the value in the Tor Project's signed
// sha256sums-signed-build.txt for this release), and only tor.exe and its
// license documents are staged. Nothing binary is committed to the repo.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const TOR_BUNDLE = {
  version: '16.0.4', // Tor Browser release; contains tor 0.4.9.18
  url: 'https://dist.torproject.org/torbrowser/16.0.4/tor-expert-bundle-windows-x86_64-16.0.4.tar.gz',
  sha256: 'a604c095282582fb7a466a47c945715f0ea148cbe8bbfe71a070970c702dbbd9',
};

async function stageTor({ target, cacheDir = path.join(os.tmpdir(), 'demos-tor-cache'), bundle = TOR_BUNDLE }) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const archive = path.join(cacheDir, path.basename(new URL(bundle.url).pathname));
  if (!fs.existsSync(archive)) {
    const res = await fetch(bundle.url);
    if (!res.ok) throw new Error(`Tor download failed: HTTP ${res.status}`);
    fs.writeFileSync(`${archive}.part`, Buffer.from(await res.arrayBuffer()));
    fs.renameSync(`${archive}.part`, archive);
  }
  const digest = crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
  if (digest !== bundle.sha256) {
    fs.rmSync(archive, { force: true });
    throw new Error(`Tor bundle checksum mismatch: ${digest}`);
  }
  const out = path.join(target, 'tor');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  // Windows' own tar (bsdtar): GNU tar from Git Bash reads "C:" as a remote host.
  const winTar = process.env.SystemRoot && path.join(process.env.SystemRoot, 'System32', 'tar.exe');
  const tar = winTar && fs.existsSync(winTar) ? winTar : 'tar';
  const r = spawnSync(tar, ['-xzf', archive, '-C', out, 'tor/tor.exe', 'docs'], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('Could not unpack the Tor bundle');
  fs.renameSync(path.join(out, 'tor', 'tor.exe'), path.join(out, 'tor.exe'));
  fs.rmSync(path.join(out, 'tor'), { recursive: true, force: true });
  fs.writeFileSync(path.join(out, 'SOURCE.txt'), [
    `Tor ${bundle.version} Expert Bundle for Windows x86_64 (tor 0.4.9.18).`,
    `Downloaded from ${bundle.url}`,
    `SHA-256 ${bundle.sha256} (Tor Project signed sha256sums).`,
    'This build of Tor is covered by the GNU General Public License v3; its',
    'corresponding source is published by the Tor Project at',
    'https://dist.torproject.org/ (tor-0.4.9.18.tar.gz) and mirrored with each',
    'demOS release. License texts: docs/ in this folder.',
  ].join('\n') + '\n');
  console.log(`Tor staged: ${path.join(out, 'tor.exe')}`);
}

module.exports = { stageTor, TOR_BUNDLE };
