import { afterEach, describe, expect, test } from 'bun:test';
import { getFunctionName } from 'convex/server';

import {
  deliverQueuedPush,
  disablePushToken,
  recoverPendingPushOutbox,
  registerPushToken,
  retireQueuedNativePush,
  sendPushNotificationToUser,
} from '../pushNotifications';

const USER_ID = 'user_push_1';
const BUSINESS_ID = 'business_push_1';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function createMockCtx(initial = {}, authUserId = USER_ID) {
  const tableNames = [
    'users',
    'pushTokens',
    'pushDeliveryLog',
    'pushDeliveryOutbox',
  ];
  const state = Object.fromEntries(
    tableNames.map((tableName) => [
      tableName,
      new Map((initial[tableName] ?? []).map((row) => [row._id, { ...row }])),
    ])
  );

  if (!state.users.has(authUserId)) {
    state.users.set(authUserId, {
      _id: authUserId,
      name: 'Push User',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }

  const rows = (tableName) => Array.from(state[tableName].values());
  const buildResult = (tableName, indexFilters = [], predicates = []) => {
    const filtered = rows(tableName).filter(
      (row) =>
        indexFilters.every(([field, value, op]) =>
          op === 'lte' ? row[field] <= value : row[field] === value
        ) && predicates.every((predicate) => predicate(row))
    );

    return {
      filter: (buildFilter) => {
        const q = {
          field: (field) => field,
          eq: (field, value) => (row) => row[field] === value,
        };
        const predicate = buildFilter(q);
        return buildResult(
          tableName,
          indexFilters,
          typeof predicate === 'function'
            ? [...predicates, predicate]
            : predicates
        );
      },
      collect: async () => filtered,
      take: async (limit) => filtered.slice(0, limit),
      first: async () => filtered[0] ?? null,
    };
  };

  return {
    db: {
      get: async (id) => {
        for (const tableName of tableNames) {
          const row = state[tableName].get(id);
          if (row) {
            return row;
          }
        }
        return null;
      },
      insert: async (tableName, doc) => {
        const id = doc._id ?? `${tableName}_${state[tableName].size + 1}`;
        state[tableName].set(id, { _id: id, ...doc });
        return id;
      },
      patch: async (id, patch) => {
        for (const tableName of tableNames) {
          const row = state[tableName].get(id);
          if (row) {
            state[tableName].set(id, { ...row, ...patch });
            return;
          }
        }
        throw new Error(`UNKNOWN_PATCH_TARGET:${id}`);
      },
      query: (tableName) => ({
        withIndex: (_indexName, buildIndex) => {
          const indexFilters = [];
          const q = {
            eq(field, value) {
              indexFilters.push([field, value]);
              return q;
            },
            lte(field, value) {
              indexFilters.push([field, value, 'lte']);
              return q;
            },
          };
          buildIndex(q);
          return buildResult(tableName, indexFilters);
        },
        collect: async () => rows(tableName),
        first: async () => rows(tableName)[0] ?? null,
      }),
    },
    auth: {
      getUserIdentity: async () => ({
        subject: `${authUserId}|session_push_1`,
      }),
    },
    rows,
    scheduled: [],
    scheduler: {
      runAfter: async () => {},
    },
  };
}

function buildPushToken(overrides = {}) {
  const now = Date.now();
  return {
    _id: 'push_token_1',
    userId: USER_ID,
    token: 'ExponentPushToken[test-token]',
    platform: 'ios',
    isActive: true,
    createdAt: now,
    updatedAt: now,
    lastRegisteredAt: now,
    ...overrides,
  };
}

describe('push token registration', () => {
  test('rejects new native destinations without modifying any token', async () => {
    const ctx = createMockCtx();
    await expect(
      registerPushToken._handler(ctx, {
        token: 'ExponentPushToken[new-token]',
        platform: 'android',
      })
    ).rejects.toThrow('NATIVE_PUSH_RETIRED');
    expect(ctx.rows('pushTokens')).toHaveLength(0);
  });

  test('disables only the authenticated user token', async () => {
    const ctx = createMockCtx({
      pushTokens: [
        buildPushToken(),
        buildPushToken({
          _id: 'push_token_other',
          userId: 'user_other',
          token: 'ExponentPushToken[other-token]',
        }),
      ],
    });

    await disablePushToken._handler(ctx, {
      token: 'ExponentPushToken[test-token]',
    });
    await disablePushToken._handler(ctx, {
      token: 'ExponentPushToken[other-token]',
    });

    expect(ctx.rows('pushTokens')).toContainEqual(
      expect.objectContaining({
        token: 'ExponentPushToken[test-token]',
        isActive: false,
      })
    );
    expect(ctx.rows('pushTokens')).toContainEqual(
      expect.objectContaining({
        token: 'ExponentPushToken[other-token]',
        isActive: true,
      })
    );
  });
});

describe('transactional push outbox', () => {
  test('enqueue does not contact an external provider during a mutation', async () => {
    const ctx = createMockCtx({ pushTokens: [buildPushToken()] });
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      throw new Error('transport must not run in a mutation');
    };
    const first = await sendPushNotificationToUser(ctx, {
      businessId: BUSINESS_ID,
      toUserId: USER_ID,
      campaignId: 'campaign_1',
      title: 'Campaign',
      body: 'Hello',
    });
    const again = await sendPushNotificationToUser(ctx, {
      businessId: BUSINESS_ID,
      toUserId: USER_ID,
      campaignId: 'campaign_1',
      title: 'Campaign',
      body: 'Hello',
    });
    expect(first.queued).toBeTrue();
    expect(again.queued).toBeFalse();
    expect(calls).toBe(0);
    expect(ctx.rows('pushDeliveryOutbox')).toHaveLength(1);
    expect(ctx.rows('pushDeliveryLog')).toHaveLength(0);
  });

  test('separate recurring runs deliver distinct intents while a replay is deduplicated', async () => {
    const ctx = createMockCtx({ pushTokens: [buildPushToken()] });
    const args = {
      businessId: BUSINESS_ID,
      campaignId: 'campaign_1',
      toUserId: USER_ID,
      title: 'Recurring campaign',
      body: 'Hello again',
    };
    expect(
      (
        await sendPushNotificationToUser(ctx, {
          ...args,
          dedupeKey: 'campaign_automation:campaign_1:run_1',
        })
      ).queued
    ).toBe(true);
    expect(
      (
        await sendPushNotificationToUser(ctx, {
          ...args,
          dedupeKey: 'campaign_automation:campaign_1:run_1',
        })
      ).queued
    ).toBe(false);
    expect(
      (
        await sendPushNotificationToUser(ctx, {
          ...args,
          dedupeKey: 'campaign_automation:campaign_1:run_2',
        })
      ).queued
    ).toBe(true);
    expect(ctx.rows('pushDeliveryOutbox')).toHaveLength(2);
  });
});

test('outbox recovery schedules pending browser work but never retries stale claimed work', async () => {
  const now = Date.now();
  const ctx = createMockCtx({
    pushDeliveryOutbox: [
      {
        _id: 'old_unsent_native',
        status: 'pending',
        toUserId: USER_ID,
        createdAt: now,
      },
      {
        _id: 'old_inflight_native',
        status: 'sending',
        toUserId: USER_ID,
        claimedAt: now - 16 * 60 * 1000,
        createdAt: now,
      },
      {
        _id: 'web_pending',
        status: 'sent',
        toUserId: USER_ID,
        webDeliveryStatus: 'pending',
        createdAt: now,
      },
      {
        _id: 'web_stale',
        status: 'sent',
        toUserId: USER_ID,
        webDeliveryStatus: 'sending',
        webClaimedAt: now - 16 * 60 * 1000,
        createdAt: now,
      },
      {
        _id: 'web_unknown',
        status: 'sent',
        toUserId: USER_ID,
        webDeliveryStatus: 'unknown',
        createdAt: now,
      },
    ],
  });
  const scheduled = [];
  ctx.scheduler = {
    runAfter: async (_delay, _ref, args) => scheduled.push(args),
  };
  const env = {
    STAMPAIX_ENV: 'preview',
    WEB_PUSH_ENABLED: 'true',
    WEB_PUSH_VAPID_PUBLIC_KEY: 'test-public',
    WEB_PUSH_VAPID_PRIVATE_KEY: 'test-private',
    WEB_PUSH_VAPID_SUBJECT: 'mailto:test@example.com',
  };
  const previous = Object.fromEntries(
    Object.keys(env).map((key) => [key, process.env[key]])
  );
  Object.assign(process.env, env);
  try {
    delete process.env.WEB_PUSH_VAPID_PRIVATE_KEY;
    const paused = await recoverPendingPushOutbox._handler(ctx, {});
    expect(paused.nativeRetired).toBe(1);
    expect(paused.unknown).toBe(1);
    expect(paused.webScheduled).toBe(0);
    expect(paused.webUnknown).toBe(1);
    expect(scheduled).toEqual([]);
    process.env.WEB_PUSH_VAPID_PRIVATE_KEY = env.WEB_PUSH_VAPID_PRIVATE_KEY;
    const resumed = await recoverPendingPushOutbox._handler(ctx, {});
    expect(resumed.webScheduled).toBe(1);
    expect(resumed.webUnknown).toBe(0);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  expect(scheduled).toEqual([{ userId: USER_ID, outboxId: 'web_pending' }]);
  expect(
    ctx.rows('pushDeliveryOutbox').find((row) => row._id === 'web_stale')
      .webDeliveryStatus
  ).toBe('unknown');
});

test('already scheduled native tasks do not send or interfere with browser work', async () => {
  const ctx = createMockCtx({
    pushDeliveryOutbox: [
      { _id: 'legacy', status: 'pending', webDeliveryStatus: 'pending' },
    ],
    pushTokens: [buildPushToken()],
  });
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw new Error('unexpected network');
  };
  ctx.runMutation = (_ref, args) => retireQueuedNativePush._handler(ctx, args);
  for (let i = 0; i < 2; i++)
    expect(
      await deliverQueuedPush._handler(ctx, { outboxId: 'legacy' })
    ).toEqual({
      status: 'native_transport_retired',
    });
  expect(calls).toBe(0);
  expect(ctx.rows('pushTokens')[0].isActive).toBe(true);
  expect(ctx.rows('pushDeliveryOutbox')[0]).toMatchObject({
    status: 'skipped',
    outcome: 'native_transport_retired',
    webDeliveryStatus: 'pending',
  });
});

test('an opted-in campaign schedules only guarded Web Push, once', async () => {
  const ctx = createMockCtx({ pushTokens: [buildPushToken()] });
  const calls = [];
  ctx.scheduler = {
    runAfter: async (_delay, ref, args) =>
      calls.push([getFunctionName(ref), args]),
  };
  const env = { STAMPAIX_ENV: 'preview', WEB_PUSH_ENABLED: 'true' };
  const previous = Object.fromEntries(
    Object.keys(env).map((key) => [key, process.env[key]])
  );
  Object.assign(process.env, env);
  try {
    const send = () =>
      sendPushNotificationToUser(ctx, {
        businessId: BUSINESS_ID,
        campaignId: 'campaign_1',
        toUserId: USER_ID,
        title: 'Campaign',
        body: 'Hello',
      });
    await send();
    await send();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  const outbox = ctx.rows('pushDeliveryOutbox')[0];
  expect(outbox.status).toBe('skipped');
  expect(outbox.webDeliveryStatus).toBe('pending');
  expect(calls).toEqual([
    ['webPushDelivery:send', { userId: USER_ID, outboxId: outbox._id }],
  ]);
});
