import { afterEach, describe, expect, test } from 'bun:test';

import {
  applyObservedCampaignStrategy,
  createCampaignDraft,
  estimateCampaignAudience,
  estimateCampaignAudiencePaged,
  estimateManagementAudienceBatch,
  getManagementCampaignDraft,
  getManagementCampaignHistoryPaged,
  getManagementCampaignReviewEvidence,
  listCampaignProductOffers,
  listInboxForCustomer,
  listInboxForCustomerPage,
  listManagementCampaignsByBusiness,
  managementHistoryBatch,
  processManagementDeliveryBatch,
  recoverManagementDeliveries,
  redeemCampaignProductOffer,
  runAutomationSweepInternal,
  sendCampaignNow,
  setCampaignAutomationEnabled,
} from '../campaigns';
import {
  findScannerBonus,
  issueApprovedWinbackBonus,
} from '../lib/adaptiveWinback';
import { campaignStrategyFingerprint } from '../lib/campaignStrategyReview';
import {
  processReferralAfterJoin,
  qualifyCustomerReferralAfterStamp,
} from '../referrals';

const BUSINESS_ID = 'biz_push_campaign';
const CAMPAIGN_ID = 'campaign_push_1';
const OWNER_ID = 'user_owner';
const CUSTOMER_ID = 'user_customer';
const REFERRER_ID = 'user_referrer';
const PROGRAM_ID = 'program_1';
const MEMBERSHIP_ID = 'membership_1';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

class FakeQuery {
  constructor(db, tableName) {
    this.db = db;
    this.tableName = tableName;
    this.predicates = [];
  }

  withIndex(indexName, builder) {
    this.indexName = indexName;
    const conditions = [];
    const q = {
      eq: (field, value) => {
        conditions.push({ field, value, op: 'eq' });
        return q;
      },
      gte: (field, value) => {
        conditions.push({ field, value, op: 'gte' });
        return q;
      },
      lte: (field, value) => {
        conditions.push({ field, value, op: 'lte' });
        return q;
      },
      lt: (field, value) => {
        conditions.push({ field, value, op: 'lt' });
        return q;
      },
    };
    builder(q);
    if (this.tableName === 'messageLog' && this.db.messagesFor) {
      const recipient = conditions.find(
        (c) => c.field === 'toUserId' && c.op === 'eq'
      );
      if (recipient) {
        this.candidates = () => this.db.messagesFor(recipient.value);
      }
    }
    this.predicates.push((doc) =>
      conditions.every(({ field, value, op }) => {
        const actual = field.split('.').reduce((obj, key) => obj?.[key], doc);
        if (op === 'gte') return actual >= value;
        if (op === 'lte') return actual <= value;
        if (op === 'lt') return actual < value;
        return actual === value;
      })
    );
    return this;
  }

  filter(builder) {
    const q = {
      field: (fieldName) => ({ __field: fieldName }),
      eq: (left, right) => ({ op: 'eq', left, right }),
      neq: (left, right) => ({ op: 'neq', left, right }),
      and: (...conditions) => ({ op: 'and', conditions }),
    };
    const predicate = this.buildPredicate(builder(q));
    if (predicate) {
      this.predicates.push(predicate);
    }
    return this;
  }

  buildPredicate(expression) {
    if (
      expression?.op === 'eq' &&
      expression.left &&
      typeof expression.left.__field === 'string'
    ) {
      return (doc) => doc[expression.left.__field] === expression.right;
    }
    if (
      expression?.op === 'neq' &&
      expression.left &&
      typeof expression.left.__field === 'string'
    ) {
      return (doc) => doc[expression.left.__field] !== expression.right;
    }
    if (expression?.op === 'and' && Array.isArray(expression.conditions)) {
      const predicates = expression.conditions
        .map((condition) => this.buildPredicate(condition))
        .filter(Boolean);
      return (doc) => predicates.every((predicate) => predicate(doc));
    }
    return null;
  }

  docs() {
    const rows = this.candidates?.() ?? this.db.rows(this.tableName);
    return rows.filter((doc) =>
      this.predicates.every((predicate) => predicate(doc))
    );
  }

  async first() {
    const rows = this.docs();
    if (this.direction === 'desc' && this.indexName?.endsWith('_createdAt')) {
      rows.sort((a, b) => b.createdAt - a.createdAt);
    }
    return rows[0] ?? null;
  }

  order(direction) {
    this.direction = direction;
    return this;
  }

  async paginate({ cursor, numItems }) {
    const all =
      this.indexName?.endsWith('_userId') && this.tableName === 'memberships'
        ? [...this.db.rows(this.tableName)].sort((a, b) =>
            a.userId.localeCompare(b.userId)
          )
        : [...this.db.rows(this.tableName)];
    if (this.indexName === 'by_toUserId_createdAt') {
      all.sort((a, b) =>
        this.direction === 'desc'
          ? b.createdAt - a.createdAt
          : a.createdAt - b.createdAt
      );
    }
    const start = cursor ? all.findIndex((row) => row._id === cursor) + 1 : 0;
    let i = start;
    const page = [];
    while (i < all.length && page.length < numItems) {
      const row = all[i++];
      if (this.predicates.every((p) => p(row))) {
        page.push(row);
      }
    }
    return {
      page,
      continueCursor: i ? all[i - 1]._id : '',
      isDone: !all.slice(i).some((row) => this.predicates.every((p) => p(row))),
    };
  }

  async collect() {
    return this.docs();
  }

  async take(limit) {
    return this.docs().slice(0, limit);
  }
}

class FakeDb {
  constructor(tables) {
    this.tables = tables;
    this.counter = 0;
  }

  query(tableName) {
    return new FakeQuery(this, tableName);
  }

  rows(tableName) {
    if (!this.tables[tableName]) {
      this.tables[tableName] = [];
    }
    return this.tables[tableName];
  }

  async get(id) {
    for (const tableName of Object.keys(this.tables)) {
      const row = this.rows(tableName).find((doc) => doc._id === id);
      if (row) {
        return row;
      }
    }
    return null;
  }

  async insert(tableName, value) {
    const row = { ...value };
    if (!row._id) {
      this.counter += 1;
      row._id = `${tableName}_${this.counter}`;
    }
    this.rows(tableName).push(row);
    return row._id;
  }

  async patch(id, patch) {
    for (const tableName of Object.keys(this.tables)) {
      const rows = this.rows(tableName);
      const index = rows.findIndex((doc) => doc._id === id);
      if (index >= 0) {
        rows[index] = { ...rows[index], ...patch };
        return;
      }
    }
    throw new Error(`PATCH_TARGET_NOT_FOUND:${id}`);
  }

  async delete(id) {
    for (const tableName of Object.keys(this.tables)) {
      const rows = this.rows(tableName);
      const index = rows.findIndex((doc) => doc._id === id);
      if (index >= 0) {
        rows.splice(index, 1);
        return;
      }
    }
    throw new Error(`DELETE_TARGET_NOT_FOUND:${id}`);
  }
}

function buildCtx(tables, currentUserId = OWNER_ID) {
  const scheduled = [];
  return {
    db: new FakeDb(tables),
    scheduled,
    scheduler: {
      runAfter: async (delay, fn, args) => scheduled.push({ delay, fn, args }),
      runAt: async () => undefined,
    },
    auth: {
      getUserIdentity: async () => ({ subject: `${currentUserId}|session` }),
    },
  };
}

