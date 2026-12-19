# Built-in global polls — design (ADR 046)

**Status:** owner-approved design; implementation spec below (2026-11-22). Alpha scope.
**Owner decisions incorporated:** 20 fixed polls, global community + feed only;
order B→C→A→D, five per section; anonymous; always open; live results after
answering; at most 200 answers per person per poll — the first plus 199
changes (the signed `data.seq` orders them without trusting any clock);
"all of the above" where it fits; ranked
choice where it fits; favorite color + most beautiful eye color included.
**2026-12-10 (owner, ADR 064):** poll 5 (most beautiful eye color) is retired.
19 polls are shown. Ids are not renumbered, and `gpoll-05` stays in the
catalogue marked `retired` so answers from devices on 0.1.5 or earlier still
validate; it is no longer listed, opened, answered or tallied.

## Purpose (owner-stated)

1. Give new users something useful to do the moment they arrive.
2. Make users feel they are contributing to something large and important.
3. Remind users that differences are dwarfed by shared common ground.

## The 20 polls

Order fixed forever: B, C, A, D — five questions each. **(R)** = ranked choice.
"All of the above" / "They're all beautiful" are counted as ordinary options.

### B. Everyday common ground

1. What's the best part of an ordinary day? — Waking up rested · Sharing a
   meal · Time outdoors · Finishing something · Quiet evening · All of the above
2. When did you last laugh until it hurt? — Today · This week · This month ·
   Longer ago
3. What do you reach for when you need comfort? — A person · Food or drink ·
   Music · Nature · Faith or reflection · Sleep · All of the above
4. What's your favorite color? — Red · Orange · Yellow · Green · Blue ·
   Purple · Pink · Brown · Black · White · Another color
5. *(retired 2026-12-10)* What's the most beautiful eye color? — Brown · Blue · Green · Hazel ·
   Gray · Amber · They're all beautiful

### C. Kindness and trust

6. Has a stranger ever been kind to you in a way you still remember? —
   Yes · No · Not sure
7. Has someone outside your family taught you something that changed your
   life? — Yes · No
8. Do you think most people would help a stranger in trouble? — Most would ·
   Some would · Few would
9. Would you help a stranger in trouble if you could? — Yes · Probably ·
   Not sure
10. Would you work alongside someone very different from you on something you
    both care about? — Yes · Probably · Not sure

### A. What we want for the people we love

11. **(R)** What do you most want for the children in your life? — Safety ·
    Health · A good education · Happiness · Freedom to choose their path
12. **(R)** What makes a life feel good? — The people I love · Health ·
    Purpose · Freedom · Peace and safety
13. Who would you tell first about good news? — Parent · Partner · Friend ·
    Sibling · Child · Someone else
14. What do you most want for the elders in your life? — Health · Comfort ·
    Company · Respect · Feeling useful · All of the above
15. What makes a place feel like home? — The people · Feeling safe ·
    Warmth and food · Memories · All of the above

### D. Hopes for the future

16. **(R)** In 25 years, what do you most hope is better? — Health · Peace ·
    The environment · Fairness · Education · How we treat each other
17. **(R)** What would you most like to leave behind? — People who are better
    off · Something I made · A kinder community · A healthier place
18. Do you want more say over decisions that affect your community? —
    Yes · No · Not sure
19. What gives you hope? — Young people · Kindness of strangers · Science and
    discovery · Faith · People working together · All of the above
20. When people disagree, what helps most? — Listening first · Finding common
    ground · Time to think · Someone fair in the middle · All of the above

## Protocol

Why not M4b (ADR 037/039): the existing anonymous-voting protocol is built for
votes that **close** — a fixed electorate, tokens issued by a fixed panel at
open, choices sealed until close, answer changes capped. Polls that never
close, in a community that keeps growing, need different machinery.

- **Linkable ring signatures.** Each answer is signed as "one of these N
  global-community members" without revealing which. The signature carries a
  per-poll linkability tag that is stable for the same signer, so a later
  answer **replaces** the earlier one instead of adding to it — at most
  200 answers per person per poll, the first plus 199 changes (`data.seq`
  orders and caps them without trusting any clock), and tallying never
  double-counts. Built on `@noble/curves`
  (already a dependency); no new dependency.
