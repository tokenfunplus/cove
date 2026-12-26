package localmodels

import "golang.org/x/sys/unix"

// Only expose the suggested artifact to the browser, never the machine's RAM.
func deviceMemory() uint64 {
	memory, _ := unix.SysctlUint64("hw.memsize")
	return memory
}
