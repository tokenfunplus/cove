package chat

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/credentials"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/interactive"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
	"github.com/tokenfunplus/cove/services/local-service/internal/retrieval"
	"github.com/tokenfunplus/cove/services/local-service/internal/websearch"
	"github.com/tokenfunplus/cove/services/local-service/internal/websources"
)

type ProviderSource interface {
	Resolve(ctx context.Context, providerID string) (provider.Profile, credentials.Secret, error)
	ValidateSelection(ctx context.Context, providerID, modelID string) error
}

// ModelMetadataSource is implemented by the production Provider config
// service. It is optional so small test/fake Provider sources keep the secure
// default for NearAI targets unless they explicitly advertise a model class.
type ModelMetadataSource interface {
	ModelMetadata(ctx context.Context, providerID, modelID string) (provider.ModelMetadata, error)
}

type ProviderCatalogSource interface {
	ResolveCatalog(ctx context.Context, id string) (provider.Profile, credentials.Secret, []provider.ModelMetadata, error)
	CheckResolvedProfile(ctx context.Context, profile provider.Profile) error
}

// SteeringExpectation accompanies only an explicitly queued request.
type SteeringExpectation struct {
	GenerationID      string    `json:"generation_id"`
	ProviderUpdatedAt time.Time `json:"provider_updated_at"`
}

type ExpectedGenerationTarget struct {
	ProviderID        string `json:"provider_id"`
	ModelID           string `json:"model_id"`
	RequirePrivateTEE bool   `json:"require_private_tee,omitempty"`
}

// WebSearchExpectation describes the destination and per-model budget shown
// to the user. The service remains the source of the actual search policy.
type WebSearchExpectation struct {
	Provider    string `json:"provider"`
	MaxSearches int    `json:"max_searches"`
}

type SendInput struct {
	PredictFollowUp      bool
	reviewModels         []provider.Profile
	reviewWeb            *websearch.Policy
	phone                *PhoneThread
	MiniApp              *persistence.MiniAppScope
	Interactive          bool
	VisualReplies        bool
	Card                 *interactive.Submission
	LocalOnly            bool
	LocalModelID         string
	previewProject       *persistence.ProjectContext
	previewProjectSet    bool
	PreviewOnly          bool
	ExpectedProject      *persistence.ProjectExpectation
	WebSearchEnabled     bool
	ExpectedWebSearch    *WebSearchExpectation
	EditOfBatchID        string
	ExpectedTargets      []ExpectedGenerationTarget
	Steering             *SteeringExpectation
	ConversationID       string
	ProviderID           string
	ModelID              string
	ClientRequestID      string
	Body                 string
	Attachments          []documents.Input
	WebSourceTokens      []string
	WebSourceOwner       string
	SystemPrompt         string
	GenerationParameters persistence.GenerationParameters

	ContinueAfterUnanswered bool
}

type GenerationStart struct {
	Generation persistence.Generation
}

type GenerationBatchStart struct {
	Batch persistence.GenerationBatch
}

var ErrGenerationInProgress = errors.New("a Generation is already in progress")
var ErrGenerationBatchInProgress = errors.New("a Generation Batch is already in progress")
var ErrWebSearchChanged = errors.New("web search provider or limit changed")
var ErrGenerationSelectionChanged = errors.New("active model selection changed")
var ErrLocalOnly = errors.New("Only on this Mac requires an installed Cove local chat model and Web search turned off.")
var ErrPrivateTEEUnavailable = errors.New("the required Private TEE transport is unavailable")
var ErrProviderSelectionRequired = errors.New("a configured Provider and model must be selected")

func emptyProviderResponseFailure(finishReason string) (string, string) {
	if strings.EqualFold(strings.TrimSpace(finishReason), "length") {
		return "output_limit", "The Provider reached the output token limit before returning an assistant response."
	}
	return "empty_response", "The Provider completed without an assistant response."
}

