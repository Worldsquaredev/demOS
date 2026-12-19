# Planet-scale architecture (draft ADR 048, PROPOSED)

Status: **PROPOSED, deferred by the owner on 2026-12-02.** The architecture work is paused.
Nothing here is built, and none of the "open decisions" below has been taken. The team alpha
continues on the current design: full replication, where every device holds and verifies all
shared data. Resume from this document when the owner reopens it. Written 2026-12-02.

## Owner intent (recorded 2026-12-02, for when the work resumes)

- **Scale:** the system must be able to serve the entire human population and keep growing with it.
- **Approach:** the owner prefers sharding (each device holds and checks only its share, with
  checkable totals) over light clients that rely on desktops, signed checkpoints, or volume
  reduction alone.
- **Phones only must work.** The owner doesn't expect other device types to be a meaningful share
  of clients.
- **Helpers:** desktop installs, and Raspberry Pi-class machines, are optional helpers. They should
  be used where useful, but resilience must not depend on them. A headless node build for Linux on
  ARM is therefore expected.
- **iOS** is in scope for the design, with no date for building it.
- **Coverage:** the design covers all shared data, not only global polls.
- **Timing:** the owner first wanted the alpha to start on this foundation, then deferred the
  work. Revisit the question of building it before or after the alpha when it resumes.

## Goal and constraints (owner, 2026-12-02)

- The network must work for the whole human population and keep working as it grows.
- **Phones first.** It must function with phones only. Desktop installs and small always-on
  machines (Raspberry Pi class) are optional **helpers**: they add capacity and reachability,
  hold no authority, and nothing depends on them.
- **iOS is in scope for the design**, even though it isn't built yet. The design must fit iOS
  limits.
- Build the foundation **now, starting in the alpha**, rather than retrofitting it later.
- This covers **all shared data**, not only global polls.

## The problem today

Every device pulls every public record from up to three peers (flood replication). Every device
also verifies every global-poll answer. That means per-device work grows with the population:

| People | Poll answers (20 polls, no changes) | Desktop verify (~50 ms) | Phone verify, app open (~1 s) |
|---|---|---|---|
| 10⁴ | 2×10⁵ | ~3 h | ~2.3 days |
| 10⁶ | 2×10⁷ | ~12 days | ~8 months |
| 10⁹ | 2×10¹⁰ | ~30 years | — |

Storage and bandwidth grow the same way. ADR 013 already asked for an "assigned verification
share" and a "self-healing replication target". Today only part of that exists: the D31 share
index for foreign public records. It still downloads everything first.

## Core idea

Each device stores and checks only **its share** of the shared data. Each share is held by
**k devices** chosen by the protocol. Anything can be fetched by key. Counts are published as
**checkable totals** that anyone can trace back to the underlying records.

Per-device work is then about **k × (records per person)**. That's roughly constant, because
devices grow with people.

## 1. Data placement by type

All placement uses one key space. Each item has a **placement key**, and its holders are the k
nodes closest to that key (§3).

| Data | Placement key | Always also held by |
|---|---|---|
| Global-poll answer | H(pollId ‖ tag) | — (the answerer never serves it: unlinkability) |
| Public record (proposal, comment, profile, …) | H(cid), or H(record id) for versioned records | its author's devices; anyone who pins it |
| Account spine (sigchain, account review, removal, purge) | H(accountId) | the account's own devices |
| Community data | inside the community: members only | all members of small communities; large communities shard among members using the same rules |
| Private / encrypted | none — never placed with strangers | the owner's devices, or the community's members |
| Checkable totals (§5) | H(pollId ‖ level ‖ index) | — |

**Why polls shard by (poll, tag), not by record:** all of one person's answers to one poll carry
the same linkability tag, and the highest signed `seq` wins. Placing by H(pollId ‖ tag) puts every
version of a person's answer on the same holders. "One stored answer per person per poll" is then
a local check, exactly as today.

## 2. Transport: phones that can't accept connections

