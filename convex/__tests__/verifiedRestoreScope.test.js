import { expect, test } from 'bun:test';
import { restore } from '../migrations/restoreVerifiedActivity';

const business = {
  _id: 'b',
  ownerUserId: 'u',
  isActive: true,
  externalId: 'demo',
};
const item = {
  businessId: 'b',
  ownerUserId: 'u',
  programId: 'p',
  expectedUpdatedAt: 4,
};
const selected = {
  externalIds: ['demo'],
  approvedPrograms: [item],
  apply: true,
};
function setup(businesses = [business], extra = []) {
  const writes = [];
  const rows = {
    businesses,
    loyaltyPrograms: [
      {
        _id: 'p',
        businessId: 'b',
        updatedAt: 4,
        isActive: false,
        status: 'active',
      },
      {
        _id: 'draft',
        businessId: 'b',
        updatedAt: 4,
        isActive: false,
        status: 'draft',
      },
      ...extra,
    ],
  };
  const db = {
    get: async (id) => (id === 'u' ? { _id: id, isActive: true } : null),
    patch: async (...x) => writes.push(x),
    query: (name) => ({
      withIndex: (idx, apply) => {
        let selectedRows = rows[name];
        apply({
          eq: (k, v) => {
            expect(idx).toBe('by_' + k);
            selectedRows = selectedRows.filter((r) => r[k] === v);
          },
        });
        return { take: async (n) => selectedRows.slice(0, n) };
      },
    }),
  };
  return { writes, run: (args) => restore._handler({ db }, args) };
}
test('old externalIds invocation is read only', async () => {
  const { run, writes } = setup();
  expect(await run({ externalIds: ['demo'] })).toMatchObject({
    dryRun: true,
    candidates: 1,
    programsActivated: 0,
  });
  await expect(run({ externalIds: ['demo'], apply: true })).rejects.toThrow(
    'SCOPE_INVALID'
  );
  expect(writes).toEqual([]);
});
test('duplicates and inactive or deleted businesses block recovery', async () => {
  for (const rows of [
    [business, business],
    [],
    [{ ...business, closedAt: 1 }],
    [{ ...business, isActive: false }],
    [{ ...business, permanentDeletionStatus: 'running' }],
  ]) {
    const { run, writes } = setup(rows);
    await expect(run(selected)).rejects.toThrow('BUSINESS_MISMATCH');
    expect(writes).toEqual([]);
  }
});
test('all approvals must match before first write', async () => {
  for (const change of [
    { ownerUserId: 'other' },
    { businessId: 'other' },
    { expectedUpdatedAt: 3 },
    { programId: 'draft' },
  ]) {
    const { run, writes } = setup();
    await expect(
      run({ ...selected, approvedPrograms: [{ ...item, ...change }] })
    ).rejects.toThrow('REVIEW_STALE');
    await expect(
      run({
        ...selected,
        approvedPrograms: [item, { ...item, programId: 'draft' }],
      })
    ).rejects.toThrow('REVIEW_STALE');
    expect(writes).toEqual([]);
  }
});
test('an enumerated current program can only change its enabled flag and timestamp', async () => {
  const { run, writes } = setup();
  expect(await run(selected)).toMatchObject({
    programsActivated: 1,
    staffEnsured: 0,
    cardsActivated: 0,
  });
  expect(writes).toEqual([
    ['p', { isActive: true, updatedAt: expect.any(Number) }],
  ]);
});
