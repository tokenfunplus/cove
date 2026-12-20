package credentials

/*
#include <notify.h>
static int watchLock(int *token) {
  return notify_register_check("com.apple.screenIsLocked", token);
}
*/
import "C"
import "time"

// A check token coalesces lock notifications, including across system sleep.
// Notification delivery is best-effort. Expiry is enforced on every lookup.
func (s *KeychainStore) WatchLock() func() {
	var token, changed C.int
	if C.watchLock(&token) != 0 {
		return func() {}
	}
	C.notify_check(token, &changed)
	done := make(chan struct{})
	go func() {
		defer C.notify_cancel(token)
		timer := time.NewTicker(time.Second)
		defer timer.Stop()
		for {
			select {
			case <-done:
				return
			case <-timer.C:
				if C.notify_check(token, &changed) != 0 || changed != 0 {
					s.ClearCache()
				}
			}
		}
	}()
	return func() { close(done) }
}
