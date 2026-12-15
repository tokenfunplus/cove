//go:build !darwin

package phonepeer

import (
	"net"
	"syscall"
)

func bindInterface(*net.UDPConn, int) error { return errPair }

func bindRaw(syscall.RawConn, int) error { return errPair }
