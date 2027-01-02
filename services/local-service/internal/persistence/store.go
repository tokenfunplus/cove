package persistence

import (
	"context"
	"crypto/rand"
	"fmt"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/interactive"
	"github.com/tokenfunplus/cove/services/local-service/internal/provider"
	"github.com/tokenfunplus/cove/services/local-service/internal/websearch"
)

// ChatStore is the persistence interface used by Chat.
type ChatStore interface {
	CreateConversation(ctx context.Context, title string) (Conversation, error)
	CreateBrowserConversation(ctx context.Context, title string) (Conversation, error)
	ListConversations(ctx context.Context) ([]Conversation, error)
	RetainArchives(ctx context.Context, days int, keep, phone, revision string) (ArchivePlan, error)
	ListArchivedConversations(ctx context.Context) ([]Conversation, error)
	ListSidebarPage(ctx context.Context, archived bool, limit, offset int) ([]Conversation, error)
	SearchConversations(ctx context.Context, query string, archived bool) ([]ConversationSearchResult, error)
	LoadConversationBranch(ctx context.Context, id string) (*ConversationBranch, error)
	LoadConversationSummary(ctx context.Context, id string) (Conversation, error)
	LoadConversation(ctx context.Context, id string) (ConversationView, error)
	LoadConversationPage(ctx context.Context, id string, page ConversationPage) (ConversationView, error)
	DeleteConversation(ctx context.Context, id string) error
	ClearChatData(ctx context.Context) error
	AddMessage(ctx context.Context, conversationID string, input MessageInput) (Message, error)
	RenameConversation(ctx context.Context, id, title string) error
	SetConversationPinned(ctx context.Context, id string, pinned bool) error
	SetConversationArchived(ctx context.Context, id string, archived bool) error
	BeginGeneration(ctx context.Context, input BeginGenerationInput) (Generation, error)
	GetGeneration(ctx context.Context, id string) (Generation, error)
	GetGenerationByClientRequestID(ctx context.Context, clientRequestID string) (Generation, error)
	GetGenerationByMessageID(ctx context.Context, messageID string) (Generation, error)
	MarkGenerationStreaming(ctx context.Context, id string) error
	MarkGenerationVerifyingEnvironment(ctx context.Context, id string) error
	MarkGenerationVerifyingResponse(ctx context.Context, id string) error
	GenerationWriter
	SettleSecureGeneration(ctx context.Context, input SecureGenerationSettlementInput) error
	RecoverInterruptedGenerations(ctx context.Context) error
	BeginGenerationBatch(ctx context.Context, input BeginGenerationBatchInput) (GenerationBatch, error)
	GetGenerationBatch(ctx context.Context, id string) (GenerationBatch, error)
	GetGenerationBatchByClientRequestID(ctx context.Context, clientRequestID string) (GenerationBatch, error)
	GetGenerationTarget(ctx context.Context, id string) (GenerationTarget, error)
	BeginGenerationAttempt(ctx context.Context, input BeginGenerationAttemptInput) (Generation, error)
	SelectGenerationAnswer(ctx context.Context, generationID string) error
	SkipGenerationBatchContext(ctx context.Context, batchID string) error
	LoadBatchContext(ctx context.Context, conversationID string) ([]ContextItem, error)
	LoadGenerationBatchContext(ctx context.Context, batchID string) ([]ContextItem, error)
	LoadGenerationBatchImages(ctx context.Context, batchID string, allowImages bool) (map[string][]string, error)
	LoadBatchAttachments(ctx context.Context, batchID string) ([]documents.Prepared, error)
	LoadAttachmentSnapshot(ctx context.Context, batchID, documentID string) (documents.Snapshot, error)
	LoadAttachmentData(ctx context.Context, batchID, documentID string) (documents.Input, error)
	GetWebSearchRun(context.Context, string) (WebSearchRun, error)
	MutateWebSearchRun(context.Context, string, func(*WebSearchRun, Generation) error) error
}

