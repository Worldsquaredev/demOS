# demOS governance design (round two, stage 3)

Status: APPROVED by the owner on 2026-12-11, with every recommendation (D1 to D16) accepted and blanket approval to build stage 5.
Decisions it implements: ADR 065 to 071 (`../Socra/docs/DECISIONS.md`).
Branch: `round2-governance`. Date: 2026-12-11.

This document has two halves. Sections 1 to 3 are for the owner: what a community gets, what
you still need to decide, and the catalogues you approve. Sections 4 onward are the technical
design the build follows.

---

## 1. Decisions for you

Each item below has my recommendation. Approve it, change it, or strike it. Items marked
"recorded" are already your decisions and are only restated so the list is complete.

| # | Question | My recommendation | Why |
|---|---|---|---|
| D1 | Minimum notice (guardrail 4): the shortest time any decision can stay open, unless every member has responded | **24 hours**, not changeable below that | Long enough to cover one full day and night in every time zone; a group that is all present still decides in minutes, because everyone responding closes it early |
| D2 | Challenge window after a decision | **7 days**, any one member can call it, once per decision, the challenge goes to an anonymous majority vote, and a decision confirmed that way is final | Pairs with fast consent so someone who was away can still say "wait"; the limits stop endless re-litigation |
| D3 | The vote that follows an objection | **Anonymous, 3 days, majority of those voting**, no quorum; the objectors' reasons are shown next to the author's argument | Same speed as consent; reasons are shown without names, so objecting stays safe |
| D4 | How an anonymous objector gives reasons | **A reason box inside the sealed response.** Reasons are revealed with the count, never linked to a person | The only way to give reasons without breaking anonymity |
| D5 | Are results final at the deadline? (new finding: today a ballot that arrives after close can still change a published result) | **Yes. A response or ballot not stored by the close is not counted**, and the app tells that member honestly | A decision that can change after it is announced is not a decision |
| D6 | Binding or advisory, by default | **Binding** inside the community for new communities; Global stays advisory | "Binding" in the app means rule changes and role powers take effect; a community can switch to advisory |
| D7 | Term length for lasting roles | **6 months**, a new selection starts 14 days before a term ends | Short terms spread roles around (the Athens principle); 6 months is long enough to learn a role |
| D8 | A drawn member who does not answer | **Silence counts as refusal after 3 days**, and the next person in the draw order is asked | Putting inactive members into roles by default would leave roles empty in practice |
| D9 | Counting defaults | **Ranked choice** for one seat and for multi-option proposals; **single transferable vote** for several seats (ADR 025a) | Both are well understood by voters who have used them (section 3) |
| D10 | Candidate information | **A statement of up to 1,500 characters, and questions any member can ask that every candidate may answer** | Equal space for everyone; no candidate is advantaged by the layout |
| D11 | Removal quorum | **Two-thirds of those voting, and at least half of all members must vote** | Two-thirds of all members can entrench a holder in a group with inactive members; this keeps the bar high without making it unreachable |
| D12 | The list of in-app powers a community can grant (section 5.8) | The 6 powers listed there, nothing else | Each one is useful and none can break a guardrail |
| D13 | Existing communities and proposals in progress | **Existing communities keep their current rules** ("Classic, before 0.1.6") and get a ready-made suggestion to switch to the new defaults; proposals in progress finish under the rules they started with | Nobody's group changes under them without a decision |
| D14 | Sortition evidence (section 3.6) is mixed | **Keep lot as the default for lasting roles** (recorded), but say plainly in the app that people sometimes trust chosen-by-lot less than volunteers | Honesty about the evidence; your decision stands |
| D15 | Variations I recommend leaving out (section 3.10) | Leave out the five listed | Each conflicts with a guardrail or lacks evidence |
| D16 | The catalogues (section 3) | Approve, remove or add entries | Recorded: you approve the first catalogue; more can be added later |

Recorded decisions this design implements without change: consent default with anonymous
responses; no agenda bar; close when all have responded or after 3 days, with a reminder the day
before; one second and two-thirds for rule changes and adopting a variation; suggestions and
alternatives, never automatic rewriting; equal-length arguments; yes/no or several options;
recorded outcome; roles as public records by default; powers granted by two-thirds; templates
that become proposals; Athens/citizens' panel default; lot from all members with refusal;
rules-run elections with no approver; automatic selection on vacancy; removal always by anonymous
vote; representatives bound where decided; delegation never.

---

## 2. What a small community gets by default

In plain words, for a new community of, say, five people:

