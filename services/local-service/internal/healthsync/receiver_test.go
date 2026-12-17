package healthsync

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"fmt"
	"net"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"golang.org/x/crypto/ssh"
)

func newTestReceiver(t *testing.T) *receiver {
	t.Helper()
	db, err := persistence.OpenAppDatabase(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if err = db.Transaction(t.Context(), db.Generation(), []persistence.AppSQLStatement{{SQL: schema}, {SQL: statusTable}, {SQL: reviewTable}}); err != nil {
		t.Fatal(err)
	}
	return &receiver{db: db, code: "45671234"}
}
func summary(day, steps, kg string) string {
	return fmt.Sprintf(`{"schema":"cove.health/1","day":%q,"steps":%q,"kg":%q}`, day, steps, kg)
}
func TestDailySummary(t *testing.T) {
	r := newTestReceiver(t)
	now := time.Date(2026, 12, 15, 0, 30, 0, 0, time.FixedZone("CST", 8*3600))
	day := now.Format(time.DateOnly)
	for _, payload := range []string{summary(day, "4000", "62,4"), summary(day, "4110", "-"), summary(day, "4110", "-")} {
		if err := r.save(t.Context(), payload, now); err != nil {
			t.Fatal(err)
		}
	}
	for _, payload := range []string{
		summary(day, "-", "-"), summary(day, "-10", "50"), summary(day, "1,12", "50"),
		summary(day, "10", "0"), summary(day, "1", "NaN"), summary(day, "1", "5e3"),
		summary(day, "1", "40") + "{}", summary(now.UTC().Format(time.DateOnly), "120", "40"),
		strings.Replace(summary(day, "1", "40"), "cove.health/1", "cove.health/2", 1),
		strings.Replace(summary(day, "1", "40"), "{", `{"extra":123,`, 1),
	} {
		if _, ok := r.save(t.Context(), payload, now).(invalidField); !ok {
			t.Fatal("invalid data was not rejected")
		}
	}
	rows, err := r.db.SQL(t.Context(), r.db.Generation(), persistence.AppSQLStatement{SQL: "SELECT steps,kg FROM daily_health"}, true)
	if err != nil || len(rows.Rows) != 1 || rows.Rows[0]["steps"] != int64(4110) || rows.Rows[0]["kg"] != 62.4 {
		t.Fatal("daily snapshot was changed or duplicated")
	}
}

func TestSyncSession(t *testing.T) {
	r := newTestReceiver(t)
	path := filepath.Join(t.TempDir(), "host")
	signer, err := HostSigner(path)
	if err != nil {
		t.Fatal(err)
	}
	trusted, err := HostSigner(path)
	if err != nil {
		t.Fatal(err)
	}
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	stopped := make(chan error, 1)
	go func() {
		stopped <- r.Serve(ctx, ln, signer, &net.IPNet{IP: net.IPv4(127, 0, 0, 1), Mask: net.CIDRMask(32, 32)})
	}()
	device := func() ssh.Signer {
		_, priv, err := ed25519.GenerateKey(rand.Reader)
		if err != nil {
			t.Fatal(err)
		}
		key, err := ssh.NewSignerFromKey(priv)
		if err != nil {
			t.Fatal(err)
		}
		return key
	}
	dial := func(user string, key ssh.Signer) (*ssh.Client, error) {
		return ssh.Dial("tcp4", ln.Addr().String(), &ssh.ClientConfig{
			User: user, Auth: []ssh.AuthMethod{ssh.PublicKeys(key)},
			HostKeyCallback: ssh.FixedHostKey(trusted.PublicKey()), Timeout: 3 * time.Second,
		})
	}
	phone := device()
	if c, err := dial("wrong", device()); err == nil {
		c.Close()
		t.Fatal("incorrect code accepted")
	}
	send := func(command, payload string) error {
		c, err := dial(r.code, phone)
		if err != nil {
			return err
		}
		defer c.Close()
		s, err := c.NewSession()
		if err != nil {
			return err
		}
		defer s.Close()
		s.Stdin = strings.NewReader(payload)
		return s.Run(command)
	}
	if err := send(action, checkMessage+"\n"); err != nil {
		t.Fatal(err)
	}
	rows, err := r.db.SQL(ctx, r.db.Generation(), persistence.AppSQLStatement{SQL: "SELECT stage,(SELECT count(*) FROM daily_health) AS total FROM sync_progress WHERE slot=1"}, true)
	if err != nil || len(rows.Rows) != 1 || rows.Rows[0]["stage"] != "checked" || rows.Rows[0]["total"] != int64(0) {
		t.Fatal("connection check did not finish cleanly")
	}
	payload := summary(time.Now().Format(time.DateOnly), "5678", "-")
	if err := send(action, payload+"\n"); err != nil {
		t.Fatal(err)
	}
	if c, err := dial(r.code, device()); err == nil {
		c.Close()
		t.Fatal("second device accepted")
	}
	if err := send("other", payload); err == nil {
		t.Fatal("unexpected operation accepted")
	}
	if err := send(action, strings.Repeat(" ", 513)+payload); err == nil {
		t.Fatal("oversize request accepted")
	}
	if err := send(action, payload); err != nil {
		t.Fatal(err)
	}
	cancel()
	select {
	case err := <-stopped:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("receiver did not stop")
	}
}

func TestShortcutFormats(t *testing.T) {
	r := newTestReceiver(t)
	now := time.Date(2026, 12, 16, 9, 0, 0, 0, time.Local)
	day := now.Format(time.DateOnly)
	for _, value := range []string{"4,321", "4 321", "4\u202f321", "4321.0", "4,321 steps", "4321 \u6b65", "\uff14\uff13\uff12\uff11"} {
		if n, e := number(value, false); e != nil || n != int64(4321) {
			t.Fatalf("invalid normalization for %q", value)
		}
	}
	payload := "{\r\n \"schema\":\"cove.health/1\",\n \"day\":\"2026/12/16\",\n \"steps\":4321, \"kg\":null\n}\n"
	line, err := readSummary(strings.NewReader(payload))
	if err != nil || line != payload {
		t.Fatal("lost multiline summary")
	}
	for _, s := range []string{line, summary("2026\u5e7412\u670816\u65e5", "4,321", "-")} {
		if err := r.save(t.Context(), s, now); err != nil {
			t.Fatal(err)
		}
	}
	for raw, want := range map[string]invalidField{
		"{": "format", summary(day, "4321.25", "-"): "steps", summary(day, "3", "oops"): "mass",
		summary(day, "", "-"): "empty", summary("2026-12-15", "3", "-"): "wrongDay",
	} {
		if got := r.save(t.Context(), raw, now); got != want || fieldMessages[want] == "" {
			t.Fatalf("got %v, want %s", got, want)
		}
	}
	rows, err := r.db.SQL(t.Context(), r.db.Generation(), persistence.AppSQLStatement{SQL: "SELECT day,steps,kg FROM daily_health"}, true)
	if err != nil || len(rows.Rows) != 1 || rows.Rows[0]["day"] != day || rows.Rows[0]["steps"] != int64(4321) || rows.Rows[0]["kg"] != nil {
		t.Fatal("unexpected daily summary")
	}
}

func TestDateReview(t *testing.T) {
	r := newTestReceiver(t)
	ctx := t.Context()
	now := time.Now()
	if err := r.save(ctx, summary("Custom", "1234", "-"), now); err != pendingDate {
		t.Fatal(err)
	}
	if err := r.save(ctx, summary("Custom", "invalid", "-"), now); err != invalidField("steps") {
		t.Fatal(err)
	}
	check := func(pending, saved int64) {
		t.Helper()
		rows, err := r.db.SQL(ctx, r.db.Generation(), persistence.AppSQLStatement{SQL: "SELECT (SELECT count(*) FROM date_review) AS pending,(SELECT count(*) FROM daily_health) AS saved"}, true)
		if err != nil || rows.Rows[0]["pending"] != pending || rows.Rows[0]["saved"] != saved {
			t.Fatal("incorrect review state")
		}
	}
	check(1, 0)
	if err := r.save(ctx, summary(now.Format(time.DateOnly), "1234", "-"), now); err != nil {
		t.Fatal(err)
	}
	check(0, 1)
}

type probeMetadata struct {
	ssh.ConnMetadata
	user, address string
}

func (m probeMetadata) User() string         { return m.user }
func (m probeMetadata) RemoteAddr() net.Addr { return &net.TCPAddr{IP: net.ParseIP(m.address)} }

func TestReceiverSlotsLeaveRoomForOtherPhones(t *testing.T) {
	var slots receiverSlots
	first := slots.reserve("a")
	second := slots.reserve("a")
	if first == nil || second == nil {
		t.Fatal("one phone must be able to retry")
	}
	if slots.reserve("a") != nil {
		t.Fatal("one source consumed another phone's capacity")
	}
	third, fourth := slots.reserve("b"), slots.reserve("c")
	if third == nil || fourth == nil || slots.reserve("d") != nil {
		t.Fatal("global connection limit not enforced")
	}
	first()
	again := slots.reserve("a")
	if again == nil {
		t.Fatal("closed connection did not release its slot")
	}
	again()
	second()
	third()
	fourth()
	if slots.sources != [4]string{} {
		t.Fatal("source addresses retained after connection cleanup")
	}
}

func TestPairingCooldownIsScopedToTheSource(t *testing.T) {
	r := newTestReceiver(t)
	pub, _, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	key, err := ssh.NewPublicKey(pub)
	if err != nil {
		t.Fatal(err)
	}
	meta := probeMetadata{user: "wrong", address: "192.0.2.1"}
	for range 10 {
		if _, err := r.allow(meta, key); err == nil {
			t.Fatal("wrong code")
		}
	}
	meta.user = r.code
	if _, err := r.allow(meta, key); err == nil {
		t.Fatal("no cooldown")
	}
	r.failures[meta.address] = pairingAttempts{count: 10, reset: time.Now().Add(-time.Second)}
	if _, err := r.allow(meta, key); err != nil {
		t.Fatal("expired cooldown")
	}
	r.failures[meta.address] = pairingAttempts{count: 10, reset: time.Now().Add(time.Minute)}
	meta.address = "192.0.2.2"
	if _, err := r.allow(meta, key); err != nil {
		t.Fatal("unrelated phone blocked")
	}
}
