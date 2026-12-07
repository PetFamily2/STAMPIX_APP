import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import { resolveAuthRedirectUrl } from '../auth';
import { buildJoinFallbackWebUrl } from '../http';

describe('Phase C2 join links', () => {
  test('fallback Web link preserves supported join params on the fixed HTTPS origin', () => {
    expect(
      buildJoinFallbackWebUrl({
        biz: 'biz_123',
        ref: 'ref_456',
        bref: 'bref_789',
        src: 'qr counter',
        camp: 'summer',
      })
    ).toBe(
      'https://business.stampaix.com/join?biz=biz_123&ref=ref_456&bref=bref_789&src=qr+counter&camp=summer'
    );
  });

  test('fallback Web link supports referral-only links', () => {
    expect(
      buildJoinFallbackWebUrl({
        ref: 'ref_456',
      })
    ).toBe('https://business.stampaix.com/join?ref=ref_456');

    expect(
      buildJoinFallbackWebUrl({
        bref: 'bref_789',
      })
    ).toBe('https://business.stampaix.com/join?bref=bref_789');
  });

  test('the existing signed-off QA target never redirects Convex QA scans to production', () => {
    expect(
      buildJoinFallbackWebUrl(
        { biz: '  biz_123  ', src: 'mobile' },
        'https://utmost-fennec-280.convex.site'
      )
    ).toBe(
      'https://review.stampaix-web-qa.pages.dev/join?biz=biz_123&src=mobile'
    );
    expect(
      buildJoinFallbackWebUrl({ ref: 'ref_456' }, 'https://untrusted.example')
    ).toBe('https://business.stampaix.com/join?ref=ref_456');
  });

  test('generated join links use the production stampaix.com domain', () => {
    const qrSource = readFileSync(
      'app/(authenticated)/(business)/qr.tsx',
      'utf8'
    );
    const referralsSource = readFileSync('convex/referrals.ts', 'utf8');

    expect(qrSource).toContain("const BASE_URL = 'https://stampaix.com/join'");
    expect(qrSource).toContain('return `${BASE_URL}?${params.toString()}`');
    expect(referralsSource).toContain(
      'return `https://stampaix.com/join?ref=${encodeURIComponent(code)}`'
    );
    expect(referralsSource).toContain(
      'return `https://stampaix.com/join?bref=${encodeURIComponent(code)}`'
    );
  });
});

describe('Phase C2 OAuth redirect safety', () => {
  test('only browser callbacks remain; former app and development schemes are rejected', () => {
    for (const deployment of ['prod:stampaix', 'dev:stampaix']) {
      const env = {
        CONVEX_DEPLOYMENT: deployment,
        CONVEX_SITE_URL: 'https://stampaix.convex.site',
      };
      for (const url of [
        'stampaix://oauth-callback',
        'exp://127.0.0.1:8081',
        'exps://127.0.0.1:8081',
        'https://auth.expo.io/@owner/app',
      ]) {
        expect(() => resolveAuthRedirectUrl(url, env)).toThrow(
          'Invalid redirectTo'
        );
      }
    }
  });

  test('production resolves safe relative redirects through the site URL', () => {
    expect(
      resolveAuthRedirectUrl('/oauth-callback', {
        NODE_ENV: 'production',
        CONVEX_SITE_URL: 'https://example-deployment.convex.site',
      })
    ).toBe('https://example-deployment.convex.site/oauth-callback');
  });

  test('SITE_URL fallback is used only when CONVEX_SITE_URL is missing', () => {
    expect(
      resolveAuthRedirectUrl('/oauth-callback', {
        NODE_ENV: 'production',
        SITE_URL: 'https://stampaix-fallback.example',
      })
    ).toBe('https://stampaix-fallback.example/oauth-callback');
  });

  test('relative OAuth redirects require a configured auth site URL', () => {
    expect(() =>
      resolveAuthRedirectUrl('/oauth-callback', {
        NODE_ENV: 'production',
      })
    ).toThrow('Missing auth site URL');
  });

  test('production accepts only the business web oauth callback', () => {
    const productionEnv = {
      CONVEX_DEPLOYMENT: 'prod:stampaix',
      CONVEX_SITE_URL: 'https://example-deployment.convex.site',
    };
    const callback =
      'https://business.stampaix.com/oauth-callback?legalSource=signup_google';

    expect(resolveAuthRedirectUrl(callback, productionEnv)).toBe(callback);
    expect(() =>
      resolveAuthRedirectUrl(
        'http://localhost:8081/oauth-callback',
        productionEnv
      )
    ).toThrow('Invalid redirectTo');
    expect(() =>
      resolveAuthRedirectUrl(
        'https://evil.example/oauth-callback',
        productionEnv
      )
    ).toThrow('Invalid redirectTo');
    expect(() =>
      resolveAuthRedirectUrl(
        'https://business.stampaix.com.evil.example/oauth-callback',
        productionEnv
      )
    ).toThrow('Invalid redirectTo');
    expect(() =>
      resolveAuthRedirectUrl(
        'https://business.stampaix.com/business',
        productionEnv
      )
    ).toThrow('Invalid redirectTo');
  });

  test('development accepts the localhost web oauth callback', () => {
    const developmentEnv = {
      CONVEX_DEPLOYMENT: 'dev:stampaix',
      CONVEX_SITE_URL: 'https://stampaix-dev.convex.site',
    };
    const callback =
      'http://localhost:8081/oauth-callback?legalSource=signup_google';

    expect(resolveAuthRedirectUrl(callback, developmentEnv)).toBe(callback);
  });
});
