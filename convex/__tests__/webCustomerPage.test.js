import { expect, test } from 'bun:test';
import { listBusinessCustomerPage } from '../customerCards';
import { webCustomerPage } from '../lib/webCustomerPage';
import { baseTables, buildCtx } from './helpers/scannerFixtures';

const args = {
  businessId: 'business_1',
  routeFilter: null,
  search: '',
  pageIndex: 0,
};
const load = (ctx, extra = {}) =>
  listBusinessCustomerPage._handler(ctx, { ...args, ...extra });

test.each([
  'owner',
  'manager',
  'staff',
])('authorized %s sees the current business only and no contact fallback', async (role) => {
  const t = baseTables();
  t.businessStaff[0].staffRole = role;
  Object.assign(t.users[1], {
    fullName: undefined,
    email: 'never-sent@example.invalid',
    externalId: 'not-public',
    phone: 'phone-fixture',
  });
  const membership = {
    _id: 'card',
    userId: 'customer_1',
    businessId: 'business_1',
    programId: 'program_1',
    currentStamps: 2,
    isActive: true,
    createdAt: Date.now() - 5000,
  };
  t.memberships.push(
    membership,
    { ...membership, _id: 'card_2' },
    { ...membership, _id: 'other', businessId: 'other', userId: 'another-user' }
  );
  const ctx = buildCtx(t);
  const result = await load(ctx, { search: 'PHONE-fixture' });
  expect(result).toMatchObject({
    total: 1,
    filtered: 1,
    rows: [{ customerId: 'customer_1', name: 'לקוח', loyaltyProgress: 2 }],
  });
  expect(JSON.stringify(result)).not.toMatch(
    /phone|never-sent|not-public|primaryMembershipId|customerValueTier|another-user/i
  );
  expect((await load(ctx, { search: 'never-sent' })).filtered).toBe(0);
  await expect(load(ctx, { businessId: 'other' })).rejects.toThrow(
    'NOT_AUTHORIZED'
  );
});
test('inactive, unsigned and malformed requests are rejected before building a customer snapshot', async () => {
  const t = baseTables();
  await expect(load(buildCtx(t, null))).rejects.toThrow('NOT_AUTHENTICATED');
  for (const input of [
    { search: 'x'.repeat(129) },
    { pageIndex: -1 },
    { pageIndex: 1.5 },
  ]) {
    await expect(load(buildCtx(t), input)).rejects.toThrow(
      'INVALID_CUSTOMER_PAGE'
    );
  }
  t.businessStaff[0].isActive = false;
  await expect(load(buildCtx(t))).rejects.toThrow('NOT_AUTHORIZED');
});
test('10001 customer projections preserve the total, filter across pages and limit every response', () => {
  const customers = Array.from({ length: 10001 }, (_, i) => ({
    customerId: String(i),
    name: 'name ' + i,
    phone: 'hidden ' + i,
    primaryProgramName: 'coffee',
    customerState: i % 2 ? 'ACTIVE' : 'NEW',
    customerValueTier: 'hidden',
  }));
  const page = webCustomerPage(customers, { ...args, pageIndex: 200 });
  expect(page).toMatchObject({
    total: 10001,
    filtered: 10001,
    counts: { ACTIVE: 5000, NEW: 5001 },
    start: 10000,
    end: 10001,
    hasNext: false,
  });
  expect(page.rows[0].customerId).toBe('10000');
  const filtered = webCustomerPage(customers, {
    ...args,
    pageIndex: 100,
    routeFilter: 'new_customers',
  });
  expect(filtered.filtered).toBe(5001);
  expect(filtered.rows.map((x) => x.customerId)).toEqual(['10000']);
  const first = webCustomerPage(customers, {
    ...args,
    routeFilter: 'new_customers',
    stateFilter: 'ACTIVE',
    search: 'COFFEE',
  });
  expect(first.rows).toHaveLength(50);
  expect(first.filtered).toBe(5000);
  expect(JSON.stringify(first)).not.toContain('hidden');
  expect(first.rows.every((x) => x.customerState === 'ACTIVE')).toBe(true);
  expect(
    webCustomerPage(customers, {
      ...args,
      routeFilter: 'new_customers',
      stateFilter: null,
    }).filtered
  ).toBe(10001);
  expect(
    webCustomerPage(customers, { ...args, search: 'hidden 10000' }).rows[0]
      .customerId
  ).toBe('10000');
});