// ProviderStore persists only non-secret Provider Profile metadata.
type ProviderStore interface {
	ListProviderProfiles(ctx context.Context) ([]ProviderProfile, error)
	GetProviderProfile(ctx context.Context, id string) (ProviderProfile, error)
	UpsertProviderProfile(ctx context.Context, profile ProviderProfile, expected ...time.Time) error
	DeleteProviderProfile(ctx context.Context, id string, expected ...time.Time) error
}

type SettingsStore interface {
	GetSettings(ctx context.Context) (Settings, error)
	UpdateSettings(ctx context.Context, settings Settings) error
}

type Settings struct {
	Theme        string `json:"theme"`
	Locale       string `json:"locale"`
	SystemPrompt string `json:"system_prompt"`
	GenerationParameters
	// Retained only to read databases written before Active Model Set. The HTTP
	// contract exposes the ordered set exclusively.
	ActiveProviderID string              `json:"-"`
	ActiveModelID    string              `json:"-"`
	ActiveModelSet   []ActiveModelTarget `json:"active_model_set"`
}

// GenerationParameters are optional OpenAI-compatible chat completion
// controls. A nil value deliberately leaves the Provider's default intact.
// They are copied into a Generation Batch when it starts.
type GenerationParameters struct {
	Temperature *float64 `json:"temperature"`
	TopP        *float64 `json:"top_p"`
	MaxTokens   *int     `json:"max_tokens"`
}

// GenerationConfigurationSnapshot is the immutable workspace configuration
// used for one Generation attempt. Nil sampling parameters deliberately retain
// the Provider defaults, while zero is a configured value.
// MiniAppScope is the user-selected authority for a single model turn.
type MiniAppScope struct {
	Instance string   `json:"instance"`
	Release  string   `json:"release"`
	Revision int64    `json:"revision"`
	Actions  []string `json:"actions"`
}

type GenerationConfigurationSnapshot struct {
	MiniApp      *MiniAppScope     `json:"mini_app,omitempty"`
	SystemPrompt string            `json:"system_prompt"`
	WebSearch    *websearch.Policy `json:"web_search,omitempty"`
	GenerationParameters
}

type ActiveModelTarget struct {
	ProviderID string `json:"provider_id"`
	ModelID    string `json:"model_id"`
}

type Conversation struct {
	Kind               string    `json:"kind"`
	ProjectID          string    `json:"project_id,omitempty"`
	MembershipRevision int64     `json:"membership_revision"`
	ProjectRevision    int64     `json:"project_revision"`
	DebateID           string    `json:"debate_id,omitempty"`
	DebateStatus       string    `json:"debate_status,omitempty"`
	DebateRound        int       `json:"debate_round,omitempty"`
	ID                 string    `json:"id"`
	Title              string    `json:"title"`
	Pinned             bool      `json:"pinned"`
	Archived           bool      `json:"archived"`
	CreatedAt          time.Time `json:"created_at"`
	UpdatedAt          time.Time `json:"updated_at"`
}

type Message struct {
	WebSources        []documents.Snapshot `json:"web_sources,omitempty"`
	Reasoning         string               `json:"reasoning,omitempty"`
	ID                string               `json:"id"`
	GenerationBatchID string               `json:"generation_batch_id,omitempty"`
	ConversationID    string               `json:"conversation_id"`
	Role              string               `json:"role"`
	Body              string               `json:"body"`
	ProviderSnapshot  *ProviderSnapshot    `json:"provider_snapshot,omitempty"`
	CreatedAt         time.Time            `json:"created_at"`
}

type MessageInput struct {
	Role string `json:"role"`
	Body string `json:"body"`
}

type ConversationBranch struct {
	SourceConversationID string `json:"source_conversation_id"`
	SourceBatchID        string `json:"source_batch_id"`
	SourceTitle          string `json:"source_title"`
}