type Chat interface {
	ExecuteWebTool(context.Context, string, WebToolInput) (WebToolResult, error)
	GetWebSearchRun(context.Context, string) (persistence.WebSearchRun, error)
	PrepareWebSource(ctx context.Context, owner, sourceURL string) (PreparedWebSource, error)
	ReleaseWebSource(ctx context.Context, owner, token string)
	PreviewAttachment(ctx context.Context, input documents.Input) (documents.Snapshot, error)
	ReadAttachmentSnapshot(ctx context.Context, batchID, documentID string) (documents.Snapshot, error)
	ReadAttachment(ctx context.Context, batchID, documentID string) (documents.Input, error)
	PreviewGenerationContext(ctx context.Context, input SendInput) ([]provider.ProviderMessage, error)
	History
	StartGeneration(ctx context.Context, input SendInput) (GenerationStart, error)
	SubscribeGeneration(ctx context.Context, generationID, afterEventID string) (<-chan GenerationEvent, error)
	GetGeneration(ctx context.Context, generationID string) (persistence.Generation, error)
	CancelGeneration(ctx context.Context, generationID string) (persistence.Generation, error)
	MarkSecureGenerationVerifyingEnvironment(ctx context.Context, generationID string) (persistence.Generation, error)
	MarkSecureGenerationStreaming(ctx context.Context, generationID string) (persistence.Generation, error)
	MarkSecureGenerationVerifyingResponse(ctx context.Context, generationID string) (persistence.Generation, error)
	SettleSecureGeneration(ctx context.Context, input persistence.SecureGenerationSettlementInput) (persistence.Generation, error)
	StartGenerationBatch(ctx context.Context, input SendInput) (GenerationBatchStart, error)
	GetGenerationBatch(ctx context.Context, batchID string) (persistence.GenerationBatch, error)
	GetGenerationBatchByClientRequestID(ctx context.Context, requestID string) (persistence.GenerationBatch, error)
	GetGenerationBatchContext(ctx context.Context, batchID string) ([]provider.ProviderMessage, error)
	SubscribeGenerationBatch(ctx context.Context, batchID, afterEventID string) (<-chan GenerationEvent, error)
	CancelGenerationBatch(ctx context.Context, batchID string) (persistence.GenerationBatch, error)
	RetryGenerationTarget(ctx context.Context, targetID, clientRequestID string, localOnly ...bool) (GenerationStart, error)
	SelectGenerationAnswer(ctx context.Context, generationID string) error
	SkipGenerationBatchContext(ctx context.Context, batchID string) error
	HasActiveGenerationBatch() bool
	ActiveModelSetInUse() bool
}

type EventType string

const (
	EventStarted     EventType = "started"
	EventDelta       EventType = "delta"
	EventCompleted   EventType = "completed"
	EventStopped     EventType = "stopped"
	EventFailed      EventType = "failed"
	EventWebActivity EventType = "web_activity"
	EventActivity    EventType = "activity"
)

type GenerationEvent struct {
	Activity       string                        `json:"activity,omitempty"`
	WebActivity    string                        `json:"web_activity,omitempty"`
	Reset          bool                          `json:"reset,omitempty"`
	EventID        string                        `json:"event_id"`
	BatchID        string                        `json:"batch_id,omitempty"`
	TargetID       string                        `json:"target_id,omitempty"`
	GenerationID   string                        `json:"generation_id"`
	Type           EventType                     `json:"type"`
	Delta          string                        `json:"delta,omitempty"`
	ReasoningDelta string                        `json:"reasoning_delta,omitempty"`
	ErrorCode      string                        `json:"error_code,omitempty"`
	ErrorMessage   string                        `json:"error_message,omitempty"`
	Snapshot       *persistence.ProviderSnapshot `json:"snapshot,omitempty"`
}

type Service struct {
	predictions    map[string]*predictionGrant // guarded by startMu
	suggestions    suggestionState
	privacy        *Privacy
	appActions     AppActionSource
	appTask        appTaskRegistry
	exchanges      localExchanges
	speech         localSpeech
	localModels    *localmodels.Manager
	localDocuments retrieval.Store
	retrieval      *retrieval.Service
	searchService  *websearch.Service
	webToolCancels sync.Map
	debateMu       sync.Mutex
	debate         *debateRun
	debatePending  map[string]*pendingDebateBrowserResult // guarded by debateMu; at most one debate's active turns
	debateWatchers map[string]map[chan struct{}]bool
	debateDelay    time.Duration
	documentParser documents.Parser
	libraryEpoch   atomic.Uint64
	webReader      webSourceReader
	webMu          sync.Mutex
	webSources     map[string]preparedWebSource
	webEpoch       uint64
	store          persistence.ChatStore
	profiles       ProviderSource
	provider       provider.Provider
	hub            *eventHub
	batchHub       *batchEventHub
	nextID         atomic.Uint64
	startMu        sync.Mutex
	phone          *PhoneThread // guarded by startMu
	removingModels sync.Map     // chat model IDs reserved for removal under startMu
	activeMu       sync.Mutex
	active         map[string]*activeGeneration
	secureActive   map[string]*secureGeneration
	secureMu       sync.Mutex
	secureTimeout  time.Duration
	timeout        time.Duration
	settings       persistence.SettingsStore

	generationShutdown       chan struct{} // closed under startMu
	debateAdmissionClosed    bool          // guarded by startMu
	transientAdmissionClosed bool          // guarded by startMu, shared by app tasks, predictions and local exchanges
}

