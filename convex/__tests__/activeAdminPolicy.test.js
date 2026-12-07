import { describe, expect, test } from 'bun:test';
import { listAccountDeletionRequestsImpl } from '../accountDeletionRequests';
import { getBusinessActivity, getOverview } from '../adminWeb';
import { adminSearchReferralRecords } from '../referrals';
import { listSupportRequests } from '../support';

const READ_BOUNDARY = 'AUTHORIZED_TEST_READ_BOUNDARY';
const endpoints = [
  [(ctx) => getOverview._handler(ctx, {}), 'ADMIN_REQUIRED'],
  [
    (ctx) => getBusinessActivity._handler(ctx, { businessId: 'test-business' }),
    'ADMIN_REQUIRED',
  ],
  [(ctx) => listSupportRequests._handler(ctx, {}), 'NOT_AUTHORIZED'],
  [listAccountDeletionRequestsImpl, 'NOT_AUTHORIZED'],
  [
    (ctx) => adminSearchReferralRecords._handler(ctx, { query: 'test' }),
    'NOT_AUTHORIZED',
  ],
];
function fixture(actor, hasIdentity = true) {
  const reads = [];
  return {
    reads,
    ctx: {
      auth: {
        getUserIdentity: async () =>
          hasIdentity ? { subject: 'viewer' } : null,
      },
      db: {
        async get(id) {
          reads.push(id);
          if (id !== 'viewer') throw new Error(READ_BOUNDARY);
          return actor;
        },
        query(table) {
          reads.push(table);
          throw new Error(READ_BOUNDARY);
        },
      },
    },
  };
}
describe('active system admin account boundary', () => {
  test('an active administrator passes authorization on every surface', async () => {
    for (const [endpoint] of endpoints) {
      const { ctx, reads } = fixture({ isAdmin: true, isActive: true });
      await expect(endpoint(ctx)).rejects.toThrow(READ_BOUNDARY);
      expect(reads[0]).toBe('viewer');
      expect(reads.length > 1).toBe(true);
    }
  });
  test('inactive, missing-status and non-admin accounts are denied before protected reads', async () => {
    for (const [endpoint, error] of endpoints) {
      for (const actor of [
        { isAdmin: true, isActive: false },
        { isAdmin: true },
        { isAdmin: false, isActive: true, role: 'admin' },
      ]) {
        const { ctx, reads } = fixture(actor);
        await expect(endpoint(ctx)).rejects.toThrow(error);
        expect(reads).toEqual(['viewer']);
      }
    }
  });
  test('signed-out requests are denied without database reads', async () => {
    for (const [endpoint] of endpoints) {
      const { ctx, reads } = fixture(null, false);
      await expect(endpoint(ctx)).rejects.toThrow('NOT_AUTHENTICATED');
      expect(reads).toEqual([]);
    }
  });
});