type ConversationView struct {
	HistoryTotal      int                 `json:"history_total,omitempty"`
	HistoryIndex      []HistoryEntry      `json:"history_index,omitempty"`
	HistoryBatchCount *int                `json:"history_batch_count,omitempty"`
	Branch            *ConversationBranch `json:"branch,omitempty"`
	Conversation
	Messages              []Message         `json:"messages"`
	ActiveGeneration      *Generation       `json:"active_generation,omitempty"`
	ActiveGenerationBatch *GenerationBatch  `json:"active_generation_batch,omitempty"`
	GenerationBatches     []GenerationBatch `json:"generation_batches"`
}

type ProviderSnapshot struct {
	LocalModel        *provider.ModelArtifact `json:"local_model,omitempty"`
	ProviderKind      string                  `json:"provider_kind,omitempty"`
	ProviderID        string                  `json:"provider_id"`
	ProviderName      string                  `json:"provider_name"`
	ModelID           string                  `json:"model_id"`
	RuntimeLocation   string                  `json:"runtime_location"`
	Destination       string                  `json:"destination"`
	TransportSecurity string                  `json:"transport_security"`
	PrivacyNotice     string                  `json:"privacy_notice"`
	PrivacyMode       string                  `json:"privacy_mode,omitempty"`
}

func (snapshot ProviderSnapshot) IsNearAI() bool {
	if snapshot.ProviderKind != "" {
		return snapshot.ProviderKind == "nearai"
	}
	return snapshot.RuntimeLocation == "NearAI cloud" ||
		(snapshot.ProviderID == "nearai" && snapshot.RuntimeLocation == "")
}

type GenerationState string

const (
	GenerationPending              GenerationState = "pending"
	GenerationVerifyingEnvironment GenerationState = "verifying_environment"
	GenerationStreaming            GenerationState = "streaming"
	GenerationVerifyingResponse    GenerationState = "verifying_response"
	GenerationCompleted            GenerationState = "completed"
	GenerationStopped              GenerationState = "stopped"
	GenerationFailed               GenerationState = "failed"
)

type VerificationStatus string

const (
	VerificationPending     VerificationStatus = "pending"
	VerificationModel       VerificationStatus = "verified_model"
	VerificationGateway     VerificationStatus = "verified_gateway"
	VerificationFailed      VerificationStatus = "failed"
	VerificationUnsupported VerificationStatus = "unsupported"
)

// GenerationVerification is the immutable, user-displayable result for one
// secure attempt. Signature material is kept as a summary; raw attestation
// evidence is retained for audit display while the browser performs verification.
type VerificationLaneStatus string

const (
	VerificationLanePending  VerificationLaneStatus = "pending"
	VerificationLaneVerified VerificationLaneStatus = "verified"
	VerificationLaneFailed   VerificationLaneStatus = "failed"
)

type VerificationLanes struct {
	Gateway  VerificationLaneStatus `json:"gateway"`
	Model    VerificationLaneStatus `json:"model,omitempty"`
	Response VerificationLaneStatus `json:"response"`
}

type GenerationVerification struct {
	CompletionID     string                `json:"completion_id,omitempty"`
	Status           VerificationStatus    `json:"status"`
	VerifiedAt       *time.Time            `json:"verified_at,omitempty"`
	SignatureKind    string                `json:"signature_kind,omitempty"`
	SigningAddress   string                `json:"signing_address,omitempty"`
	SigningAlgorithm string                `json:"signing_algorithm,omitempty"`
	SignedMessage    string                `json:"signed_message,omitempty"`
	Signature        string                `json:"signature,omitempty"`
	SignatureDigest  string                `json:"signature_digest,omitempty"`
	EvidenceSummary  string                `json:"evidence_summary,omitempty"`
	FailureCode      string                `json:"failure_code,omitempty"`
	Evidence         *VerificationEvidence `json:"evidence,omitempty"`
	Lanes            *VerificationLanes    `json:"lanes,omitempty"`
}

