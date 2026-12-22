import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import {
  getCanonicalSubscriptionPrice,
  planConfig,
} from '../../convex/lib/billing/productionContract';
import { estimatedDailyPrice } from '../billing/dailyPrice';
import {
  canOpenSumitCheckout,
  isVerifiedActiveSumitResult,
  readSumitVerificationIdentifiers,
  SUMIT_CHECKOUT_ID_PARAM,
  SUMIT_PAYMENT_ID_PARAM,
} from '../billing/sumitWebReturn';
import {
  BUSINESS_WEB_ROUTES,
  selectBusinessWebNav,
} from '../businessWebNavigation';

const read = (path) => readFileSync(path, 'utf8');
const billingSource = read('components/business-web/BusinessWebBilling.tsx');

test('first activation uses the checkout without the management status banner', () => {
  const activation = read(
    'components/onboarding/WebPaidBusinessActivation.web.tsx'
  );
  expect(activation).toContain('בחירת מסלול והפעלת העסק');
  expect(activation).toContain('mode="onboarding"');
  expect(activation).toContain('onBeforeCheckout={onBeforeCheckout}');
  expect(billingSource).toContain("mode = 'management'");
  const [status, checkout] = billingSource.split('{actionError ? (');
  expect(status).toMatch(
    /mode === 'management' \? \([\s\S]*?accessibilityRole="summary"[\s\S]*?חידוש המנוי[\s\S]*?\) : null}/
  );
  expect(checkout).toContain('nativeID="billing-plans"');
  expect(checkout).toContain('אישור תנאי המנוי');
});

