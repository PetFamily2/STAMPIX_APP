import { expect, test } from 'bun:test';
import {
  acceptCurrentTerms,
  hasCurrentWebTermsAcceptance,
} from '../../convex/users';
import { resolveOAuthCallbackConsent } from '../auth/oauthCallbackConsent';
import {
  POST_AUTH_ROUTES,
  resolvePostAuthRoute,
} from '../auth/postAuthRouting';
import { WEB_LEGAL_VERSION } from '../legalWebContract';

test('trusted known consent continues without writes; missing or pending consent never becomes auto signup approval', () => {
  for (const signUpMarker of [undefined, 'signup_google', 'signup_apple']) {
    expect(
      resolveOAuthCallbackConsent('existing', signUpMarker, undefined)
    ).toEqual({ kind: 'checking' });
    expect(
      resolveOAuthCallbackConsent('existing', signUpMarker, false)
    ).toEqual({ kind: 'explicit' });
    expect(resolveOAuthCallbackConsent('existing', signUpMarker, true)).toEqual(
      { kind: 'complete' }
    );
  }
  expect(
    resolveOAuthCallbackConsent(undefined, 'signup_google', undefined)
  ).toEqual({ kind: 'signup', source: 'signup_google' });
  expect(
    resolveOAuthCallbackConsent(['existing', 'existing'], undefined, true)
  ).toEqual({ kind: 'blocked' });
  expect(resolveOAuthCallbackConsent('existing', undefined, null)).toEqual({
    kind: 'checking',
  });
});
test('exact prior onboarding is read from canonical account only, malformed or missing date stays in name capture', () => {
  const base = {
    isAuthLoading: false,
    isAuthenticated: true,
    sessionContext: { activeMode: 'customer' },
  };
  for (const stamp of [undefined, null, 0, -1, NaN, '1'])
    expect(
      resolvePostAuthRoute({ ...base, user: { customerOnboardedAt: stamp } })
    ).toEqual({ status: 'route', href: POST_AUTH_ROUTES.nameCapture });
  const existing = Object.freeze({ customerOnboardedAt: 42 });
  expect(resolvePostAuthRoute({ ...base, user: existing })).toEqual({
    status: 'route',
    href: POST_AUTH_ROUTES.customerWallet,
  });
  expect(existing.customerOnboardedAt).toBe(42);
});
test('authenticated terms lookup is indexed, exact version and existing user only, and does not read anonymous records', async () => {
  let writes = 0,
    reads = 0;
  const rows = [
    { userId: 'other', documentKind: 'terms', version: WEB_LEGAL_VERSION },
    { userId: 'u', documentKind: 'terms', version: 'old' },
    {
      userId: 'u',
      documentKind: 'business_terms',
      version: WEB_LEGAL_VERSION,
      businessId: 'biz',
    },
  ];
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: 'u|s' }) },
    db: {
      get: async (id) => (id === 'u' ? { _id: 'u' } : null),
      insert: async () => {
        writes++;
      },
      patch: async () => {
        writes++;
      },
      query: (table) => {
        reads++;
        expect(table).toBe('legalAcceptances');
        return {
          withIndex: (index, build) => {
            expect(index).toBe('by_user_document_version_business');
            const filters = [];
            const q = {
              eq: (key, val) => {
                filters.push([key, val]);
                return q;
              },
            };
            build(q);
            return {
              unique: async () =>
                rows.find((row) => filters.every(([k, v]) => row[k] === v)) ??
                null,
            };
          },
        };
      },
    },
  };
  expect(
    await hasCurrentWebTermsAcceptance._handler(ctx, {
      expectedUserId: 'other',
    })
  ).toBe(null);
  await expect(
    acceptCurrentTerms._handler(ctx, {
      expectedUserId: 'other',
      source: 'existing_oauth_explicit',
      webLegalVersion: WEB_LEGAL_VERSION,
    })
  ).rejects.toThrow('EXISTING_ACCOUNT_CONSENT_CONTEXT_MISMATCH');
  expect(
    await hasCurrentWebTermsAcceptance._handler(ctx, { expectedUserId: 'u' })
  ).toBe(false);
  rows.push({ userId: 'u', documentKind: 'terms', version: WEB_LEGAL_VERSION });
  expect(
    await hasCurrentWebTermsAcceptance._handler(ctx, { expectedUserId: 'u' })
  ).toBe(true);
  ctx.auth.getUserIdentity = async () => null;
  expect(
    await hasCurrentWebTermsAcceptance._handler(ctx, { expectedUserId: 'u' })
  ).toBe(null);
  expect(reads).toBe(2);
  expect(writes).toBe(0);
});
