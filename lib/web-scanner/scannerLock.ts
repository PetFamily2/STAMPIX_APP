export async function withScannerLock(
  locks: LockManager,
  name: string,
  signal: AbortSignal,
  waiting: () => void,
  acquired: () => Promise<void>
) {
  let busy = false;
  await locks.request(name, { ifAvailable: true }, async (lock) => {
    if (signal.aborted) return;
    if (!lock) {
      busy = true;
      waiting();
      return;
    }
    await acquired();
  });
  if (!busy || signal.aborted) return;
  await locks.request(name, { mode: 'exclusive', signal }, async (lock) => {
    if (lock && !signal.aborted) await acquired();
  });
}
