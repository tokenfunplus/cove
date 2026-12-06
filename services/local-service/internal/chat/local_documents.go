package chat

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io"
	"time"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/localmodels"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/retrieval"
	"github.com/tokenfunplus/cove/services/local-service/internal/speech"
)

func (service *Service) SetLocalModels(models *localmodels.Manager, store retrieval.Store) {
	service.localModels = models
	service.localDocuments = store
	service.retrieval = retrieval.New(store, models)
}
func (service *Service) LocalModels() ([]localmodels.Status, error) {
	if service.localModels == nil && service.speech == nil {
		return nil, errors.New("Local models are unavailable.")
	}
	statuses := []localmodels.Status{}
	if service.localModels != nil {
		statuses = service.localModels.Statuses()
	}
	if service.speech != nil {
		statuses = append(statuses, service.speech.Statuses()...)
	}
	return statuses, nil
}
func (service *Service) ImportPetInst(ctx context.Context, input io.Reader) error {
	if service.localModels == nil {
		return errors.New("Local inference is unavailable.")
	}
	return service.localModels.ImportPetInst(ctx, input)
}

func (service *Service) InstallLocalModel(id string) error {
	if speech.IsModel(id) && service.speech != nil {
		return service.speech.Install(id)
	}
	if service.localModels == nil {
		return errors.New("Local models are unavailable.")
	}
	return service.localModels.Install(id)
}
func (service *Service) CancelLocalModel(ctx context.Context, id string) error {
	if speech.IsModel(id) && service.speech != nil {
		return service.speech.CancelDownload(ctx, id)
	}
	if service.localModels == nil {
		return errors.New("Local models are unavailable.")
	}
	return service.localModels.CancelDownload(ctx, id)
}
func (service *Service) RemoveLocalModel(ctx context.Context, id string) error {
	if speech.IsModel(id) && service.speech != nil {
		return service.speech.Remove(ctx, id)
	}
	if service.localModels == nil {
		return errors.New("Local models are unavailable.")
	}
	if localmodels.IsChatModel(id) {
		service.startMu.Lock()
		defer service.startMu.Unlock()
		if service.HasActiveGenerationBatch() {
			return ErrGenerationInProgress
		}
	}
	model, err := localmodels.Lookup(id)
	if err != nil || model.Role != "embedding" {
		return service.localModels.Remove(ctx, id)
	}
	return service.retrieval.Exclusive(ctx, func() error {
		if err := service.localModels.Remove(ctx, id); err != nil {
			return err
		}
		store, ok := service.localDocuments.(interface {
			ClearModelIndexes(context.Context, string) error
		})
		if !ok {
			return service.localDocuments.ClearLocalIndexes(ctx)
		}
		if err := store.ClearModelIndexes(ctx, model.SHA256); err != nil {
			return err
		}
		service.invalidateLocalModelSources(model.SHA256)
		return nil
	})
}

