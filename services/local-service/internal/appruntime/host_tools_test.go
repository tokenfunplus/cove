package appruntime

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

func TestHostToolAdmissionRequiresCurrentEnabledCopyAndExplicitGrants(t *testing.T) {
	root := t.TempDir()
	store, err := persistence.OpenBrowserApps(root)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service := New(store, nil, nil, nil)
	ctx := context.Background()
	caps := []string{"audio.open", "camera.capture", "web.readPage", "files.open", "files.save", "speech.speak", "images.generate", "images.recognize", "speech.transcribe", "speech.record", "images.extractText", "images.removeBackground"}
	tools := []string{"local.orient", "local.table", "local.denoise", "local.segments", "local.cutout", "local.layout", "local.unwarp", "local.depth", "local.embed", "local.rerank"}
	caps = append(caps, tools...)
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
		copy, err := service.Install(ctx, "owner", preview.ID, "", "Tools", grants, nil)
		if err != nil {
			t.Fatal(err)
		}
		return copy
	}
	denied, allowed := install(nil), install(caps)
	for _, method := range append([]string{"ui.confirm", "ui.toast", "speech.read", "audio.save", "media.export", "speech.stop", "speech.setAutoplay", "images.generatePixel"}, caps...) {
		_, err := service.RPC(ctx, "owner", allowed.ID, Request{Generation: allowed.Generation, Revision: allowed.Revision, Method: method})
		if err != nil {
			t.Fatalf("%s rejected: %v", method, err)
		}
		_, err = service.RPC(ctx, "owner", denied.ID, Request{Generation: denied.Generation, Revision: denied.Revision, Method: method})
		if method != "ui.confirm" && method != "ui.toast" && err == nil {
			t.Fatalf("%s bypassed grant", method)
		}
		_, err = service.RPC(ctx, "owner", allowed.ID, Request{Generation: allowed.Generation + 1, Method: method})
		if err == nil {
			t.Fatalf("stale generation admitted for %s", method)
		}
	}
	reviews := map[string]string{"audio.open": "audio.open", "audio.save": "files.save", "media.export": "files.save", "camera.capture": "camera.capture", "web.readPage": "web.readPage", "images.generate": "images.generate", "images.generatePixel": "images.generate", "images.recognize": "images.recognize", "speech.read": "speech.speak",
		"speech.setAutoplay": "speech.speak", "speech.transcribe": "speech.transcribe", "speech.record": "speech.record", "images.extractText": "images.extractText", "images.removeBackground": "images.removeBackground"}
	for _, method := range tools {
		reviews[method] = method
	}
	for reviewed, grant := range reviews {
		copy := install([]string{grant})
		for tool := range reviews {
			err := service.CheckHostReview(copy.ID, copy.Generation, copy.Revision, tool)
			if (err == nil) != (grant == reviews[tool]) {
				t.Fatalf("grant %s admitted %s: %v", grant, tool, err)
			}
		}
		updated, err := service.Configure(copy.ID, copy.Revision, copy.Name, true, []string{grant}, false, "", "", nil)
		if err != nil {
			t.Fatal(err)
		}
		if err = service.CheckHostReview(copy.ID, updated.Generation, copy.Revision, reviewed); err == nil {
			t.Fatal("accepted stale settings")
		}
		revoked, err := service.Configure(updated.ID, updated.Revision, updated.Name, true, nil, false, "", "", nil)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = service.RPC(ctx, "owner", revoked.ID, Request{Generation: revoked.Generation, Revision: revoked.Revision, Method: reviewed}); err == nil {
			t.Fatalf("revoked grant still admitted %s", reviewed)
		}
	}
	checkAutoplay := func(app Installed) error {
		return service.CheckHostReview(app.ID, app.Generation, app.Revision, "speech.autoplay")
	}
	if checkAutoplay(allowed) == nil {
		t.Fatal("speech grant alone authorized automatic reading")
	}
	if err := service.SetSpeechAutoplay(ctx, denied.ID, denied.Generation, denied.Revision, true); err == nil {
		t.Fatal("a copy without the speech grant enabled autoplay")
	}
	if err := service.SetSpeechAutoplay(ctx, allowed.ID, allowed.Generation, allowed.Revision, true); err != nil {
		t.Fatal(err)
	}
	if err := checkAutoplay(allowed); err != nil || checkAutoplay(denied) == nil {
		t.Fatal("autoplay approval did not stay scoped to the installed copy", err)
	}
	reopened, err := persistence.OpenBrowserApps(root)
	if err != nil {
		t.Fatal(err)
	}
	persisted, err := reopened.Instance(allowed.ID)
	reopened.Close()
	if err != nil || !persisted.SpeechAutoplay {
		t.Fatal("autoplay approval did not survive reopening the registry", err)
	}
	if err := service.SetSpeechAutoplay(ctx, allowed.ID, allowed.Generation, allowed.Revision, false); err != nil {
		t.Fatal(err)
	}
	if checkAutoplay(allowed) == nil {
		t.Fatal("automatic reading survived revocation")
	}
	if _, err := service.SetPixelModel(allowed.ID, allowed.Generation, allowed.Revision, "sd-turbo", 0); err == nil {
		t.Fatal("a diffusion model was accepted as a pixel model")
	}
	cleared, err := service.SetPixelModel(allowed.ID, allowed.Generation, allowed.Revision, "", 0)
	if err != nil || cleared != 1 {
		t.Fatal("clearing an empty approval did not invalidate pending reviews", cleared, err)
	}
	if _, err = service.SetPixelModel(allowed.ID, allowed.Generation, allowed.Revision, "ubanova-32", 0); !errors.Is(err, persistence.ErrPixelModelApprovalChanged) {
		t.Fatal("a pending review could restore a cleared approval", err)
	}
	saved, err := service.SetPixelModel(allowed.ID, allowed.Generation, allowed.Revision, "ubanova-32", cleared)
	if err != nil || saved <= cleared {
		t.Fatal("a fresh review could not approve the model", saved, err)
	}
	model, approvalRevision, err := service.ApprovedPixelModel(allowed.ID, allowed.Generation, allowed.Revision)
	if err != nil || model.ID != "ubanova-32" || model.SpriteSize != 32 || approvalRevision != saved {
		t.Fatal("wrong approved pixel model", model.ID, approvalRevision, err)
	}
	if _, _, err := service.ApprovedPixelModel(denied.ID, denied.Generation, denied.Revision); err == nil {
		t.Fatal("pixel approval leaked to another copy")
	}
	if _, err := service.SetPixelModel(allowed.ID, allowed.Generation, allowed.Revision, "", cleared); err != nil {
		t.Fatal(err)
	}
	if _, _, err := service.ApprovedPixelModel(allowed.ID, allowed.Generation, allowed.Revision); err == nil {
		t.Fatal("cleared pixel model was still authorized")
	}
	disabled, err := service.Configure(allowed.ID, allowed.Revision, allowed.Name, false, caps, false, "", "", nil)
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