function baseTables({ campaignChannels = ['in_app', 'push'] } = {}) {
  const now = Date.now();
  return {
    users: [
      {
        _id: OWNER_ID,
        isActive: true,
        fullName: 'Owner',
        email: 'owner@stampaix.test',
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: CUSTOMER_ID,
        isActive: true,
        marketingOptIn: true,
        fullName: 'Customer',
        email: 'customer@stampaix.test',
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: REFERRER_ID,
        isActive: true,
        fullName: 'Referrer',
        email: 'referrer@stampaix.test',
        createdAt: now,
        updatedAt: now,
      },
    ],
    businesses: [
      {
        _id: BUSINESS_ID,
        ownerUserId: OWNER_ID,
        externalId: 'biz_ext_push',
        name: 'Push Biz',
        isActive: true,
        subscriptionPlan: 'pro',
        subscriptionStatus: 'active',
        billingPeriod: 'monthly',
        createdAt: now,
        updatedAt: now,
      },
    ],
    businessStaff: [
      {
        _id: 'staff_owner',
        businessId: BUSINESS_ID,
        userId: OWNER_ID,
        staffRole: 'owner',
        status: 'active',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    loyaltyPrograms: [
      {
        _id: PROGRAM_ID,
        businessId: BUSINESS_ID,
        title: 'Coffee Card',
        rewardName: 'Free coffee',
        maxStamps: 10,
        stampIcon: '*',
        status: 'active',
        isArchived: false,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    memberships: [
      {
        _id: MEMBERSHIP_ID,
        userId: CUSTOMER_ID,
        businessId: BUSINESS_ID,
        programId: PROGRAM_ID,
        currentStamps: 0,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    campaigns: [
      {
        _id: CAMPAIGN_ID,
        businessId: BUSINESS_ID,
        type: 'promo',
        title: 'Campaign',
        messageTitle: 'Campaign title',
        messageBody: 'Campaign body',
        rules: { audience: 'all_active_members' },
        channels: campaignChannels,
        status: 'draft',
        activationStatus: 'draft',
        automationEnabled: false,
        schedule: { mode: 'send_now' },
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    referralConfigs: [
      {
        _id: 'ref_cfg',
        businessId: BUSINESS_ID,
        isEnabled: true,
        configVersion: 1,
        rewardType: 'STAMP',
        rewardValue: 1,
        rewardRecipients: 'referred',
        monthlyLimit: 10,
        createdByUserId: OWNER_ID,
        updatedByUserId: OWNER_ID,
        createdAt: now,
        updatedAt: now,
      },
    ],
    customerReferralLinks: [
      {
        _id: 'ref_link',
        code: 'PUSHREF1',
        businessId: BUSINESS_ID,
        referrerUserId: REFERRER_ID,
        originProgramId: PROGRAM_ID,
        membershipId: MEMBERSHIP_ID,
        shareSurface: 'card_screen',
        status: 'active',
        expiresAt: now + 7 * 24 * 60 * 60 * 1000,
        openCount: 0,
        createdAt: now,
        updatedAt: now,
      },
    ],
    customerReferrals: [],
    referralRewards: [],
    events: [],
    messageLog: [],
    pushTokens: [
      {
        _id: 'push_customer',
        userId: CUSTOMER_ID,
        token: 'ExponentPushToken[customer]',
        platform: 'ios',
        isActive: true,
        createdAt: now,
        updatedAt: now,
        lastRegisteredAt: now,
      },
      {
        _id: 'push_referrer',
        userId: REFERRER_ID,
        token: 'ExponentPushToken[referrer]',
        platform: 'ios',
        isActive: true,
        createdAt: now,
        updatedAt: now,
        lastRegisteredAt: now,
      },
    ],
    pushDeliveryLog: [],
    campaignRuns: [],
    aiUsageLedger: [],
    subscriptions: [],
  };
}

describe('campaign push delivery', () => {
  test('Smart Manager campaign cannot use legacy delivery paths', async () => {
    const now = Date.now();
    const tables = baseTables();
    tables.campaigns[0].source = 'smart_manager';
    tables.campaigns[0].status = 'active';
    tables.campaigns[0].activationStatus = 'active';
    tables.campaigns[0].automationEnabled = false;
    tables.campaigns[0].schedule = {
      mode: 'one_time',
      sendAt: now - 1_000,
      nextRunAt: now - 1_000,
    };
    const ctx = buildCtx(tables);

    await expect(
      sendCampaignNow._handler(ctx, {
        businessId: BUSINESS_ID,
        campaignId: CAMPAIGN_ID,
      })
    ).rejects.toThrow('SMART_MANAGER_APPROVED_CAMPAIGN_IMMUTABLE');
    const sweep = await runAutomationSweepInternal._handler(ctx, {
      phase: 'one_time',
      referenceNow: now,
    });

    expect(sweep.processedCampaigns).toBe(0);
    expect(ctx.db.rows('messageLog')).toHaveLength(0);
    expect(ctx.db.rows('campaignRuns')).toHaveLength(0);
  });

  test('closed business rejects manual send and is skipped by scheduled execution', async () => {
    const now = Date.now();
    const tables = baseTables();
    tables.businesses[0].isActive = false;
    tables.businesses[0].closedAt = now;
    tables.campaigns[0].status = 'active';
    tables.campaigns[0].activationStatus = 'active';
    tables.campaigns[0].schedule = {
      mode: 'one_time',
      sendAt: now - 1_000,
      nextRunAt: now - 1_000,
    };
    const ctx = buildCtx(tables);
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response(JSON.stringify({ data: [{ status: 'ok' }] }), {
        status: 200,
      });
    };

    await expect(
      sendCampaignNow._handler(ctx, {
        businessId: BUSINESS_ID,
        campaignId: CAMPAIGN_ID,
      })
    ).rejects.toThrow('BUSINESS_CLOSED');

    const sweep = await runAutomationSweepInternal._handler(ctx, {
      phase: 'one_time',
      referenceNow: now,
    });
    expect(sweep.processedCampaigns).toBe(0);
    expect(ctx.db.rows('messageLog')).toHaveLength(0);
    expect(fetchCalls).toBe(0);
  });

  test('restoration does not automatically send a missed one-time campaign', async () => {
    const now = Date.now();
    const tables = baseTables();
    tables.businesses[0].lastRestoredAt = now;
    tables.campaigns[0].status = 'active';
    tables.campaigns[0].activationStatus = 'active';
    tables.campaigns[0].schedule = {
      mode: 'one_time',
      sendAt: now - 1_000,
      nextRunAt: now - 1_000,
    };
    const ctx = buildCtx(tables);

    const sweep = await runAutomationSweepInternal._handler(ctx, {
      phase: 'one_time',
      referenceNow: now,
    });

    expect(sweep.processedCampaigns).toBe(0);
    expect(ctx.db.rows('messageLog')).toHaveLength(0);
    expect(tables.campaigns[0].activationStatus).toBe('active');
  });

  test('automated one-time completion coalesces one Smart Manager dirty mark for the business', async () => {
    const now = Date.now();
    const tables = baseTables({ campaignChannels: ['in_app'] });
    tables.campaigns[0].status = 'active';
    tables.campaigns[0].activationStatus = 'active';
    tables.campaigns[0].automationEnabled = false;
    tables.campaigns[0].schedule = {
      mode: 'one_time',
      sendAt: now - 1_000,
      nextRunAt: now - 1_000,
    };
    const ctx = buildCtx(tables);

    const sweep = await runAutomationSweepInternal._handler(ctx, {
      phase: 'one_time',
      referenceNow: now,
    });

    expect(sweep.oneTimeProcessedCampaigns).toBe(1);
    expect(ctx.db.rows('smartManagerEvaluationStates')).toHaveLength(1);
    expect(ctx.db.rows('smartManagerEvaluationStates')[0]).toMatchObject({
      businessId: BUSINESS_ID,
      dirtyDomains: ['campaigns'],
      dirtyReasons: ['campaign_automation_transition'],
    });
    expect(ctx.scheduled).toHaveLength(1);
  });

  test('push-channel campaign queues durable delivery without external HTTP in mutation', async () => {
    const tables = baseTables();
    const ctx = buildCtx(tables);
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      throw new Error('HTTP forbidden in mutation');
    };
    const result = await sendCampaignNow._handler(ctx, {
      businessId: BUSINESS_ID,
      campaignId: CAMPAIGN_ID,
    });
    expect(result.sentCount).toBe(1);
    expect(ctx.db.rows('messageLog')).toHaveLength(1);
    expect(ctx.db.rows('pushDeliveryOutbox')).toContainEqual(
      expect.objectContaining({
        campaignId: CAMPAIGN_ID,
        toUserId: CUSTOMER_ID,
        status: 'skipped',
        outcome: 'native_transport_retired',
      })
    );
    expect(ctx.scheduled.some((task) => task.args.outboxId)).toBeFalse();
    expect(fetchCalls).toBe(0);
  });

  test('in-app delivery is committed independently of external Push outcome', async () => {
    const tables = baseTables();
    const ctx = buildCtx(tables);
    globalThis.fetch = async () => {
      throw new Error('provider unavailable');
    };
    const result = await sendCampaignNow._handler(ctx, {
      businessId: BUSINESS_ID,
      campaignId: CAMPAIGN_ID,
    });
    expect(result.sentCount).toBe(1);
    expect(ctx.db.rows('messageLog')).toHaveLength(1);
    expect(ctx.db.rows('pushDeliveryOutbox')[0].status).toBe('skipped');
    expect(ctx.db.rows('pushDeliveryLog')).toHaveLength(0);
  });

  test('in-app-only campaign does not attempt push', async () => {
    const tables = baseTables({ campaignChannels: ['in_app'] });
    const ctx = buildCtx(tables);
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response(JSON.stringify({ data: [{ status: 'ok' }] }), {
        status: 200,
      });
    };

    const result = await sendCampaignNow._handler(ctx, {
      businessId: BUSINESS_ID,
      campaignId: CAMPAIGN_ID,
    });

    expect(result.sentCount).toBe(1);
    expect(ctx.db.rows('messageLog')).toHaveLength(1);
    expect(fetchCalls).toBe(0);
    expect(ctx.db.rows('pushDeliveryLog')).toHaveLength(0);
  });
});

describe('referral push delivery coverage', () => {
  test('reward notification keeps referral logic successful while attempting push', async () => {
    const now = Date.now();
    const tables = baseTables();
    const ctx = buildCtx(tables);
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ data: [{ status: 'ok' }] }), {
        status: 200,
      });

    const joinResult = await processReferralAfterJoin(ctx, {
      businessId: BUSINESS_ID,
      referredUserId: CUSTOMER_ID,
      referralCode: 'PUSHREF1',
      joinedMembershipIds: [MEMBERSHIP_ID],
      joinedProgramStatuses: ['created'],
      hadAnyBusinessMembershipBeforeJoin: false,
    });
    expect(joinResult.ok).toBe(true);

    await ctx.db.insert('events', {
      _id: 'stamp_event_1',
      type: 'STAMP_ADDED',
      businessId: BUSINESS_ID,
      programId: PROGRAM_ID,
      membershipId: MEMBERSHIP_ID,
      actorUserId: OWNER_ID,
      customerUserId: CUSTOMER_ID,
      source: 'scanner_commit',
      createdAt: now,
    });

    const qualifyResult = await qualifyCustomerReferralAfterStamp(ctx, {
      businessId: BUSINESS_ID,
      referredUserId: CUSTOMER_ID,
      stampEventId: 'stamp_event_1',
      stampCreatedAt: now,
      stampProgramId: PROGRAM_ID,
      stampMembershipId: MEMBERSHIP_ID,
      actorUserId: OWNER_ID,
      scannerRuntimeSessionId: 'runtime_1',
      deviceId: 'device_1',
    });

    expect(qualifyResult.reason).toBe('granted');
    expect(ctx.db.rows('referralRewards')).toHaveLength(1);
    expect(ctx.db.rows('messageLog').length).toBeGreaterThan(0);
    expect(ctx.db.rows('pushDeliveryOutbox')).toContainEqual(
      expect.objectContaining({
        businessId: BUSINESS_ID,
        toUserId: CUSTOMER_ID,
        status: 'skipped',
        outcome: 'native_transport_retired',
      })
    );
  });
});

test('one-time sweep continues through batches and repeat scans do not redeliver', async () => {
  const now = Date.now(),
    tables = baseTables({ campaignChannels: ['in_app'] });
  const baseBusiness = tables.businesses[0];
  const baseMembership = tables.memberships[0];
  tables.businesses = Array.from({ length: 23 }, (_, i) => ({
    ...baseBusiness,
    _id: `biz_batch_${i}`,
  }));
  tables.memberships = Array.from({ length: 23 }, (_, i) => ({
    ...baseMembership,
    _id: `membership_batch_${i}`,
    businessId: `biz_batch_${i}`,
  }));
  tables.campaigns = Array.from({ length: 23 }, (_, i) => ({
    ...tables.campaigns[0],
    _id: `batch_${i}`,
    businessId: `biz_batch_${i}`,
    status: 'active',
    activationStatus: 'active',
    automationEnabled: false,
    schedule: { mode: 'one_time', sendAt: now - 1000, nextRunAt: now - 1000 },
  }));
  const ctx = buildCtx(tables);
  let i = 0;
  const schedule = ctx.scheduler.runAfter;
  let failOnce = true;
  ctx.scheduler.runAfter = async (...params) => {
    if (params[2].phase && failOnce) {
      failOnce = false;
      throw new Error('simulated continuation failure');
    }
    return schedule(...params);
  };
  await expect(
    runAutomationSweepInternal._handler(ctx, {
      phase: 'one_time',
      referenceNow: now,
    })
  ).rejects.toThrow('simulated continuation failure');
  await runAutomationSweepInternal._handler(ctx, {
    phase: 'one_time',
    referenceNow: now,
  });
  while (i < ctx.scheduled.length) {
    const task = ctx.scheduled[i++];
    if (task.args.phase) {
      await runAutomationSweepInternal._handler(ctx, task.args);
    }
  }
  expect(
    tables.campaigns.filter((row) => row.status === 'completed')
  ).toHaveLength(23);
  expect(ctx.db.rows('messageLog')).toHaveLength(23);
  await runAutomationSweepInternal._handler(ctx, {
    phase: 'one_time',
    referenceNow: now,
  });
  expect(ctx.db.rows('messageLog')).toHaveLength(23);
});

test('recurring sweep scans all batches and repeated sweep does not redeliver', async () => {
  const now = Date.UTC(2026, 0, 15, 7),
    tables = baseTables({ campaignChannels: ['in_app'] }),
    baseBusiness = tables.businesses[0],
    baseMembership = tables.memberships[0],
    baseCampaign = tables.campaigns[0];
  tables.businesses = Array.from({ length: 23 }, (_, i) => ({
    ...baseBusiness,
    _id: `rbiz_${i}`,
  }));
  tables.memberships = Array.from({ length: 23 }, (_, i) => ({
    ...baseMembership,
    _id: `rmembership_${i}`,
    businessId: `rbiz_${i}`,
  }));
  tables.campaigns = Array.from({ length: 23 }, (_, i) => ({
    ...baseCampaign,
    _id: `recurring_${i}`,
    businessId: `rbiz_${i}`,
    status: 'active',
    activationStatus: 'active',
    automationEnabled: true,
  }));
  const ctx = buildCtx(tables);
  let cursor = 0,
    total = 0;
  let result = await runAutomationSweepInternal._handler(ctx, {
    phase: 'recurring',
    referenceNow: now,
  });
  total += result.recurringProcessedCampaigns;
  while (cursor < ctx.scheduled.length) {
    const task = ctx.scheduled[cursor++];
    if (task.args.phase) {
      result = await runAutomationSweepInternal._handler(ctx, task.args);
      total += result.recurringProcessedCampaigns;
    }
  }
  expect(total).toBe(23);
  const initial = ctx.db.rows('messageLog').length;
  await runAutomationSweepInternal._handler(ctx, {
    phase: 'recurring',
    referenceNow: now,
  });
  while (cursor < ctx.scheduled.length) {
    const task = ctx.scheduled[cursor++];
    if (task.args.phase) {
      await runAutomationSweepInternal._handler(ctx, task.args);
    }
  }
  expect(ctx.db.rows('messageLog')).toHaveLength(initial);
});

test('program-scoped campaign audience excludes another business and users without marketing consent', async () => {
  const tables = baseTables({ campaignChannels: ['in_app'] });
  tables.campaigns[0].programId = PROGRAM_ID;
  tables.users.push(
    { _id: 'other_customer', isActive: true, marketingOptIn: true },
    { _id: 'no_consent', isActive: true, marketingOptIn: false }
  );
  const base = tables.memberships[0];
  tables.memberships.push(
    {
      ...base,
      _id: 'bad_other_business',
      businessId: 'other_business',
      userId: 'other_customer',
    },
    { ...base, _id: 'no_consent_membership', userId: 'no_consent' }
  );
  const ctx = buildCtx(tables);
  const result = await sendCampaignNow._handler(ctx, {
    businessId: BUSINESS_ID,
    campaignId: CAMPAIGN_ID,
  });
  expect(result.sentCount).toBe(1);
  expect(ctx.db.rows('messageLog').map((row) => row.toUserId)).toEqual([
    CUSTOMER_ID,
  ]);
});

test('annual automation history uses the exact Israel new-year boundary', async () => {
  const now = Date.UTC(2026, 0, 1, 7);
  for (const [when, expected] of [
    [Date.UTC(2025, 11, 31, 21, 59, 59, 999), 1],
    [Date.UTC(2025, 11, 31, 22), 0],
  ]) {
    const tables = baseTables({ campaignChannels: ['in_app'] });
    tables.users.find((user) => user._id === CUSTOMER_ID).birthdayDay = 1;
    tables.users.find((user) => user._id === CUSTOMER_ID).birthdayMonth = 1;
    Object.assign(tables.campaigns[0], {
      type: 'birthday',
      rules: { audience: 'birthday_today' },
      status: 'active',
      activationStatus: 'active',
      automationEnabled: true,
    });
    tables.messageLog.push({
      _id: 'old_log',
      businessId: BUSINESS_ID,
      campaignId: CAMPAIGN_ID,
      toUserId: CUSTOMER_ID,
      createdAt: when,
      status: 'sent',
    });
    const ctx = buildCtx(tables);
    const result = await runAutomationSweepInternal._handler(ctx, {
      phase: 'recurring',
      referenceNow: now,
    });
    expect(result.sentCount).toBe(expected);
  }
});

test('overlapping one-time sweeps recover a dropped continuation and never duplicate opted-in deliveries across 125 businesses', async () => {
  const now = Date.now(),
    tables = baseTables({ campaignChannels: ['in_app'] });
  const originalBusiness = tables.businesses[0],
    originalMembership = tables.memberships[0],
    originalCampaign = tables.campaigns[0];
  const count = 125;
  tables.businesses = Array.from({ length: count }, (_, i) => ({
    ...originalBusiness,
    _id: 'load_business_' + i,
  }));
  tables.users.push(
    ...Array.from({ length: count }, (_, i) => ({
      _id: 'load_user_' + i,
      isActive: true,
      marketingOptIn: i % 4 !== 0,
      createdAt: now,
      updatedAt: now,
    }))
  );
  tables.memberships = Array.from({ length: count }, (_, i) => ({
    ...originalMembership,
    _id: 'load_membership_' + i,
    businessId: 'load_business_' + i,
    userId: 'load_user_' + i,
  }));
  tables.campaigns = Array.from({ length: count }, (_, i) => ({
    ...originalCampaign,
    _id: 'load_campaign_' + i,
    businessId: 'load_business_' + i,
    status: 'active',
    activationStatus: 'active',
    automationEnabled: false,
    schedule: { mode: 'one_time', sendAt: now - 1000, nextRunAt: now - 1000 },
  }));
  const ctx = buildCtx(tables);
  await runAutomationSweepInternal._handler(ctx, {
    phase: 'one_time',
    referenceNow: now,
  });
  // Model a continuation being lost before the next sweep. A later sweep must
  // start at the beginning without repeating already committed deliveries.
  const lost = ctx.scheduled.findIndex(
    (task) => task.args.phase === 'one_time'
  );
  expect(lost).toBeGreaterThanOrEqual(0);
  ctx.scheduled.splice(lost, 1);
  await runAutomationSweepInternal._handler(ctx, {
    phase: 'one_time',
    referenceNow: now,
  });
  await runAutomationSweepInternal._handler(ctx, {
    phase: 'one_time',
    referenceNow: now,
  });
  let cursor = 0,
    continuations = 0;
  while (cursor < ctx.scheduled.length) {
    const task = ctx.scheduled[cursor++];
    if (task.args.phase) {
      continuations++;
      if (continuations > 100) throw Error('CONTINUATION_NOT_TERMINATING');
      await runAutomationSweepInternal._handler(ctx, task.args);
    }
  }
  expect(
    tables.campaigns.filter((row) => row.status === 'completed')
  ).toHaveLength(count);
  const logs = ctx.db.rows('messageLog');
  expect(logs).toHaveLength(count - Math.ceil(count / 4));
  expect(new Set(logs.map((row) => String(row.campaignId))).size).toBe(
    logs.length
  );
  for (const row of logs) {
    const number = Number(String(row.toUserId).replace('load_user_', ''));
    expect(number % 4).not.toBe(0);
    expect(row.businessId).toBe('load_business_' + number);
    expect(row.campaignId).toBe('load_campaign_' + number);
  }
});

test('large scheduled campaign processes 10,001 memberships with bounded pages and recovers without replay', async () => {
  const now = Date.now(),
    tables = baseTables({ campaignChannels: ['in_app'] });
  Object.assign(tables.campaigns[0], {
    status: 'active',
    activationStatus: 'active',
    automationEnabled: false,
    schedule: { mode: 'one_time', sendAt: now - 1000 },
  });
  const original = tables.memberships[0];
  tables.memberships = Array.from({ length: 10001 }, (_, i) => {
    // The first user spans several pages. The remaining users are distinct.
    const id = i < 125 ? 'large_00000' : 'large_' + String(i).padStart(5, '0');
    return { ...original, _id: 'membership_' + i, userId: id };
  });
  for (const id of new Set(tables.memberships.map((m) => m.userId))) {
    tables.users.push({
      _id: id,
      isActive: true,
      marketingOptIn: id !== 'large_00125',
    });
  }
  const ctx = buildCtx(tables),
    query = ctx.db.query.bind(ctx.db);
  // This fixture has a fixed audience and an append-only log. Model indexed
  // reads without scanning 10,001 users and all prior messages per recipient.
  const users = new Map(tables.users.map((user) => [user._id, user]));
  const get = ctx.db.get.bind(ctx.db);
  ctx.db.get = async (id) => users.get(id) ?? get(id);
  const byRecipient = new Map();
  let indexed = 0;
  ctx.db.messagesFor = (id) => {
    const log = ctx.db.rows('messageLog');
    while (indexed < log.length) {
      const entry = log[indexed++];
      const rows = byRecipient.get(entry.toUserId) ?? [];
      rows.push(entry);
      byRecipient.set(entry.toUserId, rows);
    }
    return byRecipient.get(id) ?? [];
  };
  ctx.db.query = (table) => {
    const q = query(table);
    if (table === 'memberships')
      q.collect = async () => {
        throw Error('UNBOUNDED_AUDIENCE');
      };
    return q;
  };
  const args = { phase: 'one_time', referenceNow: now };
  await runAutomationSweepInternal._handler(ctx, args);
  await runAutomationSweepInternal._handler(ctx, args);
  const pages = () => ctx.scheduled.filter(({ args }) => 'page' in args);
  expect(pages()).toHaveLength(1);
  const initial = pages()[0].args;
  await processManagementDeliveryBatch._handler(ctx, initial);
  await processManagementDeliveryBatch._handler(ctx, initial);
  expect(ctx.db.rows('messageLog')).toHaveLength(1);
  const campaign = ctx.db.rows('campaigns')[0];
  await ctx.db.patch(campaign._id, {
    managementDelivery: {
      ...campaign.managementDelivery,
      nextAttemptAt: now - 1,
    },
  });
  // Simulate a worker abort before page writes. The last committed checkpoint
  // must still be eligible for the same recovery path as a dropped worker.
  const workingQuery = ctx.db.query;
  ctx.db.query = (table) => {
    const q = workingQuery(table);
    if (table === 'memberships')
      q.paginate = async () => {
        throw Error('SIMULATED_PAGE_ABORT');
      };
    return q;
  };
  try {
    await expect(
      processManagementDeliveryBatch._handler(ctx, pages()[1].args)
    ).rejects.toThrow('SIMULATED_PAGE_ABORT');
    expect(ctx.db.rows('campaigns')[0].managementDelivery.page).toBe(1);
    expect(ctx.db.rows('messageLog')).toHaveLength(1);
  } finally {
    ctx.db.query = workingQuery;
  }
  const lost = ctx.scheduled.findIndex(({ args }) => args.page === 1);
  ctx.scheduled.splice(lost, 1);
  expect(await recoverManagementDeliveries._handler(ctx, {})).toBe(1);
  let index = 1;
  while (index < pages().length) {
    if (index > 201) throw Error('NON_TERMINATING_DELIVERY');
    await processManagementDeliveryBatch._handler(ctx, pages()[index++].args);
  }
  const expected = 10001 - 124 - 1;
  expect(ctx.db.rows('messageLog')).toHaveLength(expected);
  expect(
    new Set(ctx.db.rows('messageLog').map((entry) => entry.toUserId)).size
  ).toBe(expected);
  expect(ctx.db.rows('campaignRuns')).toMatchObject([
    { targetedCount: expected, deliveredCount: expected },
  ]);
  expect(ctx.db.rows('campaigns')[0].activationStatus).toBe('completed');
  expect(ctx.db.rows('campaigns')[0].managementDelivery).toBeUndefined();
}, 30000);

async function drainCampaignPages(ctx) {
  let processed = 0;
  for (const task of ctx.scheduled) {
    if (!Number.isInteger(task.args.page)) continue;
    if (++processed > 25) throw Error('NON_TERMINATING_TEST');
    await processManagementDeliveryBatch._handler(ctx, task.args);
  }
}

function mediumAudience() {
  const tables = baseTables({ campaignChannels: ['in_app'] });
  const membership = tables.memberships[0];
  tables.memberships = Array.from({ length: 101 }, (_, i) => ({
    ...membership,
    _id: 'm_' + i,
    userId: 'batch_user_' + String(i).padStart(3, '0'),
  }));
  for (const row of tables.memberships)
    tables.users.push({
      _id: row.userId,
      isActive: true,
      marketingOptIn: true,
    });
  return tables;
}

test('manual batching is opt-in and consent is checked in each batch', async () => {
  const tables = mediumAudience();
  const ctx = buildCtx(tables);
  const args = { businessId: BUSINESS_ID, campaignId: CAMPAIGN_ID };
  await expect(sendCampaignNow._handler(ctx, args)).rejects.toThrow(
    'CAMPAIGN_CLIENT_UPDATE_REQUIRED'
  );
  expect(ctx.db.rows('messageLog')).toHaveLength(0);
  expect(
    await sendCampaignNow._handler(ctx, { ...args, acceptQueued: true })
  ).toMatchObject({ queued: true });
  expect(
    await sendCampaignNow._handler(ctx, { ...args, acceptQueued: true })
  ).toMatchObject({ queued: true });
  expect(ctx.scheduled).toHaveLength(1);
  await ctx.db.patch('batch_user_099', { marketingOptIn: false });
  await drainCampaignPages(ctx);
  expect(ctx.db.rows('messageLog')).toHaveLength(100);
  expect(
    ctx.db.rows('messageLog').some((row) => row.toUserId === 'batch_user_099')
  ).toBe(false);
  expect(ctx.db.rows('campaignRuns')).toMatchObject([
    { targetedCount: 100, deliveredCount: 100 },
  ]);
});

test('repeated recurring sweeps do not duplicate a batched campaign', async () => {
  const tables = mediumAudience();
  const ctx = buildCtx(tables);
  const now = Date.UTC(2026, 10, 20, 7);
  await ctx.db.patch(CAMPAIGN_ID, {
    status: 'active',
    activationStatus: 'active',
    automationEnabled: true,
    schedule: { mode: 'recurring' },
    isActive: true,
  });
  await runAutomationSweepInternal._handler(ctx, { referenceNow: now });
  await drainCampaignPages(ctx);
  expect(ctx.db.rows('messageLog')).toHaveLength(101);
  ctx.scheduled.length = 0;
  await runAutomationSweepInternal._handler(ctx, { referenceNow: now });
  await drainCampaignPages(ctx);
  expect(ctx.db.rows('messageLog')).toHaveLength(101);
  expect(ctx.db.rows('campaignRuns')).toHaveLength(1);
});

test('paged audience and history aggregate unique users across page boundaries', async () => {
  const tables = mediumAudience();
  const repeat = tables.memberships[0];
  tables.memberships.unshift(
    ...Array.from({ length: 103 }, (_, i) => ({
      ...repeat,
      _id: 'duplicate_' + i,
    }))
  );
  tables.messageLog = Array.from({ length: 160 }, (_, i) => ({
    _id: 'history_' + i,
    campaignId: CAMPAIGN_ID,
    businessId: BUSINESS_ID,
    toUserId: repeat.userId,
    createdAt: i + 1,
  }));
  tables.messageLog.push(
    {
      _id: 'other_user_history',
      campaignId: CAMPAIGN_ID,
      businessId: BUSINESS_ID,
      toUserId: tables.memberships.at(-1).userId,
      createdAt: 999,
    },
    {
      _id: 'foreign_history',
      campaignId: CAMPAIGN_ID,
      businessId: 'foreign',
      toUserId: 'someone_else',
      createdAt: 1000,
    }
  );
  const ctx = buildCtx(tables);
  const args = { businessId: BUSINESS_ID, campaignId: CAMPAIGN_ID };
  expect(
    await estimateCampaignAudiencePaged._handler(
      {
        runQuery: (_ref, input) =>
          estimateManagementAudienceBatch._handler(ctx, input),
      },
      args
    )
  ).toMatchObject({ total: 101, missingBirthdayCount: 101 });
  expect(
    await getManagementCampaignHistoryPaged._handler(
      {
        runQuery: (_ref, input) => managementHistoryBatch._handler(ctx, input),
      },
      { ...args, revision: tables.campaigns[0].updatedAt }
    )
  ).toEqual({
    reachedUniqueAllTime: 2,
    reachedMessagesAllTime: 161,
    lastSentAt: 999,
  });
});

test('large legacy management readers defer statistics without returning truncated counts', async () => {
  const tables = mediumAudience();
  tables.messageLog = Array.from({ length: 101 }, (_, i) => ({
    _id: 'legacy_message_' + i,
    campaignId: CAMPAIGN_ID,
    businessId: BUSINESS_ID,
    toUserId: tables.memberships[i].userId,
    createdAt: i,
  }));
  const ctx = buildCtx(tables);
  const original = ctx.db.query.bind(ctx.db);
  ctx.db.query = (table) => {
    const q = original(table);
    if (table === 'memberships' || table === 'messageLog') {
      q.collect = async () => {
        throw Error('UNBOUNDED_RELATED_READ');
      };
    }
    return q;
  };
  const args = { businessId: BUSINESS_ID, campaignId: CAMPAIGN_ID };
  const result = await getManagementCampaignDraft._handler(ctx, args);
  expect(result.stats).toMatchObject({
    eligibleAudienceNow: null,
    reachedUniqueAllTime: null,
    reachedMessagesAllTime: null,
  });
  const list = await listManagementCampaignsByBusiness._handler(ctx, {
    businessId: BUSINESS_ID,
  });
  expect(list).toMatchObject([
    {
      estimatedAudience: null,
      reachedUniqueAllTime: null,
      reachedMessagesAllTime: null,
    },
  ]);
  await expect(estimateCampaignAudience._handler(ctx, args)).rejects.toThrow(
    'CAMPAIGN_CLIENT_UPDATE_REQUIRED'
  );
});

test('paged customer inbox is chronological, bounded and scoped to the session', async () => {
  const tables = baseTables();
  tables.messageLog = [
    {
      _id: 'older',
      toUserId: CUSTOMER_ID,
      businessId: BUSINESS_ID,
      createdAt: 10,
      status: 'sent',
    },
    {
      _id: 'foreign',
      toUserId: OWNER_ID,
      businessId: BUSINESS_ID,
      createdAt: 100,
      status: 'sent',
    },
    {
      _id: 'newer',
      toUserId: CUSTOMER_ID,
      businessId: BUSINESS_ID,
      createdAt: 20,
      status: 'sent',
    },
  ];
  const ctx = buildCtx(tables, CUSTOMER_ID);
  const first = await listInboxForCustomerPage._handler(ctx, {
    paginationOpts: { cursor: null, numItems: 1 },
  });
  expect(first.page.map((row) => row.messageId)).toEqual(['newer']);
  expect(first.isDone).toBe(false);
  const next = await listInboxForCustomerPage._handler(ctx, {
    paginationOpts: { cursor: first.continueCursor, numItems: 1 },
  });
  expect(next.page.map((row) => row.messageId)).toEqual(['older']);
  expect(next.isDone).toBe(true);
});

test('wallet and full inbox handle a history over the old array budget without dropping messages', async () => {
  const tables = baseTables();
  tables.messageLog = Array.from({ length: 1205 }, (_, i) => ({
    _id: 'wallet_history_' + i,
    toUserId: CUSTOMER_ID,
    businessId: BUSINESS_ID,
    createdAt: i,
    status: 'sent',
  }));
  tables.messageLog.push({
    _id: 'foreign',
    toUserId: OWNER_ID,
    businessId: BUSINESS_ID,
    createdAt: 5000,
    status: 'sent',
  });
  const ctx = buildCtx(tables, CUSTOMER_ID);
  const original = ctx.db.query.bind(ctx.db);
  ctx.db.query = (table) => {
    const q = original(table);
    if (table === 'messageLog')
      q.collect = async () => {
        throw Error('UNBOUNDED_INBOX');
      };
    return q;
  };
  const preview = await listInboxForCustomerPage._handler(ctx, {
    paginationOpts: { cursor: null, numItems: 3 },
  });
  expect(preview.page.map((row) => row.createdAt)).toEqual([1204, 1203, 1202]);
  expect(preview.isDone).toBe(false);
  await expect(listInboxForCustomer._handler(ctx, {})).rejects.toMatchObject({
    data: { code: 'CUSTOMER_INBOX_PAGINATION_REQUIRED' },
  });
  const ids = [];
  let cursor = null,
    done = false;
  while (!done) {
    const next = await listInboxForCustomerPage._handler(ctx, {
      paginationOpts: { cursor, numItems: 25 },
    });
    ids.push(...next.page.map((row) => row.messageId));
    cursor = next.continueCursor;
    done = next.isDone;
    if (ids.length > 1205) throw Error('DUPLICATE_OR_FOREIGN_INBOX_ROW');
  }
  expect(ids).toEqual(
    Array.from({ length: 1205 }, (_, i) => 'wallet_history_' + (1204 - i))
  );
  tables.messageLog = tables.messageLog.slice(0, 500);
  const legacy = await listInboxForCustomer._handler(ctx, {});
  expect(legacy.map((row) => row.createdAt)).toEqual(
    Array.from({ length: 500 }, (_, i) => 499 - i)
  );
});

test('recurring winback reopens only after a real return and a new inactivity episode', async () => {
  const day = 24 * 60 * 60 * 1000;
  const now = Date.UTC(2026, 10, 20, 7);
  const tables = baseTables({ campaignChannels: ['in_app'] });
  Object.assign(tables.memberships[0], {
    createdAt: now - 60 * day,
    updatedAt: now - 40 * day,
    lastStampAt: now - 40 * day,
  });
  Object.assign(tables.campaigns[0], {
    type: 'winback',
    rules: { audience: 'inactive_days', daysInactive: 30 },
    status: 'active',
    activationStatus: 'active',
    automationEnabled: true,
    schedule: { mode: 'recurring' },
  });
  const ctx = buildCtx(tables);
  const sweep = async (referenceNow) => {
    await runAutomationSweepInternal._handler(ctx, {
      phase: 'recurring',
      referenceNow,
    });
  };
  await sweep(now);
  expect(ctx.db.rows('messageLog')).toHaveLength(1);
  await sweep(now + day);
  expect(ctx.db.rows('messageLog')).toHaveLength(1);
  // A reverted event cannot restart the episode.
  const returnedAt = now + 2 * day;
  tables.events.push({
    _id: 'reverted_stamp',
    businessId: BUSINESS_ID,
    customerUserId: CUSTOMER_ID,
    type: 'STAMP_ADDED',
    createdAt: returnedAt,
    reversalEventId: 'undo_1',
  });
  await sweep(now + 40 * day);
  expect(ctx.db.rows('messageLog')).toHaveLength(1);
  tables.events.push({
    _id: 'effective_stamp',
    businessId: BUSINESS_ID,
    customerUserId: CUSTOMER_ID,
    type: 'STAMP_ADDED',
    createdAt: returnedAt,
  });
  await ctx.db.patch(MEMBERSHIP_ID, {
    lastStampAt: returnedAt,
    updatedAt: returnedAt,
  });
  await sweep(returnedAt + day);
  expect(ctx.db.rows('messageLog')).toHaveLength(1);
  await sweep(returnedAt + 35 * day);
  expect(ctx.db.rows('messageLog')).toHaveLength(2);
  await sweep(returnedAt + 36 * day);
  expect(ctx.db.rows('messageLog')).toHaveLength(2);
});

test('a recent contact from another campaign suppresses delivery but another business does not', async () => {
  const now = Date.now();
  for (const businessId of [BUSINESS_ID, 'another_business']) {
    const tables = baseTables({ campaignChannels: ['in_app'] });
    tables.messageLog.push({
      _id: 'previous_contact',
      businessId,
      campaignId: 'different_campaign',
      toUserId: CUSTOMER_ID,
      channel: 'in_app',
      status: 'sent',
      createdAt: now - 1000,
    });
    const ctx = buildCtx(tables);
    const result = await sendCampaignNow._handler(ctx, {
      businessId: BUSINESS_ID,
      campaignId: CAMPAIGN_ID,
    });
    expect(result.sentCount).toBe(businessId === BUSINESS_ID ? 0 : 1);
    expect(result.skippedCount).toBe(businessId === BUSINESS_ID ? 1 : 0);
  }
});

test('management delivery respects an unresolved Smart Manager claim', async () => {
  const tables = baseTables({ campaignChannels: ['in_app'] });
  tables.campaignRunRecipients = [
    {
      _id: 'other_claim',
      businessId: BUSINESS_ID,
      userId: CUSTOMER_ID,
      campaignId: 'other_campaign',
      campaignRunId: 'other_run',
      executionState: 'dispatching',
      updatedAt: Date.now(),
    },
  ];
  const ctx = buildCtx(tables);
  const result = await sendCampaignNow._handler(ctx, {
    businessId: BUSINESS_ID,
    campaignId: CAMPAIGN_ID,
  });
  expect(result.sentCount).toBe(0);
  expect(ctx.db.rows('messageLog')).toHaveLength(0);
});

test('owner-approved winback grants only one budgeted follow-up after a complete wait', async () => {
  const day = 86_400_000;
  const initialAt = Date.UTC(2026, 10, 20, 7);
  const tables = baseTables({ campaignChannels: ['in_app'] });
  const campaign = tables.campaigns[0];
  Object.assign(tables.memberships[0], {
    createdAt: initialAt - 60 * day,
    updatedAt: initialAt - 40 * day,
    lastStampAt: initialAt - 40 * day,
  });
  Object.assign(campaign, {
    type: 'winback',
    programId: PROGRAM_ID,
    rules: { audience: 'inactive_days', daysInactive: 30 },
    status: 'active',
    activationStatus: 'active',
    automationEnabled: true,
    schedule: { mode: 'recurring' },
  });
  campaign.adaptiveWinback = {
    enabled: true,
    fingerprint: campaignStrategyFingerprint(campaign),
    limit: 1,
    issued: 0,
    unitCostAgorot: 100,
    budgetAgorot: 100,
  };
  const ctx = buildCtx(tables);
  const sweep = (referenceNow) =>
    runAutomationSweepInternal._handler(ctx, {
      phase: 'recurring',
      referenceNow,
    });
  await sweep(initialAt);
  await sweep(initialAt + 13 * day);
  expect(ctx.db.rows('messageLog')).toHaveLength(1);
  for (const user of tables.users) {
    if (user._id === CUSTOMER_ID) user.marketingOptIn = false;
  }
  await sweep(initialAt + 14 * day);
  expect(ctx.db.rows('messageLog')).toHaveLength(1);
  for (const user of tables.users) {
    if (user._id === CUSTOMER_ID) user.marketingOptIn = true;
  }
  await sweep(initialAt + 15 * day);
  const logs = ctx.db.rows('messageLog');
  expect(logs).toHaveLength(2);
  expect(logs[1].inboxPayload.adaptiveWinbackBonus.version).toBe(1);
  expect(logs[1].inboxPayload.body).toContain('חותמת נוספת');
  expect((await ctx.db.get(CAMPAIGN_ID)).adaptiveWinback.issued).toBe(1);
  await sweep(initialAt + 15 * day);
  await sweep(initialAt + 16 * day);
  expect(logs).toHaveLength(2);
});

test('approval binds the winback cost ceiling and campaign copy to the owner revision', async () => {
  const tables = baseTables();
  tables.businessBillingAccounts = [
    {
      _id: 'billing_test',
      businessId: BUSINESS_ID,
      ownerUserId: OWNER_ID,
      hasProviderEvidence: true,
      provider: 'sumit',
      status: 'active',
      plan: 'pro',
      billingPeriod: 'monthly',
      currentPeriodEndAt: Date.now() + 86_400_000,
    },
  ];
  const campaign = tables.campaigns[0];
  Object.assign(campaign, {
    type: 'winback',
    programId: PROGRAM_ID,
    rules: { audience: 'inactive_days', daysInactive: 30 },
  });
  const ctx = buildCtx(tables);
  const approval = { limit: 4, unitCostAgorot: 100, budgetAgorot: 399 };
  const args = {
    businessId: BUSINESS_ID,
    campaignId: CAMPAIGN_ID,
    enabled: true,
    expectedUpdatedAt: campaign.updatedAt,
  };
  await expect(
    setCampaignAutomationEnabled._handler(ctx, {
      ...args,
      approveWinbackBonus: approval,
    })
  ).rejects.toThrow('INVALID_CAMPAIGN_BONUS_BUDGET');
  expect((await ctx.db.get(CAMPAIGN_ID)).adaptiveWinback).toBeUndefined();
  tables.businessStaff[0].staffRole = 'manager';
  tables.businesses[0].ownerUserId = REFERRER_ID;
  await expect(
    setCampaignAutomationEnabled._handler(ctx, {
      ...args,
      approveWinbackBonus: { ...approval, budgetAgorot: 400 },
    })
  ).rejects.toThrow('NOT_AUTHORIZED');
  tables.businessStaff[0].staffRole = 'owner';
  tables.businesses[0].ownerUserId = OWNER_ID;
  await setCampaignAutomationEnabled._handler(ctx, {
    ...args,
    approveWinbackBonus: { ...approval, budgetAgorot: 400 },
  });
  expect((await ctx.db.get(CAMPAIGN_ID)).adaptiveWinback).toEqual({
    ...approval,
    budgetAgorot: 400,
    issued: 0,
    enabled: true,
    fingerprint: campaignStrategyFingerprint(campaign),
  });
});

test('a welcome with a matching customer wins before a generic recurring promotion', async () => {
  const tables = baseTables({ campaignChannels: ['in_app'] });
  const now = Date.UTC(2026, 10, 20, 7);
  Object.assign(tables.memberships[0], { createdAt: now - 86_400_000 });
  const promo = tables.campaigns[0];
  Object.assign(promo, {
    status: 'active',
    activationStatus: 'active',
    automationEnabled: true,
    schedule: { mode: 'recurring' },
  });
  tables.campaigns.push({
    ...promo,
    _id: 'welcome_priority',
    type: 'welcome',
    rules: { audience: 'new_customers', joinedWithinDays: 14 },
  });
  const ctx = buildCtx(tables);
  await runAutomationSweepInternal._handler(ctx, {
    phase: 'recurring',
    referenceNow: now,
  });
  expect(ctx.db.rows('messageLog').map((log) => log.campaignId)).toEqual([
    'welcome_priority',
  ]);
});

test('winback recommendation entry reuses an active campaign for the exact audience', async () => {
  const tables = baseTables();
  const rules = { audience: 'inactive_days', daysInactive: 30 };
  Object.assign(tables.campaigns[0], {
    type: 'winback',
    rules,
    status: 'active',
    activationStatus: 'active',
    automationEnabled: true,
    schedule: { mode: 'recurring' },
  });
  const ctx = buildCtx(tables);
  const result = await createCampaignDraft._handler(ctx, {
    businessId: BUSINESS_ID,
    type: 'winback',
    rules,
    reuseMatchingWinback: true,
  });
  expect(result.campaignId).toBe(CAMPAIGN_ID);
  expect(ctx.db.rows('campaigns')).toHaveLength(1);
});

test('comparable winback offers prefer lower approved cost even when it runs second', async () => {
  const day = 86_400_000;
  const contactAt = Date.UTC(2026, 10, 20, 7);
  const tables = baseTables({ campaignChannels: ['in_app'] });
  Object.assign(tables.memberships[0], {
    createdAt: contactAt - 60 * day,
    updatedAt: contactAt - 40 * day,
    lastStampAt: contactAt - 40 * day,
  });
  const expensive = tables.campaigns[0];
  Object.assign(expensive, {
    type: 'winback',
    programId: PROGRAM_ID,
    rules: { audience: 'inactive_days', daysInactive: 30 },
    status: 'active',
    activationStatus: 'active',
    automationEnabled: true,
    schedule: { mode: 'recurring' },
  });
  const cheaper = { ...expensive, _id: 'winback_cheaper' };
  tables.campaigns.push(cheaper);
  for (const [campaign, cost] of [
    [expensive, 200],
    [cheaper, 100],
  ]) {
    const fingerprint = campaignStrategyFingerprint(campaign);
    campaign.adaptiveWinback = {
      enabled: true,
      fingerprint,
      limit: 1,
      issued: 0,
      unitCostAgorot: cost,
      budgetAgorot: cost,
    };
    tables.messageLog.push({
      _id: `old_${campaign._id}`,
      businessId: BUSINESS_ID,
      campaignId: campaign._id,
      toUserId: CUSTOMER_ID,
      channel: 'in_app',
      status: 'sent',
      createdAt: contactAt,
      inboxPayload: { campaignStrategyFingerprint: fingerprint },
    });
  }
  const ctx = buildCtx(tables);
  await runAutomationSweepInternal._handler(ctx, {
    phase: 'recurring',
    referenceNow: contactAt + 15 * day,
  });
  const grants = ctx.db
    .rows('messageLog')
    .filter((row) => row.inboxPayload?.adaptiveWinbackBonus);
  expect(grants.map((row) => row.campaignId)).toEqual([cheaper._id]);
});

test('approved product entitlement is surfaced and redeemed once with business and expiry checks', async () => {
  const tables = baseTables({ campaignChannels: ['in_app'] });
  const campaign = tables.campaigns[0];
  const now = Date.now();
  Object.assign(campaign, {
    type: 'winback',
    programId: PROGRAM_ID,
    rules: { audience: 'inactive_days', daysInactive: 30 },
  });
  campaign.adaptiveWinback = {
    enabled: true,
    fingerprint: campaignStrategyFingerprint(campaign),
    productName: 'קפה',
    limit: 1,
    issued: 0,
    unitCostAgorot: 200,
    budgetAgorot: 200,
  };
  const ctx = buildCtx(tables);
  const offer = await issueApprovedWinbackBonus(
    ctx,
    campaign,
    CUSTOMER_ID,
    now,
    0
  );
  const messageId = await ctx.db.insert('messageLog', {
    ...offer,
    channel: 'in_app',
    status: 'sent',
    createdAt: now,
    campaignId: CAMPAIGN_ID,
    businessId: BUSINESS_ID,
    toUserId: CUSTOMER_ID,
  });
  const args = {
    businessId: BUSINESS_ID,
    customerUserId: CUSTOMER_ID,
    messageId,
  };
  expect(
    await findScannerBonus(ctx, {
      businessId: BUSINESS_ID,
      userId: CUSTOMER_ID,
      programId: PROGRAM_ID,
      now,
    })
  ).toBeNull();
  expect(await listCampaignProductOffers._handler(ctx, args)).toEqual([
    { messageId, productName: 'קפה', expiresAt: now + 14 * 86_400_000 },
  ]);
  await expect(
    redeemCampaignProductOffer._handler(ctx, {
      ...args,
      customerUserId: REFERRER_ID,
    })
  ).rejects.toThrow('CAMPAIGN_PRODUCT_NOT_AVAILABLE');
  await expect(
    redeemCampaignProductOffer._handler(buildCtx(tables, REFERRER_ID), args)
  ).rejects.toThrow('NOT_AUTHORIZED');
  expect(
    (await redeemCampaignProductOffer._handler(ctx, args)).alreadyRedeemed
  ).toBe(false);
  expect(
    (await redeemCampaignProductOffer._handler(ctx, args)).alreadyRedeemed
  ).toBe(true);
  expect(await listCampaignProductOffers._handler(ctx, args)).toEqual([]);
  const expiredId = await ctx.db.insert('messageLog', {
    ...offer,
    channel: 'in_app',
    status: 'sent',
    createdAt: now,
    campaignId: CAMPAIGN_ID,
    businessId: BUSINESS_ID,
    toUserId: CUSTOMER_ID,
    inboxPayload: {
      ...offer.inboxPayload,
      adaptiveWinbackBonus: {
        ...offer.inboxPayload.adaptiveWinbackBonus,
        expiresAt: now - 1,
      },
    },
  });
  await expect(
    redeemCampaignProductOffer._handler(ctx, { ...args, messageId: expiredId })
  ).rejects.toThrow('CAMPAIGN_PRODUCT_EXPIRED');
});

test('a due welcome campaign wins over a lower priority direct manual send', async () => {
  const tables = baseTables({ campaignChannels: ['in_app'] });
  const promo = tables.campaigns[0];
  const now = Date.now();
  tables.campaigns.push({
    ...promo,
    _id: 'welcome_due',
    type: 'welcome',
    status: 'active',
    activationStatus: 'active',
    schedule: { mode: 'one_time', sendAt: now - 10_000 },
    rules: { audience: 'new_customers', joinedWithinDays: 14 },
  });
  const ctx = buildCtx(tables);
  const result = await sendCampaignNow._handler(ctx, {
    businessId: BUSINESS_ID,
    campaignId: CAMPAIGN_ID,
  });
  expect(result.sentCount).toBe(0);
  await runAutomationSweepInternal._handler(ctx, {
    phase: 'one_time',
    referenceNow: now,
  });
  expect(ctx.db.rows('messageLog').map((row) => row.campaignId)).toEqual([
    'welcome_due',
  ]);
});

test('strategy changes need mature same-copy cohorts and explicit fresh owner approval', async () => {
  const tables = baseTables({ campaignChannels: ['in_app'] });
  const campaign = tables.campaigns[0];
  campaign.type = 'winback';
  const ctx = buildCtx(tables);
  const now = Date.now();
  const args = { businessId: BUSINESS_ID, campaignId: CAMPAIGN_ID };
  const original = campaign.messageBody;
  const fingerprint = campaignStrategyFingerprint(campaign);
  for (let cohort = 0; cohort < 2; cohort++) {
    const sentAt = now - (20 + cohort) * 86_400_000;
    await ctx.db.insert('campaignRuns', {
      ...args,
      sentAt,
      deliveredCount: 10,
    });
    for (let i = 0; i < 10; i++) {
      await ctx.db.insert('messageLog', {
        campaignId: CAMPAIGN_ID,
        businessId: BUSINESS_ID,
        toUserId: 'contact_' + cohort + '_' + i,
        channel: 'in_app',
        status: 'sent',
        createdAt: sentAt,
        _creationTime: sentAt,
        inboxPayload: { campaignStrategyFingerprint: fingerprint },
      });
    }
  }
  const review = await getManagementCampaignReviewEvidence._handler(ctx, args);
  expect(review.learning.state).toBe('review_strategy');
  expect((await ctx.db.get(CAMPAIGN_ID)).messageBody).toBe(original);
  await expect(
    applyObservedCampaignStrategy._handler(ctx, {
      ...args,
      proposalKey: 'invalid',
      expectedUpdatedAt: campaign.updatedAt,
    })
  ).rejects.toThrow('CAMPAIGN_STRATEGY_STALE');
  await applyObservedCampaignStrategy._handler(ctx, {
    ...args,
    proposalKey: review.proposal.key,
    expectedUpdatedAt: campaign.updatedAt,
  });
  expect((await ctx.db.get(CAMPAIGN_ID)).messageBody).toBe(
    review.proposal.body
  );
  expect((await ctx.db.get(CAMPAIGN_ID)).automationEnabled).toBe(false);
});