type activeGeneration struct {
	speechBody     string // immutable prefix of the public body, guarded by activeMu
	conversationID string
	localModelID   string
	usesActiveSet  bool
	cancel         context.CancelFunc
	done           chan struct{}
	savePending    chan struct{} // guarded by activeMu, closed on delay and cleared before publication
}

func NewService(store persistence.ChatStore, profiles ProviderSource, upstream provider.Provider) *Service {
	return NewServiceWithTimeout(store, profiles, upstream, 2*time.Minute)
}

func NewServiceWithTimeout(store persistence.ChatStore, profiles ProviderSource, upstream provider.Provider, timeout time.Duration) *Service {
	return &Service{
		webReader: websources.NewReader(), webSources: make(map[string]preparedWebSource),
		debateDelay: time.Second,
		store:       store, profiles: profiles, provider: upstream,
		hub: newEventHub(), batchHub: newBatchEventHub(),
		active: make(map[string]*activeGeneration), secureActive: make(map[string]*secureGeneration),
		generationShutdown: make(chan struct{}),
		timeout:            timeout, secureTimeout: timeout + 30*time.Second,
	}
}

func NewServiceWithSettings(store persistence.ChatStore, profiles ProviderSource, upstream provider.Provider, settings persistence.SettingsStore) *Service {
	service := NewService(store, profiles, upstream)
	service.settings = settings
	return service
}

func (service *Service) StartGeneration(ctx context.Context, input SendInput) (GenerationStart, error) {
	if err := service.guardDebateConversation(ctx, input.ConversationID); err != nil {
		return GenerationStart{}, err
	}
	if service.store == nil || service.profiles == nil || service.provider == nil {
		return GenerationStart{}, errors.New("chat service dependencies are required")
	}
	service.startMu.Lock()
	existing, err := service.checkSingleStart(ctx, input)
	service.startMu.Unlock()
	if err != nil || existing.ID != "" {
		return GenerationStart{Generation: existing}, err
	}
	providerID := input.ProviderID
	modelID := strings.TrimSpace(input.ModelID)
	if service.settings != nil {
		settings, err := service.settings.GetSettings(ctx)
		if err != nil {
			return GenerationStart{}, err
		}
		providerID = settings.ActiveProviderID
		modelID = settings.ActiveModelID
	}
	if strings.TrimSpace(providerID) == "" {
		return GenerationStart{}, ErrProviderSelectionRequired
	}
	// As with batch admission, provider discovery can require network I/O.
	profile, secret, resolveErr := service.profiles.Resolve(ctx, providerID)
	profile.Model = strings.TrimSpace(profile.Model)
	if modelID != "" {
		profile.Model = modelID
	}
	if resolveErr == nil {
		if profile.Model == "" {
			resolveErr = ErrProviderSelectionRequired
		} else {
			resolveErr = service.profiles.ValidateSelection(ctx, providerID, profile.Model)
		}
	}

	service.startMu.Lock()
	defer service.startMu.Unlock()
	if existing, err := service.checkSingleStart(ctx, input); err != nil || existing.ID != "" {
		return GenerationStart{Generation: existing}, err
	}
	if resolveErr != nil {
		return GenerationStart{}, resolveErr
	}
	if service.settings != nil {
		settings, err := service.settings.GetSettings(ctx)
		if err != nil {
			return GenerationStart{}, err
		}
		if settings.ActiveProviderID != providerID || settings.ActiveModelID != modelID {
			return GenerationStart{}, ErrGenerationSelectionChanged
		}
		input.SystemPrompt = settings.SystemPrompt
		input.GenerationParameters = settings.GenerationParameters
	}
	if err := service.checkResolvedProfile(ctx, profile); err != nil {
		return GenerationStart{}, err
	}
	snapshot := snapshotFor(profile, "")
	service.secureMu.Lock()
	defer service.secureMu.Unlock()
	generation, err := service.store.BeginGeneration(ctx, persistence.BeginGenerationInput{
		ConversationID: input.ConversationID, ClientRequestID: input.ClientRequestID,
		Body: input.Body, Snapshot: snapshot,
		ConfigurationSnapshot: persistence.GenerationConfigurationSnapshot{
			SystemPrompt: input.SystemPrompt, GenerationParameters: effectiveGenerationParameters(input.GenerationParameters, profile.Kind),
		},
	})
	if err != nil {
		return GenerationStart{}, err
	}
	service.hub.ensure(generation.ID)
	runContext, cancel := context.WithTimeout(context.Background(), service.timeout)
	service.activeMu.Lock()
	service.active[generation.ID] = newActiveGeneration(generation, cancel, true)
	service.activeMu.Unlock()
	go service.runGeneration(runContext, generation, profile, secret, nil, false)
	return GenerationStart{Generation: generation}, nil
}

