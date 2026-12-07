// Exact security transitions reviewed in DEPENDENCY_HARDENING_20261112.md.
// This is not a general version-range exception or permission to change Native SDKs.
const reviewedSecurityTransitions = new Map([
  ['@auth/core', ['^0.37.0', '0.41.3']],
  ['@convex-dev/auth', ['^0.0.90', '0.0.98']],
]);

// PWA-only release: remove only exact audited packages with no supported Web caller.
const reviewedWebOnlyRemovals = new Map([
  ['react-native-purchases', '9.7.6'],
  ['react-native-purchases-ui', '^9.7.6'],
  ['expo-audio', '~1.1.1'],
  ['expo-dev-client', '~6.0.21'],
  ['expo-haptics', '~15.0.8'],
  ['expo-notifications', '~0.32.17'],
  ['expo-secure-store', '~15.0.8'],
  ['expo-sharing', '~14.0.8'],
  ['expo-splash-screen', '~31.0.13'],
  ['expo-status-bar', '~3.0.9'],
  ['expo-system-ui', '~6.0.9'],
  ['expo-updates', '~29.0.20'],
  ['react-native-maps', '1.20.1'],
  ['react-native-view-shot', '4.0.3'],
  ['react-native-webview', '13.15.0'],
]);

export function assertPreservedDependencies(before, after) {
  for (const [name, version] of Object.entries(before)) {
    if (after[name] === version) {
      continue;
    }
    const reviewed = reviewedSecurityTransitions.get(name);
    if (reviewed?.[0] === version && reviewed[1] === after[name]) {
      continue;
    }
    if (
      reviewedWebOnlyRemovals.get(name) === version &&
      !Object.hasOwn(after, name)
    ) {
      continue;
    }
    throw new Error(`Existing Native dependency changed: ${name}`);
  }
}
