export const PUSH_OWNER_KEY = 'stampaix:push-owner';
const RETIRED_LOCAL_PUSH_PREFERENCE = 'stampaix.customerNotificationsEnabled';

type OwnedPushSubscription = { unsubscribe(): Promise<boolean> };

/** Clean only the deleted account's registration, never another account's. */
export async function clearBrowserPushRegistration(
  actorId: string,
  storage: Pick<Storage, 'getItem' | 'removeItem'>,
  readSubscription: () => Promise<OwnedPushSubscription | null | undefined>
) {
  if (!actorId) return;
  storage.removeItem(RETIRED_LOCAL_PUSH_PREFERENCE);
  const isOwner = () => storage.getItem(PUSH_OWNER_KEY) === actorId;
  if (!isOwner()) return;
  const subscription = await readSubscription();
  if (!isOwner()) return;
  await subscription?.unsubscribe();
  if (isOwner()) storage.removeItem(PUSH_OWNER_KEY);
}

export async function clearDeletedAccountBrowserPush(actorId: string) {
  if (!actorId || typeof navigator === 'undefined') return;
  await clearBrowserPushRegistration(actorId, localStorage, async () => {
    if (!('serviceWorker' in navigator)) return null;
    const registration = await navigator.serviceWorker.getRegistration('/');
    return registration?.pushManager?.getSubscription();
  });
}
