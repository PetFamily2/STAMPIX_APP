> Historical archive only. Do not use it to configure the active Web/PWA product.
> The client SDK, webhook, and outbound store reward integrations are retired.
> Historical provider records and the corresponding schema remain intact.

﻿# RevenueCat Setup (iOS + Android)

**Rollback only.** The store launch does not sell subscriptions inside native iOS or Android. Business Web purchases through SUMIT, and Convex is the entitlement authority. Keep this document for an explicit RevenueCat rollback. Do not treat it as the launch purchase path.

**Canonical production billing + referral contract:** [`docs/BILLING_REFERRAL_PRODUCTION_LOCK.md`](./BILLING_REFERRAL_PRODUCTION_LOCK.md)

This file is legacy operational notes. Frozen launch prices, plans, identity, and Referral rules live in the production lock. Do not use the historical free-Starter table below as an authorization source.

Last synced: 2026-06-20 (legacy)

## 1) Dashboard setup (summary)
1. Create RevenueCat project.
2. Add iOS app (bundle id from `app.json`).
3. Add Android app (package name from `app.json`).
4. Create the six launch products and attach them to `business_access`.
5. Create offering `business_plans`.

## 2) Current business plans

See `docs/BILLING_REFERRAL_PRODUCTION_LOCK.md`. Starter is a paid RevenueCat product. There is no free Starter.

This is the RevenueCat source of truth for the project. Setup, deployment, and integration docs should link here instead of duplicating billing configuration details.

This guide documents the variables and integration points actually used in code.

## 1) Dashboard setup (summary)
1. Create RevenueCat project.
2. Add iOS app (bundle id from `app.json`).
3. Add Android app (package name from `app.json`).
4. Create the six launch products and attach them to entitlement `business_access`.
5. Create offering `business_plans`.

## 2) Current business plans

Canonical frozen table: `docs/BILLING_REFERRAL_PRODUCTION_LOCK.md`.

Starter is a paid RevenueCat product. There is no free Starter. Do not use plan-specific entitlements named `starter`/`pro`/`premium` for authorization.

## 3) Client / EAS build environment variables
These `EXPO_PUBLIC_*` values are bundled into the Expo app at build time. Set
them in EAS for preview/production builds, or in local `.env` files for local
development.

Recommended (env-separated):
```env
# Convex
EXPO_PUBLIC_CONVEX_URL_DEV="https://your-dev.convex.cloud"
EXPO_PUBLIC_CONVEX_URL_PROD="https://your-prod.convex.cloud"

# RevenueCat iOS
EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY_DEV="appl_..."
EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY_PROD="appl_..."

# RevenueCat Android
EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY_DEV="goog_..."
EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY_PROD="goog_..."

# Billing gates
EXPO_PUBLIC_PAYMENT_SYSTEM_ENABLED="true"
EXPO_PUBLIC_SERVER_AUTHORITATIVE_BILLING_ENABLED="true"
EXPO_PUBLIC_MOCK_PAYMENTS="false"

# Package mapping used by the upgrade/paywall flows
EXPO_PUBLIC_RC_PACKAGE_PRO_MONTHLY="pro_monthly"
EXPO_PUBLIC_RC_PACKAGE_PRO_YEARLY="pro_yearly"
EXPO_PUBLIC_RC_PACKAGE_PREMIUM_MONTHLY="premium_monthly"
EXPO_PUBLIC_RC_PACKAGE_PREMIUM_YEARLY="premium_yearly"
```

Development-only compatibility values:
```env
EXPO_PUBLIC_CONVEX_URL="https://your-convex.convex.cloud"
EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY="appl_..."
EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY="goog_..."
```

Production builds do not use these compatibility values. They require
`EXPO_PUBLIC_CONVEX_URL_PROD` and the platform-specific RevenueCat `*_PROD`
key. When real billing is enabled, server-authoritative billing, non-mock mode,
and all four package mappings must also be configured.

## 4) Convex backend environment variables
These values are read only by Convex server code. Do not set them as EAS app
secrets unless another deployment process explicitly mirrors Convex env from
EAS; the mobile client does not need these values.

