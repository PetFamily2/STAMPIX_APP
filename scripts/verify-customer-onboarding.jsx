import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create } from 'react-test-renderer';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const visits = [];
const payloads = [];
let submitted = 0;
let resolve;
let reject;
mock.module('react-native', () => ({
  View: 'view',
  ScrollView: 'scroll',
  StyleSheet: { create: (x) => x },
}));
mock.module('react-native-safe-area-context', () => ({ SafeAreaView: 'safe' }));
mock.module('@expo/vector-icons', () => ({ Ionicons: 'icon' }));
mock.module('expo-router', () => ({
  useRouter: () => ({ replace: (url) => visits.push(url) }),
}));
mock.module('@/lib/navigation', () => ({
  safePush: (url) => visits.push(url),
  safeBack: () => {},
}));
mock.module('@/lib/rtl', () => ({ alignItems: (x) => x }));
mock.module('@/lib/design/webProductChrome', () => ({
  productAccent: '#000',
  webBody: {},
  webLabel: {},
  webPage: {},
  webSectionTitle: {},
  webTitle: {},
}));
mock.module('@/convex/_generated/api', () => ({
  api: { users: { completeCustomerOnboarding: 'complete' } },
}));
mock.module('convex/react', () => ({
  useMutation: (name) => async (args) => {
    assert.equal(name, 'complete');
    assert.deepEqual(args, {});
    submitted++;
    return new Promise((ok, fail) => {
      resolve = ok;
      reject = fail;
    });
  },
}));
mock.module('@/lib/onboarding/useOnboardingTracking', () => ({
  useOnboardingTracking: () => ({
    trackContinue: () => {},
    completeStep: (...args) => payloads.push(args),
    trackEvent: () => {},
  }),
}));
for (const name of [
  'ContinueButton',
  'OnboardingChoiceButton',
  'OnboardingProgress',
  'StandaloneBackTitleHeader',
]) {
  mock.module('@/components/' + name, () => ({ [name]: name }));
}
mock.module('@/components/ui/AppText', () => ({ AppText: 'text' }));
const { default: Interests } = await import(
  '../app/(auth)/onboarding-client-interests'
);
const { default: Finish } = await import(
  '../app/(auth)/onboarding-client-return-motivation'
);
let tree;
const next = () => tree.root.findByType('ContinueButton').props;
for (const indices of [[], [0], [6], [0, 6]]) {
  await act(async () => {
    tree = create(<Interests />);
  });
  for (const i of indices)
    await act(async () =>
      tree.root.findAllByType('OnboardingChoiceButton')[i].props.onPress()
    );
  assert.ok(!next().disabled);
  await act(async () => next().onPress());
  assert.deepEqual(visits.splice(0), [
    '/(auth)/onboarding-client-return-motivation',
  ]);
  assert.deepEqual(payloads.splice(0), [[]]);
  await act(async () => tree.unmount());
}
await act(async () => {
  tree = create(<Finish />);
});
const click = next().onPress;
await act(async () => {
  click();
  click();
});
assert.equal(submitted, 1);
assert.equal(next().disabled, true);
await act(async () => reject(new Error('test error')));
assert.equal(next().disabled, false);
assert.deepEqual(visits, []);
await act(async () => {
  next().onPress();
});
await act(async () => resolve());
assert.equal(submitted, 2);
assert.deepEqual(visits, ['/(authenticated)/(customer)/wallet']);
await act(async () => tree.unmount());
process.stdout.write(
  'PASS onboarding choices, privacy, concurrent tap, retry and wallet handoff (mocked)\n'
);
