import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { businessWebTypographyCss } from '../design/businessWebTokens';

describe('web typography contract', () => {
  test('loads the same Heebo family used by the sales site', () => {
    const css = readFileSync('global.css', 'utf8');

    expect(css).toContain("font-family: 'Heebo'");
    expect(css).toContain("url('/pwa/fonts/Heebo-Variable.ttf')");
    expect(css).toContain('font-display: swap');
    expect(css).not.toContain('fonts.googleapis.com');
    expect(css).toContain("font-family: 'Heebo', Arial, sans-serif");
    expect(css).toContain('font-synthesis: none');
    expect(css).toContain('text-rendering: optimizeLegibility');
  });

  test('shared AppText applies Heebo only on web', () => {
    const source = readFileSync('components/ui/AppText.tsx', 'utf8');

    expect(source).toContain("Platform.OS === 'web'");
    expect(source).toContain("fontFamily: 'Heebo'");
    expect(source).toContain('NativeText');
  });

  test('Business Web and auth entry surfaces use the shared text primitive', () => {
    const businessShell = readFileSync(
      'components/business-web/BusinessWebShell.tsx',
      'utf8'
    );
    const signup = readFileSync('app/(auth)/sign-up.tsx', 'utf8');
    const welcome = readFileSync('app/(auth)/welcome.tsx', 'utf8');
    const header = readFileSync(
      'components/StandaloneBackTitleHeader.tsx',
      'utf8'
    );

    for (const source of [businessShell, signup, welcome, header]) {
      expect(source).toContain('AppText as Text');
    }
  });

  test('Business Web page headings use the shared medium-bold hierarchy', () => {
    const tokens = readFileSync('lib/design/businessWebTokens.ts', 'utf8');

    expect(tokens).toContain(
      "pageTitle: { fontSize: 22, lineHeight: 28, fontWeight: '600' as const }"
    );
    expect(tokens).toContain(
      "sectionTitle: { fontSize: 16, lineHeight: 22, fontWeight: '600' as const }"
    );
  });

  test('Business Web uses a compact SaaS scale instead of oversized cards', () => {
    const tokens = readFileSync('lib/design/businessWebTokens.ts', 'utf8');
    const shell = readFileSync(
      'components/business-web/BusinessWebShell.tsx',
      'utf8'
    );
    const dashboard = readFileSync(
      'components/business-web/BusinessWebDashboard.tsx',
      'utf8'
    );

    expect(tokens).toContain('lg: 16');
    expect(tokens).toContain('xl: 20');
    expect(tokens).toContain('kpiValue: { fontSize: 28');
    expect(shell).toContain('maxWidth: 1040');
    expect(shell).toContain('width: 232');
    expect(dashboard).toContain('minHeight: 72');
  });

  test('does not globally override icon font families', () => {
    const css = readFileSync('global.css', 'utf8');

    expect(css).not.toContain('body * {');
    expect(css).not.toContain('#root * {');
  });
});

describe('campaign HTML islands preserve the approved shared typography', () => {
  test('CSS adapter resolves existing semantic roles and button scale', () => {
    expect(businessWebTypographyCss('pageTitle')).toBe(
      'font-size:22px;line-height:28px;font-weight:600;'
    );
    expect(businessWebTypographyCss('sectionTitle')).toBe(
      'font-size:16px;line-height:22px;font-weight:600;'
    );
    expect(businessWebTypographyCss('body')).toBe(
      'font-size:14px;line-height:21px;font-weight:400;'
    );
    expect(businessWebTypographyCss('button')).toBe(
      'font-size:16px;line-height:20px;font-weight:600;'
    );
    expect(businessWebTypographyCss('label')).toBe(
      'font-size:12px;line-height:18px;font-weight:600;'
    );
  });
  test('both HTML forms and the web button use the canonical roles', () => {
    for (const path of [
      'components/business-web/WebWinbackCampaignSetup.web.tsx',
      'components/business-web/CampaignDraftWizard.web.tsx',
    ]) {
      const source = readFileSync(path, 'utf8');
      expect(source).toContain("businessWebTypographyCss('sectionTitle')");
      expect(source).toContain("businessWebTypographyCss('body')");
      expect(source).toContain("businessWebTypographyCss('button')");
      expect(source).not.toMatch(/font-size:(?:18|20|24)px|font:600 14px/);
    }
    expect(
      readFileSync('components/pwa-ui/PwaButton.web.tsx', 'utf8')
    ).toContain('...TOKENS.typography.button');
  });
  test('measured system-font surfaces set Heebo without a global override', () => {
    for (const path of [
      'lib/design/webProductChrome.ts',
      'components/OnboardingChoiceButton.tsx',
      'components/WebInbox.tsx',
      'components/business-web/BusinessWebCustomers.tsx',
      'components/business-web/BusinessWebSettings.tsx',
      'components/business-web/BusinessReferralSettings.web.tsx',
      'components/business-web/ClassicCardWizard.tsx',
      'components/ui/ActionButton.tsx',
      'app/(web-business)/business/qr.tsx',
      'app/(authenticated)/accept-invite.tsx',
    ]) {
      expect(readFileSync(path, 'utf8')).toContain("fontFamily: 'Heebo'");
    }
    expect(readFileSync('global.css', 'utf8')).not.toContain('#root * {');
  });
});
