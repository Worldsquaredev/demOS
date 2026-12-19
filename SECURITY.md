# Security policy

demOS carries people's group decisions, so its weaknesses need to be found and fixed responsibly.
Thank you for helping.

## Reporting a vulnerability

**Please don't open a public issue, discussion or pull request for a vulnerability.**

- **Preferred:** GitHub private vulnerability reporting. On the repository, open the **Security**
  tab and choose **Report a vulnerability**.
- **Email:** demos.beta.team@gmail.com, with "Security" in the subject. Email isn't
  end-to-end encrypted, so for anything sensitive use the GitHub private report instead.

Please include the affected version (Settings → About), the platform, steps to reproduce, the
impact as you understand it, and whether you would like to be credited.

## What happens next

| Step | Target |
|---|---|
| Acknowledge your report | within 72 hours |
| First assessment and severity | within 7 days |
| Fix released | within 90 days, sooner for critical issues |
| Public advisory | after a fix is available, by agreement with you |

Advisories are published as GitHub Security Advisories, with a CVE where one applies. Reporters
are credited unless they ask not to be. There is no bug bounty.

The Security Response Team is described in `GOVERNANCE.md`. During the founding period it is the
Founding Steward and, once appointed, at least one Maintainer.

## Scope

Most important:

- **The update and share-kit path:** manifest signing and verification
  (`demos/lib/core/release/`), kit fetch and adoption, online updates, and installer hand-off.
- **Voting and poll cryptography:** anonymous ballots, blind tokens, sortition, and global polls.
- **Identity:** device accounts, key wrapping, backups, device linking and duty keys.
- **Peer authentication and sync:** record ingest and validation, rate limits, the LAN proxy
  (port 43180) and rendezvous.
- **Privacy:** anything that links a person to an anonymous response, or exposes private-group
  content.

Out of scope: lab and test data, issues that need an already-compromised device or OS account,
denial of service by flooding your own node, and missing hardening with no demonstrated impact.

## Safe harbor

We won't take action against good-faith research that:
- stays within this policy;
- uses only your own devices, accounts and nodes, or isolated test networks;
- doesn't access, change or keep other people's data, and doesn't disrupt other people's nodes;
- gives us reasonable time to fix the problem before you disclose it.

## Supported versions

During the alpha, only the latest release gets security fixes. The apps update themselves through
signed updates.

## Release-key compromise

Official updates are accepted only when the update manifest is signed by a key compiled into the
app (`RELEASE_PUBLIC_KEYS`, `demos/lib/core/release/manifest.ts`). The private key is held by the
Founding Steward and is never in this repository.

**The development key.** From 0.1.7, release builds trust only the release key, for online
updates and for nearby (LAN) share kits and updates alike. The development key
(`DEV_RELEASE_PUBLIC_KEYS`) is accepted only by development builds, and by lab desktop builds
staged with `DEMOS_ACCEPT_DEV_KITS=1`. Installed copies of 0.1.6 and earlier still accept
dev-signed nearby kits, which are labelled "Development signature" and need the user's
confirmation, until they update.

**What exists today:** rotation only. A release signed with the current key can ship a build that
trusts a new key. Once that build has reached users, later releases are signed with the new key
and the old key is removed. **There is no revocation mechanism yet.** A stolen key would be
trusted by every installed copy until users install a release that drops it. Every update still
needs the user's confirmation, and downgrades are refused.

If the key is compromised, the Steward will:
1. Stop publishing and publish an advisory on the official channels (repository, website, releases).
2. Ship, as fast as possible, a release that removes the compromised key and adds a new one.
3. Tell users to install updates only from that announced release until it has spread.

Planned before wider use: a signed key-revocation record that clients check, and multi-party
signing so no single key can push an update (`GOVERNANCE.md`, Phase 2).
