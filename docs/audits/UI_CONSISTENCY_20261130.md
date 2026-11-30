## UI-CONSISTENCY — selective design audit, approved scope (2026-11-30)

Baseline: exact DEV revision d7e94b339550176c8068bfbbc20db228b2e114ee, https://743a94dd.stampaix-web-qa.pages.dev . User requests a documented current/desired comparison and **only materially necessary corrections**, no new redesign, scope approved by user before implementation. Read-only source audit plus user's two screenshots; not full live render acceptance. Baseline audit was read-only. Implementation status below.

Canonical design: `lib/design/businessWebTokens.ts`, `webProductChrome.ts`, `AppText.tsx`, `global.css`, `PwaButton.web.tsx`, `PwaTextField.tsx`, prior UI integration docs. Preserve Heebo locally served variable 100–900, page 22/28/600, section 16/22/600, card 15/21/600, body 14/21/400, secondary 12/18/400, metadata 11/16/500, label 12/18/600, PwaButton 16/20/600 with heights 48/44 quiet; existing colors, spacing, manual RTL. Do NOT adopt a new scale, shrink all controls, change Native typography, globally override descendants/icon fonts, or redesign loyalty artwork. Approved compact quick-review screenshot is reference for campaign subflow. Page/section hierarchy may intentionally differ by role.

| Surface | Observed current source | Desired / decision |
|---|---|---|
| Winback setup | HTML local CSS headings 22/18 no explicit weight, inherited body 1.6, buttons 14/600, preview bold | FIX confirmed: match approved quick review typography/controls, actual message, compact layout; preserve two-step approval, scope/reuse |
| Quick review | AppText, tokens section 16/body14/label12, PwaButton16 | KEEP visual reference; no global rescale |
| New campaign wizard | HTML CSS 24/20, paragraph 1.7, gap20, buttons16/48 | FIX only visible hierarchy/body deviations; keep wizard steps/functions |
| Existing campaign editor | shared Native editor routed through WebManagementSurface | VERIFY rendered heading/buttons/inputs; do not rewrite |
| Today/dashboard/recommendation | AppText and tokens/colors, purposeful hero 52/44/64, recommendation 18/14 | KEEP approved hero/navigation/task; no blanket size normalization |
| Customers/search/segments | AppText, typography tokens, compact task first; raw TextInput no explicit font | VERIFY search text computed font; fix only confirmed difference |
| Customer details modal | AppText/token typography, PwaButton, existing card art | KEEP; verify clipping only |
| Product offers | AppText/PwaButton/section token | KEEP, no grant/redeem logic changes |
| Campaign list | AppText/PwaButton/token typography | KEEP |
| Loyalty club list | AppText/token heading, local 12–16 values | KEEP unless visible mismatch |
| Card editor / ClassicCardWizard | raw RN Text/TextInput; management primitives; EditorPrimitives.web has webInputTypography for some labels | VERIFY font in editor chrome; targeted web-only text adaptation if material. Preserve preview themes, layout, terms, saves |
| Analytics | AppText/token body/headings, intentional KPI 21/18 | KEEP optional collapsed customer analytics |
| Team/invite dialog | AppText/token typography | KEEP; verify invitation modal fits mobile |
| Business settings | AppText/token hierarchy | KEEP; inspect delegated account/profile/address/help/legal components if a mismatch appears |
| Customer referral settings | raw RN Text, tokens, local 12–16 | VERIFY actual font; only replace divergent chrome |
| Business referrals | AppText/token hierarchy | KEEP |
| Billing/plan picker/SUMIT return | AppText/tokens, purposeful price scale, return surface same | KEEP; no consent/payment logic change |
| Shell/header/nav | AppText, tokens, intentional small navigation labels | KEEP |
| Auth welcome/sign-up/email/name capture | global CSS/approved welcome, signup and name AppText/webProductChrome; native literals may have web overrides | KEEP baseline; visually verify entry and input only |
| OAuth callback | AppText/webProductChrome | KEEP loading/error; no auth flow change |
| Business role onboarding | AppText/webProductChrome and shared progress/header | KEEP, check shared choice label |
| Business basics/create-business/create-program/preview-card | AppText and webTitle/webBody overrides; create-program input override | KEEP approved wizard design; verify field/control exceptions, no step or form changes |
| Paid activation/paywall | WebPaidBusinessActivation uses BusinessWebBilling; paywall companion redirect | KEEP; no billing mutation or new steps |
| Client interests/return motivation/OTP | AppText and webProductChrome; OnboardingChoiceButton uses raw RN Text | VERIFY shared choice component actual rendered font; targeted web-only fix if mismatched, preserve OTP |
| Old business onboarding cadence/relevance/discovery/name/plan/reason/type/usage area + client fit/frequency/usage area | known redirect family; sampled routes redirect, prior inventory marks compatibility | KEEP redirects; no cosmetic edits; uninspected alias targets to verify only if used |
| Join club | raw RN Text/Input plus webTitle | VERIFY typography only; preserve QR and join |
| Accept staff invite | raw RN Text/Input plus web chrome | VERIFY typography only; preserve acceptance/permissions |
| Wallet | AppText and web tokens | KEEP, protected against conflicts with Cursor/game work |
| Customer QR | raw RN Text, web chrome | VERIFY text only; no QR behavior |
| Discovery | HTML Heebo with 24/18 local heading and 24/20 padding | VERIFY visible deviation vs approved discovery; don't normalize map/list blindly |
| Customer business/card detail/rewards/referrals | raw RN Text or no AppText, legacy styles | VERIFY chrome actual font; preserve all loyalty artwork, card proportions and reward logic |
| Customer settings/account details | delegated screens raw RN Text plus web chrome | VERIFY, targeted font-only if needed |
| Customer inbox | route re-exports WebInbox | UNVERIFIED nested UI; inspect actual message/open/reward states without sending |
| Staff home | AppText and tokens | KEEP |
| Staff customers/settings | delegated existing surfaces; StaffSettingsScreen raw RN Text plus web chrome | VERIFY chrome only |
| Business/staff scanner | protected shared scanner route/components | KEEP; only visible text issue after explicit scope review; never alter protected camera/scanner contracts |
| System admin dashboard/business/billing/deletions/support | raw RN Text with BusinessWebTokens colors, 32–34 KPI/headings | VERIFY rendered font and title vs metric role; no mass rescale; actual admin identity required |
| System team admin | delegated component; no full visual evidence | VERIFY later |
| Dialogs/toasts/empty/loading/error | BusinessWebDialog uses AppText/token typography; other delegated states not all inspected | KEEP common component; fix only observed outliers |
| Native-only/compatibility routes, protected wallet navigation/album | existing intentional separate surface | NO EDIT. Web/PWA focus; separate authorization if native defects exist |

