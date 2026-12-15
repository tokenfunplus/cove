package phonepeer

import (
	"bufio"
	"context"
	"crypto/ecdsa"
	"crypto/subtle"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"io"
	"log"
	"net"
	"net/http"
	"sync"
	"syscall"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/phoneweb"
	"golang.org/x/net/netutil"
)

// Listen on a single interface and its current IPv4 address. Filter before
// the TLS handshake so an unrelated interface cannot reach the pairing page.
func listenWiFi(network *net.IPNet, index int) (net.Listener, error) {
	config := net.ListenConfig{Control: func(_, _ string, raw syscall.RawConn) error {
		return bindRaw(raw, index)
	}}
	listener, err := config.Listen(context.Background(), "tcp4", net.JoinHostPort(network.IP.String(), "0"))
	if err != nil {
		return nil, err
	}
	return &localListener{listener, network}, nil
}

type localListener struct {
	net.Listener
	network *net.IPNet
}

func (l *localListener) Accept() (net.Conn, error) {
	for {
		conn, err := l.Listener.Accept()
		if err != nil {
			return nil, err
		}
		if addr, ok := conn.RemoteAddr().(*net.TCPAddr); ok && allowedIP(l.network, addr.IP) {
			return conn, nil
		}
		conn.Close()
	}
}

func allowedIP(network *net.IPNet, ip net.IP) bool {
	return ip.To4() != nil && ip.IsPrivate() && !ip.Equal(network.IP) && network.Contains(ip)
}

func (l *LocalTLS) certificate() (tls.Certificate, error) {
	leaf, err := x509.ParseCertificate(l.Leaf)
	if err != nil || leaf.IsCA || leaf.VerifyHostname(l.Address) != nil || time.Now().Before(leaf.NotBefore) || !time.Now().Before(leaf.NotAfter) {
		return tls.Certificate{}, errPair
	}
	key, err := x509.ParsePKCS8PrivateKey(l.Key)
	if err != nil {
		return tls.Certificate{}, errPair
	}
	private, ok := key.(*ecdsa.PrivateKey)
	if !ok || !private.PublicKey.Equal(leaf.PublicKey) {
		return tls.Certificate{}, errPair
	}
	return tls.Certificate{Certificate: [][]byte{l.Leaf}, PrivateKey: private, Leaf: leaf}, nil
}

// The helper hosts the phone surface only. No local HTTP client, proxy,
// DNS lookup, public fallback or system-wide trust change is needed.
func serveLocal(socket net.PacketConn, listener net.Listener, identity *LocalTLS, lines *bufio.Scanner, output io.Writer) error {
	cert, err := identity.certificate()
	clear(identity.Key)
	tcp, ok := listener.Addr().(*net.TCPAddr)
	udp, udpOK := socket.LocalAddr().(*net.UDPAddr)
	if err != nil || !ok || !udpOK || !tcp.IP.Equal(udp.IP) || tcp.IP.String() != identity.Address {
		return errPair
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	inv := newInvitation("https://" + tcp.String())
	inv.local = newLocalRoom(tcp.String(), inv.room)
	srv := &http.Server{
		Handler: inv.local, ReadHeaderTimeout: 4 * time.Second, ReadTimeout: 8 * time.Second, WriteTimeout: 10 * time.Second,
		IdleTimeout: 15 * time.Second, MaxHeaderBytes: 8192, ErrorLog: log.New(io.Discard, "", 0),
		TLSConfig: &tls.Config{MinVersion: tls.VersionTLS13, Certificates: []tls.Certificate{cert}, SessionTicketsDisabled: true},
	}
	defer srv.Close()
	go func() {
		defer cancel()
		_ = srv.ServeTLS(netutil.LimitListener(listener, 16), "", "")
	}()
	return servePeer(ctx, socket, inv, lines, output)
}

// The only producer is the local invitation. A single encrypted answer
// consumes this mailbox. The app frame remains available until disconnect.
type localRoom struct {
	host, id string
	mu       sync.Mutex
	offer    []byte
	answer   chan []byte
}

func newLocalRoom(host string, id []byte) *localRoom {
	return &localRoom{host: host, id: hex.EncodeToString(id), answer: make(chan []byte, 1)}
}

func (room *localRoom) exchange(ctx context.Context, sealed []byte, link string, ready func(string) error) ([]byte, error) {
	room.mu.Lock()
	room.offer = sealed
	room.mu.Unlock()
	defer func() { room.mu.Lock(); room.offer = nil; room.mu.Unlock() }()
	if err := ready(link); err != nil {
		return nil, err
	}
	select {
	case data := <-room.answer:
		return data, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (room *localRoom) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	if r.TLS == nil || r.Host != room.host || r.URL.IsAbs() || r.RequestURI != r.URL.Path {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	if phoneweb.Serve(w, r) {
		return
	}
	if r.Method != http.MethodPost || (r.URL.Path != "/phone/read" && r.URL.Path != "/phone/answer") {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	if r.Header.Get("Origin") != "https://"+room.host || r.Header.Get("Content-Type") != "application/octet-stream" ||
		subtle.ConstantTimeCompare([]byte(r.Header.Get("Cove-Room")), []byte(room.id)) != 1 {
		w.WriteHeader(http.StatusForbidden)
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 16384))
	read := r.URL.Path == "/phone/read"
	if err != nil || (read && len(body) != 0) || (!read && len(body) < 29) {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	room.mu.Lock()
	offer := room.offer
	if offer != nil && !read {
		room.offer = nil
		room.answer <- body
	}
	room.mu.Unlock()
	if offer == nil {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	if read {
		w.Header().Set("Content-Type", "application/octet-stream")
		_, _ = w.Write(offer)
		return
	}
	w.WriteHeader(http.StatusCreated)
}
