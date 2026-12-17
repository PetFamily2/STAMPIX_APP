import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { webCustomerPage } from '../convex/lib/webCustomerPage';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const requests = [];
let business = 'shop-a';
const customers = Array.from({ length: 51 }, (_, i) => ({
  name: 'Member ' + i,
  customerId: String(i),
  phone: 'fixture-' + i,
  primaryProgramName: 'Main',
  lastVisitDaysAgo: 1,
  visitCount: 2,
  rewardThreshold: 10,
  loyaltyProgress: 1,
  customerState: 'ACTIVE',
}));
mock.module('react-native', () => ({
  View: 'view',
  TextInput: 'input',
  Pressable: 'press',
  StyleSheet: { create: (v) => v },
}));
mock.module('lucide-react-native', () => ({
  Search: 'search',
  Users: 'users',
}));
mock.module('expo-router', () => ({
  useLocalSearchParams: () => ({}),
  useRouter: () => ({}),
}));
mock.module('@/lib/rtl', () => ({
  flexDirection: { row: 'row' },
  alignItems: { end: 'end' },
  rtlBaseText: {},
  selfStart: 'start',
}));
mock.module('@/convex/_generated/api', () => ({
  api: { customerCards: { listBusinessCustomerPage: 'page' } },
}));
mock.module('@/components/ui/AppText', () => ({ AppText: 'text' }));
mock.module('@/components/pwa-ui/PwaButton', () => ({ PwaButton: 'button' }));
mock.module('@/components/business-web/BusinessWebCustomerDetails', () => ({
  BusinessWebCustomerDetails: 'details',
}));
mock.module('@/components/business-web/BusinessWebAnalytics', () => ({
  BusinessWebAnalytics: 'analytics',
}));
mock.module('@/hooks/useActiveBusiness', () => ({
  useActiveBusiness: () => ({ activeBusiness: { businessId: business } }),
}));
mock.module('convex/react', () => ({
  useQuery: (fn, args) => {
    assert.equal(fn, 'page');
    if (args === 'skip') return undefined;
    requests.push(args);
    return webCustomerPage(args.businessId === 'shop-a' ? customers : [], args);
  },
}));
const { BusinessWebCustomers } = await import(
  '../components/business-web/BusinessWebCustomers'
);
let tree;
const rows = () => tree.root.findAllByType('press');
const input = () => tree.root.findByType('input');
const render = () => <BusinessWebCustomers activeBusinessId={business} />;
try {
  await act(async () => {
    tree = create(render());
  });
  assert.equal(rows().length, 50);
  await act(async () =>
    tree.root
      .findAllByType('button')
      .find((b) => b.props.label === 'הבא')
      .props.onPress()
  );
  assert.equal(rows().length, 1);
  assert.equal(requests.at(-1).pageIndex, 1);
  await act(async () => input().props.onChangeText('fixture-'));
  await act(async () => input().props.onChangeText('fixture-50'));
  assert.equal(rows().length, 0);
  await act(async () => new Promise((r) => setTimeout(r, 430)));
  assert.equal(requests.at(-1).pageIndex, 0);
  assert.equal(
    requests.some((r) => r.search === 'fixture-'),
    false
  );
  assert.equal(rows().length, 1);
  await act(async () => rows()[0].props.onPress());
  assert.equal(tree.root.findByType('details').props.customerUserId, '50');
  await act(async () => input().props.onChangeText('pending'));
  business = 'shop-b';
  await act(async () => tree.update(render()));
  await act(async () => new Promise((r) => setTimeout(r, 430)));
  assert.equal(input().props.value, '');
  assert.equal(tree.root.findAllByType('details').length, 0);
  assert.equal(rows().length, 0);
  assert.equal(requests.at(-1).businessId, business);
  assert.equal(
    requests.some((r) => r.businessId === business && r.search),
    false
  );
  assert.equal(
    requests.some((r) => r.search === 'pending'),
    false
  );
  process.stdout.write(
    'PASS customer paging, delayed search and business switch (mocked)\n'
  );
} finally {
  if (tree) await act(async () => tree.unmount());
}