- **Continuous issuance, no panel.** Nobody grants a token — the ring
  signature is the authorization. A newcomer answers the moment their account
  exists; nothing has to wait for a panel to be online.
- **Per-person identity.** Answers are per person, not per device: a dedicated
  poll key per account, shared across the account's linked devices and carried
  in the passphrase-encrypted backup (ADR 007/008). Restoring or linking a
  device preserves the person's single answer per poll.
- **Live readable results.** Choices are stored readable on the record.
  Anonymity comes from the ring signature (which member is hidden) and the
  relay path (which device is hidden), not from encryption. Anyone holding
  the records can count them; results are visible immediately, including the
  voter's own contribution. "See results after you answer" is a display rule.
- **Two-hop relay retained.** Answers travel the same fixed-size 2-hop onion
  path as M4b ballots (ADR 039): the voter's device never serves its own
  answer, and strict-wait applies — fewer than 2 reachable relays means the
  answer waits rather than taking a shorter path. The UI shows it as
  "sending" until it comes back through sync.
- **No cooldown for this set.** The global new-member voting cooldown is
  pinned off for the alpha (ADR 045), so these polls never gate newcomers.
- **Sybil exposure is disclosed.** With no panel and no cooldown, scripted
  accounts can add answers; global results carry the existing Sybil-risk
  notice (ADR 019).

## Feed and placement

- All 20 live in the global community (virtual, ADR 040 — everyone is a
  member) and appear in every user's feed. A poll stays surfaced in the feed
  until the user has answered it.
- New polls created in any of the user's communities also appear in the feed
  automatically.
- **Owner decision 2026-12-04, supersedes earlier presentation:** nothing
  user-facing treats these polls differently from user-created polls. They
  double as light examples of the poll system. No "built-in" wording, no
  separate tab, no B/C/A/D section headings, no separate page or URL
  (`/polls/<id>` on desktop and the site; `/global-polls` redirects). They
  list in demOS global's polls after newer user polls, in catalogue order.
  `no-builtin-copy.test.ts` guards the wording. Internals (gpoll ids,
  `/api/global-polls`, ring signatures, behaviour) are unchanged.
- **Feed rule for every vote (owner 2026-12-04):** a vote stays in the Home
  feed until it is answered or hidden with the x (a per-device setting); it
  always remains in its community. Feed tiles expand in place, using the same
  ballot bodies as the full pages. During one visit the feed only appends, so
  results shown after answering stay until Home is next opened.

## Implementation spec (2026-11-22)

Owner decisions added 2026-11-22: ranked results show points plus first
choices; ring size N = 16, chosen after a Hermes benchmark;
removing a device does not take back the poll key (accepted and disclosed).

### Catalogue

`lib/core/gpolls.ts` (vendored to Android) holds the 20 polls above, in
display order, with ids `gpoll-01` … `gpoll-20` matching the numbers in this
document. Fields: `id, section ('B'|'C'|'A'|'D'), question, options[],
kind ('single'|'ranked')`. Ids never change; question text is fixed. They are
not records — like the global community, they are synthesized.

### Ring signature (`lib/core/voting/ring.ts`)

LSAG over secp256k1 (`@noble/curves` 1.8.0, already pinned). Hex encodings;
points compressed (33 bytes); scalars 32-byte big-endian and must be
`< n` (non-canonical encodings rejected).

- Per-poll base `H_p = hashToCurve(utf8(pollId), {DST: 'demos-gpoll-tag-v1'})`.
- Poll key: secret `x` (random 32 bytes, `0 < x < n`), public `P = x·G`.
- Tag `I = x·H_p`. Same person + same poll → same tag; different polls give
  unlinkable tags (DDH). Tag must decode to a valid non-identity point.
- Message `m = sha256(utf8(canonicalJson({v:1, pollId, choice, ring, tag, ballotKey})))`
  (canonical = sorted keys, no whitespace, as in the release manifest).