1. **Anyone can propose.** A proposal reaches everyone at once. No one has to second it.
2. **Everyone responds anonymously:** "I consent" or "I object", with an optional reason. The
   proposal shows "3 of 5 have responded", never who.
3. **It closes** when all five have responded, or after 3 days, whichever comes first. The day
   before the deadline, anyone who has not responded gets a reminder.
4. **No objections: adopted.** One or more objections: it goes to an anonymous vote for 3 days.
   The vote shows the author's case and the objectors' reasons side by side, at equal length,
   without names. A majority of those voting decides.
5. **Every decision gets a recorded outcome** in words ("Adopted 12 Dec, binding, no objections,
   5 of 5 responded") and joins the community's register of decisions.
6. **For 7 days after**, any member can challenge the decision once; the challenge goes to a vote.
7. **Changing the rules** (including adopting anything from the catalogue) needs one second to
   open the vote and two-thirds to pass.
8. **Lasting roles** are filled by lot from all members for 6-month terms. A drawn member can say
   no. Roles are a public record unless the group grants a power by two-thirds.
9. **The five guardrails** can never be voted away (section 4).

As the community grows, demOS suggests changes in the Activity feed (section 3.9).

---

## 3. Catalogues for approval

### 3.0 How evidence is graded

Your rule for inclusion: measurably good for democratic participation and highly regarded by the
people who live under it.

- **A:** controlled, natural-experiment or matched studies show an effect.
- **B:** large surveys of people who use it, or long use that people chose to keep.
- **C:** case studies and practitioner reports only.

Every entry shows its grade in the app next to its benefits and drawbacks, so a group can weigh
it. Grade C entries are included only where nothing better exists and the practice is widely
respected; they are labelled as such.

### 3.1 Getting onto the agenda

| Variation | What it is | Who uses it | Evidence | Benefits | Drawbacks |
|---|---|---|---|---|---|
| **No bar** (default) | A proposal reaches everyone at once | Sociocracy circles, Apache projects, most small teams | C: Apache has run on "lazy consensus" for decades | Fast; no gatekeeping | In a large group, members drown in proposals |
| One second | One other member must support it first | Robert's Rules, most boards and associations | B: the standard in parliamentary procedure for over a century | Filters proposals nobody else wants | One friend is always enough |
| Seconds as a share of members | A set share must support it (demOS today: 2%) | LiquidFeedback, Decidim, citizens' initiatives | B: Swiss initiatives and referendums, decades of use | Scales with the group | Can become a barrier for minorities |
| Supporters within a window | The share must be reached within a time, or it lapses | Swiss initiatives (100,000 in 18 months), Decidim | B | Stops stale proposals hanging around | Unpopular-but-important issues can lapse |

### 3.2 Deciding

| Variation | What it is | Who uses it | Evidence | Benefits | Drawbacks |
|---|---|---|---|---|---|
| **Consent, objection goes to a vote** (default) | Passes unless someone objects; an objection sends it to a vote | Sociocracy, Apache lazy consensus, N Street Cohousing | C, consistent: sociocracy studies report better inclusion and satisfaction (nonprofit and school studies, 2023); N Street has used consent with a fallback for about 25 years | Fast for routine matters; nobody can block forever | Silence counts as agreement; people who fear seeming difficult may stay quiet |
| Majority vote | More For than Against among those voting | Most organisations | B | Familiar; explicit count | Winners and losers even in small groups |
| Supermajority | A set share above half (two-thirds, three-quarters) | Constitutions, bylaws, co-op rule changes | B | Protects against narrow majorities | A minority can block change |
| Agreement, then vote | Agree, agree with changes, or object; vote only if objections remain | Loomio groups, many co-ops | C | Proposals improve first | Slowest; relies on good-faith revision |
| Consensus with a fallback | Discuss until agreement; a block must be explained and the blockers help write a new proposal; after set meetings a supermajority decides | N Street Cohousing ("N Street method"), Quaker-influenced groups | C: long-running practice; cohousing studies describe pure blocking as harmful and the fallback as the fix | Deep agreement; strong buy-in | Time-consuming; needs commitment |
| Advisory poll | Results inform, bind nothing | Global community in demOS, consultations | B: OECD reports wide use of consultative processes | Low stakes, easy to try | Can be ignored |

### 3.3 Speed

| Variation | Evidence | Benefits | Drawbacks |
|---|---|---|---|
| **All responded, else 3 days, reminder the day before** (default) | C: Apache's 72 hours; vendor data shows turnout peaks at the invitation and the final-day reminder | A present group decides in minutes; absent members get time | Discussion ends the moment the last response arrives |
| 7 days | B: common in associations | Catches weekly checkers | Slow for routine matters |
| 14 days (demOS today, 7 + 7) | B | Suits weighty matters and large groups | Too slow for small groups |
| Fixed voting days | B: Swiss federal votes on set Sundays | Predictable; bundles decisions | Waits for the next date |

### 3.4 Changing a proposal

| Variation | What it is | Evidence | Benefits | Drawbacks |
|---|---|---|---|---|
| **Author edits, members suggest, a declined suggestion can become an alternative** (default, ADR 069) | The group chooses between original, alternative and neither | B: Decidim amendments; Swiss direct counter-proposals with a tie-break question | Nobody's text is rewritten against their will; the group's preference still wins | Ballots get longer |
| Amendment votes first | Each amendment is voted before the main motion | B: Robert's Rules | Precise | Procedural; slow online |
| Collaborative drafting | Co-authors edit together before publishing | C | Better first drafts | Needs active co-authors |

### 3.5 Deliberation

| Variation | What it is | Evidence | Benefits | Drawbacks |
|---|---|---|---|---|
| **Equal-length arguments** (default at each contested vote) | Author's case and objectors' reasons, same maximum length | A/B: Oregon Citizens' Initiative Review statements go to every voter; Deliberative Polls show knowledge gains averaging 14.6 points across 27 polls (Luskin, Sood, Fishkin) | Both sides are heard equally | Writing takes effort |
| Citizens' panel review | A small group drawn by lot studies a proposal and writes key findings and the best reasons for and against | A/B: Oregon CIR; Lisbon assembly natural experiment found gains in knowledge, external efficacy and trust | Considered information people trust | Needs volunteers' time; only worth it for weighty decisions |
| Discussion period before deciding | A set time to discuss before responses open | B | More time to think | Slower |
| Clarifying round | Questions to the author before reactions | C: sociocracy rounds | Misunderstandings surface early | Extra step |

### 3.6 Choosing people

| Variation | What it is | Who uses it | Evidence | Benefits | Drawbacks |
|---|---|---|---|---|---|
| **Lot from all members, refusal allowed** (default, ADR 071) | A verifiable draw; a drawn member can say no | Athens, citizens' assemblies, juries | Mixed. A/B in favour: participants' trust and efficacy rise (Lisbon natural experiment); a 15-country survey finds support among people who feel left out of politics. Against: a 6,000-person experiment in Spain and Switzerland found people judged sortition less fair than self-selection, especially decision winners | Spreads roles; resists cliques; ordinary members serve | Some members trust chosen-by-lot less; unwilling people can be drawn (refusal handles it) |
| Lot from volunteers | Members opt in per role; draw among them | Many citizens' assemblies (stratified), some co-ops | B | Only willing people serve | Volunteers are a self-selected group |
| Rules-run election, ranked choice | Nominations on set dates, everyone who accepts is on the ballot, ranked ballot | Portland, NYC, Alaska, Ireland (presidency) | B: 91% of Portland voters understood their ballot (2024); 96% in NYC (2021); one study found 16% felt confused in Santa Fe | No spoilers; majority winner | More complex than one mark |
| Single transferable vote (several seats) | Ranked ballot fills several seats proportionally | Ireland, Malta, Scottish councils | B: Irish voters twice refused to replace it (1959, 61% in 1968) | Minorities win seats in proportion | Counting is harder to explain |
| Approval voting | Mark every candidate you accept | Fargo, St. Louis | B: 71% of Fargo voters found it easy; 62% liked it | Simple; broad-support winners | Less expressive than ranking |
| Rotation | A role passes around members in a set order | Mutual aid groups, Swiss Federal Council presidency | B: the Swiss presidency has rotated yearly since 1848 | Everyone takes a turn | Ignores willingness and skill |
| Consent to a nominee (sociocratic election) | Members name who fits and why, then consent to one person | Sociocracy | C | Reasons are heard | Names are public, not anonymous |

### 3.7 After a decision

| Variation | Evidence | Benefits | Drawbacks |
|---|---|---|---|
| **Recorded outcome and register** (mandatory, Charter Art. VII) | B: minutes in every formal body; Loomio outcomes | Group memory | Failed proposals are listed too |
| **Challenge window** (default on) | B: Swiss optional referendum (50,000 signatures in 100 days) | Makes fast consent safe | Decisions are not final until the window ends |
| Follow-through with a responsible person (optional) | B: Decidim accountability module; participatory budgeting monitoring | Decisions do not evaporate | One more thing to update |
| Review date (optional) | C: sociocracy "good enough for now" | Lower stakes; rules do not outlive their use | More items return to the feed |

### 3.8 Accountability of role holders

| Variation | Evidence | Benefits | Drawbacks |
|---|---|---|---|
| **Removal by anonymous vote, two-thirds of those voting, half must vote** (default) | B: Robert's Rules uses two-thirds of votes cast | High bar, reachable | A determined minority can force a vote |
| Reports from representatives (default monthly reminder) | B: union stewards, council reports | Members know what was done in their name | Effort for the holder |
| Term limits | B: widely used | Spreads power | Loses experience |

### 3.9 Growth suggestions (ADR 066)

Suggestions appear in the Activity feed as ready-made proposals, follow the poll skip rules, and
disappear for others once one member takes one up (they then see the chance to second).

| Trigger | Suggestion | Reason |
|---|---|---|
| Membership reaches 10 and stays there 14 days | One second to get onto the agenda; response window 7 days | Silence as agreement weakens as a group grows; Apache warns that silence from disengaged members is apathy, not consent |
| Membership reaches 25 | Majority vote after a 3-day discussion, instead of consent | Consent with silence-as-yes does not scale |
| Membership reaches 50 | Seconds as 2% of members; challenge by 1% of members; elected or drawn council with a rotating chair | Swiss-style values from ADR 025a |
| Membership reaches 150 | Citizens' panel review for rule changes; single transferable vote for councils | Large groups benefit from a small deliberating body (OECD) |
| Membership reaches 500 | Participatory budgeting process template; fixed voting days | PB increased later voting by 8.4 points in New York City (matched study) |
| Three proposals in a row with fewer than half responding | A longer response window, or majority vote | Low response makes consent unreliable |
| Three objections in a row lead to votes | Agreement-then-vote, to improve proposals before deciding | Repeated objection suggests proposals need work first |

Each trigger fires once per community per level. Membership counts use joined members only.

### 3.10 Left out, and why

| Practice | Reason |
|---|---|
| Vote delegation / liquid democracy | Owner decision: never. Also incompatible with anonymous ballots |
| Weighted or stake-based voting | Breaks guardrail 1 (equal voice, counts once) |
| Quadratic voting | Lets members buy extra weight on issues; breaks guardrail 1 |
| Holacracy | A fixed constitution adopted from above; weak and mixed evidence; conflicts with guardrail 3 in practice |
| Consensus with unanimity and no fallback | Cohousing studies and practitioners report frustration, falling attendance and low morale when any one person can block forever; the fallback version (3.2) is included instead |

### 3.11 Structure templates

A template is a set of roles and rules that becomes one proposal. Every field is editable before
it is proposed. All templates keep the guardrails.

| Template | Roles and rules | For | Evidence |
|---|---|---|---|
| **Citizens' panel (Athens)** (default) | All decisions by the whole group (consent); a facilitator and a note-keeper by lot for 6 months; a review panel by lot for weighty decisions | Any group | See 3.6 lot |
| Small team | No roles; consent; review date on every decision | Up to about 8 people | C |
| Association | Chair, secretary, treasurer, elected by ranked choice for 1 year; general meeting decides by majority | Clubs, charities | B |
| Co-operative | Board elected by single transferable vote; one member one vote; annual meeting; member proposals | Co-ops, credit unions | B; survey turnout ranges from 8% (consumer) to over 80% (housing, worker) |
| Sociocratic circles | Circles by area, each with a lead and a delegate; consent; sociocratic elections | Organisations, schools | C, positive studies |
| Swiss collegial council | Council of 5 or 7 elected by single transferable vote; rotating yearly chair; challenge by 1%; initiative by 2% | Larger communities | B |
| Town meeting | All members decide in set sessions; a moderator by lot; a select board elected | Neighbourhoods, villages | B: Bryan's study of Vermont town meetings (attendance falls with size; speech by women near equal to men) |
| Participatory budgeting | Idea collection, delegates by lot develop proposals, everyone votes with approval voting, follow-through tracking | Communities with shared funds | A |
| Union local | Officers elected for 2 years; stewards per area; reports at each meeting | Workplaces | B |
| Tenants' association | Coordinator and secretary by lot; building representatives; majority vote | Housing | C |
| Open-source project | Maintainers; lazy consensus; votes only for releases and new maintainers | Software projects | C: Apache |
| Mutual aid network | Rotating coordinators; no fixed roles; consent | Volunteer networks | C |
| Student council | Representatives per class by ranked choice; consent in council | Schools | C: sociocratic student council study |
| Faith or community council | Council elected for 3 years; nominating group drawn by lot; consent | Congregations | C: Quaker nominating practice |

---

## 4. Guardrails (ADR 067) and how the engine enforces them

Every device runs these checks on every record (local writes and ingest), in
`demos/lib/core/records/guardrails.ts` (new), vendored to mobile.

1. **Equal voice.** Every joined member can propose, respond, vote and stand. No rule can set
   weights, exclude members from deciding, or give any role more than one response or ballot.
   Engine: a rule-change payload that sets weights, excludes members, or makes a power that
   decides on others' behalf is rejected (`guardrail-equal-voice`).
2. **Open record.** Rules, decisions, outcomes and results are always visible to members, and a
   decision vote cannot be deleted once opened (fix `951befb` extends to the engine). No rule
   can hide results from members. Outcomes are derived from records, so no device can omit one.
3. **Rules stay changeable.** No rule can raise the rule-change bar above 90% of those voting,
   require more than one second, or forbid future rule changes. (Unanimity is reserved for
   guardrail 5.)
4. **Minimum notice.** No decision closes before `MIN_NOTICE_MS` (D1: 24 h) unless every
   eligible member has responded. A rule setting any window below this is rejected.
5. **Anonymity.** A rule that makes any response, vote or draw attributed (named) passes only if
   every member (not every voter) approves, in an anonymous vote where each member's approval is
   counted. Engine: `anonymityChange` payloads require `For == eligible.length`.

Each guardrail gets an engine test that tries to vote it away and expects rejection.

### 4.1 Place groups (round three, ADR 079 and 081; built for 0.1.7)

A group whose creator says it represents everyone in a place with its own government (a city,
county, state or province, country, tribal nation, or a region such as the EU) is a **place
group**. So is a group whose members' review vote on a `place-claim` report passes. demOS cannot
check where members live or that each account is a different person, so a place group's
decisions are **advisory**, and its rules are fixed so early members cannot shape it against
newcomers.

- Record: `community.place = { name }`, set once at creation, public groups only
  (`bad-place`, `place-must-be-public`, `place-immutable`). Derivation: `placeOf()` in
  `records/views.ts` (claim, or a closed review poll `moderation|community|<id>` with more For
  than Against).
- Rulebook: `PLACE_RULES` in `records/rules.ts`: majority vote after a 3-day discussion,
  7-day votes, one second, no quorum, anonymous ballots, 7-day challenge window,
  `decisionEffect: 'advisory'`. Only `reminderHoursBefore` and `reportReminderDays`
  (`PLACE_ADJUSTABLE`) take adopted changes; other rule changes are refused
  (`place-rules-fixed`), as are power grants (`place-no-powers`). No growth suggestions.
- Every result carries `placeAdvisoryNotice(name)`: "Advisory: this shows the views of members
  who took part. It does not decide anything for <place>."
- Create flow (both apps): what kind of group (templates or something else), then who it
  represents (skipped for member-only templates, `PLACE_CAPABLE_TEMPLATES`; never
  preselected), then name and details.
- Mislabelled groups: a `report` on the community with category `place-claim`; the count is
  shown on the group page and in the moderation ledger; a member's report opens the review vote
  in that group. Open risk T-020: a group reviews itself.

---

## 5. Flows

### 5.1 Proposal by consent (small-group default)

1. A member writes a proposal and publishes it. Status `published`; it appears in every member's
   feed. With an agenda bar variation, it waits in `needs-support` until the bar is met.
2. On publish, the author's device also writes the consent response window: an anonymous poll of
   type `CONSENT` (section 6.2), eligible = members at publish time, end = publish + 3 days.
3. Members respond anonymously through the existing anonymous ballot path (panel tokens, two
   relays, sealed choice). The proposal shows "n of N have responded" from the held ballot count.
4. Reminder: each device notifies its own member 24 h before the end if it holds no response
   from them (it knows only its own state, so this reveals nothing).
5. Early close: when held ballots equal N, any member's device writes a `decision-close`; every
   device accepts it only when it also holds N ballots (otherwise it waits and retries, as
   pending records do today).
6. At close, tally shares reveal the choices. Zero objections: outcome `adopted`. One or more:
   the proposal moves to `objection-vote` and the reasons are revealed, without names.
7. The challenge window opens (5.4).

Edits: the author can edit until the first response arrives; after that, changes go through
suggestions (5.3), because consent applies to a text.

### 5.2 The vote after an objection

An anonymous For/Against poll, 3 days (not below minimum notice), majority of those voting, no
quorum by default. Its page shows the author's argument and the objectors' reasons at equal
maximum length (1,500 characters each). The author is invited to write the argument when the
objection is revealed; objectors' reasons come from the sealed responses.

### 5.3 Suggestions, alternatives and several options

- **Suggestion:** any member proposes replacement text for the proposal (or a section). The author
  accepts (the proposal text changes and the response window restarts, with everyone notified) or
  declines.
- **Alternative:** a member who supports a declined suggestion can put it forward as an
  alternative. The decision then becomes a ranked choice between Original, Alternative and
  Neither. Ranked choice, majority of continuing ballots; Neither can win.
- **Several options:** the author can publish a proposal with options from the start; it is decided
  by ranked choice with Neither always included. Consent does not apply; it goes straight to the
  vote with the 3-day window.

### 5.4 After a decision

- **Outcome:** derived text, for example "Adopted 12 Dec 2026 · binding · no objections · 5 of 5
  responded" or "Not adopted 15 Dec · binding · 2 For, 3 Against, 5 ballots". Shown on the
  proposal page, in the register and in the feed. Derived from records on every device.
- **Register:** a Decisions page per community listing every outcome, newest first, filterable by
  adopted, not adopted, challenged.
- **Challenge:** within 7 days any member can write a `challenge` (with a reason). A challenge
  opens an anonymous majority vote (3 days). If the decision is confirmed it is final and cannot be
  challenged again; if not, the outcome changes to "Overturned by challenge".
- **Follow-through (optional):** the author can name a responsible member (who must accept) and
  a status (not started, under way, done) that member updates.
- **Review date (optional):** on the date the decision returns to the feed as a new proposal
  "Keep, change or end?" decided by consent; no response means it is kept.

Finality (D5): ballots and responses held after the close time are not counted. The close time is
the end date or the `decision-close` time. Devices stop sending after close and say so.

### 5.5 Changing the rules and adopting a variation or template

A rule-change proposal carries a structured payload (rule changes, a variation, a template, role
definitions or powers). It needs one second, then an anonymous vote (3 days default), two-thirds of
those voting. Anonymity changes need every member (guardrail 5). Adoption is automatic when the
vote passes (as today). Guardrail checks run on the payload when it is written and again when the
vote passes.

### 5.6 Roles: defining, filling by lot, terms

1. A role is defined by an adopted rule-change payload: name, purpose, seats, term (D7),
   selection method (lot, election, rotation), pool (all members or volunteers), powers (5.8),
   mandate (for representatives). The role page shows the definition, current holders, term ends,
   and history.
2. **Lot:** the draw order is `drawOrder(seed, pool)` (existing function in
   `demos/lib/core/voting/panel.ts`). The seed is the hash of the sorted ballot cids of the vote
   that created or refilled the role, so no single member chooses it. For a vacancy or a term end,
   the seed is the hash of the community log entries in the 24 h after the selection opened.
   Every device computes the same order and anyone can check it.
3. The first person in the order is asked; they have 3 days to accept. Refusal or silence (D8)
   passes to the next. A member already holding the role in the previous term is skipped unless
   everyone else refused.
4. A new selection opens automatically 14 days before a term ends, and at once on a vacancy
   (resignation, removal, or leaving the community).

### 5.7 Rules-run elections

1. Nominations open automatically (on the role's schedule or a one-off pick) for 3 days.
2. A member stands, or is nominated by another member and accepts. Nobody approves candidates.
   The candidate's name comes from their account profile. Each candidate may post a statement
   (D10); any member may ask questions that every candidate can answer.
3. At close: more candidates than seats, an anonymous ranked-choice vote (single seat) or STV
   (several seats), 3 days. Candidates equal to seats: they take the seats unopposed. Fewer:
   nominations reopen once for 3 days, then remaining seats are filled by lot.
4. Results are final at the close (D5) and carry the "Unverified" notice.

### 5.8 Powers

A role has no powers by default. A community can grant these, by two-thirds:

1. Admit members to a private community (approve invitations).
2. Edit the community profile (name, description).
3. Manage meetings and documents.
4. Submit to institutions on the community's behalf (existing Institutions & submissions).
5. Pin items to the top of the community feed.
6. Open a selection or election outside its schedule.

No power can decide for others, close a decision early, remove a member, change rules, see who
responded, or touch moderation panels (ADR 041/042 unchanged).

### 5.9 Removal and representatives

- **Removal:** a removal proposal always goes to an anonymous vote (never consent), 3 days,
  two-thirds of those voting with at least half of members voting (D11). The holder may post a
  reply of equal length. If removed, the role is vacant at once and a selection opens.
- **Representatives:** a role with a mandate. Its page lists the community decisions that bind it.
  The holder posts reports; the app reminds them monthly, and the feed shows members when a report
  is overdue.
- **Bodies:** a role with several seats is a body; a chair rotates each term in draw order.

---

## 6. Records and validation

New types are added to `RecordType` in `demos/lib/core/records/types.ts`, validators in
`validators.ts`, and the enforced list in `demos/app/lib/records/enforced.ts` (desktop) and the
mobile vendor copy.

### 6.1 Rules (extends `CommunityRulebook` in `rules.ts`)

| Key | Default (new communities) | Allowed | Guardrail |
|---|---|---|---|
| `decisionMethod` | `consent` | consent, majority, supermajority, agreement-then-vote, consensus-fallback | 1 |
| `agendaBar` | `none` | none, one-second, percent | 3 |
| `secondsPercent` (existing) | n/a while `agendaBar` is none | 1 to 100 | |
| `responseWindowHours` | 72 | 24 to 2,160 | 4 |
| `closeWhenAllResponded` | true | true, false | 4 |
| `reminderHoursBefore` | 24 | 0 to 168 | |
| `objectionVoteHours` | 72 | 24 to 720 | 4 |
| `objectionVoteThresholdPercent` | 50 (more than half) | 50 to 90 | 3 |
| `quorumPercent` (existing) | 0 | 0 to 100 | |
| `ruleChangeSeconds` | 1 | 0 to 1 | 3 |
| `ruleChangeThresholdPercent` (existing) | 67 | 51 to 90 | 3 |
| `decisionEffect` | `binding` | binding, advisory | |
| `argumentMaxChars` | 1,500 | 500 to 5,000 | 1 |
| `challengeWindowDays` | 7 | 0 to 30 | |
| `challengeSupporters` | 1 member | 1 member to 10% | 3 |
| `termDays` | 182 | 30 to 730 | |
| `selectionLeadDays` | 14 | 0 to 60 | |
| `drawRefusalHours` | 72 | 24 to 336 | 4 |
| `electionCountingSingle` | `ranked` | ranked, approval, plurality | |
| `electionCountingMulti` | `stv` | stv, approval | |
| `nominationHours` | 72 | 24 to 720 | 4 |
| `removalThresholdPercent` | 67 | 51 to 90 | |
| `removalTurnoutPercent` | 50 | 0 to 100 | |
| `powerGrantThresholdPercent` | 67 | 51 to 90 | |
| `reportReminderDays` | 30 | 0 to 365 | |

Existing communities keep their stored rulebook; a missing `decisionMethod` means "Classic"
(seconds, 7-day discussion, 7-day vote), so 0.1.5 communities behave exactly as now (D13).
Rules keep deriving from adopted rule-change votes through `effectiveRules` in `views.ts`.

### 6.2 New records

| Type | Written by | Key fields | Every device checks |
|---|---|---|---|
| poll `pollType: 'CONSENT'` | proposal author at publish | `proposalId`, options consent/object, `eligibleVoterIds`, `endDate` | author owns the proposal; window within rules; eligible = joined members |
| `decision-close` | any member | `pollId`, `ballots` | held ballots == eligible count; not before open; once |
| `argument` | author, or holder replying to a removal | `pollId`, `side`, `text` | length within rule; one per side |
| `suggestion` | any member | `proposalId`, `section`, `text` | member; proposal not closed |
| `suggestion-response` | proposal author | `suggestionId`, `accepted` | author only; once |
| proposal `alternativeTo` | supporter of a declined suggestion | `alternativeTo`, `suggestionId` | suggestion declined; one alternative per suggestion |
| `challenge` | any member | `proposalId`, `reason` | within window; first challenge only; decision not already confirmed |
| `follow-through` | author, then responsible member | `proposalId`, `responsibleId`, `status` | responsible accepted |
| `draw-response` | drawn member | `roleId`, `term`, `accepted` | the member is current in draw order; within refusal window |
| `nomination` | any member | `electionId`, `nomineeId` | nominations open; nominee is a member |
| `nomination-response` | nominee | `nominationId`, `accepted` | nominee only |
| `candidate-question` / `candidate-answer` | any member / candidate | text | within election |
| `role-report` | role holder | `roleId`, `text` | current holder |
| `resignation` | role holder | `roleId` | current holder |

Derived, never stored (so devices cannot disagree): outcomes, the register, role definitions and
holders (from adopted payloads, draw responses and election results), draw orders, and
"needs a reminder".

### 6.3 Anonymity and relays

Consent responses, objection votes, challenge votes, removal votes and elections all use the
existing anonymous path (ADR 037/039): blind-signed ballot key, panel tokens (t of n), two relay
hops, sealed choice revealed by tally shares after close. Consequences:

- In a group of 3 to 5, anonymity is weak by arithmetic; the existing warning appears on every
  consent response.
- Every response needs the panel and two reachable relay devices. Until stage 4 (being built in
  parallel) gives devices a reliable path, small groups will see responses wait. The design does
  not change the anonymity rule; it depends on that work.
- Results being final at the close (D5) needs a change in the voting duty and validators: ballots
  signed or first held after the close are refused, and the coarse timestamp no longer clamps a
  late ballot into the window.

---

## 7. Compatibility and migration

- 0.1.5 devices reject unknown record types and the new poll type, and their pull cursor moves
  past them. 0.1.6 restarts pull cursors once on first run so updated devices fetch what they
  missed (the same mechanism as the late-join fix, `1720c89`).
- Every member's device must be on 0.1.6 before a community uses the new flows. The first time a
  community member opens a 0.1.6 feature, the app says so plainly.
- Existing communities: "Classic" rules until they adopt the new defaults through the suggested
  rule change (D13). Proposals in progress keep their snapshotted rules.
- Records written by 0.1.5 keep validating (tested).

## 8. Charter check

- **Art. II (Participation):** equal voice is a guardrail; consent closes early only when everyone
  responded; reminders reach every member.
- **Art. III (Trust):** results final at the deadline; outcomes derived identically on every device;
  draws verifiable by anyone; evidence grades shown honestly, including mixed evidence for lot.
- **Art. VII (Transparency):** open record guardrail; the register; reasons shown without names;
  privacy kept by anonymous responses, with its small-group limit disclosed.
- **Art. VIII (Dignity):** removal needs a high bar and the holder's equal reply; objecting is safe.
- **Art. IX (Evidence):** every catalogue entry carries its evidence and drawbacks; communities
  decide their own values.
- AI: none of this uses AI to decide, rank or recommend people; growth suggestions are fixed rules
  in section 3.9.

## 9. Build plan (stage 5, after sign-off)

Each part: failing tests first, shared core, vendor sync, Windows, Android, lab check with
screenshots, then the owner sees it working.

- **5a:** rule model (6.1), guardrails engine and tests (4), rule-change path with variations and
  templates, catalogue screens with evidence and drawbacks, growth suggestions in the feed.
- **5b:** consent flow (5.1, 5.2), early close, reminders, finality (D5), outcomes and register,
  challenge, follow-through, review date.
- **5c:** suggestions, alternatives, multi-option proposals.
- **5d:** roles, lot and refusal, rules-run elections with STV, vacancies and terms, removal,
  powers, representatives and reports, bodies with a rotating chair.

Branch `round2-governance` in its own worktree, merged to `main` only with the owner's approval and
after the parallel sync work lands, so the two lines of work do not collide.

## 10. Sources

- Sociocracy: Voluntas 2023 (nonprofit case, "Governing for the Common Good"); student council study
  (Ithaca, NY); ZHAW hospital study (Zollikerberg); Emerald *Facilities* consent case.
- Apache decision making: community.apache.org/committers/decisionMaking.html; training.apache.org.
- Cohousing consensus: Small Group Research 2006 (meaning of blocking); N Street Consensus Method.
- OECD, *Innovative Citizen Participation and New Democratic Institutions* (2020).
- Lisbon citizens' assembly natural experiment (OSF preprint ju8r7).
- Deliberative Polls: Luskin, Sood, Fishkin, "Deliberation and Learning" (27 polls).
- Oregon Citizens' Initiative Review: healthydemocracy.org.
- Sortition legitimacy: Representation 2021 (Northern Ireland experiment); EJPR (15 countries);
  Policy & Internet (Spain and Switzerland, 6,000 respondents).
- Ranked choice: Portland Auditor 2024 report; "Ranking Works" (NYC); Atkeson 2024 (Santa Fe).
- STV: ACE Project (Ireland); Electoral Reform Society.
- Approval voting: Center for Election Science (Fargo 2020, St. Louis 2021).
- Participatory budgeting: Johnson, Carlson, Reynolds, *Political Behavior* 2023 (NYC, +8.4 points);
  Nature Human Behaviour 2024 (China field experiment).
- Town meeting: Bryan, *Real Democracy* (University of Chicago Press).
- Co-operatives: UW Center for Cooperatives, CGRI 2024 findings.
- Swiss direct democracy: admin.ch (referendum and counter-proposal rules).
