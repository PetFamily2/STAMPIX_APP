import { expect, test } from 'bun:test';
import { withScannerLock } from '../web-scanner/scannerLock';

test('scanner queues exclusively and ignores an abandoned tab', async () => {
  for (const canceled of [false, true]) {
    const controller = new AbortController();
    const calls = [];
    let grant;
    const locks = {
      request: async (name, options, callback) => {
        expect(name).toBe('scanner');
        if (options.ifAvailable) return callback(null);
        expect(options.mode).toBe('exclusive');
        expect(options.signal).toBe(controller.signal);
        await new Promise((resolve) => { grant = resolve; });
        await callback({});
      },
    };
    const task = withScannerLock(locks, 'scanner', controller.signal,
      () => calls.push('busy'), async () => { calls.push('active'); });
    for (let i = 0; i < 8; i++) await Promise.resolve();
    expect(calls).toEqual(['busy']);
    if (canceled) controller.abort();
    grant();
    await task;
    expect(calls).toEqual(canceled ? ['busy'] : ['busy', 'active']);
  }
});
