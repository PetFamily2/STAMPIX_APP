import { expect, test } from 'bun:test';
import {
  ownerActivityPatch,
  programNeedsActivityRestore,
  selectVerifiedBusinesses,
} from '../../convex/lib/verifiedActivityRestore';

test('only listed businesses with an owner are restored', () => {
  const selected = selectVerifiedBusinesses(
    [
      { externalId: 'keep', ownerUserId: 'owner-a', isActive: false },
      { externalId: 'other', ownerUserId: 'owner-b', isActive: false },
      { externalId: 'keep-missing-owner', isActive: false },
    ],
    ['keep']
  );
  expect(selected.map((business) => business.externalId)).toEqual(['keep']);
});

test('only explicitly active programs with a disabled flag can be reviewed', () => {
  expect(
    programNeedsActivityRestore({ isActive: false, isArchived: true })
  ).toBe(false);
  expect(
    programNeedsActivityRestore({ isActive: false, status: 'draft' })
  ).toBe(false);
  expect(programNeedsActivityRestore({ isActive: false })).toBe(false);
  expect(
    programNeedsActivityRestore({ isActive: false, status: 'archived' })
  ).toBe(false);
  expect(
    programNeedsActivityRestore({
      isActive: false,
      status: 'active',
      archivedAt: 20,
    })
  ).toBe(false);
  expect(
    programNeedsActivityRestore({ isActive: false, status: 'active' })
  ).toBe(true);
  expect(
    programNeedsActivityRestore({ isActive: true, status: 'active' })
  ).toBe(false);
});

test('missing owner activity uses the original created timestamp and keeps the original mode', () => {
  expect(ownerActivityPatch({ createdAt: 42 }, 100)).toEqual({
    customerOnboardedAt: 42,
    businessOnboardedAt: 42,
  });
  expect(
    ownerActivityPatch({ createdAt: 42, activeMode: 'customer' }, 100)
  ).toEqual({
    customerOnboardedAt: 42,
    businessOnboardedAt: 42,
  });
  expect(
    ownerActivityPatch(
      {
        createdAt: 42,
        customerOnboardedAt: 7,
        businessOnboardedAt: 8,
        activeMode: 'business',
      },
      100
    )
  ).toEqual({});
});
