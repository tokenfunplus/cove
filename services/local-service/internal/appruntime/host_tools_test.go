package appruntime

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestHostToolAdmissionRequiresCurrentEnabledCopyAndExplicitGrants(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service := New(store, nil, nil, nil)
	ctx := context.Background()
	caps := []string{"files.open", "files.save", "speech.speak"}
	raw, _ := json.Marshal(Manifest{Format: Format, Publisher: "personal", App: "tools", Name: "Tools", Version: "1.0.0", Entry: "index.html", Capabilities: caps})
	pkg, err := FromFiles(map[string][]byte{"manifest.json": raw, "index.html": []byte("<!doctype html><title>Tools</title>")})
	if err != nil {
		t.Fatal(err)
	}
	install := func(grants []string) Installed {
		t.Helper()
		preview, err := service.Preview("owner", pkg)
		if err != nil {
			t.Fatal(err)
		}
		copy, err := service.Install(ctx, "owner", preview.ID, "", "Tools", grants)
		if err != nil {
			t.Fatal(err)
		}
		return copy
	}
	denied, allowed := install(nil), install(caps)
	for _, method := range []string{"ui.confirm", "ui.toast", "files.open", "files.save", "speech.speak", "speech.stop"} {
		_, err := service.RPC(ctx, "owner", allowed.ID, Request{Generation: allowed.Generation, Method: method})
		if err != nil {
			t.Fatalf("%s rejected: %v", method, err)
		}
		_, err = service.RPC(ctx, "owner", denied.ID, Request{Generation: denied.Generation, Method: method})
		if method != "ui.confirm" && method != "ui.toast" && err == nil {
			t.Fatalf("%s bypassed grant", method)
		}
		_, err = service.RPC(ctx, "owner", allowed.ID, Request{Generation: allowed.Generation + 1, Method: method})
		if err == nil {
			t.Fatalf("stale generation admitted for %s", method)
		}
	}
	disabled, err := service.Configure(allowed.ID, allowed.Revision, allowed.Name, false, caps, false, "", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.RPC(ctx, "owner", disabled.ID, Request{Generation: disabled.Generation, Method: "ui.confirm"}); err == nil {
		t.Fatal("disabled copy admitted")
	}
	if err := store.Delete(allowed.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := service.RPC(ctx, "owner", allowed.ID, Request{Generation: allowed.Generation, Method: "ui.confirm"}); err == nil {
		t.Fatal("deleted copy admitted")
	}
}
