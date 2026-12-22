import { expect, test } from 'bun:test';
import { joinSelectedPrograms, resolveJoinBusiness } from '../memberships';
import {
  commitCompletedStampRedeem,
  commitStamp,
  resolveScan,
  undoLastScannerAction,
} from '../scanner';
import { buildScanToken } from '../scanTokens';
import {
  baseTables,
  buildBusiness,
  buildCtx,
  buildProgram,
} from './helpers/scannerFixtures';

test('isolated Demo Coffee: authenticated club join, stamp, undo, full card, redemption', async () => {
  const oldNow = Date.now;
  const previousSecret = process.env.SCAN_TOKEN_SECRET;
  const previousKid = process.env.SCAN_TOKEN_KID;
  let now = Date.now();
  Date.now = () => now;
  process.env.SCAN_TOKEN_SECRET = 'local-only-demo-coffee-fixture-secret';
  process.env.SCAN_TOKEN_KID = 'local-only-demo-coffee-fixture-key';
  try {
    const tables = baseTables({
      businesses: [
        buildBusiness({
          name: 'Demo Coffee (isolated fixture)',
          ownerUserId: 'staff_1',
          businessPublicId: 'qa-demo-coffee',
        }),
      ],
      loyaltyPrograms: [buildProgram({ title: 'Coffee Club' })],
      businessBillingAccounts: [
        {
          _id: 'billing_1',
          businessId: 'business_1',
          ownerUserId: 'staff_1',
          plan: 'pro',
          lastPlan: 'pro',
          status: 'trialing',
          trialSource: 'stampaix',
          trialEndsAt: now + 1_209_600_000,
          hasProviderEvidence: false,
        },
      ],
    });
    const owner = buildCtx(tables, 'staff_1');
    const customer = { ...buildCtx(tables, 'customer_1'), db: owner.db };
    const unsigned = { ...buildCtx(tables, null), db: owner.db };
    const qr = {
      qrData: 'https://stampaix.com/join?biz=qa-demo-coffee&src=qr',
    };
    await expect(resolveJoinBusiness._handler(unsigned, qr)).rejects.toThrow();
    expect(owner.db.rows('memberships')).toHaveLength(0);

    const destination = await resolveJoinBusiness._handler(customer, qr);
    expect(destination.business.businessId).toBe('business_1');
    expect(destination.source).toBe('qr');
    const joinArgs = {
      businessId: destination.business.businessId,
      programIds: ['program_1'],
      source: destination.source,
    };
    await joinSelectedPrograms._handler(customer, joinArgs);
    await joinSelectedPrograms._handler(customer, joinArgs);
    expect(owner.db.rows('memberships')).toHaveLength(1);
    expect(owner.db.rows('memberships')[0]).toMatchObject({
      userId: 'customer_1',
      programId: 'program_1',
      currentStamps: 0,
    });

    const scanner = {
      scannerRuntimeSessionId: 'isolated_runtime',
      deviceId: 'isolated_device',
    };
    const nextStamp = async () => {
      const { scanToken } = await buildScanToken('customer_1');
      const scan = await resolveScan._handler(owner, {
        ...scanner,
        qrData: scanToken,
        businessId: 'business_1',
        programId: 'program_1',
      });
      expect(scan.resolution).toBe('AUTO_STAMP');
      return [
        scan.scanSessionId,
        await commitStamp._handler(owner, {
          scanSessionId: scan.scanSessionId,
        }),
      ];
    };

    const [firstId, first] = await nextStamp();
    expect(first.currentStamps).toBe(1);
    expect(
      await commitStamp._handler(owner, { scanSessionId: firstId })
    ).toEqual(first);
    const undo = await undoLastScannerAction._handler(owner, {
      ...scanner,
      eventId: first.eventId,
    });
    expect(undo.membership.currentStamps).toBe(0);
    expect(
      (
        await undoLastScannerAction._handler(owner, {
          ...scanner,
          eventId: first.eventId,
        })
      ).status
    ).toBe('already_reverted');

    let finalId;
    for (let count = 1; count <= 10; count++) {
      now += 60_000;
      const [id, stamp] = await nextStamp();
      expect(stamp.currentStamps).toBe(count);
      finalId = id;
    }
    const redeemed = await commitCompletedStampRedeem._handler(owner, {
      scanSessionId: finalId,
    });
    expect(redeemed.currentStamps).toBe(0);
    expect(redeemed.eventType).toBe('REWARD_REDEEMED');
    expect(
      await commitCompletedStampRedeem._handler(owner, {
        scanSessionId: finalId,
      })
    ).toEqual(redeemed);
    expect(
      owner.db.rows('events').filter((e) => e.type === 'REWARD_REDEEMED')
    ).toHaveLength(1);
    expect(owner.db.rows('users')).toHaveLength(2);
    expect(owner.db.rows('campaigns')).toHaveLength(0);
  } finally {
    Date.now = oldNow;
    if (previousSecret === undefined) {
      delete process.env.SCAN_TOKEN_SECRET;
    } else {
      process.env.SCAN_TOKEN_SECRET = previousSecret;
    }
    if (previousKid === undefined) {
      delete process.env.SCAN_TOKEN_KID;
    } else {
      process.env.SCAN_TOKEN_KID = previousKid;
    }
  }
});
