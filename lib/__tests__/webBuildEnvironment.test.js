import { expect, test } from 'bun:test';
import { verifyWebBuildEnvironment } from '../../scripts/lib/web-build-environment.mjs';

const env = {
  EXPO_PUBLIC_APP_ENV: 'production',
  EXPO_PUBLIC_WEB_ROLE_ROUTING: 'true',
  EXPO_PUBLIC_PWA_RELEASE_GATE: 'accepted-web-public-v1',
  EXPO_PUBLIC_WEB_SCANNER_BACKEND: 'verified-production',
  EXPO_PUBLIC_WEB_SCANNER_COMMANDS: 'true',
  EXPO_PUBLIC_CONVEX_URL_PROD: 'https://example.convex.cloud',
};
const routing =
  '{appEnvironment:"production",flag:"true",releaseGate:"accepted-web-public-v1"}';
const scanner =
  '{environment:"production",flag:"true",productPreview:void 0,sharedBackend:void 0,releaseGate:"accepted-web-public-v1",backend:"verified-production",actorId:n,prodUrl:"https://example.convex.cloud"}';
test('a matching environment passes without trusting standalone gate constants', () => {
  expect(() => verifyWebBuildEnvironment(routing + scanner, env)).not.toThrow();
  expect(() =>
    verifyWebBuildEnvironment('accepted-web-public-v1' + scanner, env)
  ).toThrow('PWA_COMPILED_ROUTING_MISMATCH');
});
test('a Preview transform cannot be labeled as Production', () => {
  expect(() =>
    verifyWebBuildEnvironment(
      routing.replace('production', 'preview') + scanner,
      env
    )
  ).toThrow('PWA_COMPILED_ROUTING_MISMATCH');
});
test('all scanner call sites must match the declared endpoint and flags', () => {
  for (const stale of [
    scanner.replace('example.', 'other.'),
    scanner.replace('verified-production', 'existing-shared'),
    scanner.replace('"true"', '"false"'),
  ]) {
    expect(() =>
      verifyWebBuildEnvironment(routing + scanner + stale, env)
    ).toThrow('PWA_COMPILED_SCANNER_MISMATCH');
  }
  expect(() =>
    verifyWebBuildEnvironment(routing + scanner, {
      ...env,
      EXPO_PUBLIC_WEB_SCANNER_COMMANDS: 'false',
    })
  ).toThrow('PWA_COMPILED_SCANNER_MISMATCH');
});