Most phones sit behind carrier NAT or firewalls. Measured numbers, mostly from desktop IPFS peers
rather than phones:
- about **91%** of peers are behind NAT;
- coordinated hole punching succeeds about **70%** of the time overall: about 83% for
  port-restricted cone NAT, and about 40% even for symmetric NAT;
- 97% of successful punches land on the first attempt, with a median of about 0.9 s (ProbeLab,
  2026; Trautwein et al., IMC '26).

Iroh reports about 9 in 10 networks allowing a direct connection, with a relay fallback.

Design:
- **QUIC** connections, dialled by public key. Path selection is iroh-style: try direct, hole
  punch, then fall back to a relay.
- **Relays and rendezvous** are any reachable node: helpers, and phones on home Wi-Fi or open IPv6.
  Relays are blind: end-to-end encrypted and never trusted. This extends ADR 012's "relaying
  through reachable nodes".
- **Unreachable phones still contribute.** They make outbound connections to fetch their
  assignments and serve through relays.
- **Local first:** LAN discovery (today's UDP announce), plus Bluetooth / Wi-Fi Direct proximity
  transports later (as in Berty/Wesh), so nearby phones work with no internet at all.
- **Open measurement gap:** phone-on-cellular hole-punch rates aren't well published. The alpha
  must measure them (§9).

## 3. Routing: a DHT built for churn and Sybils

- **Kademlia** (XOR distance, k-buckets, parallel lookups). Studies of DHTs on mobile networks
  rank Kademlia among the best under high churn and low bandwidth.
- **Node IDs can't be chosen freely.** IDs derive from the device key, plus a cost: an
  S/Kademlia-style puzzle, or a rate-limited registration tied to the account's sigchain. This
  stops attackers from placing nodes next to a target key (eclipse attacks).
- **Placement rotates by epoch.** Holders of key K are the nodes closest to H(K ‖ epoch). An
  attacker can't camp on a shard, and holders change slowly enough to repair.
- **Disjoint parallel lookups** (S/Kademlia): a lookup succeeds unless every path is adversarial.
- **Radius-based storage** (Ethereum Portal Network): each node declares how much it will hold.
  Helpers declare a large radius, phones a small one. Nodes store the content closest to their ID,
  within that radius.
- **Provable data only:** every stored item is self-certifying (a CID or a signature), so the DHT
  can't be filled with junk. This matches Portal's design rule and our signed records.

## 4. Sync: reconcile shards, don't flood

- **Holders of the same shard reconcile** using range-based set reconciliation (Negentropy, as in
  Nostr NIP-77, proven on tens of millions of records). Bandwidth is proportional to the
  difference, not the set size.
- **Fetch by key on demand:** dependencies such as a sigchain link or a community key are looked
  up by placement key. This replaces "pull everything and hope it arrives".
- **Community scope:** members reconcile community data among themselves. Willow's partial sync
  with capabilities is a useful model for access-controlled areas of interest.
- **Own devices:** full reconciliation of the account's own data, as today.
- **Durability:**
  - the **replication target is k**, with repair: when a holder disappears for longer than a
    grace period, the others recruit the next-closest node (ADR 013's self-healing target);
  - erasure coding (as in Codex) is an option for large public blobs, not for small records.

## 5. Checkable totals (results anyone can verify)

For each poll, every shard's holders publish a signed **shard summary**: per-option counts (ranked
points for ranked polls), the number of answers, and a Merkle root over the accepted answers sorted
by tag.

- **Agreement:** a summary counts once a quorum of the shard's k holders sign the same root. If
  holders disagree, anyone can fetch the shard and recompute.
- **Aggregation tree:**
  - any node combines child summaries into a parent, using a Merkle **sum** tree, so each parent
    commits to its children's counts;
  - with fan-out 16 and about 1,000 answers per leaf, 10⁹ people need about 10⁶ leaves per poll,
    which is a tree depth of about 5;
  - a phone checks a total by fetching the root from several independent nodes and spot-checking
    random paths down to leaf summaries and answers.
- **Fraud proofs:**
  - an included answer that fails verification is provable by anyone, with the answer plus its
    Merkle path;
  - a wrong count is provable from the shard's data.
- **Omission (the hard case) — each answerer audits their own answer:**
  - the answerer's device checks, through the 2-hop relay so its IP isn't linked to its tag, that
    its answer appears under the shard root;
  - if it's missing, the device re-publishes the answer. Anyone can verify it, which proves the
    omission.
  - This keeps the "the origin device never serves its answer" rule, because re-publishing goes
    through the relay.
- **Data availability:** a summary whose answers can't be fetched isn't accepted. Sampling random
  leaves (as in data-availability sampling) makes withholding detectable.

The same structure serves any public count: community poll results, and election totals after
M4b's tally (as an extra layer, not a replacement).

## 6. Signature scheme agility, and the ZK path

- Answers gain a `scheme` field (today `lsag-secp256k1-v1`). Verifiers dispatch on it. The shard
  key stays H(pollId ‖ tag); with ZK, the tag is the nullifier.
- **The problem at scale with the current ring scheme:**
  - verifying needs the 16 ring members' poll keys. At 10⁹ people nobody can hold them all, so
    every verify would mean fetching keys;
  - 16 out of 10⁹ is a weak anonymity set.
- **Target scheme: zero-knowledge set membership** (Semaphore-style).
  - **How it works:** a proof shows "I own one key in the registry with root R" plus a per-poll
    nullifier. It's checked in milliseconds against R alone, and the anonymity set is everyone
    registered.
  - **Measured proving:** about 143 ms on an iPhone 16 Pro and about 166 ms on a Samsung S23 Ultra
    (Semaphore-32, rapidsnark, via mopro), supporting groups up to 2³².
  - **Costs:**
    - Groth16 needs a trusted setup; Semaphore reuses the PSE ceremony. PLONK and Halo2 avoid a
      per-circuit setup but are slower on phones today.
    - The registry root itself must be a checkable, sharded, append-only structure: a lean
      incremental Merkle tree, as in Vocdoni/DAVINCI's census, with roots checkpointed like §5.
    - It needs a new human crypto review.
- **Precedent:** Vocdoni's DAVINCI protocol uses ZK census proofs, batched state transitions with
  one validity proof per batch, and permissionless sequencers. It's the closest existing design
  for verifiable voting at scale. Its batch proofs are a possible later replacement for §5's
  fraud-proof model.

## 7. Device classes

| Class | Role | Limits the design must respect |
|---|---|---|
| Android phone | full participant: small radius, holds shards, relays when reachable | dataSync service about 6 h per 24 h on Android 15+; OEM battery killers |
| iOS phone | full participant in short sessions | no background server; BGProcessingTask about 5 min, opportunistic, often only while charging; BGAppRefresh about 30 s; push wake-ups need Apple's APNs, so the design must not require push |
| Helper (desktop, Raspberry Pi, server) | large radius, relay and rendezvous, extra replicas, aggregation | optional; no authority; needs a headless node build for Linux on ARM |

**Rules that follow from this:**
- No phone is ever required to be reachable or online at a particular time.
- A device's share of the work must fit in short foreground or charging sessions.
- Holder selection favours devices with observed uptime, measured by several peers so it can't be
  self-reported.
- k is higher than desktop-only systems would need. Start at **k = 20** and tune in the simulator.

## 8. Per-device cost estimate (phones only, k = 20)

Assumptions:
- about 1.2 devices per person;
- 20 global polls with an average of 1 change, so 40 answers per person;
- about 50 public records per person per year;
- an answer is about 2 KB with N=16 LSAG, about 1 KB with ZK.

| People | Answers held per phone | One-time verify (LSAG / ZK) | Public records held per phone per year | DHT lookup hops |
|---|---|---|---|---|
| 10⁴ | ~670 | ~11 min / ~3 s | ~830 | ~13 |
| 10⁶ | ~670 | ~11 min / ~3 s | ~830 | ~20 |
| 10⁹ | ~670 | ~11 min / ~3 s | ~830 | ~30 |

Storage per phone is a few MB per year. The per-device numbers stay flat; only lookup hops grow
(logarithmically). A cache of known nodes cuts real lookups well below the worst case.

## 9. Building it in the alpha

The team alpha (about 10 phones) can't exercise scale: with k = 20 every device holds every shard.
The code runs but isn't stressed. So the build runs two tracks:

**Track A — real devices (alpha):**
1. **Measurement** (opt-in, local, aggregate only): NAT type, reachability, uptime, and
   hole-punch success, on phones on Wi-Fi and cellular. These numbers drive k, the relay strategy
   and timeouts.
2. **Transport:** QUIC, dial-by-key, hole punching, blind relays; plus a headless helper build
   (Linux x64/ARM64, Raspberry Pi).
3. **DHT and placement:** node IDs, epoch rotation, radius storage, fetch-by-key, repair. Public
   records and the account spine move to placement. Community and own-device scopes keep
   reconciling as now.
4. **Shard reconciliation** (Negentropy-style) replaces the flood pull.
5. **Global-poll sharding:** shard summaries, the aggregation tree, self-audit and fraud proofs.
   At alpha scale, totals still match today's full count, which is a built-in cross-check.
6. **ZK membership scheme,** behind the `scheme` field, after a human crypto review.

**Track B — simulator (from the start):** a deterministic network simulator running the real node
logic, from 10⁴ up to 10⁶ simulated nodes (10⁹ by sampling). It models churn (iOS and Android
sleep patterns), NAT classes using Track A's measured rates, adversaries (Sybil, eclipse,
withholding, lying summaries), and links that are lossy or offline.

**Done when:** totals are correct and complete, repair keeps every shard at ≥ k/2 live holders,
and per-device work stays flat across scales.

Steps 2–5 replace the current sync and global-poll storage. The alpha's success criteria should
include "today's behaviour, now over the new layer".

## 10. Out of scope here (explicitly)

- **One person, one account (Sybil resistance / proof of personhood).** Sharding makes checking
  scale; it doesn't stop one person registering many accounts. At population scale this matters
  more than verification cost, and needs its own decision. Candidates include social-graph
  vouching (BrightID-style), in-person ceremonies, and government-ID ZK proofs (Anon Aadhaar-style).
  Global results keep the Sybil notice (ADR 019) until then.
- **Rate limiting at scale.** RLN (rate-limiting nullifiers), as used by Waku, is a strong
  candidate. It rides on the same ZK membership registry as §6.
- **Incentives** for helpers: none planned; helpers are volunteers.

## Open decisions for the owner

1. Accept this direction (ADR 048) and the two-track build, knowing it delays the team alpha
   go/no-go.
2. **k = 20** as the starting replication target (tuned by the simulator).
3. **Opt-in measurement** in alpha builds (NAT type, uptime, punch success; no content, no
   identifiers leave the device except as aggregates).
4. **Helpers:** ship a built-in list of known helper addresses as bootstrap and rendezvous
   (ADR 012 already allows a starting list). The network must still form without them.
5. **Plan to move global polls to ZK membership** (§6), with a new crypto review.
6. **Node-ID cost:** a computational puzzle, or rate-limited registration tied to the account.

## Sources

- ProbeLab, "Can libp2p punch through NATs?" (2026), and the DCUtR final report.
  Trautwein et al., IMC '26.
- iroh documentation: NAT traversal, relays.
- S/Kademlia (Baumgart & Mies, 2007).
- Ethereum Portal Network specifications: wire protocol, history network.
- Negentropy / range-based set reconciliation (Meyer 2023), Nostr NIP-77.
- Willow protocol: Meadowcap, region-based set reconciliation.
- Semaphore mobile SDKs and zkmopro benchmarks.
- Vocdoni DAVINCI specification and paper.
- Waku RLN-v2 and light protocols.
- Codex erasure coding and storage proofs.
- Apple BackgroundTasks documentation (BGProcessingTask) and WWDC25 session 227.
- Studies of DHTs on mobile networks (Kademlia/EpiChord evaluation).
- Berty/Wesh protocol (proximity transports).
- Proof-of-personhood surveys (Frontiers 2020, and others).