func (service *Service) SubscribeGeneration(ctx context.Context, generationID, afterEventID string) (<-chan GenerationEvent, error) {
	generation, err := service.store.GetGeneration(ctx, generationID)
	if err != nil {
		return nil, err
	}
	return service.hub.subscribe(ctx, generationID, afterEventID, isTerminal(generation.State)), nil
}

func isTerminal(state persistence.GenerationState) bool {
	return state == persistence.GenerationCompleted || state == persistence.GenerationStopped || state == persistence.GenerationFailed
}

func (service *Service) GetGeneration(ctx context.Context, generationID string) (persistence.Generation, error) {
	return service.store.GetGeneration(ctx, generationID)
}

func (service *Service) DeleteConversation(ctx context.Context, conversationID string) error {
	service.startMu.Lock()
	defer service.startMu.Unlock()
	if service.phone != nil && service.phone.id == conversationID {
		service.phone.revoke()
	}
	if err := service.stopConversationWork(ctx, conversationID); err != nil {
		return err
	}
	if err := service.store.DeleteConversation(ctx, conversationID); err != nil {
		return err
	}
	service.suggestions.vectors.clear()
	service.forgetPendingDebateBrowserResults(conversationID)
	return nil
}

// The caller holds startMu while affected work settles.
func (service *Service) stopConversationWork(ctx context.Context, conversationID string) error {
	if conversationID == "" {
		return errors.New("a conversation ID is required")
	}
	if service.speech != nil {
		if err := service.speech.CancelConversation(ctx, conversationID); err != nil {
			return err
		}
	}
	service.forgetPrediction(conversationID)
	if err := service.stopDebateForDataChange(ctx, conversationID); err != nil {
		return err
	}
	return service.stopConversationGenerations(ctx, conversationID)
}

func (service *Service) stopConversationGenerations(ctx context.Context, conversationID string) error {
	var pending error
	for id := range service.conversationWorkers(conversationID) {
		if _, err := service.CancelGeneration(ctx, id); err != nil {
			// A pending save prevents deletion, but other streams must still stop.
			if errors.Is(err, ErrGenerationSavePending) {
				pending = err
				continue
			}
			return err
		}
	}
	return pending
}

func (service *Service) ClearChatData(ctx context.Context) error {
	if service.store == nil {
		return errors.New("chat store is required")
	}
	service.startMu.Lock()
	defer service.startMu.Unlock()
	if service.phone != nil {
		service.phone.revoke()
	}
	if service.speech != nil {
		if err := service.speech.CancelConversation(ctx, ""); err != nil {
			return err
		}
	}
	for id := range service.predictions {
		service.forgetPrediction(id)
	}
	if err := service.stopDebateForDataChange(ctx, ""); err != nil {
		return err
	}
	if err := service.stopConversationGenerations(ctx, ""); err != nil {
		return err
	}
	clearData := func() error {
		if err := service.store.ClearChatData(ctx); err != nil {
			return err
		}
		service.suggestions.reset()
		service.libraryEpoch.Add(1)
		return nil
	}
	var clearErr error
	if service.retrieval != nil {
		clearErr = service.retrieval.Exclusive(ctx, clearData)
	} else {
		clearErr = clearData()
	}
	if err := clearErr; err != nil {
		return err
	}
	service.forgetPendingDebateBrowserResults("")
	service.clearPreparedWebSources()
	service.hub.forgetCompleted("")
	service.batchHub.forgetCompleted("")
	return nil
}