- Challenge `Hs(L,R) = sha256(utf8('demos-gpoll-lsag-v1') ‖ m ‖ L ‖ R) mod n`.
- Sign (signer index π, nonce α): `c[π+1] = Hs(αG, αH_p)`; for i ≠ π random
  `s_i`, `L_i = s_iG + c_iP_i`, `R_i = s_iH_p + c_iI`, `c[i+1] = Hs(L_i,R_i)`;
  `s_π = α − c_π·x mod n`. Output `{c0, s[]}`.
- Verify recomputes the chain from `c0` and requires it closes to `c0`
  (`multiplyAndAddUnsafe` is fine: every input is public).
- `ring` is the ascending-sorted list of unique compressed pubkeys. The ring
  signature binds `ballotKey`, so the one-time ECDSA key that signs the
  record envelope (and its timestamp) is controlled by the ring signer.

### Records

`poll-key` — account-authored, versioned, always held (share-exempt).
`id = poll-key|{accountId}` (only by that account); `pubKey` (compressed hex);
`wraps: KeyWrap[]` = `wrapContentKey(accountId, devicePub, secretHex)` for
each current device. `pubKey` never changes across versions
(`poll-key-immutable`); a `pubKey` already registered by another account is
refused (`poll-key-reused`). New versions only re-wrap (added/removed
devices). One root per account (existing `id-exists` rule).

`gpoll-answer` — immutable, signed by a fresh one-time `ballotKey` like
`anon-ballot`; no `authorId`/account fields; skips account authorship;
rate-exempt from account limits; always held. Data:
`{type, id: gpoll-answer|{pollId}|{tag}|{ballotKey}, pollId, seq, choice, ring, tag, ringSig:{c0, s[]}, ballotKey}`.
`seq` is a signed integer `1 ≤ seq ≤ GPOLL_CHANGE_MAX` (200): each
re-answer by the same person increments it, which orders and caps
re-answers without trusting any clock. Validation, in order:
1. shape: `ballotKey === envelope publicKey`, no account fields;
2. `pollId` in the catalogue (`unknown-poll`);
3. `choice`: single → integer option index; ranked → a permutation of all
   option indices (`bad-choice`);
4. `seq`: integer in 1..200 (`bad-seq`);
5. ring: sorted, unique, `2 ≤ |ring| ≤ RING_MAX` (`bad-ring`);
6. superseded: a held answer for the same `(pollId, tag)` with `seq ≥`
   this one already won (`superseded`, terminal — never parked or
   retried, and it runs before the ring verify so replays and low-seq
   floods cost nothing);
7. every ring key is the `pubKey` of a held `poll-key` head
   (`missing-ring-key`, retriable);
8. `|s| = |ring|`, canonical scalars, valid tag, LSAG verifies (`bad-ring-sig`).

When a `gpoll-answer` is stored, each node deletes every answer of the
same `(pollId, tag)` that is not the single `(seq, cid)` winner among the
held answers and the new record (`nonWinningAnswerCids` — the new record
itself is deleted when it loses): the superseded seat can never tally
again, so the losing records are only verify and storage spend. Check,
verify, store and prune are serialized per `(pollId, tag)` by an
in-process keyed lock (`lib/core/records/keyed-lock.ts`), so a burst of
concurrent valid answers for one seat costs one ring verify and leaves
one record, and the parked-answer drain re-checks `gpollAnswerSuperseded`
under the same lock before it stores.

Account removal is not checked against ring members (an answer made before
a removal stays valid); disclosed.

### Tally (`gpollResults`)

Group answers by `(pollId, tag)`; the highest `(seq, cid)` is that
person's answer; earlier ones are replaced, never added, and records
without a valid seq are ignored. Single: count per option. Ranked
(k options): points = k for first … 1 for last, summed, shown with the
share of people ranking each option first. `respondents` = number of
distinct tags. Envelope timestamps are coarse 10-minute buckets for
privacy and order nothing.

### Ring choice (client policy, `selectRing`)

All held `poll-key` heads, sorted by (envelope timestamp, cid), are cut into
buckets of `N`. A trailing bucket with fewer than `N` keys is merged into the
previous bucket (so a ring has `N … 2N−1` keys, `RING_MAX = 2N−1`); with fewer
than `N` keys in total the ring is everyone. The signer uses their bucket.
**A re-answer reuses the exact ring of that person's earlier answer to the
same poll** (found by tag), so linked answers never narrow the anonymity set
by intersection. With fewer than 2 registered keys the answer waits.
`N = 16` (owner, 2026-11-22, after the Hermes benchmark below).