type VerificationEvidence struct {
	Kind             string                 `json:"kind"`
	SignerAddress    string                 `json:"signer_address,omitempty"`
	SigningAlgorithm string                 `json:"signing_algorithm,omitempty"`
	TCBStatus        string                 `json:"tcb_status,omitempty"`
	AdvisoryIDs      []string               `json:"advisory_ids,omitempty"`
	GPUEvidence      string                 `json:"gpu_evidence,omitempty"`
	TLSBinding       string                 `json:"tls_binding,omitempty"`
	Deployment       map[string]string      `json:"deployment,omitempty"`
	Raw              map[string]interface{} `json:"raw,omitempty"`
	Model            *VerificationEvidence  `json:"model,omitempty"`
	Gateway          *VerificationEvidence  `json:"gateway,omitempty"`
}

type Generation struct {
	WebSearch             *WebSearchInfo                  `json:"web_search,omitempty"`
	Metrics               *GenerationMetrics              `json:"metrics,omitempty"`
	ID                    string                          `json:"id"`
	GenerationBatchID     string                          `json:"generation_batch_id,omitempty"`
	GenerationTargetID    string                          `json:"generation_target_id,omitempty"`
	ConversationID        string                          `json:"conversation_id"`
	ClientRequestID       string                          `json:"client_request_id"`
	UserMessageID         string                          `json:"user_message_id"`
	State                 GenerationState                 `json:"state"`
	Snapshot              ProviderSnapshot                `json:"snapshot"`
	ConfigurationSnapshot GenerationConfigurationSnapshot `json:"configuration_snapshot"`
	Verification          GenerationVerification          `json:"verification"`
	AssistantMessageID    string                          `json:"assistant_message_id,omitempty"`
	ErrorCode             string                          `json:"error_code,omitempty"`
	ErrorMessage          string                          `json:"error_message,omitempty"`
	CreatedAt             time.Time                       `json:"created_at"`
	UpdatedAt             time.Time                       `json:"updated_at"`
}

type GenerationBatchState string

const (
	GenerationBatchPending             GenerationBatchState = "pending"
	GenerationBatchStreaming           GenerationBatchState = "streaming"
	GenerationBatchCompleted           GenerationBatchState = "completed"
	GenerationBatchCompletedWithErrors GenerationBatchState = "completed_with_errors"
	GenerationBatchStopped             GenerationBatchState = "stopped"
	GenerationBatchFailed              GenerationBatchState = "failed"
)

type GenerationBatch struct {
	// InputImages is populated only for provider delivery. Keys identify user messages.
	InputImages     map[string][]string  `json:"-"`
	Interactive     bool                 `json:"interactive"`
	LocalOnly       bool                 `json:"local_only,omitempty"`
	ProjectContext  *ProjectContext      `json:"project_context,omitempty"`
	WebSearch       *websearch.Policy    `json:"web_search,omitempty"`
	ContextItems    []ContextItem        `json:"-"`
	ID              string               `json:"id"`
	ConversationID  string               `json:"conversation_id"`
	ClientRequestID string               `json:"client_request_id"`
	UserMessageID   string               `json:"user_message_id"`
	SubmittedPrompt string               `json:"submitted_prompt,omitempty"`
	InputContent    string               `json:"input_content,omitempty"`
	Attachments     []documents.Snapshot `json:"attachments,omitempty"`
	// Retained for the Batch's original request record and for compatibility with
	// callers that do not have a SettingsStore. A Generation attempt's own
	// ConfigurationSnapshot is authoritative for its prompt and parameters.
	SystemPrompt         string               `json:"-"`
	GenerationParameters GenerationParameters `json:"-"`
	State                GenerationBatchState `json:"state"`
	Targets              []GenerationTarget   `json:"targets"`
	SelectedGenerationID string               `json:"selected_generation_id,omitempty"`
	SelectedAnswer       *SelectedAnswer      `json:"selected_answer,omitempty"`
	ContextSkipped       bool                 `json:"context_skipped,omitempty"`
	ContextFrozen        bool                 `json:"context_frozen,omitempty"`
	CreatedAt            time.Time            `json:"created_at"`
	UpdatedAt            time.Time            `json:"updated_at"`
}