func (service *Service) CancelGeneration(ctx context.Context, generationID string) (persistence.Generation, error) {
	defer service.cancelWebTools(generationID)
	service.cancelWebTools(generationID)
	// Admission holds secureMu from the initial write through worker
	// registration. A concurrent stop must see the worker for that row.
	service.secureMu.Lock()
	service.activeMu.Lock()
	active := service.active[generationID]
	service.activeMu.Unlock()
	if active != nil {
		service.secureMu.Unlock()
		active.cancel()
		if err := service.waitGeneration(ctx, active); err != nil {
			return persistence.Generation{}, err
		}
	} else {
		defer service.secureMu.Unlock()
		generation, err := service.store.GetGeneration(ctx, generationID)
		if err != nil {
			return persistence.Generation{}, err
		}
		if !isTerminal(generation.State) {
			if err := service.store.TerminateGeneration(ctx, persistence.TerminateGenerationInput{GenerationID: generationID, State: persistence.GenerationStopped, ErrorCode: "stopped", ErrorMessage: "Generation stopped."}); err != nil {
				return persistence.Generation{}, err
			}
			if generation.GenerationBatchID != "" {
				service.publishBatchTerminal(generation.GenerationBatchID, GenerationEvent{BatchID: generation.GenerationBatchID, TargetID: generation.GenerationTargetID, GenerationID: generation.ID, Type: EventStopped, ErrorCode: "stopped", ErrorMessage: "Generation stopped."})
			}
		}
		service.finishSecureGeneration(generationID)
	}
	return service.store.GetGeneration(ctx, generationID)
}

func (service *Service) MarkSecureGenerationVerifyingEnvironment(ctx context.Context, generationID string) (persistence.Generation, error) {
	service.secureMu.Lock()
	defer service.secureMu.Unlock()
	if err := service.store.MarkGenerationVerifyingEnvironment(ctx, generationID); err != nil {
		return persistence.Generation{}, err
	}
	generation, err := service.store.GetGeneration(ctx, generationID)
	if err == nil && !isTerminal(generation.State) {
		service.trackSecureGeneration(generation)
	}
	return generation, err
}

func (service *Service) MarkSecureGenerationStreaming(ctx context.Context, generationID string) (persistence.Generation, error) {
	service.secureMu.Lock()
	defer service.secureMu.Unlock()
	if err := service.store.MarkGenerationStreaming(ctx, generationID); err != nil {
		return persistence.Generation{}, err
	}
	return service.store.GetGeneration(ctx, generationID)
}

func (service *Service) MarkSecureGenerationVerifyingResponse(ctx context.Context, generationID string) (persistence.Generation, error) {
	service.secureMu.Lock()
	defer service.secureMu.Unlock()
	if err := service.store.MarkGenerationVerifyingResponse(ctx, generationID); err != nil {
		return persistence.Generation{}, err
	}
	return service.store.GetGeneration(ctx, generationID)
}

func (service *Service) SettleSecureGeneration(ctx context.Context, input persistence.SecureGenerationSettlementInput) (persistence.Generation, error) {
	service.secureMu.Lock()
	defer service.secureMu.Unlock()
	return service.settleSecureGeneration(ctx, input)
}

// Caller holds secureMu so settlement, cancellation, and expiry emit one terminal result.
func (service *Service) settleSecureGeneration(ctx context.Context, input persistence.SecureGenerationSettlementInput) (persistence.Generation, error) {
	previous, err := service.store.GetGeneration(ctx, input.GenerationID)
	if err != nil {
		return persistence.Generation{}, err
	}
	if err := service.store.SettleSecureGeneration(ctx, input); err != nil {
		return persistence.Generation{}, err
	}
	service.cancelWebTools(input.GenerationID)
	service.finishSecureGeneration(input.GenerationID)
	generation, err := service.store.GetGeneration(ctx, input.GenerationID)
	if err == nil && !isTerminal(previous.State) && generation.GenerationBatchID != "" {
		eventType := EventCompleted
		if generation.State == persistence.GenerationFailed || generation.Verification.Status == persistence.VerificationUnsupported || generation.Verification.Status == persistence.VerificationFailed {
			eventType = EventFailed
		}
		service.publishBatchTerminal(generation.GenerationBatchID, GenerationEvent{BatchID: generation.GenerationBatchID, TargetID: generation.GenerationTargetID, GenerationID: generation.ID, Type: eventType, ErrorCode: generation.ErrorCode, ErrorMessage: generation.ErrorMessage})
	}
	return generation, err
}

