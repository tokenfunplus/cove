// Command cove-health-p0 is an isolated, time-limited developer preview.
// It is never started by the Launcher or installed in the normal Local Service.
package main

import (
	"context"
	"crypto/rand"
	_ "embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"github.com/tokenfunplus/cove/services/local-service/internal/healthsync"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"golang.org/x/crypto/ssh"
)

//go:embed preview.html
var page string

const manifest = `{"format":"cove.browser-app/1","publisher":"local-lab","app":"health-sync-p0","name":"Cove Health P0","version":"0.1.0","entry":"index.html","capabilities":[]}`

func run() error {
	device := flag.String("interface", "lo0", "private IPv4 interface; defaults to loopback")
	hostKey := flag.String("host-key", "", "private, persistent P0 host key file outside source control")
	noOpen := flag.Bool("no-open", false, "do not open the local preview")
	flag.Parse()
	if *hostKey == "" {
		return errors.New("provide a P0 host key path")
	}
	netw, err := healthsync.Network(*device)
	if err != nil {
		return err
	}
	key, err := healthsync.HostSigner(*hostKey)
	if err != nil {
		return err
	}
	tmp, err := os.MkdirTemp(os.Getenv("COVE_DATA_DIR"), "health-preview-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	app := filepath.Join(tmp, "app")
	if err = os.Mkdir(app, 0700); err != nil {
		return err
	}
	listener, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: netw.IP, Port: 47961})
	if err != nil {
		return err
	}
	defer listener.Close()
	n, err := rand.Int(rand.Reader, big.NewInt(90000000))
	if err != nil {
		return err
	}
	pin := fmt.Sprint(10000000 + n.Int64())
	end := time.Now().Add(20 * time.Minute)
	label := "Wi-Fi test"
	if netw.IP.IsLoopback() {
		label = "Loopback test"
	}
	feedback, err := json.Marshal(healthsync.Messages())
	if err != nil {
		return err
	}
	html := strings.NewReplacer("@FEEDBACK@", string(feedback), "@PIN@", pin, "@ADDR@", listener.Addr().String(), "@END@", end.Format(time.RFC3339),
		"@KEY@", ssh.FingerprintSHA256(key.PublicKey()), "@MODE@", label).Replace(page)
	for file, content := range map[string]string{"manifest.json": manifest, "index.html": html} {
		if err = os.WriteFile(filepath.Join(app, file), []byte(content), 0600); err != nil {
			return err
		}
	}
	data := filepath.Join(tmp, "preview")
	launch := filepath.Join(tmp, "launch.json")
	args := []string{"--app-dir", app, "--data-dir", data, "--launch-file", launch}
	if *noOpen {
		args = append(args, "--no-open")
	}
	done := make(chan error, 1)
	go func() { done <- appruntime.RunDev(args) }()
	// Wait for the preview to initialize its own separate database.
	for i := 0; ; i++ {
		if _, err = os.Stat(launch); err == nil {
			break
		}
		if i > 300 {
			return errors.New("Cove preview did not start")
		}
		select {
		case err := <-done:
			return err
		case <-time.After(50 * time.Millisecond):
		}
	}
	db, err := persistence.OpenAppDatabase(filepath.Join(data, "instance"))
	if err != nil {
		return err
	}
	defer db.Close()
	ctx, cancel := context.WithDeadline(context.Background(), end)
	defer cancel()
	if err = db.Transaction(ctx, db.Generation(), healthsync.PreviewTables()); err != nil {
		return err
	}
	server := healthsync.Preview(db, pin)
	stopped := make(chan error, 1)
	go func() { stopped <- server.Serve(ctx, listener, key, netw) }()
	fmt.Println("Cove Health P0 ready. Close with Control-C. Automatic expiry in 20 minutes.")
	select {
	case err = <-stopped:
		// Stop the in-process preview through its normal signal handler.
		p, _ := os.FindProcess(os.Getpid())
		_ = p.Signal(os.Interrupt)
		<-done
	case err = <-done:
		cancel()
		<-stopped
	}
	return err
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
