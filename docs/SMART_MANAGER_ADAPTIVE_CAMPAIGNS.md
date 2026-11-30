# Smart Manager — adaptive campaign lifecycle / integrated acceptance contract

Approved product direction: 30 November 2026. One coherent release, not an independent AI or campaign engine. This document is a product/engineering acceptance contract, not evidence of completed functionality. All proposed thresholds are initial review defaults and must be configurable, validated and versioned. No automatic sending beyond explicit approval.

## Source map at f50618e

- `convex/lib/recommendationCatalog.ts`: deterministic current recommendations; draft/paused status was treated as a primary recommendation. `convex/recommendations.ts`: observed business/customer facts and lifecycle state, first draft selected by recency.
- `convex/aiRecommendations.ts`: current AI/fixed recommendation states (activity drop, no welcome, missed second visit, inactive/near reward, outcomes, program structure); not a license to invent targeting or benefits.
- `convex/smartManager.ts`, `convex/lib/smartManagerAuthority.ts`: canonical snapshots, bounded reads, parity and currentness. Preserve one authoritative selection, no extra AI engine.
- `convex/smartManagerActions.ts`, `convex/smartManagerExecution.ts`: prepared winback, explicit approval, frozen audience evidence, currently send_now. Do not reuse a single-use approval for unbounded future runs.
- `convex/campaigns.ts`: manual, scheduled and recurring management campaign delivery, batched recipient matching; current recurring dedupe is per campaign/run policy. Cross-campaign arbitration requires verification/extension.
- `convex/lib/smartManagerPolicy.ts`: versioned defaults, 14-day recipient and equivalent-action cooldown, 24-hour campaign spacing, permitted send window, 14-day outcome window. Do not silently change active policy.
- `convex/lib/smartManagerOutcomes.ts`, `convex/smartManagerOutcomes.ts`: scoped outcome bindings, last-touch, reversals, closed windows. Observed return is not proven causation.
- `lib/campaigns/campaignWizard.ts`: visible goals promo, winback, welcome, birthday, anniversary, referral (promo); schema additionally has second_visit, finish_card, vip_retention, join_anniversary, general/time/product promo, ai_marketing/ai_retention/retention_action. Schema presence is not working functionality.
- `components/business-web/WebWinbackCampaignSetup.web.tsx`: offer is message text, explicitly not a stamp grant or entitlement. No promised benefit unless enforceable and approved.

## Opportunity matrix (proposed product rules)

| Need / signal | Campaign | Mode | Entry | Exit / success | Follow-up / safety |
|---|---|---|---|---|---|
| New member | welcome | continuous | newly joined, consent | one welcome per membership/episode, first visit | no repeat welcome from overlapping rolling windows |
| No second visit | second_visit | continuous | one qualifying visit, overdue against business cadence | second valid visit | ordinary reminder then assess incentive |
| Frequency falling | lifecycle / winback | continuous | own cadence or segment threshold exceeded | qualifying return, recovered cadence | wait until outcome matures; avoid duplicate winback |
| Inactive | winback | continuous | inactive threshold + allowed contact | valid visit after contact | stage 1 message, stage 2 approved extra stamp/benefit, pause after limited failed attempts |
| Close to reward | finish_card | continuous | existing card progress threshold | card completed | remind of existing benefit, no invented offer |
| Reward ready | finish_card / redemption reminder | continuous | actual redeemable reward unused | redeemed / expired / program no longer valid | suppress duplicate, accurate reward terms |
| After redemption | second_visit / restart | continuous | qualifying redemption, applicable new cycle | next visit / new stamp | no new benefit without approved rules |
| High-value members | vip_retention | continuous | defined repeat-visit segment, current consent | retained cadence | compare cost and contact pressure; not income inference |
| Birthday | birthday | annual trigger | valid user-provided date, consent | one per year | no repeat, no age inference |
| Wedding anniversary | anniversary | annual trigger | optional supplied date | one per year | opt-in only |
| Membership anniversary | join_anniversary | annual trigger | elapsed membership year | one per year | verify distinct membership anniversary |
| Acquisition | referral | continuous | existing referral program enabled | verified qualifying referral | use referral entitlement ledger, no invented reward |
| Weak hour/day | time_based_promo | recurring calendar | sufficient historical business-local time slots | compare visits in matching slots | account for closure, seasonality, time zone, offer validity |
| Product launch | product_promo | one-time/scheduled | owner-selected item and actual offer | completed delivery, qualifying redemption if recorded | no product-sales claims without transaction data |
| General event / holiday | general_promo / promo | one-time/scheduled | explicit event and valid dates | completed run | avoid generic spam |
| Abnormal activity drop | winback or targeted promo | review then approved campaign | enough comparable historical visits; exclude closures | activity recovery vs comparable window | don't attribute recovery to send without control |
| Program friction | program review | review only | reliable completion/redeem pattern | owner approves correct program change | preserve existing member terms |
| No verified need / poor data | none | no send | stale/unknown/small evidence | new evidence | no manufactured recommendation |