### Poll secret custody (per person, not per device)

Stored in each device's local keystore next to the account keys. The first
device generates it after its first completed sync (to avoid two devices
racing), publishes `poll-key` with wraps for every current device. A device
without the secret unwraps its wrap from the head; a device holding the
secret re-publishes a new version when the sigchain's device set differs
from the wraps. Backups carry it as an optional encrypted `pollSecret`
field; restore stores it. Two devices racing to create different keys
before syncing is a known limit (same divergence class as duplicate
profile roots). Revoking a device drops its wrap but cannot take back a
secret it already holds; that device could still change the person's
answers. Rotation is refused because it would let one person count twice.

### Sending

Answers go through the existing 2-hop onion outbox (ADR 039) with
strict-wait (fewer than 2 relays → not sent). The voter's node does not
store its own answer; it shows "Sending…" until the answer comes back
through sync. Results are shown once the person has answered (sent or
pending).

### UI copy rules

- "Anonymous: your answer is signed as one of {k} members, without showing
  which. Answers are public, so anyone can count them." ({k} = ring size).
- Always open; "Change answer" at any time up to 200 answers per person
  per poll (`GPOLL_CHANGE_MAX` — the first plus 199 changes); past it the
  UI shows "You've reached the limit of 200 answers to this poll." and
  re-answering is disabled; no end date.
- Global results carry the existing Sybil notice (ADR 019).
- No "verified" wording beyond what the node checked locally.

## Open items

- **Ring size N = 16 — decided 2026-11-22.** Hermes benchmark, x86_64 lab
  emulator, release bytecode, mean of 3: verify 0.11 s (2 members), 0.41 s (8),
  0.81 s (16), 1.55 s (31), 3.26 s (64); signing costs the same. Data object
  2.6 KB at 16 members, 4.7 KB at 31. Node and Hermes produce byte-identical
  signatures (known-answer vector). Not measured on ARM phones, which are
  likely slower. Scale limit: every node verifies every answer once, so
  first sync cost grows with people × 20 polls. Planned fix: ADR 048
  (`docs/scale-architecture.md`), deferred by the owner on 2026-12-02.
- **Internal crypto review (T-002).** The ring-signature scheme must pass the
  same internal review track as M4b before alpha sign-off.
- **Anonymity set honesty.** Ring signatures hide a voter among the N ring
  members, not among all members; UI copy must say so.
- **Cross-implementation parity.** Sign/verify must be byte-identical on web
  and Hermes/mobile.

## Internal crypto review (T-002), revised 2026-12-01, for owner sign-off

Status: **signed off by the owner on 2026-12-01 for the team-only alpha**,
with the residuals below disclosed. This is not approval for public release;
that still needs a review by a human cryptographer and a decision on
background verification cost on locked phones. The review itself is the
lead's own, checked by five outside AI review passes (ChatGPT, run by the
owner on 2026-12-01, source read but tests not run). Those passes found
findings 1 and 2 below, all fixed, and the final pass accepted the
recommendation for the team-only alpha. No human cryptographer has reviewed
the scheme.

### Scheme

LSAG (Liu, Wei, Wong 2004) over secp256k1 (`@noble/curves` 1.8.0), with an
event-scoped tag base `H_p = hashToCurve(pollId)` (RFC 9380 SSWU, own DST).
Under discrete log / DDH in the random-oracle model it gives:

- **Unforgeability:** only a ring member can sign.
- **Anonymity:** the signer is hidden among the ring.
- **Linkability:** the same person and poll always give the same tag.
- **Non-slanderability:** nobody can produce an answer with someone else's
  tag.
- **Cross-poll unlinkability:** different polls give unrelated tags.

The challenge hash is domain-separated and binds pollId, choice, the
canonical ring, the tag and the one-time ballotKey. The ballotKey signs the
envelope, including `seq` and the timestamp, so none of them can be moved
onto someone else's ring signature.

### Checked (code and tests)

- **Canonical encodings:** ring keys, tag and poll-key pubKey are lowercase
  compressed SEC1, and scalars are below n. Without this one person could
  count twice; found and fixed in review.
