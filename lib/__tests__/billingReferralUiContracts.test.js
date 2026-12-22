import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import {
  FORBIDDEN_STARTER_COPY_PATTERNS,
  FORBIDDEN_V2_PLAN_COPY_PATTERNS,
  MVP_FEATURE_FLAGS,
  planConfig,
} from '../../convex/lib/billing/productionContract';
import { REFERRAL_COPY } from '../../convex/lib/referrals/copy';

describe('billing and referral UI contracts', () => {
  test('referral hub copy is human and uses the 12-month benefit', () => {
    expect(REFERRAL_COPY.hubHeading).toContain('הזמינו עסקים');
    expect(REFERRAL_COPY.paywallBenefitNote).toContain(
      'חודש מתנה לאחר 12 חודשי מנוי בתשלום'
    );
    expect(REFERRAL_COPY.shareMessage).not.toContain('30 ימים');
  });

  test('active subscription UI does not advertise V2 or free Starter', () => {
    expect(planConfig.starter.pricing.monthly).toBe(149);
    expect(planConfig.starter.pricing.yearly).toBe(1490);
    const sources = [
      'lib/subscription/planComparison.ts',
      'lib/subscription/lockedAreaCopy.ts',
      'app/(authenticated)/(business)/settings-business-subscription.tsx',
      'app/(auth)/paywall/index.tsx',
    ];
    const blob = sources.map((path) => readFileSync(path, 'utf8')).join('\n');
    for (const pattern of FORBIDDEN_STARTER_COPY_PATTERNS) {
      expect(blob).not.toContain(pattern);
    }
    for (const pattern of FORBIDDEN_V2_PLAN_COPY_PATTERNS) {
      expect(blob).not.toContain(pattern);
    }
  });

  test('Home is the sole normal B2B entry and extra-business creation stays hidden', () => {
    const settings = readFileSync('screens/BusinessSettingsScreen.tsx', 'utf8');
    const dashboard = readFileSync(
      'app/(authenticated)/(business)/dashboard.tsx',
      'utf8'
    );
    const campaigns = readFileSync(
      'app/(authenticated)/(business)/cards/campaigns.tsx',
      'utf8'
    );
    expect(settings).not.toContain('title="הזמנת עסקים"');
    expect(dashboard).toContain('<DashboardBusinessReferralCard');
    expect(campaigns).not.toContain('settings-business-invite-businesses');
    expect(MVP_FEATURE_FLAGS.additionalBusinessCreationEnabled).toBe(false);
  });

  test('referral hub, wallet and share surfaces exist', () => {
    const hub = readFileSync(
      'components/business-web/BusinessWebReferrals.tsx',
      'utf8'
    );
    expect(hub).toContain('getBusinessReferralHub');
    expect(hub).toContain('hub.rewards');
    expect(hub).toContain('completeWebBusinessInvite');
    expect(hub).toContain('navigator.share');
    expect(hub).not.toContain('prepareReferralRewardRedemption');
    const paywall = readFileSync('app/(auth)/paywall/index.tsx', 'utf8');
    expect(paywall).toContain('NativeCompanionRedirect');
    expect(paywall).not.toContain('purchasePackage');
    expect(paywall).not.toContain('haveInviteCode');
  });
});

describe('schema compatibility', () => {
  test('new billing fields are optional or isolated in new tables', () => {
    const schema = readFileSync('convex/schema.ts', 'utf8');
    expect(schema).toContain('businessBillingAccounts');
    expect(schema).toContain('businessReferralRewards');
    expect(schema).toContain('providerAppUserId');
  });
});
