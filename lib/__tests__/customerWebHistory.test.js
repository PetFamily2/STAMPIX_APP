import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { CommonActions, TabRouter } from '@react-navigation/routers';

const layout = readFileSync(
  'app/(authenticated)/(customer)/_layout.web.tsx',
  'utf8'
);
const card = 'customer-card/[membershipId]';
const business = 'business/[businessId]';
const config = {
  routeNames: ['settings', 'wallet', 'discovery', business, card],
  routeParamList: {},
  routeGetIdList: {},
};

for (const path of [
  ['wallet', card],
  ['discovery', business, card],
  ['wallet', business, card],
]) {
  test('Web back retraces ' + path.join(' → '), () => {
    const backBehavior = layout.match(/<Tabs\s+backBehavior="([^"]+)"/)?.[1];
    expect(backBehavior).toBe('history');
    const router = TabRouter({ backBehavior });
    let state = router.getInitialState(config);
    for (const name of path) {
      state = router.getStateForAction(
        state,
        CommonActions.navigate(
          name,
          name === business ? { businessId: 'test-business' } : {}
        ),
        config
      );
    }
    for (const previous of path.slice(0, -1).reverse()) {
      state = router.getStateForAction(state, CommonActions.goBack(), config);
      expect(state.routes[state.index].name).toBe(previous);
      if (previous === business)
        expect(state.routes[state.index].params.businessId).toBe(
          'test-business'
        );
    }
  });
}