- **Ring rules:** sorted and unique, 2–31 members, every key a held
  `poll-key`. A pubKey registered by two accounts is refused. The signer
  cannot reorder the ring silently.
- **Parity:** the known-answer vector is byte-identical on Node, the x86_64
  emulator and a Pixel 10 Pro (arm64, Android 17), in four runs.
- **Envelope malleability:** the cid is computed before the signature is
  attached, so an ECDSA signature variant has the same cid and is a
  duplicate. It changes nothing the tally reads.
- **Re-answer order and cap:** see finding 1.

### Findings fixed

1. **Signer-chosen timestamps (found by the outside review).** The old
   limit of 30 answers per person per poll per 24 hours used the answer's
   own signed timestamp, which nothing checks against a clock. A ring member
   writing records directly could space timestamps more than 24 hours apart
   and send unlimited valid answers. Each one cost every node a full ring
   check and was stored and copied forever. The tally also ordered
   re-answers by that timestamp.
   - Fix: each answer carries a signed `seq` from 1 to 200, and the tally
     keeps the highest (seq, cid) per person. An answer whose seq is not
     above the one held for that person is refused as `superseded` before
     any ring check, and is never retried, parked or charged to the
     failed-check budget. Nodes delete an answer once a higher seq from the
     same person is stored. No clock is trusted anywhere, and the 24-hour
     rule is gone.
   - Bound: at most 200 valid answers per person per poll reach any node,
     and each node holds one per person per poll (made race-safe by
     finding 2).
   - Test: answers built directly with `ringSign`, skipping the app, with
     timestamps 25 hours apart, same-seq floods, out-of-order arrival and
     far-future timestamps (`demos/lib/core/records/gpoll.test.ts`).
2. **Check-then-store race (found by the second outside review pass).**
   The superseded check, the ring check and the store were separate steps
   with waits in between. Concurrent valid answers for the same person, poll
   and seq could all pass, each costing a ring check, and all be stored.
   Cleanup removed only lower seqs, so the duplicates stayed. The desktop
   pending-queue drain had the same gap.
   - Fix: on desktop and Android, everything from the duplicate check to
     storing and cleanup runs under a per-(poll, tag) lock in the process
     (`records/keyed-lock.ts`). Cleanup now keeps only the single (seq, cid)
     winner, including when the incoming answer loses.
   - Desktop waiting queue (third pass): answers parked for a missing ring
     key were all ring-checked when the key arrived, before the lock. Now
     they wait in their own queue of at most 500, so they can't push out
     other waiting records; when it is full a new answer is refused and
     retried later. Each entry remembers which peer sent it. The queue
     drains per (poll, tag) under the lock, highest (seq, cid) first. The
     first valid entry is stored, and the rest are dropped without a ring
     check. A failed check is charged to the sending peer's budget, and a
     peer over budget waits unchecked. A valid waiting set therefore costs
     one ring check; a forged entry costs one check charged to its sender.
     Android has no waiting queue for answers. Instead (fixed 2026-12-02)
     the pull cursor is held back on retryable records — same rule as the
     desktop — so a refused record is re-served until it stores or hits
     the 40-refusal drop, and while the app is not in the foreground a
     pulled answer is parked in a persisted deferred queue (cap 2,000,
     no ring verify) and caught up on the next foreground pull.
   - Sender required (fourth and fifth passes): an answer is parked only if
     it names a sender, and on load any entry without one is dropped. That
     covers answers parked by older builds, unwrapped entries and wrapped
     entries missing `source`. Every production ingest path (peer push,
     pull, relay delivery) names its sender. Dropped answers come back
     because pull re-serves them and pushers retry.
   - Each store has a single in-process writer: one Node process owns the
     desktop file store, and one JS runtime owns the Android store. That
     makes an in-process lock sufficient. A second writer process would
     need a different mechanism.
   - Test: 8 concurrent valid same-seq answers on desktop and on Android
     give one stored record and one ring check; on the old code they gave 8
     of each. A waiting same-seq pair, and a waiting seq 2 + seq 5 pair,
     each cost one ring check; the old code ran two. Further tests cover
     forged entries charged to their sender, over-budget senders, the
     500-entry queue limit, and the queue surviving a restart.
   - Also fixed: on Android, an answer whose validation threw was stored
     without verification. It is now refused and retried.