```env
# Required when `/revenuecat/webhook` is enabled
REVENUECAT_WEBHOOK_SECRET="whsec_..."

# Optional product aliases used by the webhook mapper
REVENUECAT_PRODUCT_IDS_PRO_MONTHLY="pro_monthly"
REVENUECAT_PRODUCT_IDS_PRO_YEARLY="pro_yearly,pro_annual"
REVENUECAT_PRODUCT_IDS_PREMIUM_MONTHLY="premium_monthly"
REVENUECAT_PRODUCT_IDS_PREMIUM_YEARLY="premium_yearly,premium_annual"

# Optional entitlement aliases used by the webhook mapper
REVENUECAT_ENTITLEMENT_IDS_PRO="pro"
REVENUECAT_ENTITLEMENT_IDS_PREMIUM="premium"
```

If the alias variables are omitted, the backend uses the default product ids
`pro_monthly`, `pro_yearly`, `pro_annual`, `premium_monthly`,
`premium_yearly`, and `premium_annual`, plus entitlement ids `pro` and
`premium`.

## 5) EAS secrets (client build values only)
```bash
# Convex (recommended)
bunx eas-cli secret:create --scope project --name EXPO_PUBLIC_CONVEX_URL_DEV --value "https://your-dev.convex.cloud"
bunx eas-cli secret:create --scope project --name EXPO_PUBLIC_CONVEX_URL_PROD --value "https://your-prod.convex.cloud"

# RevenueCat production
bunx eas-cli secret:create --scope project --name EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY_PROD --value "appl_..."
bunx eas-cli secret:create --scope project --name EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY_PROD --value "goog_..."

# RevenueCat optional dev keys
bunx eas-cli secret:create --scope project --name EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY_DEV --value "appl_..."
bunx eas-cli secret:create --scope project --name EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY_DEV --value "goog_..."
```

Set `REVENUECAT_WEBHOOK_SECRET` and webhook product/entitlement aliases in
Convex environment configuration, not in the EAS client build secret list.

## 6) Runtime behavior in this project
RevenueCat integration lives in `contexts/RevenueCatContext.tsx`.

Behavior:
- If `PAYMENT_SYSTEM_ENABLED` is `false`: premium preview behavior.
- If running in Expo Go: preview packages (no native purchases).
- If API keys are missing: preview packages.
- If fully configured and server-authoritative billing is enabled: native purchases and restore are enabled.
- Business subscription upgrades are now purchased with RevenueCat `appUserId` scoped to business: `business:<businessId>`.
- RevenueCat webhooks are handled at `/revenuecat/webhook` and update Convex
  `businesses` + `subscriptions` state after server validation.

Related config:
- `config/appConfig.ts`:
  - `PAYMENT_SYSTEM_ENABLED`
  - `EXPO_PUBLIC_SERVER_AUTHORITATIVE_BILLING_ENABLED`
  - `MOCK_PAYMENTS`
  - `FORCE_PROD_MODE`
- `utils/revenueCatConfig.ts` selects platform + env key.
- `convex/http.ts` registers the webhook route.
- `convex/entitlements.ts` maps product and entitlement ids to `pro` or
  `premium`.

## 7) Test flow
1. Build a development client (not Expo Go).
2. Open paywall screen.
3. Test purchase flow.
4. Test restore purchases.
5. Verify RevenueCat sends the webhook to `/revenuecat/webhook`.
6. Verify business subscription fields (`businesses` + `subscriptions`) were synced after webhook processing.

## 8) Common issues
- Purchases unavailable in Expo Go: expected behavior.
- No offerings/packages: check product-entitlement mapping in RevenueCat dashboard.
- Purchase button disabled: verify `EXPO_PUBLIC_PAYMENT_SYSTEM_ENABLED`,
  `EXPO_PUBLIC_SERVER_AUTHORITATIVE_BILLING_ENABLED`, API keys, package ids,
  and business-scoped identity.
- No Premium sync in app: verify webhook secret, product ids, entitlement ids,
  Convex connectivity, and RevenueCat event delivery.