func (service *Service) invalidateLocalModelSources(hash string) {
	service.webMu.Lock()
	defer service.webMu.Unlock()
	for token, item := range service.webSources {
		if provenance := item.document.Retrieval; provenance != nil && provenance.ModelSHA256 == hash {
			delete(service.webSources, token)
		}
	}
}
func (service *Service) ListLocalDocuments(ctx context.Context) ([]persistence.LocalDocument, error) {
	if service.localDocuments == nil {
		return nil, errors.New("Local documents are unavailable.")
	}
	return service.localDocuments.ListLocalDocuments(ctx)
}
func (service *Service) ImportLocalDocument(ctx context.Context, input documents.Input) error {
	return service.ImportLocalDocumentWithModel(ctx, input, "", false)
}
func (service *Service) ImportLocalDocumentWithModel(ctx context.Context, input documents.Input, model string, scan bool) error {
	if service.retrieval == nil {
		return errors.New("Local documents are unavailable.")
	}
	engine, err := service.retrieval.WithModel(model)
	if err != nil {
		return err
	}
	epoch := service.libraryEpoch.Load()
	return engine.ImportWith(ctx, func() (documents.Prepared, error) {
		if epoch != service.libraryEpoch.Load() {
			return documents.Prepared{}, errors.New("The library was cleared. Add the document again.")
		}
		if scan {
			return service.scanPDF(ctx, input)
		}
		return service.parseAttachment(ctx, input)
	})
}
func (service *Service) ReindexLocalDocument(ctx context.Context, id string) error {
	return service.ReindexLocalDocumentWithModel(ctx, id, "")
}
func (service *Service) ReindexLocalDocumentWithModel(ctx context.Context, id, model string) error {
	if service.retrieval == nil {
		return errors.New("Local documents are unavailable.")
	}
	engine, err := service.retrieval.WithModel(model)
	if err != nil {
		return err
	}
	return engine.Reindex(ctx, id, service.parseAttachment)
}
func (service *Service) DeleteLocalDocument(ctx context.Context, id string) error {
	if service.retrieval == nil {
		return errors.New("Local documents are unavailable.")
	}
	return service.retrieval.Exclusive(ctx, func() error {
		if err := service.localDocuments.DeleteLocalDocument(ctx, id); err != nil {
			return err
		}
		service.invalidateLocalSources(id)
		return nil
	})
}
func (service *Service) SearchLocalDocuments(ctx context.Context, ids []string, query string, minimum ...float64) (retrieval.Results, error) {
	cutoff := 0.0
	if len(minimum) > 0 {
		cutoff = minimum[0]
	}
	return service.SearchLocalDocumentsWithModel(ctx, ids, query, cutoff, "")
}
func (service *Service) SearchLocalDocumentsWithModel(ctx context.Context, ids []string, query string, minimum float64, model string) (retrieval.Results, error) {
	if service.retrieval == nil {
		return retrieval.Results{}, errors.New("Local documents are unavailable.")
	}
	engine, err := service.retrieval.WithModel(model)
	if err != nil {
		return retrieval.Results{}, err
	}
	return engine.SearchAbove(ctx, ids, query, minimum)
}
func (service *Service) PrepareLocalSources(ctx context.Context, owner string, selections []retrieval.Selection) ([]PreparedWebSource, error) {
	return service.PrepareLocalSourcesWithModel(ctx, owner, selections, "")
}
func (service *Service) PrepareLocalSourcesWithModel(ctx context.Context, owner string, selections []retrieval.Selection, model string) ([]PreparedWebSource, error) {
	if service.retrieval == nil {
		return nil, errors.New("Local documents are unavailable.")
	}
	engine, err := service.retrieval.WithModel(model)
	if err != nil {
		return nil, err
	}
	return service.prepareRetrievalSources(ctx, owner, selections, engine, "")
}

func (service *Service) prepareRetrievalSources(ctx context.Context, owner string, selections []retrieval.Selection, search *retrieval.Service, projectID string) ([]PreparedWebSource, error) {
	if search == nil || owner == "" {
		return nil, errors.New("Local documents are unavailable.")
	}
	result := []PreparedWebSource{}
	err := search.Selected(ctx, selections, func(sources []documents.Prepared) error {
		var characters int
		for _, source := range sources {
			characters += source.Characters
		}
		if characters > documents.MaxSourceCharacters {
			return documents.ErrContextLimit
		}
		service.webMu.Lock()
		defer service.webMu.Unlock()
		if err := ctx.Err(); err != nil {
			return err
		}
		service.expireWebSources()
		if len(service.webSources)+len(sources) > maxPreparedWebSources {
			return errors.New("Too many source previews are open. Remove unused sources and try again.")
		}
		tokens := make([]string, len(sources))
		for i := range sources {
			var random [32]byte
			if _, err := rand.Read(random[:]); err != nil {
				return err
			}
			tokens[i] = hex.EncodeToString(random[:])
		}
		expires := time.Now().Add(webSourceTTL)
		for i, source := range sources {
			if source.Retrieval != nil {
				source.Retrieval.ProjectID = projectID
			}
			service.webSources[tokens[i]] = preparedWebSource{owner: owner, expires: expires, document: source}
			result = append(result, PreparedWebSource{SourceToken: tokens[i], ExpiresAt: expires.UTC().Format(time.RFC3339), Snapshot: source.Snapshot})
		}
		return nil
	})
	return result, err
}
func (service *Service) invalidateLocalSources(id string) {
	service.webMu.Lock()
	defer service.webMu.Unlock()
	for token, item := range service.webSources {
		if item.document.Retrieval != nil && (id == "" || item.document.Retrieval.ProjectID == "" && item.document.ID == id) {
			delete(service.webSources, token)
		}
	}
}

func (service *Service) GenerateLocalImage(ctx context.Context, modelID, prompt string) ([]byte, error) {
	if service.localModels == nil {
		return nil, errors.New("Local image generation is unavailable.")
	}
	return service.localModels.GenerateImage(ctx, modelID, prompt)
}
