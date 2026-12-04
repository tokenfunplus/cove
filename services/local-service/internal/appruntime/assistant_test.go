package appruntime

import (
	"context"
	"encoding/json"
	"github.com/tokenfunplus/cove/services/local-service/internal/apprefs"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestMissingGuideDoesNotBlockCopyManagement(t *testing.T) {
	store, err := persistence.OpenBrowserApps(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service := New(store, nil, nil, nil)
	install := func(version, target string) Installed {
		t.Helper()
		pkg := fixturePackage(t, version)
		pkg.Manifest.Assistant = &Assistant{Guide: "agent.md"}
		pkg.Files["manifest.json"], _ = json.Marshal(pkg.Manifest)
		pkg.Files["agent.md"] = []byte("A local notebook.")
		pkg, err = FromFiles(pkg.Files)
		if err != nil {
			t.Fatal(err)
		}
		preview, err := service.Preview("owner", pkg)
		if err != nil {
			t.Fatal(err)
		}
		app, err := service.Install(context.Background(), "owner", preview.ID, target, "Notes", nil, nil)
		if err != nil {
			t.Fatal(err)
		}
		return app
	}
	first := install("1.0.0", "")
	install("1.0.0", "")
	directory, err := store.ReleaseDirectory(first.ReleaseID)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Remove(filepath.Join(directory, "agent.md")); err != nil {
		t.Fatal(err)
	}
	apps, err := service.List()
	if err != nil || len(apps) != 2 {
		t.Fatalf("inventory unavailable after optional guide loss: %v", err)
	}
	if _, err = service.Configure(first.ID, first.Revision, first.Name, false, nil, false, "", "", nil); err != nil {
		t.Fatal("cannot disable affected copy:", err)
	}
	updated := install("1.1.0", first.ID)
	if updated.ID != first.ID || updated.Manifest.Version != "1.1.0" || updated.AssistantGuide != "A local notebook." {
		t.Fatal("copy could not be repaired by updating")
	}
}

func TestAssistantContractAndViewValidation(t *testing.T) {
	makeFiles := func() map[string][]byte {
		m := Manifest{Format: Format, Publisher: "test", App: "notes", Name: "Notes", Version: "1.0.0", Entry: "index.html", Capabilities: []string{"chat.attach"}, Assistant: &Assistant{Guide: "agent.md", ContextAction: "notes.list"}, Views: &Views{Inline: "inline.html"}, Actions: []Action{{Name: "notes.list", Description: "Read notes", InputSchema: InputSchema{Type: "object", Properties: map[string]InputProperty{}}}}}
		raw, _ := json.Marshal(m)
		return map[string][]byte{"manifest.json": raw, "index.html": []byte("<title>Notes</title>"), "inline.html": []byte("<title>Saved notes</title>"), "agent.md": []byte("# Notes\nA notebook with text records.")}
	}
	if _, err := FromFiles(makeFiles()); err != nil {
		t.Fatal(err)
	}
	for _, test := range []string{"missing guide", "large guide", "unsafe view", "unknown action", "required input", "duplicate fields"} {
		t.Run(test, func(t *testing.T) {
			files := makeFiles()
			var m Manifest
			_ = json.Unmarshal(files["manifest.json"], &m)
			switch test {
			case "missing guide":
				delete(files, "agent.md")
			case "large guide":
				files["agent.md"] = []byte(strings.Repeat("x", 8193))
			case "unsafe view":
				m.Views.Inline = "../index.html"
			case "unknown action":
				m.Assistant.ContextAction = "unknown"
			case "required input":
				m.Actions[0].InputSchema.Properties["question"] = InputProperty{Type: "string"}
				m.Actions[0].InputSchema.Required = []string{"question"}
			case "duplicate fields":
				m.Assistant.Fields = append(m.Assistant.Fields, apprefs.Field{Name: "text", Description: "Note text"}, apprefs.Field{Name: "text", Description: "Note text"})
			}
			files["manifest.json"], _ = json.Marshal(m)
			if _, err := FromFiles(files); err == nil {
				t.Fatal("invalid assistant contract admitted")
			}
		})
	}
}
