package appruntime

import (
	_ "embed"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

//go:embed host-version.txt
var hostVersionFile string

// HostVersion follows the release metadata, including prerelease identifiers.
func HostVersion() string { return strings.TrimSpace(hostVersionFile) }

var hostVersionPattern = regexp.MustCompile(`^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-(alpha|beta|rc)\.(0|[1-9][0-9]*))?$`)

func checkHostVersion(required string) error {
	if required == "" {
		return nil
	}
	want, ok := hostVersionParts(required)
	if !ok {
		return fmt.Errorf("manifest.min_host_version must be a Cove release version")
	}
	have, _ := hostVersionParts(HostVersion())
	for i := range have {
		if have[i] > want[i] {
			return nil
		}
		if have[i] < want[i] {
			return fmt.Errorf("this App requires Cove %s or later; update Cove (current %s)", required, HostVersion())
		}
	}
	return nil
}

func hostVersionParts(value string) ([5]int64, bool) {
	parts := hostVersionPattern.FindStringSubmatch(value)
	var result [5]int64
	if parts == nil {
		return result, false
	}
	for i, value := range []string{parts[1], parts[2], parts[3], parts[5]} {
		if value == "" {
			continue
		}
		number, err := strconv.ParseInt(value, 10, 32)
		if err != nil {
			return result, false
		}
		if i == 3 {
			result[4] = number
		} else {
			result[i] = number
		}
	}
	result[3] = map[string]int64{"alpha": 0, "beta": 1, "rc": 2, "": 3}[parts[4]]
	return result, true
}
