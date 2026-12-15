package phonepeer

import (
	"net"
	"syscall"

	"golang.org/x/sys/unix"
)

func bindInterface(conn *net.UDPConn, index int) error {
	raw, err := conn.SyscallConn()
	if err != nil {
		return err
	}
	return bindRaw(raw, index)
}

func bindRaw(raw syscall.RawConn, index int) error {
	var socketErr error
	err := raw.Control(func(fd uintptr) {
		socketErr = unix.SetsockoptInt(int(fd), unix.IPPROTO_IP, unix.IP_BOUND_IF, index)
	})
	if err != nil {
		return err
	}
	return socketErr
}
