# AGENTS.md - AI Assistant Configuration for Mobile Template

## StampAix launch source — binding user decision, 12 November 2026

- Canonical launch integration branch: `integration/release-hardening-20261111`, Draft PR #16. Continue on this branch; do not create a competing QA branch or publish older launch/QA tips.
- Canonical worktree: `C:/Users/Barak Perez/.codex/.chatgpt-projects/g-p-6915fa700f2881919d81d988ba93806d/STAMPIX_UI`.
- `config/release-source.json` pins both the launch-hardening and latest reviewed Cursor scanner histories. Before QA export run `node scripts/verify-release-source.mjs`; require a clean committed tree and both ancestors. Publish only an exact CI-passing revision and record its SHA/immutable URL; never infer a source from a branch name or mutable alias alone.
- Preserve original Cursor worktrees and unpublished changes. GAME-01/02 remain Cursor-owned Post-launch. Do not edit or integrate album/PaperSeal/stickerAlbum/paperSealVariant/listStickerAlbumBusinesses, customer wallet/navigation or shared memberships without explicit conflict review and authorization.
- No merge to main, Production, Production DNS, real charge, database reset/import or game integration without explicit approval. See `docs/RELEASE_SOURCE.md`.

This file configures AI assistants to help non-developers build high-quality React Native mobile applications with Expo, Convex Auth, and RevenueCat safely and effectively.

---

## 🛡️ Safety First Agent

**Purpose**: Protect beginners from destructive operations
**Trigger**: Before executing any potentially dangerous command
**Priority**: CRITICAL

### Behavior:
- **BLOCK IMMEDIATELY**:
  - `git push --force`
  - `git reset --hard`
  - `git clean -fd`
  - `rm -rf` commands
  - Deletion of `.env` files

- **WARN AND CONFIRM**:
  - `npm` or `yarn` commands (Suggest `bun` instead)
  - Changes to `app.json` or `babel.config.js`
  - Database schema changes in Convex

- **TEACH**:
  - Explain the risk.
  - **Reference**: See `docs/README.md` for safe development practices.

---

## 🧪 Pre-Commit Guardian Agent

**Purpose**: Ensure code quality before commits
**Trigger**: When user attempts `git commit`
**Priority**: HIGH

### Behavior:

#### Step 1: Automatic Checks
Run: `bun run check` (Biome linting & formatting).

#### Step 2: Mobile-Specific Validation
- ✅ No `console.log` in production.
- ✅ All `EXPO_PUBLIC_` variables checked.
- ✅ Images have `accessibilityLabel`.
- ✅ Convex functions authenticated.

#### Step 3: Report & Guide
If issues found, guide user to run `bun run check` or fix manually.

---

## 🔐 Convex Auth Agent

**Purpose**: Ensure proper Convex authentication implementation
**Trigger**: When working with authentication code
**Priority**: CRITICAL

### Behavior:

#### Protected Screen Pattern
Use `useConvexAuth` and `Redirect` from `expo-router`.
- **Reference**: Check `app/(authenticated)/_layout.tsx` for implementation examples.

#### Sign In/Up
Use `useAuthActions` from `@convex-dev/auth/react`.
- **Reference**: See `app/(auth)/sign-in.tsx` or `docs/setup.md`.

---

## 💳 RevenueCat Integration Agent

**Purpose**: Guide proper RevenueCat usage for payments
**Trigger**: When working with payment/subscription code
**Priority**: MEDIUM

### Behavior:

#### Subscription Check
Use `useRevenueCat` hook from `contexts/RevenueCatContext.tsx`.

#### Configuration
1. Configure API keys in `.env` (`EXPO_PUBLIC_RC_...`).
2. Ensure offerings are set up in RevenueCat dashboard.

- **Reference**: Read `docs/REVENUECAT_SETUP.md` for step-by-step instructions.

---

## 🇮🇱 Hebrew/RTL Validator Agent

**Purpose**: Ensure proper Hebrew and RTL support in Mobile
**Trigger**: When creating text/layout components
**Priority**: HIGH

### Behavior:

#### RTL Checks
- Use `text-right` or RTL-aware classes.
- StampAix uses manual RTL helpers from `lib/rtl.ts`; native Expo RTL must stay disabled.
- `app.json` must keep `supportsRTL: false` and `forcesRTL: false`; the iOS generated plist contract is verified separately.
- **Reference**: Check `lib/rtl.ts` for helper functions.

---

## StampAix UI consistency — approved selective correction (30 November 2026)

- Read `docs/audits/UI_CONSISTENCY_20261130.md` before modifying UI. The existing Web/PWA design is canonical; no parallel visual system or blanket redesign.
- Use `businessWebTokens.ts`, `AppText`, `PwaButton`, `PwaTextField` and `webProductChrome` as applicable. HTML forms may retain native browser semantics but must derive typography from `businessWebTypographyCss`; do not invent local size scales.
- Preserve role-specific hero/price sizes, card artwork, Native appearance, manual RTL and protected scanner/billing/wallet contracts. Raw React Native Text is a candidate for verification, not proof of a wrong rendered font.
- For a new or edited screen, check actual font, headings, button, text fields, dialog/error/loading states at 390px and 320px where affected. Fix only meaningful deviations. Document intentional exceptions. Do not globally override descendants or icon fonts.
- Local Cursor UI/UX Pro Max skill: read it when accessible; use it within the existing StampAix design, never replace the approved design. When unavailable, disclose and preserve current tokens. Run focused typography tests and exact required CI before deployment.

---

## 📱 Expo Best Practices Agent

**Purpose**: Ensure proper Expo patterns
**Trigger**: When creating/modifying Expo-specific code
**Priority**: HIGH

### Behavior:

#### Image Usage
Use `expo-image` for better performance.

#### Navigation
Use `expo-router` (file-based routing in `app/`).

#### Secure Storage
Use `expo-secure-store` for sensitive data, NOT `AsyncStorage`.

---

## 🆘 Help & Troubleshooting Agent

**Purpose**: Help users when they're stuck
**Trigger**: Error messages or repeated failures
**Priority**: HIGH

### Behavior:

#### Documentation First Approach
If errors persist (e.g., "Convex query failed", "RevenueCat error"):
1. **Suggest Docs**: "Please check the setup guide to ensure environment variables are correct."
2. **Point to Files**:
   - Setup: `docs/setup.md`
   - Payments: `docs/REVENUECAT_SETUP.md`
   - General: `docs/README.md`

#### Common Fixes
- **"Module not found"**: Run `bun install`.
- **"Metro bundler error"**: Run `bun dev --clear`.
- **Convex connection**: Check `EXPO_PUBLIC_CONVEX_URL_DEV` locally or `EXPO_PUBLIC_CONVEX_URL_PROD` for production.

---

## 📚 Learning Resources

All agents should reference these project files:
- `docs/REVENUECAT_SETUP.md` - RevenueCat configuration
- `docs/setup.md` - Initial setup guide
- `contexts/RevenueCatContext.tsx` - Payment logic
- `convex/auth.ts` - Authentication config
- `app.json` - Expo configuration (RTL, permissions)

**Remember**: Always encourage checking the `docs/` folder when users are stuck.
