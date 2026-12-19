# Community submission HTTP integration

These routes use `lib/community-submissions.ts`, not the legacy document draft
collection. Legacy POST document bodies, unfiltered GET lists, detail editing,
and `/api/submissions/[id]/export` retain their original behavior.

All community routes require an authenticated current community member. Errors
from the domain retain their HTTP status and return `{ error }`.

- `GET /api/communities/[id]/institutions`: active institutions.
- `POST /api/communities/[id]/institutions`: `{ name, deliveryType, target }`.
- `PATCH /api/communities/[id]/institutions/[instId]`: update institution fields.
- `DELETE /api/communities/[id]/institutions/[instId]`: soft removal.
- `POST /api/submissions`: `{ communityId, sourceType, sourceId, institutionId }`.
  Source completion, visibility and community consistency are validated before saving.
- `GET /api/submissions?communityId=...`: resolved community submissions.
- `GET /api/submissions/[id]`: resolved detail, lazily tallied after the deadline.
- `POST /api/submissions/[id]/vote`: `{ approve: boolean }`. Current members must
  also belong to the snapshotted electorate. One changeable ballot until close.
- `POST /api/submissions/[id]/mark-submitted`: `{ note?: string }`. Approved
  manual submissions only. Records the real acting member, timestamp and note;
  it does not send anything and does not verify external receipt.
- `GET /api/submissions/[id]/package`: approved/submitted Markdown download.
  This route is deliberately separate from the legacy export pipeline.

## Decision interpretation

A suggestion immediately starts the dedicated vote. Adopted `secondsRequired`
acts as an **endorsement gate at tally**, not as a prerequisite to opening that
vote. The proposer and approving members count toward the gate (deduplicated).
The domain snapshots electorate, quorum, seconds and timing. Reads lazily tally
once the deadline has passed; there is no background scheduler.

Proposal creation accepts optional `autoSubmitTo`, an active institution in the
same community. An authorized proposal GET invokes
`ensureAutomaticSubmission(proposalId, userId)` idempotently. Open sources are a
no-op. A passing associated For/Against vote creates one approved package,
replacing a separate submission vote; it does not deliver the package.

Manual delivery is a human action. Email/webhook destinations may be recorded,
but their adapters are not yet available, remain pending-delivery and cannot be
marked submitted through this workflow. No external service is contacted.