3. **Cost of failed checks (denial of service).**
   - Each source may cause at most 20 failed ring checks an hour.
   - On desktop push and relay delivery, where peer identities are free to
     mint, all inbound sources together may cause at most 500 an hour.
   - Phones only pull from origins they chose, so the per-source limit
     covers them.
   - Residual: someone flooding desktop push or relay can hold back honest
     answers on those two paths for up to an hour. Senders retry, and pulls
     between honest nodes still carry answers.
4. **Exact timestamps.** Answer times are rounded down to 10-minute
   buckets. They no longer order anything.
5. **Slow resend.** Sending answers now retries after 5 and 10
   minutes, then every 20 — the first retry waits past the slowest
   normal two-hop delivery (about 4 minutes).

### Accepted residuals (disclosed)

- **Answer limit.** A person can give at most 200 answers to one poll: the
  first plus 199 changes. The apps say so when the limit is reached.
- **Same-seq answers from two devices.** If one person answers a poll on
  two devices before either has seen the other's answer, both carry the
  same seq. Each node keeps whichever arrived first, so nodes may count
  different choices for that person until their next change. They still
  count the person once.
- **Desktop disk.** The desktop store is an append-only file: a deleted
  answer stays on disk behind a tombstone until compaction exists. It is
  bounded by the change limit (at most 200 × 20 polls × about 2.6 KB per
  person), but not reclaimed. Phones free the space.
- **Ring reuse is client behavior.** A modified client can weaken only its
  own privacy. Enforcing it in the validator would make verdicts depend on
  arrival order.
- **Small rings early on.** While fewer than 16 keys exist the ring is
  everyone registered. In the team alpha, members know who that is. The UI
  states the ring size.
- **Poll-key creation race.** It is rare: only a device that is the
  account's sole device creates a key without syncing first. It is not
  impossible, and nodes can disagree until it resolves.
- **Revoked devices keep the poll secret** (owner decision 2026-11-22).
- **Constant time.** Multiplications with the secret use noble's
  constant-time path. The scalar step `s = α − c·x` uses JS BigInt, which
  is not constant-time. This is a local-device timing channel only.
- **Sybil.** Anyone can register accounts and answer. Results carry the
  Sybil notice (ADR 019).
- **Verification cost on a real phone** (Pixel 10 Pro, Hermes release
  bundle, mean of 3):
  - App in the foreground, screen on: about 1.0 s sign and 1.0 s verify at
    16 members, 1.9 s at 31 and 3.8 s at 64. This is roughly 60 ms per
    member, close to the x86_64 emulator.
  - Phone locked, screen off: about 8.5 s at 16 and 16 s at 31, three runs
    agreeing. Android throttles the app about 8× here.
  - So background sync on a locked phone costs about 8 s per answer at 16
    members. First sync grows with people × 20 polls, and failed checks
    from a flooding source cost the same.
  - Raw logs: kept with the steward's lab evidence (not in this repository)
    (outside the repo). One phone model only.
- **Android fail-open for other record types (fixed 2026-12-01).** Android
  used to store a record of any type when validation threw. It now refuses
  the record as retryable, so the next pull tries again — actually true
  since 2026-12-02, when the pull cursor gained the desktop's hold-back
  for retryable records. This predated global polls.
- **No human cryptographer** has reviewed the scheme.
- **Locked-phone verification cost (decided 2026-12-02).** The ~8×
  throttled verify cost above is decided behavior: while the app is not
  in the foreground the phone does not ring-verify global-poll answers —
  it parks them in the persisted deferred queue and catches up when
  opened (owner decision).

### Recommendation

Acceptable for a team-only alpha with the residuals above disclosed. The
locked-phone verification cost is decided (phones defer while
backgrounded, owner 2026-12-02). Not acceptable for a public release
without a review by a human cryptographer, and a scale design (every
node verifies every answer). The scale design is drafted as ADR 048
(`docs/scale-architecture.md`: answers shard by H(pollId ‖ tag), with
checkable totals and a path to ZK membership) and deferred by the owner
on 2026-12-02.