## One decision loop

1. Existing authoritative snapshot evaluates all feasible opportunities (not campaign draft count). Normalize business cadence using observed data; fall back to owner-approved thresholds when sparse. Preserve subscription/setup blockers and permission-scoped data.
2. Rank actionable opportunities with eligible unique recipient count, magnitude of observed need, time sensitivity, prior comparable results, overlap, marginal cost and confidence. Do not rank by recency alone, fabricated probabilities or missing economics. Explain the winning reason and evidence window. Operational inventory is secondary; show none if no actionable need. Never label estimates as actual recipients.
3. Bind the exact existing eligible campaign or prepare a draft only where no equivalent is active. Today: one recommendation with why now, audience and next action. Compact review: actual content, recipient estimate, cadence, stop rules, real offer, approval. Advanced settings optional. Do not send on opening.
4. Approve continuous policy (version, business, audience rules, channel, limits, cost ceiling, schedule, offer configuration and expiry); recompute eligibility at each run; fail closed on policy/role/subscription/consent mismatch. Existing campaign scheduler and worker must share one arbiter with Smart Manager. No unbounded new jobs/parallel send path.
5. For each contact: stable idempotency key, atomic eligibility/claim, business-local time and cooldown, dedupe by user/business across channels/campaigns, exclude users already returned, consent withdrawn, invalid card or revoked offer. Higher-value action wins only within approved constraints. Protect retries, reversals and overlapping windows.
6. Measure contact evidence and unique qualifying outcomes after defined window; open = pending, superseded and ineligible excluded from comparable denominator. Do not call push accepted an opened message. Use comparable cohorts, sample floor (initial proposal 20 closed observations; not statistical significance), holdouts when feasible. No escalation on insufficient evidence.
7. For each business and versioned strategy, use mature comparable cohorts; keep effective recurring campaigns, propose change when evidence supports it; owner confirms changed offer/rules/cost. Never resend the same offer to a returned customer. A limited escalation path can propose message -> extra stamp -> actual benefit -> stop/cooldown, not automatically increase incentive. Explicitly track outcome after each stage.
8. Economic decision: optional actual offer cost, realized redemptions, and observed transaction margin where available. Without financial data, show only observed returns, estimated cost with owner-entered assumptions, and uncertainty; no ROI claims. Compare incremental margin only with appropriate control evidence. Never promise unsupported products, discounts or multiplier grants. Enforce actual benefit via existing ledger/scanner if supported, otherwise gate as unavailable.

## Acceptance gates for the integrated release

| Stage | Required deliverable and proof |
|---|---|
| 1 | Every row mapped to actual API, eligibility, current coverage, trigger/stop and tests; unsupported features marked unavailable. |
| 2 | One real need wins over unrelated drafts, relevant existing campaign selected, empty/unknown and stale scope fail closed, precise action label. |
| 3 | Continuous approval binds limits, schedule, version and business, re-evaluates new eligible customers, no repeated welcome. Owner can pause/change; no action on open. |
| 4 | Closed window metrics, comparable cohort guard, reversal/overlap, honest insufficient evidence, reviewed improvement recommendation. |
| 5 | Only real enforceable owner-authorized rewards, explicit limit/expiry, exactly-once grant/redeem, cancellation and rollback tested. |
| 6 | Atomic cross-campaign arbitration, consent and quota, overlap/cooldown, two simultaneous schedulers, retry/dedupe, no duplicate push/in-app. |
| 7 | Per-business learning with bounded retention and no cross-business leakage, new/sparse businesses fallback, no invented performance. |
| 8 | Optional verified financial inputs, margin and redeemed cost, uncertainty, no fake revenue or causality, no auto escalation. |

