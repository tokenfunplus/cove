package chat

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
	"github.com/tokenfunplus/cove/services/local-service/internal/websearch"
)

type privacyKey struct{}
type approval struct{ session, token string }

func WithApproval(ctx context.Context, session, token string) context.Context {
	return context.WithValue(ctx, privacyKey{}, approval{session, token})
}

type ReviewRequired struct{ Token, Prompt string }

func (r *ReviewRequired) Error() string { return "outbound data requires approval" }

var ErrPrivateProject = errors.New("This project permits only managed local chat models without web search.")
var ErrProjectLocalExit = errors.New("Review the project restriction before moving chat history outside Only on this Mac.")

type review struct {
	fingerprint [32]byte
	until       time.Time
}
type Privacy struct {
	mu       sync.Mutex
	path     string
	local    map[string]bool
	pending  map[string]review
	approved map[string]time.Time
}

func OpenPrivacy(root string) (*Privacy, error) {
	p := &Privacy{path: filepath.Join(root, "privacy-policy.json"), local: map[string]bool{}, pending: map[string]review{}, approved: map[string]time.Time{}}
	data, err := os.ReadFile(p.path)
	if errors.Is(err, os.ErrNotExist) {
		return p, nil
	}
	if err != nil || json.Unmarshal(data, &p.local) != nil || p.local == nil {
		return nil, errors.New("cannot read project privacy policy")
	}
	return p, nil
}
func (s *Service) SetPrivacy(p *Privacy) { s.privacy = p }
func (p *Privacy) Local(id string) bool {
	if p == nil || id == "" {
		return false
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.local[id]
}

// SetProjectLocal shares the admission lock with moves, retries and new
// Batches. A policy change affects future work without canceling an active turn.
func (s *Service) SetProjectLocal(ctx context.Context, id string, local bool) error {
	s.startMu.Lock()
	defer s.startMu.Unlock()
	if s.privacy == nil {
		return errors.New("project privacy is unavailable")
	}
	if _, err := s.GetProject(ctx, id); err != nil {
		return err
	}
	return s.privacy.SetLocal(id, local)
}

func confirmedLocalExit(confirmation []bool) bool {
	return len(confirmation) == 1 && confirmation[0]
}

// Retries reuse a frozen Project Context and must respect both its originating
// project and the conversation's current project after a move.
func (s *Service) projectRequiresLocal(ctx context.Context, conversation string, saved *persistence.ProjectContext) (bool, error) {
	if s.privacy == nil {
		return false, nil
	}
	if saved != nil && s.privacy.Local(saved.ProjectID) {
		return true, nil
	}
	store, err := s.projectStore()
	if err != nil {
		return false, err
	}
	id, err := store.ConversationProjectID(ctx, conversation)
	return s.privacy.Local(id), err
}

func (p *Privacy) SetLocal(id string, only bool) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	next := map[string]bool{}
	for k, v := range p.local {
		next[k] = v
	}
	if only {
		next[id] = true
	} else {
		delete(next, id)
	}
	data, err := json.Marshal(next)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(p.path), ".privacy-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(data)
	if err = errors.Join(err, f.Sync(), f.Close()); err != nil {
		return err
	}
	if err = os.Rename(f.Name(), p.path); err != nil {
		return err
	}
	p.local = next
	clear(p.pending)
	clear(p.approved)
	return nil
}

var sensitive = regexp.MustCompile(`(?i)(?:-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----|\b(?:api[_ -]?key|access[_ -]?token|password|secret|authorization)\s*[:=]\s*\S{4,}|\b(?:sk-|ghp_|github_pat_)[A-Za-z0-9_-]{16,}|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b)`)

func (p *Privacy) check(ctx context.Context, requestID string, project *persistence.ProjectContext, models []provider.Profile, messages []provider.ProviderMessage, web *websearch.Policy) error {
	if p == nil || len(models) == 0 {
		return nil
	}
	auth, _ := ctx.Value(privacyKey{}).(approval)
	var id string
	if project != nil {
		id = project.ProjectID
	}
	var destinations, scopes []string
	for _, model := range models {
		if model.Kind == provider.KindLocal {
			continue
		}
		u, _ := url.Parse(model.Endpoint)
		host := model.Kind
		if u != nil && u.Host != "" {
			host = u.Host
		}
		destinations = append(destinations, fmt.Sprintf("%s (%s)", model.Name, host))
		scopes = append(scopes, strings.Join([]string{auth.session, id, model.ID, model.Endpoint}, "\x00"))
	}
	if len(destinations) == 0 && web == nil {
		return nil
	}
	var reasons []string
	if web != nil {
		reasons = append(reasons, fmt.Sprintf("Allow web tools only for this turn? Each model can send up to %d searches to %s and read up to %d public pages. Queries can include information from the conversation and sources.", web.MaxSearches, web.Provider, web.MaxPages))
	}
	for _, m := range messages {
		if sensitive.MatchString(m.Content) {
			reasons = append(reasons, "The text may include credentials or an email address. Review the prompt, sources and earlier messages before sharing.")
			break
		}
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if id != "" && p.local[id] {
		return ErrPrivateProject
	}
	now := time.Now()
	for k, v := range p.approved {
		if !v.After(now) {
			delete(p.approved, k)
		}
	}
	for k, v := range p.pending {
		if !v.until.After(now) {
			delete(p.pending, k)
		}
	}
	// A review for this turn alone must not renew an earlier 15-minute
	// project permission. Only grant destinations covered by this prompt.
	var requested []string
	if project != nil {
		for _, scope := range scopes {
			if !p.approved[scope].After(now) {
				requested = append(requested, scope)
			}
		}
		if len(requested) != 0 {
			reasons = append(reasons, fmt.Sprintf("Includes project instructions, background and %d fixed sources. Approve new project destinations for 15 minutes.", len(project.Sources)))
		}
	}
	if len(reasons) == 0 {
		return nil
	}
	if auth.session == "" {
		return errors.New("review outbound data in Cove before sending")
	}
	h := sha256.New()
	enc := json.NewEncoder(h)
	for _, v := range []any{auth.session, requestID, scopes, messages, web, reasons} {
		if err := enc.Encode(v); err != nil {
			return err
		}
	}
	var fingerprint [32]byte
	copy(fingerprint[:], h.Sum(nil))
	if token, ok := p.pending[auth.token]; ok {
		delete(p.pending, auth.token)
		if token.fingerprint == fingerprint {
			if len(requested) != 0 {
				if len(p.approved)+len(requested) > 512 {
					clear(p.approved)
				}
				for _, scope := range requested {
					p.approved[scope] = now.Add(15 * time.Minute)
				}
			}
			return nil
		}
	}
	if len(p.pending) >= 128 {
		return errors.New("too many pending privacy reviews")
	}
	token := uuid.NewString()
	p.pending[token] = review{fingerprint, now.Add(2 * time.Minute)}
	if web != nil {
		destinations = append(destinations, "web search and public websites")
	}
	return &ReviewRequired{token, "Send to " + strings.Join(destinations, ", ") + "?\n\n" + strings.Join(reasons, "\n\n")}
}
