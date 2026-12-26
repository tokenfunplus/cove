package vault

import (
	"github.com/tokenfunplus/cove/services/local-service/internal/credentials"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"os"
	"path/filepath"
	"testing"
)

func TestMigrationRefusesPartialOrDivergedData(t *testing.T) {
	root, dst := t.TempDir(), t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "cove.sqlite"), []byte("before"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := copyFiles(root, dst); err != nil {
		t.Fatal(err)
	}
	if retireOriginals(root, dst, false) == nil {
		t.Fatal("plaintext fallback allowed")
	}
	if err := os.WriteFile(filepath.Join(dst, "cove.sqlite"), []byte("changed"), 0600); err != nil {
		t.Fatal(err)
	}
	if retireOriginals(root, dst, true) == nil {
		t.Fatal("conflicting files accepted")
	}
	if b, err := os.ReadFile(filepath.Join(root, "cove.sqlite")); err != nil || string(b) != "before" {
		t.Fatal("lost original")
	}
	if err := os.Mkdir(filepath.Join(root, imageName), 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := Open(root, false); err == nil {
		t.Fatal("opened without vault metadata")
	}
}
func TestLegacyEmptyTaskDirectoryOutsideVault(t *testing.T) {
	root, dst := t.TempDir(), t.TempDir()
	pending := filepath.Join(root, "browser-app-tasks.sqlite.pending")
	if err := os.Mkdir(pending, 0700); err != nil {
		t.Fatal(err)
	}
	if err := retireOriginals(root, dst, false); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(pending, "task"), []byte("pending"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := retireOriginals(root, dst, false); err == nil {
		t.Fatal("unexpected plaintext task was ignored")
	}
}

func TestExclusiveProtection(t *testing.T) {
	root := t.TempDir()
	v, err := Open(root, false)
	if err != nil {
		t.Fatal(err)
	}
	defer v.Close()
	if _, err := open(root, true, credentials.NewMemoryStore()); err == nil {
		t.Fatal("live migration")
	}
}

func TestEncryptedSQLite(t *testing.T) {
	if os.Getenv("COVE_TEST_DISK_IMAGE") != "1" {
		t.Skip("requires macOS disk images")
	}
	root := t.TempDir()
	db, err := persistence.OpenSQLite(filepath.Join(root, "cove.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(root, "browser-app-tasks.sqlite"), []byte("test-only secret"), 0600); err != nil {
		t.Fatal(err)
	}
	keys := credentials.NewMemoryStore()
	for _, enable := range []bool{true, false} {
		v, err := open(root, enable, keys)
		if err != nil {
			t.Fatal(err)
		}
		func() {
			defer func() {
				if e := v.Close(); e != nil {
					t.Fatal(e)
				}
			}()
			if _, e := os.Stat(filepath.Join(root, "cove.sqlite")); !os.IsNotExist(e) {
				t.Fatal("plaintext remains")
			}
			db, e := persistence.OpenSQLite(filepath.Join(v.Directory, "cove.sqlite"))
			if e != nil {
				t.Fatal(e)
			}
			if e = db.Close(); e != nil {
				t.Fatal(e)
			}
			if b, e := os.ReadFile(filepath.Join(v.Directory, "browser-app-tasks.sqlite")); e != nil || string(b) != "test-only secret" {
				t.Fatal("missing data")
			}
		}()
	}
	if _, err := open(root, false, credentials.NewMemoryStore()); err == nil {
		t.Fatal("opened without key")
	}
}
