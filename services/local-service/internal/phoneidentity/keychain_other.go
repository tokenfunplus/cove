//go:build !darwin || !cgo

package phoneidentity

import "errors"

type systemKeychain struct{}

var errNoKeychain = errors.New("phone HTTPS requires macOS Keychain")

func (systemKeychain) read() ([]byte, error)    { return nil, errNoKeychain }
func (systemKeychain) write([]byte, bool) error { return errNoKeychain }
