// Command coveapp develops and exercises packages using the Cove installer and runtime.
package main

import (
	"bytes"
	"crypto/rand"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/tokenfunplus/cove/services/local-service/internal/appcatalog"
	"github.com/tokenfunplus/cove/services/local-service/internal/miniapps"
)

//go:embed starter.coveapp
var starter []byte

const usage = `Browser Apps:
  coveapp --version
  coveapp validate DIRECTORY_OR_PACKAGE
  coveapp dev DIRECTORY [--no-open] [--launch-file PRIVATE_JSON] [--data-dir EMPTY_PREVIEW_DIRECTORY]
                        [--simulate | --model-endpoint LOOPBACK_URL [--model-id MODEL]]
  coveapp pack DIRECTORY OUTPUT.coveapp
  coveapp keygen PRIVATE_KEY_FILE
  coveapp sign DIRECTORY PRIVATE_KEY_FILE OUTPUT.coveapp

Browser Apps use manifest.json and packaged HTML/CSS/JavaScript. A folder can
also be imported directly in Cove. AI is disabled in dev unless explicitly selected.

Legacy declarative fixture commands (not browser Apps):
  coveapp init PUBLISHER APP OUTPUT.json
  coveapp validate SOURCE
  coveapp preview SOURCE [--browser [--fixture SCENARIO.json] [--allow blobs.import] [--model-endpoint LOOPBACK_URL]]
  coveapp upgrade-test OLD NEW FIXTURE.json
  coveapp test SOURCE SCENARIO.json
  coveapp pack SOURCE OUTPUT.coveapp

Use - as SOURCE to read up to 2 MiB from standard input.`

