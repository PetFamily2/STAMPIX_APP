import { describe, expect, test } from 'bun:test';
import { addSumitBillingPeriod } from '../lib/billing/sumit/checkout';
import { mapVerifiedSumitPaymentEvidence } from '../lib/billing/sumit/mapToCanonical';
import { matchesSumitRecurringSchedule } from '../lib/billing/sumit/verify';

describe('SUMIT entitlement calendar boundaries', () => {
  test.each([
    ['monthly', '2026-01-31T10:00:00Z', '2026-02-28T10:00:00Z'],
    ['monthly', '2028-01-31T10:00:00Z', '2028-02-29T10:00:00Z'],
    ['monthly', '2026-12-31T10:00:00Z', '2027-01-31T10:00:00Z'],
    ['yearly', '2028-02-29T10:00:00Z', '2029-02-28T10:00:00Z'],
  ])('%s period from %s ends on %s', (billingPeriod, start, end) => {
    const occurredAt = Date.parse(start);
    const expectedEndAt = Date.parse(end);
    expect(addSumitBillingPeriod(occurredAt, billingPeriod)).toBe(
      expectedEndAt
    );
    expect(
      matchesSumitRecurringSchedule(
        {
          durationMonths: null,
          datePreviousBillingAt: occurredAt,
          dateNextBillingAt: expectedEndAt,
        },
        billingPeriod
      )
    ).toBe(true);

    const amount = billingPeriod === 'monthly' ? 299 : 2990;
    const args = {
      businessId: 'synthetic-business',
      plan: 'pro',
      billingPeriod,
      expectedAmount: amount,
      paymentId: '1001',
      validPayment: true,
      amount,
      currency: 'ILS',
      occurredAt,
      recurringId: '2001',
      providerProductId: 'synthetic-pro',
      priorSuccessfulPaymentCount: 0,
      currentProvider: null,
      currentPlan: null,
      currentPeriod: null,
      currentStatus: null,
      currentRecurringId: null,
      existingPeriodStartAt: null,
      existingPeriodEndAt: null,
      now: occurredAt,
    };
    expect(mapVerifiedSumitPaymentEvidence(args)).toMatchObject({
      ok: true,
      event: { eventKind: 'initial_payment', periodEndAt: expectedEndAt },
    });
    expect(
      mapVerifiedSumitPaymentEvidence({
        ...args,
        priorSuccessfulPaymentCount: 1,
        currentProvider: 'sumit',
        currentPlan: args.plan,
        currentPeriod: billingPeriod,
        currentStatus: 'active',
        currentRecurringId: args.recurringId,
        existingPeriodEndAt: occurredAt,
      })
    ).toMatchObject({
      ok: true,
      event: {
        eventKind: 'renewal',
        periodStartAt: occurredAt,
        periodEndAt: expectedEndAt,
      },
    });
  });
});

test('every day from 2024 to 2032 preserves UTC time, with at most an hour of DST tolerance', () => {
  const hour = 3600000;
  let cases = 0;
  for (let year = 2024; year <= 2032; year++) {
    for (let month = 0; month < 12; month++) {
      const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      for (let day = 1; day <= days; day++) {
        const start = Date.UTC(year, month, day, 23, 55, 12, 345);
        for (const [period, delta] of [
          ['monthly', 1],
          ['yearly', 12],
        ]) {
          const next = month + delta;
          const expected = Math.min(
            Date.UTC(year, next, day, 23, 55, 12, 345),
            Date.UTC(year, next + 1, 0, 23, 55, 12, 345)
          );
          expect(addSumitBillingPeriod(start, period)).toBe(expected);
          for (const offset of [-hour - 1, -hour, 0, hour, hour + 1]) {
            expect(
              matchesSumitRecurringSchedule(
                {
                  durationMonths: null,
                  datePreviousBillingAt: start,
                  dateNextBillingAt: expected + offset,
                },
                period
              )
            ).toBe(Math.abs(offset) <= hour);
          }
          cases++;
        }
      }
    }
  }
  expect(cases).toBe(6576);
});