Priority: P0 = Winback setup and campaign wizard local CSS hierarchy; P1 = targeted font-rendering checks for raw-text candidates (onboarding choices, join/invite, card editor, customer/staff/admin and discovery). Raw Text alone is NOT proof of fallback font; verify actual platform rendering before edits. P2 = keep already consistent, intentional hero, pricing and loyalty branding. No route removals. Full route inventory exists in docs/audits/ROUTE_INVENTORY_20261111.md (older baseline); inspect current active routes for missed delegates before marking audit complete. Local UI/UX Pro Max skill was documented as local-only and is not present in GitHub; Cursor must read it before changes. Need a light read-only visual comparison at 390px + affected routes 320px; inspect computed/rendered font and loaded Heebo, not screenshot guess. No mass CI/rebuild until code actually changes. Amend design skill/guard narrowly after confirmed fixes; no blanket prohibition of existing intentionally different designs. User approved this scope on 2026-11-30.

## Implementation and acceptance checklist

- [x] Retain baseline and documented current/desired matrix.
- [x] Fix confirmed P0 HTML typography in winback preparation and general campaign wizard using semantic existing tokens; keep quick review as reference (winback subflow heading uses sectionTitle). Preserve actual forms, keyboard/focus, audience and approval behavior. Winback controls now use the same 48/44 heights, 16/20/600 button text and input 16/22 scale as shared controls. No layout redesign of general wizard.
- [x] Centralize existing Web button typography (same values, no visual change to shared button) and add focused regression assertions. Update AGENTS.md for all agents. No global font override or native edit.
- [x] Rendered comparison on the existing authenticated business DEV at 390px and 320px. Heebo loaded. No horizontal overflow on the sampled routes. React Native Web `Text`/`TextInput` default `font: 14px System` was the only material drift, on raw text that does not set a family. AppText surfaces stayed Heebo. Ionicons stayed on the icon font.
- [x] P1 fixes are web-only `fontFamily: 'Heebo'` on the measured outliers: shared web text roles, onboarding choice labels, customer search, settings fields, referral copy and fields, inbox including its action button, business QR, card-wizard fields, and staff-invite copy. Sizes, weights, loyalty artwork, and business logic were left as they were. Customer, staff, and admin identities were not available in this session, so those role-only routes stay unverified rather than PASS. Winback and the campaign wizard keep the f40765b token alignment. No horizontal overflow at 390px or 320px on the rechecked business routes.
- [x] Local UI/UX Pro Max skill was read. Its search CLI needs Python, and the Windows `python` command is the store stub, so no dataset search was persisted. Existing StampAix tokens stayed the source of truth. No new design system.
- [x] Deployed CI-passing `a1a8615fc85237470f3035431e37b31e1edde932` to existing stampaix-web-qa review only. Stable URL https://review.stampaix-web-qa.pages.dev . Immutable URL https://8d98e8f5.stampaix-web-qa.pages.dev . CI https://github.com/PetFamily2/STAMPIX_APP/actions/runs/46492188528 . Backend remains utmost-fennec-280. No Production.

This is a selective source audit, not proof every screen was opened. No local browser or full local pre-commit runner is available in the connector session; do not claim rendered acceptance before evidence. Existing deferred campaign end-to-end gates remain open.