// SelectedAnswer remains identifiable when a Target's latest retry differs.
type SelectedAnswer struct {
	GenerationID       string `json:"generation_id"`
	AssistantMessageID string `json:"assistant_message_id"`
	ProviderName       string `json:"provider_name"`
	ModelID            string `json:"model_id"`
}

type GenerationTarget struct {
	ID         string     `json:"id"`
	BatchID    string     `json:"batch_id"`
	ProviderID string     `json:"provider_id"`
	ModelID    string     `json:"model_id"`
	Position   int        `json:"position"`
	Generation Generation `json:"generation"`
}

type GenerationTargetInput struct {
	GenerationParameters *GenerationParameters
	ProviderID           string
	ModelID              string
	Snapshot             ProviderSnapshot
}

type BeginGenerationBatchInput struct {
	SteeringGenerationID string
	Phone                bool
	AllowImages          bool
	MiniApp              *MiniAppScope
	Interactive          bool
	Card                 *interactive.Submission
	CardFingerprint      string
	LocalOnly            bool
	ExpectedProject      *ProjectExpectation
	WebSearch            *websearch.Policy
	EditOfBatchID        string
	ConversationID       string
	ClientRequestID      string
	Body                 string
	InputContent         string
	Attachments          []documents.Prepared
	SystemPrompt         string
	GenerationParameters GenerationParameters
	Targets              []GenerationTargetInput

	// ContinueAfterUnanswered skips stopped or failed turns from this local
	// client's conversation-scoped request namespace when admitting a new turn.
	ContinueAfterUnanswered bool
}

type BeginGenerationAttemptInput struct {
	TargetID              string
	ClientRequestID       string
	Snapshot              ProviderSnapshot
	ConfigurationSnapshot GenerationConfigurationSnapshot
	Failure               *GenerationAttemptFailure
}

type GenerationAttemptFailure struct {
	Code    string
	Message string
}

type ContextItem struct {
	VisualReplies        bool
	Interactive          bool
	UserMessageID        string
	SelectedGenerationID string
	UserBody             string
	AssistantBody        string
}

type BeginGenerationInput struct {
	ConversationID        string
	ClientRequestID       string
	Body                  string
	Snapshot              ProviderSnapshot
	ConfigurationSnapshot GenerationConfigurationSnapshot
}

type CompleteGenerationInput struct {
	GenerationID string
	Body         string
	Reasoning    string
	Metrics      *GenerationMetrics
}

type SecureGenerationSettlementInput struct {
	GenerationID string
	Body         string
	Reasoning    string
	Verification GenerationVerification
	Metrics      *GenerationMetrics
}

type TerminateGenerationInput struct {
	GenerationID string
	State        GenerationState
	ErrorCode    string
	ErrorMessage string
}

type ProviderProfile struct {
	ID            string    `json:"id"`
	Kind          string    `json:"kind"`
	Name          string    `json:"name"`
	Endpoint      string    `json:"endpoint"`
	ModelID       string    `json:"model_id"`
	AuthMethod    string    `json:"auth_method"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
	CredentialRef string    `json:"-"`
}

func newID() (string, error) {
	var bytes [16]byte
	if _, err := rand.Read(bytes[:]); err != nil {
		return "", err
	}
	bytes[6] = (bytes[6] & 0x0f) | 0x40
	bytes[8] = (bytes[8] & 0x3f) | 0x80
	return fmt.Sprintf("%s-%s-%s-%s-%s", fmt.Sprintf("%x", bytes[0:4]), fmt.Sprintf("%x", bytes[4:6]), fmt.Sprintf("%x", bytes[6:8]), fmt.Sprintf("%x", bytes[8:10]), fmt.Sprintf("%x", bytes[10:16])), nil
}

var _ ChatStore = (*SQLiteStore)(nil)
var _ ProviderStore = (*SQLiteStore)(nil)
var _ SettingsStore = (*SQLiteStore)(nil)
