package localmodels

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image"
	_ "image/jpeg"
	"image/png"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"gopkg.in/yaml.v3"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
)

const MaxProcessingAudioBytes = 16 << 20

type Processed struct {
	Text  string   `json:"text,omitempty"`
	Pages []string `json:"pages,omitempty"`
	PNG   []byte   `json:"png_base64,omitempty"`
}

// Process runs a pinned local processing bundle on the native inference lease.
func (manager *Manager) Process(ctx context.Context, id string, input documents.Input, language string) (Processed, error) {
	model, err := Lookup(id)
	if err != nil || len(model.processing) == 0 || model.Role == "text_to_image" || model.Role == "tool" {
		return Processed{}, errors.New("Choose an installed local processing model.")
	}
	filename, err := processingInputFilename(model.Role, input, language)
	if err != nil {
		return Processed{}, err
	}
	isPDF := filename == "input.pdf"
	if ready, _ := manager.runtimeFor(model); !ready {
		return Processed{}, errors.New("Local processing requires Cove's bundled runtime on Apple Silicon with macOS 13.3 or later.")
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	stop := context.AfterFunc(manager.lifetime, cancel)
	defer stop()
	if err := manager.acquire(ctx); err != nil {
		return Processed{}, err
	}
	defer manager.release()
	bundle := model.processingBundle()
	if err := manager.bundles.Verify(ctx, bundle); err != nil {
		return Processed{}, err
	}
	for workerID := range manager.workers {
		manager.stopWorker(workerID)
	}
	scratch, err := os.MkdirTemp("", "cove-processing-")
	if err != nil {
		return Processed{}, errors.New("A temporary local processing file could not be created.")
	}
	defer os.RemoveAll(scratch)
	source := filepath.Join(scratch, filename)
	if err := os.WriteFile(source, input.Data, 0600); err != nil {
		return Processed{}, errors.New("The local processing input could not be readied.")
	}
	dir := manager.bundles.Path(bundle)
	args := []string{model.Role, dir, source}
	outputLimit := int64(1 << 20)
	switch model.Role {
	case "transcription":
		args[0] = model.transcriptionEngine
		args = append(args, language)
		for _, file := range model.processing {
			args = append(args, filepath.Join(dir, file.Filename))
		}
	case "ocr":
		dictionary := filepath.Join(scratch, "dictionary.json")
		if err := prepareOCRDictionary(dir, dictionary); err != nil {
			return Processed{}, errors.New("The OCR model dictionary is invalid. Remove the model and download it again.")
		}
		kind := "image"
		if isPDF {
			kind = "pdf"
		}
		args = append(args, dictionary, kind)
	case "background_removal":
		outputLimit = 17 << 20
	}

	output, err := processingOutput(ctx, manager.processingExecutable, args, outputLimit)
	if err != nil {
		return Processed{}, err
	}
	switch model.Role {
	case "transcription":
		if !utf8.Valid(output) || utf8.RuneCount(output) > documents.MaxTextCharacters {
			return Processed{}, errors.New("The model returned an invalid transcript.")
		}
		return Processed{Text: strings.TrimSpace(string(output))}, nil
	case "ocr":
		var pages []string
		if json.Unmarshal(output, &pages) != nil || len(pages) < 1 || len(pages) > documents.MaxPDFPages || (!isPDF && len(pages) != 1) {
			return Processed{}, errors.New("The model returned an invalid OCR result.")
		}
		text := strings.TrimSpace(strings.Join(pages, "\n\n"))
		if utf8.RuneCountInString(text) > documents.MaxTextCharacters {
			return Processed{}, errors.New("The recognized text exceeds 60,000 characters. Split the file and try again.")
		}
		return Processed{Text: text, Pages: pages}, nil
	default:
		config, err := png.DecodeConfig(bytes.NewReader(output))
		if err != nil || config.Width > 2048 || config.Height > 2048 {
			return Processed{}, errors.New("The model returned an invalid PNG.")
		}
		return Processed{PNG: output}, nil
	}
}

// Select a fixed worker filename after validating the input format.
func processingInputFilename(role string, input documents.Input, language string) (string, error) {
	ext := strings.ToLower(filepath.Ext(strings.TrimSpace(input.Name)))
	data := input.Data
	if role == "transcription" {
		if !slices.Contains([]string{"", "en", "zh", "ja"}, language) {
			return "", errors.New("Choose automatic language detection, English, Chinese, or Japanese.")
		}
		if len(data) > 0 && len(data) <= MaxProcessingAudioBytes {
			switch ext {
			case ".wav":
				return "input.wav", nil
			case ".m4a":
				return "input.m4a", nil
			case ".mp3":
				return "input.mp3", nil
			case ".aac":
				return "input.aac", nil
			case ".aiff":
				return "input.aiff", nil
			case ".caf":
				return "input.caf", nil
			case ".flac":
				return "input.flac", nil
			}
		}
		return "", errors.New("Choose a supported audio file of up to 16 MiB and five minutes.")
	}
	if language != "" || len(data) == 0 || len(data) > documents.MaxFileBytes {
		return "", errors.New("Choose an image or PDF of up to 4 MiB.")
	}
	if role == "ocr" && ext == ".pdf" && bytes.HasPrefix(data, []byte("%PDF-")) {
		return "input.pdf", nil
	}
	if !slices.Contains([]string{".png", ".jpg", ".jpeg"}, ext) {
		return "", errors.New("Choose a PNG or JPEG image, or a PDF for text recognition.")
	}
	expectedFormat := "jpeg"
	if ext == ".png" {
		expectedFormat = "png"
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || format != expectedFormat || config.Width < 1 || config.Height < 1 ||
		config.Width > 8192 || config.Height > 8192 || int64(config.Width)*int64(config.Height) > 16<<20 {
		return "", errors.New("Choose a valid PNG or JPEG image of up to 16 megapixels.")
	}
	if format == "png" {
		return "input.png", nil
	}
	return "input.jpg", nil
}

func prepareOCRDictionary(modelDirectory, target string) error {
	config, err := os.ReadFile(filepath.Join(modelDirectory, "recognizer.yml"))
	if err != nil {
		return err
	}
	var manifest struct {
		PostProcess struct {
			Dictionary []string `yaml:"character_dict"`
		} `yaml:"PostProcess"`
	}
	if err := yaml.Unmarshal(config, &manifest); err != nil {
		return err
	}
	if len(manifest.PostProcess.Dictionary) == 0 {
		return errors.New("Missing OCR characters.")
	}
	// PaddleOCR's CTC decoder adds a space after the configured characters.
	data, err := json.Marshal(append(manifest.PostProcess.Dictionary, " "))
	if err != nil {
		return err
	}
	return os.WriteFile(target, data, 0600)
}

func processingOutput(ctx context.Context, executable string, args []string, limit int64) ([]byte, error) {
	command := exec.CommandContext(ctx, executable, args...)
	command.Env = []string{"PATH=/usr/bin:/bin"}
	pipe, err := command.StdoutPipe()
	if err != nil {
		return nil, errors.New("The local processing worker is unavailable.")
	}
	if err := command.Start(); err != nil {
		return nil, errors.New("The local processing worker could not start.")
	}
	data, err := io.ReadAll(io.LimitReader(pipe, limit+1))
	if err != nil || int64(len(data)) > limit {
		_ = command.Process.Kill()
	}
	waitErr := command.Wait()
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if err != nil || waitErr != nil || int64(len(data)) > limit {
		return nil, errors.New("Local processing could not complete. Check the file format, limits, and available memory.")
	}
	return data, nil
}