describe('Business Web billing navigation and plans', () => {
  const shell = read('components/business-web/BusinessWebShell.tsx');
  const billing = billingSource;

  test('billing stays in navigation and the analytics shortcut opens customers', () => {
    const navigation = read('lib/businessWebNavigation.ts');
    expect(BUSINESS_WEB_ROUTES.billing).toBe('/business/billing');
    expect(BUSINESS_WEB_ROUTES.analytics).toBe('/business/analytics');
    expect(existsSync('app/(web-business)/business/billing.web.tsx')).toBe(
      true
    );
    expect(existsSync('app/(web-business)/business/billing.tsx')).toBe(true);
    expect(existsSync('app/(web-business)/business/analytics.tsx')).toBe(true);
    expect(navigation).toContain("key: 'billing'");
    expect(navigation).toContain('href: BUSINESS_WEB_ROUTES.billing');
    expect(navigation).not.toContain("key: 'analytics'");
    expect(navigation).not.toContain("key: 'campaigns'");
    expect(read('app/(web-business)/business/analytics.tsx')).toContain(
      '/business/customers'
    );
    const campaigns = read('app/(web-business)/business/campaigns.tsx');
    expect(campaigns).toContain('/business/loyalty');
    expect(campaigns).toContain("segment: 'campaigns'");
    expect(shell).toContain('selectBusinessWebNav(');

    const ownerMenu = selectBusinessWebNav({
      role: 'owner',
      mode: 'sidebar',
      scannerEnabled: true,
    });
    expect(ownerMenu.menu.map((item) => item.href)).toContain(
      BUSINESS_WEB_ROUTES.billing
    );
    expect(ownerMenu.menu.map((item) => item.href)).not.toContain(
      BUSINESS_WEB_ROUTES.analytics
    );

    const ownerPhone = selectBusinessWebNav({
      role: 'owner',
      mode: 'bottom',
      scannerEnabled: true,
    });
    expect(
      [...ownerPhone.primary, ...ownerPhone.overflow].map((item) => item.href)
    ).toEqual(expect.arrayContaining([BUSINESS_WEB_ROUTES.billing]));
    expect(
      [...ownerPhone.primary, ...ownerPhone.overflow].map((item) => item.href)
    ).not.toContain(BUSINESS_WEB_ROUTES.analytics);

    const managerMenu = selectBusinessWebNav({
      role: 'manager',
      mode: 'sidebar',
      scannerEnabled: true,
    });
    expect(managerMenu.menu.map((item) => item.href)).not.toContain(
      BUSINESS_WEB_ROUTES.billing
    );
    expect(managerMenu.menu.map((item) => item.href)).not.toContain(
      BUSINESS_WEB_ROUTES.analytics
    );
  });

  test('renders only the three canonical plans and canonical prices', () => {
    expect(billing).toContain('PLAN_ORDER.map');
    expect(planConfig.starter.displayName).toBe('Starter');
    expect(planConfig.pro.displayName).toBe('Pro');
    expect(planConfig.premium.displayName).toBe('Premium');
    expect(getCanonicalSubscriptionPrice('starter', 'monthly').amount).toBe(
      149
    );
    expect(getCanonicalSubscriptionPrice('starter', 'yearly').amount).toBe(
      1490
    );
    expect(getCanonicalSubscriptionPrice('pro', 'monthly').amount).toBe(299);
    expect(getCanonicalSubscriptionPrice('pro', 'yearly').amount).toBe(2990);
    expect(getCanonicalSubscriptionPrice('premium', 'monthly').amount).toBe(
      499
    );
    expect(getCanonicalSubscriptionPrice('premium', 'yearly').amount).toBe(
      4990
    );
    expect(billing).toContain('בחיוב שנתי — משלמים על 10 חודשים ומקבלים 12');
    expect(billing).not.toMatch(
      /Free plan|free trial|promo code|custom pricing/i
    );
  });

  test('checkout sends only business, plan, and cadence authority', () => {
    const checkoutCall = billing.match(
      /createCheckout\(\{([\s\S]*?)\}\);/
    )?.[1];
    expect(checkoutCall).toBeTruthy();
    expect(checkoutCall).toContain('businessId: activeBusinessId');
    expect(checkoutCall).toContain('plan');
    expect(checkoutCall).toContain('billingPeriod');
    expect(checkoutCall).not.toMatch(
      /amount|currency|productId|hostedUrl|paymentPageLink/
    );
    expect(billing).toContain('window.location.assign(result.paymentPageLink)');
    expect(billing).not.toMatch(
      /card.?number|cvv|expiration|expiry|security.?code/i
    );
    expect(billing).not.toContain('TextInput');
  });

  test('current paid access disables checkout and does not pretend plan changes exist', () => {
    expect(billing).toContain('overview?.hasCurrentPaidAccess');
    expect(billing).toContain(
      'if (!activeBusinessId || pendingPlan || overview?.hasCurrentPaidAccess)'
    );
    expect(billing).toContain('disabled={hasCurrentPaidAccess}');
    expect(billing).toContain('disabled={checkoutDisabled}');
    expect(billing).toContain('המסלול הנוכחי');
    expect(billing).toContain('שינוי מסלול אינו זמין בגרסה זו');
    expect(billing).not.toContain('עדכון כרטיס — בקרוב');
    expect(billing).toContain('checkoutAvailability?.available !== true');
    expect(billing).toContain(
      'שינוי מסלול או מחזור חיוב עדיין לא זמין בגרסה זו.'
    );
  });

  test('cancellation is customer-service only with no self-serve cancel or refund action', () => {
    expect(billing).toContain(
      'ביטול מנוי מתבצע רק דרך שירות הלקוחות. ביטול מפסיק את החידוש הבא, והגישה נשארת פעילה עד סוף התקופה שכבר שולמה.'
    );
    expect(billing).toContain('שירות לקוחות — ביטול והחזרים');
    expect(billing).not.toContain('api.sumitBilling.cancelSUMITRecurring');
    expect(billing).not.toContain('BusinessWebConfirmDialog');
    expect(billing).not.toContain('ביטול חידוש');
    expect(billing).not.toContain('refundSUMITPayment');
    expect(billing).not.toContain('createSUMITPaymentMethodUpdate');
  });
});

