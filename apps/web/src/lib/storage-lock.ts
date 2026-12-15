// Group read/modify/write operations across tabs. Older browsers and
// restricted contexts can still update preferences in the current window.
export async function withStorageLock(name: string, update: () => void | Promise<void>) {
  let started = false;
  try {
    const locks = globalThis.navigator?.locks;
    if (locks) {
      await locks.request(name, () => {
        started = true;
        return update();
      });
      return;
    }
  } catch (error) {
    // Only retry lock acquisition failures, never a partially applied update.
    if (started) throw error;
  }
  return update();
}