func (service *Service) publish(event GenerationEvent) {
	event.EventID = fmt.Sprintf("%d", service.nextID.Add(1))
	service.hub.publish(event)
}

type eventHub struct {
	mu      sync.Mutex
	streams map[string]*generationEvents
}

type generationEvents struct {
	replay
	subscribers map[chan GenerationEvent]struct{}
	terminal    bool
}

func newEventHub() *eventHub {
	return &eventHub{streams: make(map[string]*generationEvents)}
}

func (hub *eventHub) ensure(id string) {
	hub.forgetCompleted(id)
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if hub.streams[id] == nil {
		hub.streams[id] = &generationEvents{subscribers: make(map[chan GenerationEvent]struct{})}
	}
}

func (hub *eventHub) forgetCompleted(keep string) {
	hub.mu.Lock()
	defer hub.mu.Unlock()
	for id, stream := range hub.streams {
		if id != keep && stream.terminal && len(stream.subscribers) == 0 {
			delete(hub.streams, id)
		}
	}
}

const (
	maxReplayEvents = 256
	maxReplayBytes  = 256 << 10
)

type replay struct {
	events []GenerationEvent
	bytes  int
}

func (buffer *replay) append(event GenerationEvent) {
	buffer.events = append(buffer.events, event)
	buffer.bytes += len(event.Delta) + len(event.ReasoningDelta)
	for len(buffer.events) > maxReplayEvents || buffer.bytes > maxReplayBytes {
		buffer.bytes -= len(buffer.events[0].Delta) + len(buffer.events[0].ReasoningDelta)
		buffer.events[0] = GenerationEvent{}
		buffer.events = buffer.events[1:]
	}
}

func (hub *eventHub) publish(event GenerationEvent) {
	hub.mu.Lock()
	defer hub.mu.Unlock()
	stream := hub.streams[event.GenerationID]
	if stream == nil {
		stream = &generationEvents{subscribers: make(map[chan GenerationEvent]struct{})}
		hub.streams[event.GenerationID] = stream
	}
	stream.replay.append(event)
	terminal := event.Type == EventCompleted || event.Type == EventStopped || event.Type == EventFailed
	for subscriber := range stream.subscribers {
		select {
		case subscriber <- event:
		default:
			// Slow subscribers reconnect and reconcile against persisted state.
			// Never hold the hub lock while waiting for a browser to read.
			close(subscriber)
			delete(stream.subscribers, subscriber)
			continue
		}
		if terminal {
			close(subscriber)
			delete(stream.subscribers, subscriber)
		}
	}
	if terminal {
		stream.terminal = true
	}
}

func (hub *eventHub) subscribe(ctx context.Context, id, afterID string, terminal bool) <-chan GenerationEvent {
	channel := make(chan GenerationEvent, maxReplayEvents)
	hub.mu.Lock()
	stream := hub.streams[id]
	if stream == nil {
		if terminal {
			hub.mu.Unlock()
			close(channel)
			return channel
		}
		stream = &generationEvents{subscribers: make(map[chan GenerationEvent]struct{})}
		hub.streams[id] = stream
	} else if terminal {
		stream.terminal = true
	}
	lastEventNumber, _ := strconv.ParseUint(afterID, 10, 64)
	for _, event := range stream.events {
		eventNumber, _ := strconv.ParseUint(event.EventID, 10, 64)
		if afterID == "" || eventNumber > lastEventNumber {
			channel <- event
		}
	}
	if stream.terminal {
		close(channel)
	} else {
		stream.subscribers[channel] = struct{}{}
		go hub.removeSubscriber(ctx, stream, channel)
	}
	hub.mu.Unlock()
	return channel
}

func (hub *eventHub) removeSubscriber(ctx context.Context, stream *generationEvents, channel chan GenerationEvent) {
	<-ctx.Done()
	hub.mu.Lock()
	defer hub.mu.Unlock()
	if _, ok := stream.subscribers[channel]; ok {
		delete(stream.subscribers, channel)
		close(channel)
	}
}
