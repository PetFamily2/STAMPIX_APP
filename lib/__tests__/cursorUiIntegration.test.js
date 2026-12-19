import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { completeWebBusinessInvite } from '../referrals/webBusinessInvite';

function inviteFixture() {
  let current = true;
  const calls = [];
  const input = {
    isCurrent: () => current,
    mode: 'invite',
    createLink: async () => ({
      code: 'fixture',
      url: 'https://example.invalid/invite',
    }),
    creative: () => ({
      shareText: 'Invitation',
      url: 'https://example.invalid/invite',
    }),
    openWhatsApp: async () => {
      calls.push('whatsapp');
    },
    share: async () => {
      calls.push('share');
      return false;
    },
    copy: async () => {
      calls.push('copy');
      return true;
    },
  };
  return {
    input,
    calls,
    switchBusiness: () => {
      current = false;
    },
  };
}

test('a late invitation response cannot share another business link', async () => {
  const f = inviteFixture();
  let resolve;
  f.input.createLink = () =>
    new Promise((done) => {
      resolve = done;
    });
  const pending = completeWebBusinessInvite(f.input);
  f.switchBusiness();
  resolve({ code: 'old-business', url: 'https://example.invalid/old' });
  expect(await pending).toBe('stale');
  expect(f.calls).toEqual([]);
});

test('switching while the share dialog is open prevents clipboard fallback', async () => {
  const f = inviteFixture();
  f.input.share = async () => {
    f.switchBusiness();
    return false;
  };
  expect(await completeWebBusinessInvite(f.input)).toBe('stale');
  expect(f.calls).toEqual([]);
});

test('clipboard fallback reports success only after an actual copy', async () => {
  const f = inviteFixture();
  expect(await completeWebBusinessInvite(f.input)).toBe('copied');
  expect(f.calls).toEqual(['share', 'copy']);
  f.input.copy = async () => false;
  expect(await completeWebBusinessInvite(f.input)).toBe('shown');
});

test('shared or dismissed browser dialog never triggers another share channel', async () => {
  const f = inviteFixture();
  f.input.share = async () => true;
  expect(await completeWebBusinessInvite(f.input)).toBe('shared');
  expect(f.calls).toEqual([]);
});

test('WhatsApp is a user-selected channel and never also copies the link', async () => {
  const f = inviteFixture();
  f.input.mode = 'whatsapp';
  expect(await completeWebBusinessInvite(f.input)).toBe('shared');
  expect(f.calls).toEqual(['whatsapp']);
});

test('Web adaptation preserves protected committed blobs across Git checkout line endings', () => {
  const base = '4cb0737796bbb663c747bca66e0682179034ff20';
  const gitOptions = ['-c', `safe.directory=${process.cwd()}`];
  for (const file of [
    'app/(authenticated)/(business)/cards/[programId].tsx',
    'app/(authenticated)/(business)/dashboard.tsx',
    'app/(authenticated)/(business)/settings-business-invite-businesses.tsx',
    'components/loyalty/ClassicStampGlyph.tsx',
    'components/loyalty/LoyaltyThemePalette.tsx',
    'components/loyalty/StampIconPicker.tsx',
    'components/loyalty/StampShapePicker.tsx',
    'components/loyalty/VisualSelectionTile.tsx',
    'components/management/EditorPrimitives.tsx',
    'components/management/ManagementPageHeader.tsx',
    'components/pwa-ui/PwaButton.tsx',
    'components/referrals/ReferralEmptyState.tsx',
    'app/(authenticated)/(customer)/wallet.web.tsx',
    'app/(authenticated)/(customer)/_layout.web.tsx',
    'convex/memberships.ts',
  ]) {
    // Keep the paged inbox and the scoped UX-WALLET-01 review (issue #19) pinned.
    const reviewedBlobs = {
      'app/(authenticated)/(customer)/_layout.web.tsx':
        '25e95fd9930ab2b786c33c89fb671e30b441e45e',
      'app/(authenticated)/(customer)/wallet.web.tsx':
        '152af9d4a15963c843a261415c71b3844d7fb538',
      'app/(authenticated)/(business)/cards/[programId].tsx':
        '9fa4633facf57ae647febc73bf1175c04affae3d',
      'app/(authenticated)/(business)/settings-business-invite-businesses.tsx':
        '58c48dae6a77cf3bc8f4f0d3a2b0d7bedf9b18e5',
    };
    const priorBlob = execFileSync('git', [
      ...gitOptions,
      'rev-parse',
      '--verify',
      `${base}:${file}`,
    ])
      .toString()
      .trim();
    const currentBlob = execFileSync('git', [
      ...gitOptions,
      'hash-object',
      '--path',
      file,
      file,
    ])
      .toString()
      .trim();
    expect(currentBlob).toBe(reviewedBlobs[file] ?? priorBlob);
  }
});

test('Native referral editor participates in version conflict and unsaved navigation protection', () => {
  const source = readFileSync(
    'components/business-web/BusinessReferralSettings.tsx',
    'utf8'
  );
  expect(source).toContain('expectedConfigVersion: baseline.version');
  expect(source).toContain('REFERRAL_CONFIG_CONFLICT');
  expect(source).toContain('REFERRAL_CLIENT_UPDATE_REQUIRED');
  expect(source).toContain('usePreventRemove(');
  expect(source).toContain('draftStatus.dirty');
});

test('merged navigation preserves customer referral settings and Web billing safeguards', () => {
  const read = (file) => readFileSync(file, 'utf8');
  const billing = read('components/business-web/BusinessWebBilling.tsx');
  expect(billing).toContain('await onBeforeCheckout?.()');
  expect(billing).toContain('version: WEB_LEGAL_VERSION');
  expect(billing).toContain('WEB_LEGAL_DOCUMENTS.terms.sections');
  expect(billing).toContain('checkedBusinessId === activeBusinessId');
  expect(read('components/business-web/BusinessWebCampaigns.tsx')).toContain(
    '/business/customer-referrals'
  );
  expect(
    read('app/(web-business)/business/customer-referrals.web.tsx')
  ).toContain('webPresentation={true}');
  const referrals = read('components/business-web/BusinessWebReferrals.tsx');
  expect(referrals).not.toContain(
    'api.businessReferralEngine.prepareReferralRewardRedemption'
  );
  expect(referrals).not.toContain("store: 'google'");
  expect(referrals).toContain('WEB_BUSINESS_OPERATOR.supportEmail');
});

test('card details preserves the reviewed source except for one formatted opening tag', () => {
  const original = execFileSync('git', [
    'cat-file',
    'blob',
    '7d6db2dbf5a4019637f5e29ed7aa0db01617d2e9',
  ]).toString();
  const formatted = original.replace(
    '<View\n        style={{ flex: 1 }}\n        className="flex-1"\n      >',
    '<View style={{ flex: 1 }} className="flex-1">'
  );
  expect(formatted).not.toBe(original);
  const blob = execFileSync('git', ['hash-object', '--stdin'], {
    input: formatted,
  });
  expect(blob.toString().trim()).toBe(
    '9fa4633facf57ae647febc73bf1175c04affae3d'
  );
});

test('customer Web tabs differ from reviewed source only by history back behavior', () => {
  const original = execFileSync('git', [
    'cat-file',
    'blob',
    '1245aff77c8d44bbdc44e60ec6c1a9a6f4a434af',
  ]).toString();
  expect(
    readFileSync(
      'app/(authenticated)/(customer)/_layout.web.tsx',
      'utf8'
    ).replaceAll('\r\n', '\n')
  ).toBe(original.replace('<Tabs\n', '<Tabs\n      backBehavior="history"\n'));
});
