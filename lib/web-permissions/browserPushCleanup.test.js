import { expect, test } from 'bun:test';
import {
  clearBrowserPushRegistration,
  PUSH_OWNER_KEY,
} from './browserPushCleanup';

function testStorage(initialOwner) {
  const values = new Map([[PUSH_OWNER_KEY, initialOwner]]);
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    removeItem: (key) => values.delete(key),
  };
}

test('account deletion unsubscribes only the matching browser registration', async () => {
  const storage = testStorage('account-a');
  let calls = 0;
  await clearBrowserPushRegistration('account-a', storage, async () => ({
    unsubscribe: async () => {
      calls++;
      return true;
    },
  }));
  expect(calls).toBe(1);
  expect(storage.getItem(PUSH_OWNER_KEY)).toBeNull();
});

test('browser cleanup observes an owner change before touching the subscription', async () => {
  const storage = testStorage('account-a');
  let calls = 0;
  await clearBrowserPushRegistration('account-a', storage, async () => {
    storage.values.set(PUSH_OWNER_KEY, 'account-b');
    return {
      unsubscribe: async () => {
        calls++;
        return true;
      },
    };
  });
  expect(calls).toBe(0);
  expect(storage.getItem(PUSH_OWNER_KEY)).toBe('account-b');
});
