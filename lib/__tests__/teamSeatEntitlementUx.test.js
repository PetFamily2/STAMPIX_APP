import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import {
  entitlementErrorToHebrewMessage,
  getEntitlementError,
} from '../entitlements/errors';
import {
  getLockedAreaCopy,
  getUpgradeAreaLabel,
} from '../subscription/lockedAreaCopy';

describe('team seat entitlement UX helpers', () => {
  test('parses and renders maxTeamSeats entitlement errors', () => {
    const parsed = getEntitlementError({
      data: {
        code: 'PLAN_LIMIT_REACHED',
        businessId: 'business_1',
        limitKey: 'maxTeamSeats',
        limitValue: 5,
        currentValue: 5,
        requiredPlan: 'premium',
      },
    });

    expect(parsed?.limitKey).toBe('maxTeamSeats');
    expect(entitlementErrorToHebrewMessage(parsed)).toContain(
      '\u05de\u05d5\u05e9\u05d1\u05d9 \u05d4\u05e6\u05d5\u05d5\u05ea'
    );
    expect(entitlementErrorToHebrewMessage(parsed)).toContain('5');
  });

  test('resolves locked copy and upgrade label for team seat limit', () => {
    const copy = getLockedAreaCopy('maxTeamSeats', 'premium');

    expect(copy.lockedTitle).toContain(
      '\u05de\u05d5\u05e9\u05d1\u05d9 \u05d4\u05e6\u05d5\u05d5\u05ea'
    );
    expect(copy.lockedSubtitle).toContain('Premium');
    expect(getUpgradeAreaLabel('maxTeamSeats')).toContain(
      '\u05de\u05d5\u05e9\u05d1\u05d9 \u05e6\u05d5\u05d5\u05ea'
    );
  });
});

test('team page uses one seat summary and keeps management controls', () => {
  const source = readFileSync(
    'components/business-web/BusinessWebTeam.tsx',
    'utf8'
  );
  expect(source).toContain('מקומות בצוות');
  expect(source).not.toContain('<SummaryCard');
  expect(source).not.toContain('הצוות עדיין כולל רק בעלים');
  expect(source).toContain('אין הזמנות ממתינות');
  expect(source).toContain('canManageMember(actorRole, member)');
  expect(source).toContain('seatLimitReached');
  expect(source).toContain('handleCancelInvite(invite)');
  expect(source).toContain('BusinessWebConfirmDialog');
});

test('web QR staff invitation reuses the authenticated server mutation', () => {
  const source = readFileSync(
    'components/business-web/BusinessWebTeam.tsx',
    'utf8'
  );
  expect(source).toContain('api.business.inviteBusinessStaffByScanToken');
  expect(source).toContain('onScan={submitScanInvite}');
  expect(source).toContain('inviteInFlight.current');
  expect(source).toContain('canManageTeam');
  expect(source).toContain('seatLimitReached');
  expect(source).toContain(
    "role: actorRole === 'owner' ? inviteRole : 'staff'"
  );
  expect(source).toContain('נדרש אישור העובד');
});
