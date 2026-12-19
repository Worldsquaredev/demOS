/**
 * The address a peer actually dialled. Peer signatures (peer-auth) and
 * response proofs (DHT, discovery) cover the request's origin and path, so
 * both sides must agree on it. Behind the LAN proxy the Host header is
 * preserved and the request arrives as plain http. Behind the entry node's
 * HTTPS proxy it also arrives as plain http, but the peer dialled
 * https://<public name>: when the Host header names this node's configured
 * public origin (DEMOS_PEER_CONTACT_ORIGIN), that origin is the one dialled.
 * Forwarded headers are never trusted; only the node's own configuration is.
 */
import { offeredContactOrigin } from './contact-sharing';

const hostOf = (u: URL) => `${u.hostname}:${u.port || (u.protocol === 'https:' ? '443' : '80')}`.toLowerCase();

export function externalUrl(request: Request): URL {
  const url = new URL(request.url);
  const host = request.headers.get('host');
  if (!host) return url;
  const incoming = new URL(`${url.protocol}//${host}`);
  if (incoming.username || incoming.password || incoming.pathname !== '/' || incoming.search || incoming.hash) {
    throw new Error('Invalid peer host');
  }
  const contact = offeredContactOrigin();
  if (contact) {
    const pub = new URL(contact);
    // A Host with no port names the public origin's default port.
    const asDialled = new URL(`${pub.protocol}//${host}`);
    if (hostOf(asDialled) === hostOf(pub)) {
      const out = new URL(pub.origin);
      out.pathname = url.pathname;
      out.search = url.search;
      return out;
    }
  }
  url.hostname = incoming.hostname;
  url.port = incoming.port;
  return url;
}
