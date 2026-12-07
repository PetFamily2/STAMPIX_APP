import { describe, expect, test } from 'bun:test';
import { measurePage } from '../managementCampaignMeasurement';

const day = 86_400_000;
const sentAt = Date.now() - 16 * day;

function fixture(count, options = {}) {
  const run = {
    _id: 'run',
    businessId: 'business',
    campaignId: 'campaign',
    sentAt,
    deliveredCount: count,
    managementMeasurement: {
      state: 'pending',
      page: 0,
      contacted: 0,
      returned: 0,
      redemptions: 0,
    },
  };
  const logs = Array.from({ length: count }, (_, i) => ({
    _id: `log-${i}`,
    businessId: 'business',
    campaignId: 'campaign',
    toUserId: i,
    createdAt: sentAt,
    _creationTime: sentAt,
    channel: 'in_app',
    status: 'sent',
  }));
  if (options.duplicate) logs[1].toUserId = 0;
  if (options.immature) logs[0]._creationTime = Date.now() - day;
  const byUser = new Map();
  for (const log of logs)
    byUser.set(log.toUserId, [...(byUser.get(log.toUserId) ?? []), log]);
  const tasks = [];
  const ctx = {
    db: {
      get: async () => run,
      patch: async (_, patch) => Object.assign(run, patch),
      query: (table) => ({
        withIndex: (index, configure) => {
          const equal = {};
          const builder = {
            eq(key, value) {
              equal[key] = value;
              return builder;
            },
            gt() {
              return builder;
            },
            lte() {
              return builder;
            },
          };
          configure(builder);
          return {
            paginate: async ({ cursor, numItems }) => {
              expect(index).toBe('by_businessId_createdAt');
              expect(equal).toEqual({
                businessId: 'business',
                createdAt: sentAt,
              });
              const offset = Number(cursor ?? 0);
              const end = offset + numItems;
              return {
                page: logs.slice(offset, end),
                isDone: end >= count,
                continueCursor: String(end),
              };
            },
            take: async (limit) => {
              if (table === 'messageLog')
                return (byUser.get(equal.toUserId) ?? []).slice(0, limit);
              expect(equal.businessId).toBe('business');
              return equal.customerUserId % 2 === 0
                ? [
                    { type: 'STAMP_ADDED' },
                    { type: 'STAMP_ADDED' },
                    { type: 'REWARD_REDEEMED', reversalEventId: 'undo' },
                  ]
                : [{ type: 'REWARD_REDEEMED' }];
            },
          };
        },
      }),
    },
    scheduler: {
      runAfter: async (_, __, args) => tasks.push(args),
      runAt: async (_, __, args) => tasks.push(args),
    },
  };
  return { ctx, run, tasks };
}

describe('paged management campaign measurement', () => {
  test('counts 10,001 contacts exactly and ignores repeated or stale checkpoints', async () => {
    const { ctx, run, tasks } = fixture(10_001);
    tasks.push({ runId: 'run', page: 0 });
    let pages = 0;
    while (tasks.length) {
      const args = tasks.shift();
      await measurePage._handler(ctx, args);
      await measurePage._handler(ctx, args);
      pages++;
    }
    expect(pages).toBeGreaterThan(1);
    expect(run.managementMeasurement).toMatchObject({
      state: 'complete',
      contacted: 10_001,
      returned: 5_001,
      redemptions: 5_000,
    });
    expect(run.summaryStatus).toBe('ready');
  });

  test('withholds ambiguous cohorts with duplicate recipient evidence', async () => {
    const { ctx, run, tasks } = fixture(2, { duplicate: true });
    await measurePage._handler(ctx, { runId: 'run', page: 0 });
    expect(run.managementMeasurement.state).toBe('unavailable');
    expect(run.summaryStatus).toBeUndefined();
    expect(tasks).toEqual([]);
  });

  test('waits from actual delivery, without advancing or partially counting', async () => {
    const { ctx, run, tasks } = fixture(2, { immature: true });
    await measurePage._handler(ctx, { runId: 'run', page: 0 });
    expect(run.managementMeasurement).toMatchObject({
      state: 'pending',
      page: 0,
      contacted: 0,
    });
    expect(tasks).toEqual([{ runId: 'run', page: 0 }]);
  });
});
