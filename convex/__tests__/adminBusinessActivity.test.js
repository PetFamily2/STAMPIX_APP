import { describe, expect, test } from 'bun:test';
import { getBusinessActivity } from '../adminWeb';

function fixture({
  identity = 'admin',
  businesses = ['a', 'b'],
  rows = {},
} = {}) {
  const reads = [];
  const users = {
    admin: { isAdmin: true, isActive: true },
    inactive: { isAdmin: true, isActive: false },
    team: { isAdmin: false, role: 'admin', isActive: true },
    manager: { isAdmin: false, role: 'manager', isActive: true },
    customer: { isAdmin: false, role: 'customer', isActive: true },
  };
  return {
    reads,
    ctx: {
      auth: {
        getUserIdentity: async () => (identity ? { subject: identity } : null),
      },
      db: {
        async get(id) {
          reads.push(['get', id]);
          return users[id] ?? (businesses.includes(id) ? { _id: id } : null);
        },
        query(table) {
          let result = rows[table] ?? [];
          const indexQuery = {
            eq(field, value) {
              reads.push(['eq', table, field, value]);
              result = result.filter((row) => row[field] === value);
              return indexQuery;
            },
          };
          const query = {
            withIndex(index, select) {
              reads.push(['index', table, index]);
              select(indexQuery);
              return query;
            },
            order(direction) {
              expect(direction).toBe('desc');
              return query;
            },
            async take(limit) {
              reads.push(['take', table, limit]);
              return [...result]
                .sort((a, b) => b.createdAt - a.createdAt)
                .slice(0, limit);
            },
          };
          return query;
        },
      },
    },
  };
}

describe('system admin business operational activity', () => {
  test('rejects signed-out, inactive, merchant, platform staff and customer roles before business access', async () => {
    for (const identity of [null, 'inactive', 'manager', 'team', 'customer']) {
      const { ctx, reads } = fixture({ identity });
      await expect(
        getBusinessActivity._handler(ctx, { businessId: 'a' })
      ).rejects.toThrow(identity ? 'ADMIN_REQUIRED' : 'NOT_AUTHENTICATED');
      expect(reads).not.toContainEqual(['get', 'a']);
      expect(reads.every(([op]) => op === 'get')).toBe(true);
    }
  });

  test('reads only the authorized business, using bounded indexes and a minimal output', async () => {
    const { ctx, reads } = fixture({
      rows: {
        memberships: [
          { businessId: 'a', createdAt: 3, userId: 'customer-secret' },
          { businessId: 'b', createdAt: 8 },
        ],
        events: [
          {
            businessId: 'a',
            createdAt: 4,
            type: 'STAMP_ADDED',
            actorUserId: 'employee-secret',
            source: 'scanner_commit',
            customerUserId: 'customer-secret',
            scannerRuntimeSessionId: 'runtime-secret',
            metadata: { token: 'secret' },
          },
          { businessId: 'a', createdAt: 1, type: 'REWARD_REDEEMED' },
          { businessId: 'a', createdAt: 9, type: 'UNRECOGNIZED' },
          { businessId: 'b', createdAt: 7, type: 'STAMP_ADDED' },
        ],
        referralAdminAuditLog: [
          {
            businessId: 'a',
            createdAt: 5,
            action: 'disable_business_referral_link',
            actorAdminUserId: 'admin-secret',
            reasonNote: 'private free text',
            beforeSnapshot: { email: 'test@example.test' },
          },
          {
            businessId: 'a',
            createdAt: 6,
            redactedAt: 7,
            action: 'revoke_referral_reward',
          },
          { businessId: 'b', createdAt: 10, action: 'revoke_referral_reward' },
        ],
      },
    });
    expect(
      await getBusinessActivity._handler(ctx, { businessId: 'a' })
    ).toEqual([
      { kind: 'disable_business_referral_link', at: 5, actor: 'system_admin' },
      { kind: 'STAMP_ADDED', at: 4, actor: 'business_team' },
      { kind: 'MEMBERSHIP_CREATED', at: 3, actor: null },
      { kind: 'REWARD_REDEEMED', at: 1, actor: null },
    ]);
    expect(
      reads.filter(([op, , field]) => op === 'eq' && field === 'businessId')
    ).toHaveLength(7);
    expect(
      reads
        .filter(([op, , field]) => op === 'eq' && field === 'businessId')
        .every(([, , , value]) => value === 'a')
    ).toBe(true);
    expect(reads).toContainEqual([
      'index',
      'events',
      'by_businessId_type_createdAt',
    ]);
    expect(reads).toContainEqual([
      'index',
      'referralAdminAuditLog',
      'by_businessId_createdAt',
    ]);
    expect(
      reads.filter(([op]) => op === 'take').every(([, , limit]) => limit === 20)
    ).toBe(true);
  });

  test('returns at most the latest 20 entries across all sources', async () => {
    const { ctx } = fixture({
      rows: {
        memberships: Array.from({ length: 30 }, (_, createdAt) => ({
          businessId: 'a',
          createdAt,
        })),
        events: [
          { businessId: 'a', createdAt: 31, type: 'REWARD_REDEEMED' },
          { businessId: 'a', createdAt: 30, type: 'STAMP_REVERTED' },
        ],
      },
    });
    const items = await getBusinessActivity._handler(ctx, { businessId: 'a' });
    expect(items).toHaveLength(20);
    expect(items.map(({ at }) => at)).toEqual(
      Array.from({ length: 20 }, (_, index) => 31 - index)
    );
  });

  test('distinguishes empty and missing businesses without extra reads', async () => {
    const { ctx, reads } = fixture();
    expect(
      await getBusinessActivity._handler(ctx, { businessId: 'missing' })
    ).toBeNull();
    expect(reads).toEqual([
      ['get', 'admin'],
      ['get', 'missing'],
    ]);
    expect(
      await getBusinessActivity._handler(ctx, { businessId: 'a' })
    ).toEqual([]);
  });
});