describe('provider-neutral billing read model', () => {
  const backend = read('convex/businessBilling.ts');

  test('authorizes access and returns only sanitized billing/document fields', () => {
    expect(backend).toContain('getBusinessBillingOverview');
    expect(backend).toContain("'manage_subscription'");
    expect(backend).toContain("event.eventType === 'payment_succeeded'");
    expect(backend).toContain("event.status === 'processed'");
    expect(backend).toContain("parsed.protocol === 'https:'");
    expect(backend).not.toMatch(/SUMIT_API_KEY|rawProvider|providerPayload/);
  });
});

describe('SUMIT web return surfaces', () => {
  const success = read('app/billing/sumit/success.web.tsx');
  const cancel = read('app/billing/sumit/cancel.web.tsx');

  test('uses only SUMIT documented redirect identifiers', () => {
    expect(SUMIT_PAYMENT_ID_PARAM).toBe('og-paymentid');
    expect(SUMIT_CHECKOUT_ID_PARAM).toBe('og-externalidentifier');
    expect(
      readSumitVerificationIdentifiers({
        'og-paymentid': '41001',
        'og-externalidentifier': 'checkout_1',
        amount: '1',
        success: 'true',
      })
    ).toEqual({ checkoutId: 'checkout_1', paymentId: '41001' });
    expect(
      readSumitVerificationIdentifiers({
        amount: '4990',
        plan: 'premium',
        success: 'true',
      })
    ).toBeNull();
  });

  test('missing redirect identifiers remain neutral and grant no entitlement', () => {
    expect(
      readSumitVerificationIdentifiers({
        'OG-ExternalIdentifier': 'checkout_1',
        'OG-PaymentID': '41001',
      })
    ).toEqual({ checkoutId: 'checkout_1', paymentId: '41001' });
    expect(
      readSumitVerificationIdentifiers({
        'OG-ExternalIdentifier': 'checkout_1',
      })
    ).toEqual({ checkoutId: 'checkout_1', paymentId: null });
    expect(
      readSumitVerificationIdentifiers({
        'og-paymentid': '41001',
        'OG-PaymentID': '41002',
      })
    ).toBeNull();
    expect(success).toContain('readPendingSumitCheckout()');
    expect(success).toContain("setState('awaiting_verification')");
    expect(success.indexOf("setState('awaiting_verification')")).toBeLessThan(
      success.indexOf('verifyPayment({')
    );
    const surface = read('components/business-web/SumitReturnSurface.tsx');
    expect(surface).toContain('awaiting_verification: {');
    expect(surface).toContain('התשלום ממתין לאימות.');
    expect(surface).not.toContain('לא שינינו את מצב המנוי');
    expect(surface).toContain('אל תשלמו שוב');
  });

  test('an inconclusive return cannot claim failure or advance onboarding', () => {
    expect(success).not.toContain("setState('failed')");
    expect(success).toContain(".catch(() => setState('unconfirmed'))");
    expect(success).toContain("state === 'verified' && isMarketingCheckout");
    const surface = read('components/business-web/SumitReturnSurface.tsx');
    expect(surface).toContain('צריך לבדוק את מצב המנוי');
    expect(surface).toContain('אל תשלמו שוב');
  });

  test('verified success requires a server verification result with active state', () => {
    expect(isVerifiedActiveSumitResult({ ok: true })).toBe(false);
    expect(
      isVerifiedActiveSumitResult({ ok: true, subscriptionStatus: 'inactive' })
    ).toBe(false);
    expect(
      isVerifiedActiveSumitResult({ ok: true, subscriptionStatus: 'active' })
    ).toBe(true);
    expect(success).toContain('api.sumitBilling.verifySUMITCheckoutPayment');
    expect(success).toContain('verifyPayment({');
    expect(success).toContain("setState('verified')");
    expect(success.indexOf('verifyPayment({')).toBeLessThan(
      success.indexOf("setState('verified')")
    );
    expect(success).not.toMatch(/params\.(amount|plan|currency|success)/);
  });

  test('cancel return is presentation-only and never cancels a subscription', () => {
    expect(cancel).toMatch(/<SumitReturnSurface\s+state="canceled"/);
    expect(cancel).not.toContain('cancelSUMITRecurring');
    expect(cancel).not.toContain('useAction');
  });

  test('expired authentication shows safe re-authentication and never verifies anonymously', () => {
    expect(success).toContain('if (!isAuthenticated)');
    expect(success).toContain(
      '<SumitReturnSurface state="reauthentication" />'
    );
    expect(success).toContain('!isAuthenticated || attemptedRef.current');
    expect(success).not.toContain('authError');
    expect(success).not.toContain('error.message');
    const surface = read('components/business-web/SumitReturnSurface.tsx');
    expect(surface).toContain('נדרשת התחברות מחדש כדי לאמת את התשלום.');
    expect(surface).toContain("resolveBusinessSignedOutHref('web')");
  });

  test('redirect URLs are metadata and require external SUMIT configuration', () => {
    const backend = read('convex/sumitBilling.ts');
    const docs = read('docs/SUMIT_BILLING_FOUNDATION.md');
    expect(backend).toContain('Returning them does not configure SUMIT');
    expect(docs).toMatch(
      /They do not configure the SUMIT hosted\s+payment page automatically\./
    );
    expect(docs).toContain('configured externally in SUMIT');
  });

  test('native purchase routes remain isolated from Business Web checkout', () => {
    const nativeSubscription = read(
      'app/(authenticated)/(business)/settings-business-subscription.tsx'
    );
    expect(nativeSubscription).not.toContain('createSUMITCheckout');
    expect(nativeSubscription).not.toContain('paymentPageLink');
    const nativeSuccess = read('app/billing/sumit/success.tsx');
    const nativeCancel = read('app/billing/sumit/cancel.tsx');
    const nativeBilling = read('app/(web-business)/business/billing.tsx');
    for (const source of [nativeSuccess, nativeCancel, nativeBilling]) {
      expect(source).toContain('NativeCompanionRedirect');
      expect(source).not.toContain('SumitReturnSurface');
      expect(source).not.toContain('BusinessWebBilling');
      expect(source).not.toContain('paymentPageLink');
    }
  });

  test('new web sources contain no SUMIT secret or product URL', () => {
    const sources = [
      billingSource,
      success,
      cancel,
      read('lib/billing/sumitWebReturn.ts'),
    ].join('\n');
    expect(sources).not.toMatch(/SUMIT_API_KEY|EXPO_PUBLIC_SUMIT_/);
    expect(sources).not.toMatch(/https:\/\/[^\s'"]*sumit/i);
  });
});

test('daily equivalents use the canonical full charges for both billing periods', () => {
  const plans = ['starter', 'pro', 'premium'];
  expect(
    plans.map((plan) =>
      estimatedDailyPrice(planConfig[plan].pricing.monthly, 'monthly')
    )
  ).toEqual(['4.90', '9.83', '16.41']);
  expect(
    plans.map((plan) =>
      estimatedDailyPrice(planConfig[plan].pricing.yearly, 'yearly')
    )
  ).toEqual(['4.08', '8.19', '13.67']);
});

test('checkout stays on the origin holding the business session', () => {
  const site = 'https://review.stampaix-web-qa.pages.dev';
  const preview = 'https://601931c6.stampaix-web-qa.pages.dev';
  const urls = {
    successUrl: `${site}/billing/sumit/success`,
    cancelUrl: `${site}/billing/sumit/cancel`,
  };
  expect(canOpenSumitCheckout(site, urls)).toBe(true);
  expect(canOpenSumitCheckout(preview, urls)).toBe(false);
  for (const bad of [
    undefined,
    '/relative',
    preview,
    `${site}.example.org`,
    `${site}:444`,
  ]) {
    expect(canOpenSumitCheckout(site, { ...urls, successUrl: bad })).toBe(
      false
    );
    expect(canOpenSumitCheckout(site, { ...urls, cancelUrl: bad })).toBe(false);
  }
  const code = read('components/business-web/BusinessWebBilling.tsx');
  const guard = code.indexOf('if (!canOpenSumitCheckout(');
  expect(guard).toBeGreaterThan(0);
  expect(guard).toBeLessThan(code.indexOf('window.location.assign('));
});
