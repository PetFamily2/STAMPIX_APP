import { expect, test } from 'bun:test';
import {
  requireActorHasBusinessCapability,
  requireBusinessAndProgram,
} from '../guards';
import { getOutcome } from '../webScanner';
import { baseTables, buildCtx } from './helpers/scannerFixtures';

const businessId = 'business_1';
const programId = 'program_1';
const probe = {
  businessId,
  programId,
  operation: 'probe',
  runtimeId: 'test',
  deviceId: 'unit',
};

test.each([
  'owner',
  'manager',
  'staff',
])('inactive %s has no scanner access even with active staff record', async (role) => {
  const tables = baseTables();
  tables.users[0].isActive = false;
  tables.businessStaff[0].staffRole = role;
  await expect(getOutcome._handler(buildCtx(tables), probe)).rejects.toThrow(
    'NOT_AUTHORIZED'
  );
});
test.each([
  ['active', false],
  ['suspended', true],
  ['removed', true],
])('conflicting membership flags %s %s deny access', async (status, isActive) => {
  const t = baseTables();
  Object.assign(t.businessStaff[0], { status, isActive });
  await expect(getOutcome._handler(buildCtx(t), probe)).rejects.toThrow(
    'NOT_AUTHORIZED'
  );
});
test.each([
  ['active', true],
  ['archived', false],
  ['draft', false],
])('program status %s and archival flag %s are enforced consistently', async (status, isArchived) => {
  const t = baseTables();
  Object.assign(t.loyaltyPrograms[0], { status, isArchived, isActive: true });
  const ctx = buildCtx(t);
  expect((await getOutcome._handler(ctx, probe)).status).toBe('UNAVAILABLE');
  await expect(
    requireBusinessAndProgram(ctx, businessId, programId)
  ).rejects.toThrow('PROGRAM_NOT_FOUND');
});
test.each([
  'manager',
  'staff',
])('active %s can scan but cannot manage subscription or access another tenant', async (staffRole) => {
  const t = baseTables();
  Object.assign(t.businessStaff[0], { staffRole, status: 'active' });
  const ctx = buildCtx(t);
  await expect(
    requireActorHasBusinessCapability(ctx, businessId, 'manage_subscription')
  ).rejects.toThrow('NOT_AUTHORIZED');
  await expect(
    requireActorHasBusinessCapability(ctx, 'business_2', 'scanner_access')
  ).rejects.toThrow('NOT_AUTHORIZED');
  expect((await getOutcome._handler(ctx, probe)).status).toBe('AUTHORIZED');
});
