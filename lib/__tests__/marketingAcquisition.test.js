import { afterEach, beforeEach, expect, test } from 'bun:test';
import {
  captureMarketingOffer,
  clearMarketingAcquisition,
  getMarketingAcquisition,
  isMarketingCheckout,
  parseMarketingOffer,
  reconcileMarketingAccount,
  resolveMarketingActivation,
  startMarketingAcquisition,
  updateMarketingAcquisition,
} from '../onboarding/marketingAcquisition';

function browserStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
  };
}
let previousWindow;
beforeEach(() => {
  previousWindow = globalThis.window;
  globalThis.window = {
    sessionStorage: browserStorage(),
    localStorage: browserStorage(),
  };
});
afterEach(() => {
  if (previousWindow === undefined) delete globalThis.window;
  else globalThis.window = previousWindow;
});

const eligible = { hasBusiness: false, hasDraft: false };
const offer = { plan: 'pro', period: 'yearly' };

for (const plan of ['starter', 'pro', 'premium']) {
  for (const period of ['monthly', 'yearly']) {
    test(`preserves ${plan} ${period} through sign-in and scoped resume`, () => {
      const selected = parseMarketingOffer({
        intent: 'business',
        plan,
        period,
        amount: '1',
      });
      expect(selected).toEqual({ plan, period });
      expect(captureMarketingOffer(selected, null)).toBe(true);
      expect(getMarketingAcquisition('owner')).toBeNull();
      reconcileMarketingAccount('owner');
      expect(startMarketingAcquisition('owner', eligible)).toBe(true);
      expect(
        updateMarketingAcquisition('owner', { businessId: 'draft-business' })
      ).toBe(true);
      window.sessionStorage.clear();
      expect(getMarketingAcquisition('owner', 'draft-business')).toMatchObject({
        plan,
        period,
      });
      expect(getMarketingAcquisition('owner', 'different-business')).toBeNull();
      expect(
        getMarketingAcquisition('new-account', 'draft-business')
      ).toBeNull();
      expect(
        getMarketingAcquisition('owner', 'draft-business', 'additional')
      ).toBeNull();
    });
  }
}

test('rejects malformed offers and preserves both organic entry paths', () => {
  expect(parseMarketingOffer({ ...offer })).toBeNull();
  expect(
    parseMarketingOffer({ ...offer, intent: ['business', 'customer'] })
  ).toBeNull();
  expect(
    parseMarketingOffer({
      ...offer,
      intent: 'business',
      period: ['yearly', 'monthly'],
    })
  ).toBeNull();
  expect(
    parseMarketingOffer({ ...offer, intent: 'business', plan: 'custom' })
  ).toBeNull();
  expect(startMarketingAcquisition('owner', eligible)).toBe(false);
  for (const eligibility of [
    { ...eligible, hasBusiness: true },
    { ...eligible, hasDraft: true },
  ]) {
    captureMarketingOffer(offer, 'owner');
    expect(startMarketingAcquisition('owner', eligibility)).toBe(false);
    expect(startMarketingAcquisition('owner', eligible)).toBe(false);
  }
});

test('a different account cannot claim a bound intent and plain signup clears a pending offer', () => {
  captureMarketingOffer(offer, null);
  reconcileMarketingAccount('first');
  expect(startMarketingAcquisition('second', eligible)).toBe(false);
  reconcileMarketingAccount('second');
  expect(startMarketingAcquisition('first', eligible)).toBe(false);
  captureMarketingOffer(offer, null);
  captureMarketingOffer(null, null);
  expect(startMarketingAcquisition('first', eligible)).toBe(false);
});

test('deliberate selection, checkout correlation and completion stay business-scoped', () => {
  captureMarketingOffer(offer, 'owner');
  startMarketingAcquisition('owner', eligible);
  updateMarketingAcquisition('owner', { businessId: 'business' });
  expect(
    updateMarketingAcquisition('owner', {
      businessId: 'other',
      plan: 'starter',
    })
  ).toBe(false);
  updateMarketingAcquisition('owner', {
    plan: 'premium',
    period: 'monthly',
    checkoutId: 'payment',
  });
  expect(getMarketingAcquisition('owner', 'business')).toMatchObject({
    plan: 'premium',
    period: 'monthly',
  });
  expect(isMarketingCheckout('owner', 'payment')).toBe(true);
  expect(isMarketingCheckout('other', 'payment')).toBe(false);
  expect(isMarketingCheckout('owner', 'other-payment')).toBe(false);
  clearMarketingAcquisition('owner', 'business');
  expect(getMarketingAcquisition('owner', 'business')).toBeNull();
});

test('only the verified billing identity of this draft unlocks the card editor', () => {
  expect(resolveMarketingActivation('draft', undefined)).toBe('loading');
  expect(resolveMarketingActivation('draft', null)).toBe('unavailable');
  expect(
    resolveMarketingActivation('draft', {
      businessId: 'other',
      hasCurrentPaidAccess: true,
    })
  ).toBe('unavailable');
  expect(
    resolveMarketingActivation('draft', {
      businessId: 'draft',
      hasCurrentPaidAccess: false,
    })
  ).toBe('checkout');
  expect(
    resolveMarketingActivation('draft', {
      businessId: 'draft',
      hasCurrentPaidAccess: true,
    })
  ).toBe('card');
});

test('finishing an older tab preserves a different checkout in shared storage', () => {
  const first = window.sessionStorage;
  captureMarketingOffer(offer, 'owner');
  startMarketingAcquisition('owner', eligible);
  updateMarketingAcquisition('owner', {
    businessId: 'business',
    checkoutId: 'first',
  });
  window.sessionStorage = browserStorage();
  expect(getMarketingAcquisition('owner', 'business')?.checkoutId).toBe(
    'first'
  );
  expect(
    updateMarketingAcquisition('owner', {
      businessId: 'business',
      checkoutId: 'second',
    })
  ).toBe(true);
  window.sessionStorage = first;
  clearMarketingAcquisition('owner', 'business');
  expect(getMarketingAcquisition('owner')).toBeNull();
  window.sessionStorage = browserStorage();
  expect(isMarketingCheckout('owner', 'second')).toBe(true);
  clearMarketingAcquisition('owner', 'business');
  expect(isMarketingCheckout('owner', 'second')).toBe(false);
});