func main() {
	if err := run(os.Args[1:], os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(args []string, out io.Writer) error {
	if len(args) == 1 && (args[0] == "--version" || args[0] == "version") {
		_, err := fmt.Fprintln(out, "coveapp "+appruntime.HostVersion())
		return err
	}
	if len(args) == 0 || args[0] == "help" || args[0] == "--help" {
		_, err := fmt.Fprintln(out, usage)
		return err
	}
	if args[0] == "keygen" {
		if len(args) != 2 {
			return errors.New("Usage: coveapp keygen PRIVATE_KEY_FILE")
		}
		seed := make([]byte, 32)
		if _, err := rand.Read(seed); err != nil {
			return err
		}
		file, err := os.OpenFile(args[1], os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return err
		}
		_, err = file.WriteString(base64.StdEncoding.EncodeToString(seed) + "\n")
		return errors.Join(err, file.Close())
	}
	if args[0] == "sign" {
		if len(args) != 4 {
			return errors.New("Usage: coveapp sign DIRECTORY PRIVATE_KEY_FILE OUTPUT.coveapp")
		}
		src, err := filepath.Abs(args[1])
		if err != nil {
			return err
		}
		src, err = filepath.EvalSymlinks(src)
		if err != nil {
			return err
		}
		keyPath, err := filepath.EvalSymlinks(args[2])
		if err != nil {
			return err
		}
		for _, file := range []string{keyPath, args[3]} {
			absolute, err := filepath.Abs(file)
			if err != nil {
				return err
			}
			parent, err := filepath.EvalSymlinks(filepath.Dir(absolute))
			if err != nil {
				return err
			}
			absolute = filepath.Join(parent, filepath.Base(absolute))
			rel, err := filepath.Rel(src, absolute)
			if err != nil {
				return err
			}
			if rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
				return errors.New("keep signing keys and output packages outside the source directory")
			}
		}
		keyFile, err := os.Open(keyPath)
		if err != nil {
			return err
		}
		keyInfo, err := keyFile.Stat()
		if err != nil {
			keyFile.Close()
			return err
		}
		raw, err := io.ReadAll(io.LimitReader(keyFile, 1024))
		keyFile.Close()
		if err != nil {
			return err
		}
		seed, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(raw)))
		if err != nil {
			return errors.New("invalid signing key")
		}
		pkg, err := appruntime.LoadDirectory(src, keyInfo)
		if err != nil {
			return err
		}
		if err = pkg.Sign(seed); err != nil {
			return err
		}
		archive, err := pkg.Archive()
		if err != nil {
			return err
		}
		return writePackage(args[3], archive)
	}
	if args[0] == "dev" {
		if len(args) == 2 && (args[1] == "--help" || args[1] == "-h" || args[1] == "help") {
			_, err := fmt.Fprintln(out, usage)
			return err
		}
		if len(args) < 2 {
			return errors.New("Usage: coveapp dev DIRECTORY [options]")
		}
		return appruntime.RunDev(append([]string{"--app-dir", args[1]}, args[2:]...))
	}
	if (args[0] == "validate" || args[0] == "pack") && len(args) >= 2 {
		info, statErr := os.Stat(args[1])
		isBrowser := statErr == nil && info.IsDir()
		var pkg *appruntime.Package
		var err error
		if isBrowser {
			pkg, err = appruntime.LoadDirectory(args[1])
		} else if statErr == nil {
			file, openErr := os.Open(args[1])
			if openErr != nil {
				return openErr
			}
			var prefix [2]byte
			_, readErr := io.ReadFull(file, prefix[:])
			if readErr == nil && bytes.Equal(prefix[:], []byte("PK")) {
				isBrowser = true
				if _, err = file.Seek(0, io.SeekStart); err == nil {
					var raw []byte
					raw, err = io.ReadAll(io.LimitReader(file, (33<<20)+1))
					if err == nil && len(raw) > 33<<20 {
						err = errors.New("archive exceeds 33 MiB")
					}
					if err == nil {
						pkg, err = appruntime.ReadArchive(raw)
					}
				}
			}
			file.Close()
		}
		if isBrowser {
			if err != nil {
				return err
			}
			for _, warning := range pkg.Warnings {
				fmt.Fprintln(out, "Warning: "+warning)
			}
			if args[0] == "validate" {
				_, err = fmt.Fprintf(out, "%s/%s %s is valid (%d resources)\n", pkg.Manifest.Publisher, pkg.Manifest.App, pkg.Manifest.Version, len(pkg.Files))
				return err
			}
			if len(args) != 3 {
				return errors.New("Usage: coveapp pack DIRECTORY OUTPUT.coveapp")
			}
			dest, _ := filepath.Abs(args[2])
			src, _ := filepath.Abs(args[1])
			if info.IsDir() {
				if rel, e := filepath.Rel(src, dest); e == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
					return errors.New("write the package outside its source directory")
				}
			}
			raw, err := pkg.Archive()
			if err != nil {
				return err
			}
			return writePackage(args[2], raw)
		}
	}

	switch args[0] {
	case "init":
		if len(args) != 4 {
			return errors.New(usage)
		}
		var pkg miniapps.Package
		if err := json.Unmarshal(starter, &pkg); err != nil {
			return err
		}
		pkg.Publisher, pkg.App = args[1], args[2]
		if appcatalog.ReservedPublisher(pkg.Publisher) {
			return errors.New("choose your own publisher; this publisher is reserved for verified releases")
		}
		source, err := json.MarshalIndent(pkg, "", "  ")
		if err != nil {
			return err
		}
		return writePackage(args[3], append(source, '\n'))
	case "upgrade-test":
		if len(args) != 4 {
			return errors.New(usage)
		}
		return upgradeTest(args[1], args[2], args[3], out)
	case "preview":
		if len(args) >= 3 && args[2] == "--browser" {
			return browserCommand(args[1], args[3:], out)
		}
		if len(args) != 2 {
			return errors.New(usage)
		}
	case "validate", "test", "pack":
		want := 2
		if args[0] == "test" || args[0] == "pack" {
			want = 3
		}
		if len(args) != want {
			return errors.New(usage)
		}
	default:
		return errors.New(usage)
	}
	source, err := readBounded(args[1])
	if err != nil {
		return err
	}
	pkg, err := miniapps.Validate(source)
	if err != nil {
		return err
	}
	switch args[0] {
	case "validate":
		_, err = fmt.Fprintf(out, "%s/%s %s is valid\n", pkg.Publisher, pkg.App, pkg.Version)
	case "pack":
		err = writePackage(args[2], source)
	case "preview":
		err = preview(source, out)
	case "test":
		err = runScenario(source, args[2], out)
	}
	return err
}

func readBounded(path string) ([]byte, error) {
	var input io.Reader = os.Stdin
	if path != "-" {
		f, err := os.Open(path)
		if err != nil {
			return nil, err
		}
		defer f.Close()
		input = f
	}
	const maxBytes = 2 << 20
	b, err := io.ReadAll(io.LimitReader(input, maxBytes+1))
	if len(b) > maxBytes {
		return nil, errors.New("input exceeds 2 MiB")
	}
	return b, err
}

func writePackage(path string, source []byte) error {
	if bytes.HasPrefix(source, []byte("PK")) {
		if _, err := appruntime.ReadArchive(source); err != nil {
			return err
		}
	} else if _, err := miniapps.Validate(source); err != nil {
		return err
	}
	output, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	_, writeErr := io.Copy(output, bytes.NewReader(source))
	if err = errors.Join(writeErr, output.Close()); err != nil {
		os.Remove(path)
	}
	return err
}
