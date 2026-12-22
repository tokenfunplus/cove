package phonepeer

import (
	"net"
	"testing"
)

// Exercise IP_BOUND_IF on the Mac without advertising a test service on Wi-Fi.
func TestInterfaceBoundLocalListeners(t *testing.T) {
	iface, err := net.InterfaceByName("lo0")
	if err != nil {
		t.Fatal(err)
	}
	ip := net.ParseIP("127.0.0.1")
	network := &net.IPNet{IP: ip, Mask: net.CIDRMask(8, 32)}
	listener, err := listenWiFi(network, iface.Index)
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	socket, err := wifiSocket(network, iface.Index)
	if err != nil {
		t.Fatal(err)
	}
	defer socket.Close()
	if !listener.Addr().(*net.TCPAddr).IP.Equal(ip) || !socket.LocalAddr().(*net.UDPAddr).IP.Equal(ip) {
		t.Fatal("listeners did not bind to the selected address")
	}
	if _, err := WiFiAddress(iface.Name); err == nil {
		t.Fatal("allowed loopback as a production Wi-Fi interface")
	}
}