Required: regression suite, exact CI, bounded isolated Convex acceptance, rendered 320–430px RTL and live DEV end-to-end. No Production/LIVE. No fake data in existing DEV. Do not mark stages complete solely because a schema, helper, document or static test exists.

## First implementation slice

Draft and paused campaigns are secondary operational inventory, not primary recommendations based only on lifecycle. Actual inactive and near-reward opportunities may appear as primary with specific action copy. Existing winback results expose a closed-window evidence assessment; it is descriptive and does not yet drive automatic follow-up. This slice is not completion of continuous optimization, real incentives, shared arbitration, personal learning or economic ranking.

## Second implementation slice

Management recurring winback now permits a new contact after an effective recorded return and a fresh inactivity interval, instead of blocking the same campaign forever. It preserves annual/welcome dedupe behavior and does not enable an unapproved escalation. The legacy and batched recurring paths use the shared history guard. Bounded event history fails closed. Cross-campaign arbitration, continuous Smart Manager approvals and incentive fulfillment remain separate acceptance blockers; no claim of full stage 3/6 completion.

## Third implementation slice

The existing management immediate/scheduled/recurring/batched delivery and prepared Smart Manager dispatch consult one bounded contact-pressure check. It checks same-business recent campaign inbox logs plus accepted/ambiguous or unresolved Smart Manager push recipients, within the existing policy cooldown. This is a conservative first-eligible arbitration guard, not optimal campaign ranking. No changes to existing per-campaign annual/episode rules, approval, or schema. Historical overflow suppresses contact rather than guessing; future indexed history optimization remains necessary. A suppressed Smart Manager recipient becomes not_contactable; no delivery or outcome is claimed. Exact live concurrency and user-facing skip reasons remain acceptance gates.

## Fourth implementation slice

Corrected the legacy AI result source: previous code counted all business stamp events (including nonrecipients) and marked a run ready as early as day three. New bounded measurement verifies exact distinct recipient logs against delivered count, excludes nonrecipients and reversed events, and requires fourteen full days from actual in-app insertion for each recipient. Old unverifiable summaries are excluded from the latest dashboard recommendation via a versioned dedupe prefix. Smart Manager prepared runs retain their separate authoritative recipient outcome counters. Large or missing cohorts remain unavailable (no invented rates); a paged measurement path, learning across comparable cohorts, full ROI and adaptive incentives remain unimplemented. No historical data deleted or customer contacted.

## Fifth implementation slice

Stored recommendation drafts and winback setup now open a compact RTL campaign review, with the actual message, audience rule, paged audience estimate, explicit recurring approval and optional advanced editor. The existing scoped automation mutation enforces permission, quotas and expected revision; one-time/scheduled sends remain in the existing editor. Smart Manager immutable campaigns cannot be activated through this review. New default birthday/anniversary/winback texts no longer promise an unsupported benefit. This is not full adaptive recommendation ranking, continuous policy binding, grant/redemption or learning/economic functionality.

## Sixth implementation slice

Compact campaign review now reads freshly verified, same-business mature historical contact cohorts, requiring both campaign and customer permissions. It displays observed returns, insufficient data, or a recommendation to review message/real offer when a cohort of at least 20 has zero returns. No automatic escalation or causal claim. Bounded reads (latest three runs, up to 200 contacts and 500 events); larger cohorts remain unavailable. Added a pure owner-assumption break-even calculator and regression tests, not a wired or persisted financial input. Full adaptive strategy, automatic selection of best campaign, enforceable incentive ledger and scalable learning remain unverified/incomplete.

## Seventh implementation slice

The optional break-even planner is now connected to compact winback review using owner-entered contribution per incremental visit, incentive cost and assumed redemptions. Hidden by default. No persistence, automatic approval, inferred revenue or offer grant. This is a planning calculation, not an economic optimization engine. CI and rendered acceptance pending.

## Eighth implementation slice

