import { describe, expect, test } from 'bun:test';
import { searchBusinesses } from '../adminWeb';

const OLD = {
  _id: 'old-business',
  _creationTime: 1,
  name: 'בית קפה ותיק',
  externalId: 'EXT-OLD',
  businessPublicId: 'PUBLIC-OLD',
  joinCode: 'JOIN-OLD',
  ownerUserId: 'business-owner',
  isActive: false,
};

function fixture(options = {}) {
  const businesses = options.businesses ?? [OLD];
  const seen = [];
  const records = {
    admin: { isAdmin: true, isActive: true },
    manager: { role: 'manager', isAdmin: false },
    'business-owner': { email: 'owner@example.test' },
  };
  return {
    seen,
    ctx: {
      auth: {
        getUserIdentity: async () =>
          options.identity === null
            ? null
            : { subject: options.identity ?? 'admin' },
      },
      db: {
        get: async (id) => records[id] ?? null,
        query(table) {
          let result = [];
          const query = {
            withIndex(index, select) {
              seen.push(['index', table, index]);
              select({
                eq(field, value) {
                  const rows =
                    table === 'businesses'
                      ? businesses
                      : table === 'users'
                        ? [
                            records['business-owner'] && {
                              ...records['business-owner'],
                              _id: 'business-owner',
                            },
                          ]
                        : [];
                  result = rows.filter((row) => row[field] === value);
                  return this;
                },
              });
              return query;
            },
            withSearchIndex(index, select) {
              seen.push(['search', table, index]);
              select({
                search(field, term) {
                  result = businesses.filter((row) =>
                    row[field].startsWith(term)
                  );
                  return this;
                },
                eq() {
                  throw new Error(
                    'System-admin search must include closed businesses'
                  );
                },
              });
              return query;
            },
            order() {
              throw new Error(
                'Recent-business scan must not be used for name lookup'
              );
            },
            first: async () => result[0] ?? null,
            take: async (limit) => {
              seen.push(['limit', table, limit]);
              return result.slice(0, limit);
            },
          };
          return query;
        },
      },
    },
  };
}

describe('admin business search', () => {
  test('returns an older closed business by its indexed Hebrew name', async () => {
    const { ctx, seen } = fixture();
    const results = await searchBusinesses._handler(ctx, {
      term: '  בית  קפה ',
    });
    expect(results.map((row) => row.businessId)).toEqual([OLD._id]);
    expect(results[0].isActive).toBe(false);
    expect(seen).toContainEqual(['search', 'businesses', 'search_public_name']);
  });

  test('preserves exact external, public and join identifiers', async () => {
    const { ctx } = fixture();
    for (const term of [OLD.externalId, OLD.businessPublicId, OLD.joinCode]) {
      expect(
        (await searchBusinesses._handler(ctx, { term }))[0].businessId
      ).toBe(OLD._id);
    }
  });

  test('preserves owner email lookup and bounds results', async () => {
    const businesses = Array.from({ length: 30 }, (_, i) => ({
      ...OLD,
      _id: `owned-${i}`,
    }));
    const { ctx, seen } = fixture({ businesses });
    const results = await searchBusinesses._handler(ctx, {
      term: 'OWNER@example.test',
    });
    expect(results).toHaveLength(20);
    expect(seen).toContainEqual(['limit', 'businesses', 20]);
    expect(seen.some(([op]) => op === 'search')).toBe(false);
  });

  test('rejects non-admins and signed-out callers before accessing records', async () => {
    for (const [identity, message] of [
      ['manager', 'ADMIN_REQUIRED'],
      [null, 'NOT_AUTHENTICATED'],
    ]) {
      const { ctx, seen } = fixture({ identity });
      await expect(
        searchBusinesses._handler(ctx, { term: 'בית' })
      ).rejects.toThrow(message);
      expect(seen).toEqual([]);
    }
  });
});
