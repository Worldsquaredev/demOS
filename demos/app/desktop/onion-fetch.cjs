// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2025-2026 Josef Sellers and demOS contributors
// ADR 084: requests to .onion addresses go through Tor's local SOCKS port.
// installOnionFetch() wraps the global fetch before the Next server loads,
// so every existing peer call (pull, push, peer exchange, forwarding)
// reaches onion addresses unchanged; other URLs use the original fetch.
const http = require('node:http');
const net = require('node:net');

const ONION_HOST = /^[a-z2-7]{56}\.onion$/;
const MIN_ONION_MS = 45_000;

/** SOCKS5 CONNECT to host:port through Tor (domain name resolved inside Tor). */
function socksConnect(socksPort, host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(socksPort, '127.0.0.1');
    const fail = (e) => { socket.destroy(); reject(e instanceof Error ? e : new Error(String(e))); };
    socket.setTimeout(timeoutMs, () => fail(new Error('Tor connection timed out')));
    let stage = 0;
    let buf = Buffer.alloc(0);
    socket.on('error', fail);
    socket.on('connect', () => socket.write(Buffer.from([5, 1, 0])));
    socket.on('data', function onData(chunk) {
      buf = Buffer.concat([buf, chunk]);
      if (stage === 0 && buf.length >= 2) {
        if (buf[0] !== 5 || buf[1] !== 0) return fail(new Error('Tor SOCKS refused'));
        buf = buf.subarray(2);
        stage = 1;
        const name = Buffer.from(host, 'ascii');
        socket.write(Buffer.concat([Buffer.from([5, 1, 0, 3, name.length]), name, Buffer.from([port >> 8, port & 0xff])]));
      }
      if (stage === 1 && buf.length >= 10) {
        if (buf[1] !== 0) return fail(new Error(`Tor could not reach the onion service (SOCKS ${buf[1]})`));
        socket.removeListener('data', onData);
        socket.setTimeout(0);
        resolve(socket);
      }
    });
  });
}

/** fetch() for an onion URL: one HTTP/1.1 request over a Tor circuit. */
async function onionFetch(socksPort, input, init = {}) {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const timeoutMs = 60_000;
  const socket = await socksConnect(socksPort, url.hostname, Number(url.port || 80), timeoutMs);
  const headers = {};
  new Headers(init.headers || (typeof input === 'string' ? undefined : input.headers)).forEach((v, k) => { headers[k] = v; });
  const body = init.body == null ? null : typeof init.body === 'string' ? init.body : Buffer.from(await new Response(init.body).arrayBuffer());
  if (body != null) headers['content-length'] = String(Buffer.byteLength(body));
  headers.host = url.host;
  headers.connection = 'close';
  return new Promise((resolve, reject) => {
    const req = http.request({
      createConnection: () => socket, method: (init.method || 'GET').toUpperCase(),
      host: url.hostname, port: url.port || 80, path: url.pathname + url.search, headers,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const out = new Headers();
        for (const [k, v] of Object.entries(res.headers)) if (v != null) out.set(k, Array.isArray(v) ? v.join(', ') : String(v));
        const status = res.statusCode || 502;
        const noBody = status === 204 || status === 304;
        resolve(new Response(noBody ? null : Buffer.concat(chunks), { status, headers: out }));
      });
      res.on('error', reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('Onion request timed out')));
    req.on('error', reject);
    // Callers' short deadlines (sized for the LAN) would cut off a first
    // Tor circuit; an abort only takes effect after MIN_ONION_MS.
    const signal = init.signal;
    if (signal) {
      const started = Date.now();
      const abort = () => setTimeout(() => req.destroy(new Error('aborted')), Math.max(0, MIN_ONION_MS - (Date.now() - started)));
      if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true });
    }
    if (body != null) req.write(body);
    req.end();
  });
}

function isOnionUrl(input) {
  try { return ONION_HOST.test(new URL(typeof input === 'string' ? input : input.url).hostname.toLowerCase()); } catch { return false; }
}

function installOnionFetch(socksPort) {
  const original = globalThis.fetch;
  if (original.__demosOnion) return;
  const wrapped = (input, init) => (isOnionUrl(input) ? onionFetch(socksPort, input, init) : original(input, init));
  wrapped.__demosOnion = true;
  globalThis.fetch = wrapped;
}

module.exports = { installOnionFetch, onionFetch, socksConnect, isOnionUrl };
