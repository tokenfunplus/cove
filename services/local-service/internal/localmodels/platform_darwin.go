package localmodels

import (
	"strconv"
	"strings"
	"syscall"
)

func platformSupported() bool {
	return macOSAtLeast(13, 3)
}
func imagePlatformSupported() bool { return macOSAtLeast(15, 0) }
func macOSAtLeast(minMajor, minMinor int) bool {
	version, err := syscall.Sysctl("kern.osproductversion")
	if err != nil {
		return false
	}
	parts := strings.Split(version, ".")
	major, _ := strconv.Atoi(parts[0])
	minor := 0
	if len(parts) > 1 {
		minor, _ = strconv.Atoi(parts[1])
	}
	return major > minMajor || major == minMajor && minor >= minMinor
}
