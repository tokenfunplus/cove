package phonepeer

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net"
	"strings"
	"time"

	"github.com/pion/ice/v4"
	"github.com/pion/webrtc/v4"
	"golang.org/x/time/rate"
)

// Input uploads share the paced data lane with SQL and response windows.
// Task starts and control messages retain the smaller command budget.
func appDataFrame(kind string) bool {
	switch kind {
	case "app-call", "app-next", "app-more", "app-input":
		return true
	}
	return false
}

// Config travels once over the private pipe to the helper. Local and Origin
// are mutually exclusive. The public Launcher API never accepts TLS keys.
type Config struct {
	Origin, Interface string
	Local             *LocalTLS
}

type LocalTLS struct {
	PreviousTab   string
	PreviousPort  string
	PreviousUntil int64
	Recovery      string
	Address       string
	Leaf, Key     []byte
}
type Event struct {
	URL  string `json:"url,omitempty"`
	Open bool   `json:"open,omitempty"`
	Data []byte `json:"data,omitempty"`
}

// Apply policy on packets, including peer-reflexive candidates discovered by ICE.
type localSocket struct {
	net.PacketConn
	network *net.IPNet
}

func (s localSocket) allowed(addr net.Addr) bool {
	a, ok := addr.(*net.UDPAddr)
	return ok && allowedIP(s.network, a.IP)
}
func (s localSocket) ReadFrom(p []byte) (int, net.Addr, error) {
	for {
		n, a, e := s.PacketConn.ReadFrom(p)
		if e != nil || s.allowed(a) {
			return n, a, e
		}
	}
}
func (s localSocket) WriteTo(p []byte, a net.Addr) (int, error) {
	if !s.allowed(a) {
		return 0, errPair
	}
	return s.PacketConn.WriteTo(p, a)
}

// WiFiAddress resolves the same private IPv4 route used for both listeners.
// Certificate preparation must not open a socket or contact the pairing site.
func WiFiAddress(name string) (net.IP, error) {
	network, _, err := wifiNetwork(name)
	if err != nil {
		return nil, err
	}
	return network.IP, nil
}

func wifiNetwork(name string) (*net.IPNet, int, error) {
	iface, err := net.InterfaceByName(name)
	if err != nil || !strings.HasPrefix(name, "en") || iface.Flags&net.FlagUp == 0 || iface.Flags&(net.FlagLoopback|net.FlagPointToPoint) != 0 {
		return nil, 0, errPair
	}
	addrs, err := iface.Addrs()
	if err != nil {
		return nil, 0, err
	}
	for _, addr := range addrs {
		if ip, ok := addr.(*net.IPNet); ok && ip.IP.To4() != nil && ip.IP.IsPrivate() {
			return ip, iface.Index, nil
		}
	}
	return nil, 0, errPair
}

func wifiSocket(network *net.IPNet, index int) (net.PacketConn, error) {
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: network.IP})
	if err != nil {
		return nil, err
	}
	if err = bindInterface(conn, index); err != nil {
		conn.Close()
		return nil, err
	}
	return localSocket{conn, network}, nil
}

// Run reads a single configuration line, then accepts only outgoing message frames.
func Run(input io.Reader, output io.Writer) error {
	lines := bufio.NewScanner(input)
	var cfg Config
	if !lines.Scan() || json.Unmarshal(lines.Bytes(), &cfg) != nil {
		return errPair
	}
	clear(lines.Bytes())
	if cfg.Local != nil {
		defer clear(cfg.Local.Key)
		if cfg.Origin != "" {
			return errPair
		}
	} else if !ValidOrigin(cfg.Origin) {
		return errPair
	}
	network, index, err := wifiNetwork(cfg.Interface)
	if err != nil {
		return err
	}
	socket, err := wifiSocket(network, index)
	if err != nil {
		return err
	}
	defer socket.Close()
	if cfg.Local == nil {
		return Serve(socket, cfg.Origin, lines, output)
	}
	if cfg.Local.Address != network.IP.String() {
		return errPair
	}
	listener, err := listenWiFi(network, index, cfg.Local.PreviousPort)
	if err != nil {
		return err
	}
	defer listener.Close()
	return serveLocal(socket, listener, cfg.Local, lines, output)
}

// RecoveryWindow bounds transport silence for an already approved channel.
// User inactivity and the Launcher lease are enforced independently.
const RecoveryWindow = 5 * time.Minute

