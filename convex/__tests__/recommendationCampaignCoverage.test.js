import { describe, expect, test } from 'bun:test';
import {
  getConfiguredWinbackCoverage,
  isStoredCampaignCreationStillNeeded,
} from '../lib/recommendationCampaignCoverage';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;
function winback(overrides = {}) {
  return {
    _id: 'campaign_1',
    businessId: 'business_1',
    type: 'winback',
    isActive: true,
    status: 'active',
    activationStatus: 'active',
    automationEnabled: true,
    schedule: { mode: 'recurring' },
    rules: { audience: 'inactive_days', daysInactive: 30 },
    channels: ['in_app'],
    ...overrides,
  };
}
function coverage(campaigns) {
  return getConfiguredWinbackCoverage({
    businessId: 'business_1',
    now: NOW,
    campaigns,
    activeProgramIds: new Set(['p1', 'p2']),
    activeMemberships: [
      { userId: 'u1', programId: 'p1', lastStampAt: NOW - 45 * DAY },
      { userId: 'u1', programId: 'p2', lastStampAt: NOW - 45 * DAY },
      { userId: 'u2', programId: 'p2', lastStampAt: NOW - 35 * DAY },
    ],
    atRiskLastVisitByCustomer: new Map([
      ['u1', NOW - 45 * DAY],
      ['u2', NOW - 35 * DAY],
    ]),
  });
}
describe('active winback coverage', () => {
  test('business-wide recurring campaign covers unique customers, not cards', () => {
    expect(coverage([winback()])).toEqual({
      configured: true,
      coveredCount: 2,
    });
  });
  test('program and day limits are respected', () => {
    expect(coverage([winback({ programId: 'p1' })])).toEqual({
      configured: true,
      coveredCount: 1,
    });
    expect(
      coverage([
        winback({ rules: { audience: 'inactive_days', daysInactive: 40 } }),
      ])
    ).toEqual({ configured: true, coveredCount: 1 });
    expect(
      coverage([
        winback({ programId: 'p1' }),
        winback({ _id: 'campaign_2', programId: 'p2' }),
      ])
    ).toEqual({ configured: true, coveredCount: 2 });
  });
  test('draft, paused, archived, inconsistent, different business/type and missing channel do not count', () => {
    const cases = [
      winback({
        status: 'draft',
        activationStatus: 'draft',
        automationEnabled: false,
        schedule: { mode: 'send_now' },
      }),
      winback({
        status: 'paused',
        activationStatus: 'paused',
        automationEnabled: false,
      }),
      winback({ isActive: false }),
      winback({ activationStatus: 'draft' }),
      winback({ businessId: 'business_2' }),
      winback({ type: 'promo' }),
      winback({ channels: [] }),
      winback({ programId: 'archived_program' }),
    ];
    for (const campaign of cases)
      expect(coverage([campaign])).toEqual({
        configured: false,
        coveredCount: 0,
      });
  });
});
describe('stored campaign creation freshness', () => {
  const base = { now: NOW, activeProgramIds: ['p1', 'p2'], campaigns: [] };
  test('both inactivity and activity-drop prompts stop when matching ongoing campaign exists', () => {
    for (const stateKey of ['ACTIVITY_DROP', 'INACTIVE_CUSTOMERS_HIGH']) {
      expect(
        isStoredCampaignCreationStillNeeded({
          ...base,
          stateKey,
          campaigns: [winback()],
        })
      ).toBe(false);
      expect(
        isStoredCampaignCreationStillNeeded({
          ...base,
          stateKey,
          campaigns: [winback({ programId: 'p1' })],
          targetProgramId: 'p2',
        })
      ).toBe(true);
    }
  });
  test('welcome and first-campaign prompts stop when their action has been taken', () => {
    const welcome = winback({
      type: 'welcome',
      rules: { audience: 'new_customers', joinedWithinDays: 14 },
    });
    for (const stateKey of [
      'NO_WELCOME_CAMPAIGN',
      'MISSING_NEW_CUSTOMER_FOLLOWUP',
    ]) {
      expect(
        isStoredCampaignCreationStillNeeded({
          ...base,
          stateKey,
          campaigns: [welcome],
        })
      ).toBe(false);
      expect(
        isStoredCampaignCreationStillNeeded({
          ...base,
          stateKey,
          campaigns: [winback()],
        })
      ).toBe(true);
    }
    for (const stateKey of ['LOW_FEATURE_ADOPTION', 'LOW_BEHAVIORAL_SIGNAL']) {
      expect(
        isStoredCampaignCreationStillNeeded({
          ...base,
          stateKey,
          campaigns: [winback()],
        })
      ).toBe(false);
    }
  });
  test('draft satisfies creation, paused campaign does not satisfy ongoing winback, and unknown source fails closed', () => {
    expect(
      isStoredCampaignCreationStillNeeded({
        ...base,
        stateKey: 'INACTIVE_CUSTOMERS_HIGH',
        campaigns: [
          winback({
            status: 'draft',
            activationStatus: 'draft',
            automationEnabled: false,
            schedule: { mode: 'send_now' },
          }),
        ],
      })
    ).toBe(false);
    expect(
      isStoredCampaignCreationStillNeeded({
        ...base,
        stateKey: 'INACTIVE_CUSTOMERS_HIGH',
        campaigns: [
          winback({
            status: 'paused',
            activationStatus: 'paused',
            automationEnabled: false,
          }),
        ],
      })
    ).toBe(true);
    expect(
      isStoredCampaignCreationStillNeeded({
        ...base,
        stateKey: 'INACTIVE_CUSTOMERS_HIGH',
        sourceComplete: false,
      })
    ).toBe(false);
    expect(
      isStoredCampaignCreationStillNeeded({
        ...base,
        stateKey: 'CAMPAIGN_RESULT_READY',
        sourceComplete: false,
      })
    ).toBe(true);
  });
});
