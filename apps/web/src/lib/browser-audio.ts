// Browser audio promises can remain pending while waiting for a gesture or
// permission. Cancel the caller's wait even when the browser API cannot abort.
export function waitForBrowserAudio<T>(pending: Promise<T>, signal: AbortSignal, timeoutMessage?: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      finish();
      reject(signal.reason);
    };
    const timer = timeoutMessage ? setTimeout(() => {
      finish();
      reject(new Error(timeoutMessage));
    }, 10_000) : undefined;
    pending.then(value => {
      finish();
      resolve(value);
    }, error => {
      finish();
      reject(error);
    });
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, {once: true});
  });
}