// Serve exchanges an invitation over the supplied pre-bound transport.
func Serve(socket net.PacketConn, origin string, lines *bufio.Scanner, output io.Writer) error {
	return servePeer(context.Background(), socket, newInvitation(origin), lines, output)
}

func servePeer(parent context.Context, socket net.PacketConn, inv *invitation, lines *bufio.Scanner, output io.Writer) error {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	mux := ice.NewUDPMuxDefault(ice.UDPMuxParams{UDPConn: socket})
	defer mux.Close()
	var settings webrtc.SettingEngine
	settings.SetLite(true)
	settings.SetICEUDPMux(mux)
	settings.SetNetworkTypes([]webrtc.NetworkType{webrtc.NetworkTypeUDP4})
	settings.SetICEMulticastDNSMode(ice.MulticastDNSModeDisabled)
	settings.SetICETimeouts(5*time.Second, RecoveryWindow, 2*time.Second)
	settings.SetSCTPMaxMessageSize(16384)
	settings.SetSCTPMaxReceiveBufferSize(128 << 10)
	ip := socket.LocalAddr().(*net.UDPAddr).IP
	settings.SetIncludeLoopbackCandidate(ip.IsLoopback())
	settings.SetIPFilter(func(a net.IP) bool { return a.Equal(ip) })
	pc, err := webrtc.NewAPI(webrtc.WithSettingEngine(settings)).NewPeerConnection(webrtc.Configuration{})
	if err != nil {
		return err
	}
	defer pc.Close()
	dc, err := pc.CreateDataChannel("cove-v1", nil)
	if err != nil {
		return err
	}
	pc.OnDataChannel(func(*webrtc.DataChannel) { cancel() })
	pc.OnConnectionStateChange(func(state webrtc.PeerConnectionState) {
		if state == webrtc.PeerConnectionStateFailed || state == webrtc.PeerConnectionStateClosed {
			cancel()
		}
	})
	writer := json.NewEncoder(output)
	events := make(chan Event, 32)
	emit := func(e Event) {
		select {
		case events <- e:
		default:
			cancel()
		}
	}
	dc.OnOpen(func() { emit(Event{Open: true}) })
	dc.OnClose(cancel)
	limit := rate.NewLimiter(6, 12)
	appLimit := rate.NewLimiter(80, 48)
	dc.OnMessage(func(msg webrtc.DataChannelMessage) {
		var header struct{ Kind string }
		if !msg.IsString || len(msg.Data) > 16384 || json.Unmarshal(msg.Data, &header) != nil {
			cancel()
			return
		}
		budget := limit
		if appDataFrame(header.Kind) {
			budget = appLimit
		}
		if !budget.Allow() {
			cancel()
			return
		}
		emit(Event{Data: msg.Data})
	})
	go func() {
		defer cancel()
		for lines.Scan() {
			for dc.BufferedAmount() > 240<<10 {
				select {
				case <-ctx.Done():
					return
				case <-time.After(10 * time.Millisecond):
				}
			}
			if len(lines.Bytes()) > 16384 || dc.SendText(lines.Text()) != nil {
				return
			}
		}
	}()
	gathered := webrtc.GatheringCompletePromise(pc)
	offer, err := pc.CreateOffer(nil)
	if err != nil {
		return err
	}
	if err = pc.SetLocalDescription(offer); err != nil {
		return err
	}
	select {
	case <-gathered:
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(6 * time.Second):
		return errPair
	}
	setup, stop := context.WithTimeout(ctx, 120*time.Second)
	defer stop()
	answer, err := inv.exchange(setup, pc.LocalDescription().SDP, func(url string) error { return writer.Encode(Event{URL: url}) })
	clear(inv.secret)
	stop()
	if err != nil {
		return err
	}
	// Never process a phone-supplied dial target. ICE Lite waits for authenticated checks.
	if !phoneDescription(answer) {
		return errPair
	}
	if err = pc.SetRemoteDescription(webrtc.SessionDescription{Type: webrtc.SDPTypeAnswer, SDP: answer}); err != nil {
		return err
	}
	if inv.local != nil {
		inv.local.enableRestart(ctx, pc, dc, answer)
	}
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case event := <-events:
			if err := writer.Encode(event); err != nil {
				return err
			}
		}
	}
}