Decision catalog compares verified reach of inactivity and near-reward opportunities at the same priority, retaining blocker/setup precedence and putting generic first-campaign creation behind observed opportunities. This is reach ranking, not measured profitability. Management runs now optionally freeze a strategy hash at send/queue time; compact review aggregates only same-strategy, disjoint verified mature cohorts among the three latest runs. Unknown legacy strategy and overlapping cohorts cannot authorize a strategy change. UI recommends review, not automatic modification. Additive schema fields; no backfill claim. Full campaign inventory ranking, adaptive action scheduling, and enforceable benefit grant remain open.

## Compatibility correction

CI 46461576522 passed code tests/type checks but rejected protected existing schema changes. Restored exact pre-change schema and campaign run structure, leaving the guard untouched. New management deliveries freeze the actual message and strategy fingerprint in the existing inboxPayload (the inbox already consumes its title/body). Learning requires a homogeneous fingerprint across every verified recipient in a cohort, excluding old/mixed snapshots. Existing protected scanner/referral files remain unchanged. Bonus stamp/product fulfillment cannot be implemented in the protected canonical scanner without an explicitly reviewed extension of its source contract; do not fake a referral or promise unsupported rewards. No new tables, no migration, no deploy.

## Paged measurement of new management runs

New management runs record an optional checkpoint and schedule measurement after the contact window matures. Each scheduled transaction reads one page of message evidence and bounded customer-scoped event history. It applies only an expected checkpoint and publishes counters after verifying the complete delivered cohort. The UI and recommendation pipeline consume the measured result. Older runs keep their existing verification path. Reversed events are excluded when each page is measured. The measurement describes observed behavior and does not estimate incrementality or ROI.

Identical eligible AI-generated drafts are reopened before checking whether there is room for an additional draft. Winback re-entry requires a recorded visit strictly after actual inbox insertion even when the batch used an older reference time.

## Adaptive winback with an enforceable stamp incentive

Winback quick review can explicitly approve a second contact for a selected active program. Owner approval binds the exact campaign copy and audience, a lifetime issuance limit, estimated unit cost and maximum estimated cost in agorot. Material edits make the approval ineligible. Pausing suspends further offers. Issued offers remain valid until their stated expiry.

Existing recurring workers share the same journey decision. Following an ordinary invitation, only a customer still eligible and with no qualifying observed return can be offered a bonus after the longer of 14 days and the contact cooldown. A contact and offer are written atomically with the issuance count. The scanner posts one extra stamp against the same account, business and program when an eligible scan can accommodate it, and canonical undo releases its claim. The customer sees the offer, expiry and used state in their existing inbox. This uses the existing message retention and account deletion path. There is no new sending worker or data migration. Product entitlements and historic benefit imports are outside this change.

Recurring management campaigns compare eligible peers in the same business. Time-sensitive celebrations and welcomes outrank winback and general promos. Ordinary messages outrank bonus messages at the same priority. For equivalent active bonus audiences, the lower approved estimated cost has priority. A bounded overflow keeps the existing atomic contact guard. Manual, one-time, and prepared Smart Manager deliveries continue using the shared atomic contact protection. They do not participate in recurring priority selection. A scoped winback setup can reuse an active equivalent audience or an exact matching draft. The estimated cost is a cap and allocation input, not measured incremental margin.

## Integrated recommendation, fulfillment and campaign selection

The recommendation catalog ranks every supported, permission-scoped candidate by business need. Within the same need tier it considers verified reach, then stable tie breakers. Setup and operational blockers keep their authoritative priority. A winback strategy with two freshly verified, disjoint, same-copy cohorts and no observed returns can propose revised copy. An owner must confirm the exact proposal against the current revision while the campaign is paused or in draft. Acceptance changes copy only and does not activate or send the campaign.

An owner can approve a named product instead of a stamp in winback quick review. The same limits, budget, audience and contact rules apply. The customer inbox holds the personal, expiring benefit. Staff with scanner permissions confirm physical handoff from the matching Web customer card. The server rechecks customer, business, membership, expiry and previous redemption and records the actor and time atomically. A product grant is ineligible for the scanner's automatic stamp path.

Recurring, due one-time, and direct or queued manual management delivery consider eligible, already visible work in the same business before writing a contact. Explicit manual requests that have not yet reached the server are outside that comparison. The atomic cross-campaign contact guard still applies if the bounded candidate set overflows. Equivalent offers use their owner-approved estimated cost. This does not infer sales or incrementality.
