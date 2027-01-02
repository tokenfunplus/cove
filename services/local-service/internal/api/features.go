package api

import (
	"context"

	"github.com/tokenfunplus/cove/services/local-service/internal/chat"
	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/miniapps"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/retrieval"
	"github.com/tokenfunplus/cove/services/local-service/internal/speech"
)

// Features declares the dependencies of optional route groups. Hosts with a
// subset of these features can provide just the corresponding interfaces.
type Features struct {
	Projects         chat.ProjectChat
	ProjectDocuments projectLocalChat
	Search           persistence.FilteredConversationSearcher
	Debates          chat.Debates
	Cards            cardService
	Temporary        interface {
		TemporaryChat(context.Context, string, []string) (string, error)
	}
	Prediction interface {
		PredictFollowUp(context.Context, string, string, chat.PredictionRequest) chat.Prediction
	}
	Suggestions interface {
		ClearIntentCorrections(ctx context.Context, scope chat.SuggestionScope) error
		CorrectIntent(ctx context.Context, scope chat.SuggestionScope, example persistence.IntentCorrection) error
		DeleteMemory(ctx context.Context, scope chat.SuggestionScope, id string, revision int64) error
		DeleteSkill(ctx context.Context, scope chat.SuggestionScope, id string, revision int64) error
		InspectSuggestions(ctx context.Context, scope chat.SuggestionScope, query string, semantic bool) (chat.LocalSuggestions, error)
		ListSkills(ctx context.Context, scope chat.SuggestionScope) ([]persistence.PersonalSkill, error)
		PrepareLocalTaskModel(ctx context.Context, modelID string) bool
		PrepareMemory(ctx context.Context, scope chat.SuggestionScope, owner, id string, revision int64) (chat.PreparedWebSource, error)
		Recall(ctx context.Context, scope chat.SuggestionScope, terms []string) (chat.RecallResult, error)
		SaveMemory(ctx context.Context, scope chat.SuggestionScope, in persistence.Memory) (persistence.Memory, error)
		SaveSkill(ctx context.Context, scope chat.SuggestionScope, skill persistence.PersonalSkill) (persistence.PersonalSkill, error)
		SuggestInline(ctx context.Context, scope chat.SuggestionScope, query string, automatic, extraction bool) (chat.InlineSuggestions, error)
		TransformLocal(ctx context.Context, modelID, instruction, source string) (string, error)
	}

	ModelManagement modelManagement
	LocalDocuments  localDocuments
	ModelCatalog    interface {
		LocalModels() ([]localmodels.Status, error)
	}
	Timing interface {
		WordTimingLocales(context.Context) []string
	}
	Downloads launcherModelTasks
	Files     localFileProcessor
	Tools     localToolRunner
	LocalText interface {
		StreamLocalText(context.Context, string, string, func(string, bool) error) error
	}
	Vision interface {
		RecognizeLocalImage(context.Context, string, string, []byte) (string, error)
	}
	Images interface {
		GenerateLocalImage(context.Context, string, string) ([]byte, error)
	}
	DesktopSearch interface {
		SearchDesktopDocument(context.Context, string, documents.Input, string) (retrieval.Results, error)
	}
	DesktopSpeech interface {
		SynthesizeDesktopSpeech(context.Context, string, string, string, string) ([]byte, error)
	}

	Speech          speechChat
	SpeechProviders interface {
		ConnectSpeech(context.Context, string, string, bool) ([]speech.Voice, error)
		DeleteSpeechKey(context.Context, string) error
	}
	Diagnostics interface {
		DiagnoseSpeech(context.Context, string) (speech.Diagnostic, error)
	}
	Languages interface {
		JapaneseSpeechAvailable(context.Context) bool
	}
	Reader interface {
		BrowserSpeechOptions(context.Context) (speech.BrowserOptions, error)
		ReadBrowserCloud(context.Context, string, string, speech.BrowserChoice) ([]byte, float64, error)
		ReadBrowserText(context.Context, string, string) ([]byte, error)
	}
	BrowserSpeech interface {
		FinishBrowserAppSpeech(context.Context, string, string, string) ([]byte, error)
		StartBrowserAppSpeech(context.Context, string, string, speech.Request) (speech.JobStatus, error)
	}
	BrowserTools interface {
		BrowserTool(context.Context, string, string) (string, error)
	}
	Webpage interface {
		ReadAppWebpage(context.Context, string) (chat.AppWebpage, error)
	}

	AppModel  miniapps.ModelExecutor
	AppSearch interface {
		SearchLocalDocuments(context.Context, []string, string, ...float64) (retrieval.Results, error)
	}
	AppSpeech appSpeechService
	AppTurns  interface {
		BrowserAppTurn(context.Context, string) (chat.BrowserAppTurn, error)
	}
	AppSettlement interface {
		AcknowledgeAppBrowserSettlement(ctx context.Context, instance, id, owner string, input chat.DebateBrowserResult) (bool, error)
		ClaimAppBrowser(instance, id, owner, claim string) (chat.BrowserAppContext, error)
		ProgressAppBrowser(instance, id, owner, claim, phase string) error
		SettleAppBrowser(ctx context.Context, instance, id, owner string, input chat.DebateBrowserResult) error
	}
	TaskSaves interface {
		DiscardAppTaskResult(context.Context, string, string) error
		ProjectAppTask(string, persistence.AppTask) persistence.AppTask
		RetryAppTaskSave(context.Context, string, string) error
	}
}

// FeaturesFor checks every default route binding at compile time. No handler
// needs to discover capabilities on the generation service during a request.
func FeaturesFor(host *chat.Service) Features {
	return Features{
		Projects:         host,
		ProjectDocuments: host,
		Search:           host,
		Debates:          host,
		Cards:            host,
		Temporary:        host,
		Prediction:       host,
		Suggestions:      host,
		ModelManagement:  host,
		LocalDocuments:   host,
		ModelCatalog:     host,
		Timing:           host,
		Downloads:        host,
		Files:            host,
		Tools:            host,
		LocalText:        host,
		Vision:           host,
		Images:           host,
		DesktopSearch:    host,
		DesktopSpeech:    host,
		Speech:           host,
		SpeechProviders:  host,
		Diagnostics:      host,
		Languages:        host,
		Reader:           host,
		BrowserSpeech:    host,
		BrowserTools:     host,
		Webpage:          host,
		AppModel:         host,
		AppSearch:        host,
		AppSpeech:        host,
		AppTurns:         host,
		AppSettlement:    host,
		TaskSaves:        host,
	}
}
