package chat

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"strings"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/downloadnetwork"
	"github.com/tokenfunplus/cove/services/local-service/internal/websources"
)

const webSourceTTL = 15 * time.Minute
const maxPreparedWebSources = 16

type webSourceReader interface {
	Fetch(context.Context, string) (documents.Prepared, error)
	FetchExcerpt(context.Context, string) (documents.Prepared, error)
}

// SetWebSourceNetwork is called before the Local Service starts accepting requests.
func (service *Service) SetWebSourceNetwork(network *downloadnetwork.Service) {
	service.webReader = websources.NewReaderWithNetwork(network)
}

// AppWebpage contains only the readable content shared with an installed App.
type AppWebpage struct {
	URL   string `json:"url"`
	Title string `json:"title"`
	Text  string `json:"text"`
}

func (service *Service) ReadAppWebpage(ctx context.Context, url string) (AppWebpage, error) {
	if len(url) > 8192 {
		return AppWebpage{}, fmt.Errorf("%w: The webpage URL is too long.", documents.ErrInvalidDocument)
	}
	page, err := service.webReader.FetchExcerpt(ctx, url)
	if err != nil {
		return AppWebpage{}, err
	}
	lines := make([]string, len(page.Sections))
	for i, section := range page.Sections {
		lines[i] = section.Text
	}
	return AppWebpage{URL: page.Web.FinalURL, Title: strings.TrimSuffix(page.Name, ".html"), Text: strings.Join(lines, "\n")}, nil
}

type PreparedWebSource struct {
	SourceToken string             `json:"source_token"`
	ExpiresAt   string             `json:"expires_at"`
	Snapshot    documents.Snapshot `json:"snapshot"`
}

type preparedWebSource struct {
	owner    string
	expires  time.Time
	document documents.Prepared
}

// PrepareWebSource performs network work outside Generation admission locks.
func (service *Service) PrepareWebSource(ctx context.Context, owner, sourceURL string) (PreparedWebSource, error) {
	if owner == "" {
		return PreparedWebSource{}, fmt.Errorf("%w: A browser session is required.", documents.ErrInvalidDocument)
	}
	service.webMu.Lock()
	epoch := service.webEpoch
	service.webMu.Unlock()
	document, err := service.webReader.Fetch(ctx, sourceURL)
	if err != nil {
		return PreparedWebSource{}, err
	}
	return service.registerDraftSource(ctx, owner, document, epoch)
}

func (service *Service) registerDraftSource(ctx context.Context, owner string, document documents.Prepared, epoch uint64) (PreparedWebSource, error) {
	if err := ctx.Err(); err != nil {
		return PreparedWebSource{}, err
	}
	var random [32]byte
	if _, err := rand.Read(random[:]); err != nil {
		return PreparedWebSource{}, err
	}
	token := hex.EncodeToString(random[:])
	service.webMu.Lock()
	defer service.webMu.Unlock()
	service.expireWebSources()
	if service.webEpoch != epoch {
		return PreparedWebSource{}, fmt.Errorf("%w: The draft was cleared. Select the source again.", documents.ErrInvalidDocument)
	}
	if len(service.webSources) >= maxPreparedWebSources {
		return PreparedWebSource{}, fmt.Errorf("%w: Too many source previews are open. Remove unused sources and try again.", documents.ErrInvalidDocument)
	}
	expires := time.Now().Add(webSourceTTL)
	service.webSources[token] = preparedWebSource{owner: owner, expires: expires, document: document}
	return PreparedWebSource{SourceToken: token, ExpiresAt: expires.UTC().Format(time.RFC3339), Snapshot: document.Snapshot}, nil
}

func (service *Service) ReleaseWebSource(_ context.Context, owner, token string) {
	service.webMu.Lock()
	defer service.webMu.Unlock()
	if item, ok := service.webSources[token]; ok && item.owner == owner {
		delete(service.webSources, token)
	}
}

// The caller holds webMu. Expiry is lazy, keeping the cache bounded without timers.
func (service *Service) expireWebSources() {
	for token, item := range service.webSources {
		if !time.Now().Before(item.expires) {
			delete(service.webSources, token)
		}
	}
}

func (service *Service) preparedWebSources(owner string, tokens []string) ([]documents.Prepared, error) {
	service.webMu.Lock()
	defer service.webMu.Unlock()
	service.expireWebSources()
	var sources []documents.Prepared
	for _, token := range tokens {
		item, ok := service.webSources[token]
		if !ok || owner == "" || item.owner != owner {
			return nil, fmt.Errorf("%w: The source preview expired or is unavailable. Remove it and select the source again.", documents.ErrInvalidDocument)
		}
		sources = append(sources, item.document)
	}
	return sources, nil
}

func (service *Service) clearPreparedWebSources() {
	service.webMu.Lock()
	defer service.webMu.Unlock()
	clear(service.webSources)
	service.webEpoch++
}
