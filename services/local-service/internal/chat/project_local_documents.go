package chat

import (
	"context"
	"database/sql"
	"errors"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/retrieval"
)

func (service *Service) projectLibrary(id string) (*persistence.ProjectLibrary, error) {
	store, ok := service.localDocuments.(interface {
		ProjectLibrary(string) *persistence.ProjectLibrary
	})
	if !ok || service.retrieval == nil || id == "" {
		return nil, errors.New("Project document search is unavailable.")
	}
	return store.ProjectLibrary(id), nil
}

func (service *Service) ListProjectDocuments(ctx context.Context, id string) ([]persistence.LocalDocument, error) {
	library, err := service.projectLibrary(id)
	if err != nil {
		return nil, err
	}
	return library.ListLocalDocuments(ctx)
}

func (service *Service) ReindexProjectDocumentWithModel(ctx context.Context, project, id, model string) error {
	library, err := service.projectLibrary(project)
	if err != nil {
		return err
	}
	return service.retrieval.Exclusive(ctx, func() error {
		engine, err := service.retrieval.WithStore(library).WithModel(model)
		if err != nil {
			return err
		}
		return engine.Reindex(ctx, id, service.parseAttachment)
	})
}

func (service *Service) SearchProjectDocumentsWithModel(ctx context.Context, project string, ids []string, query string, minimum float64, model string, rerank bool) (retrieval.Results, error) {
	library, err := service.projectLibrary(project)
	if err != nil {
		return retrieval.Results{}, err
	}
	var result retrieval.Results
	err = service.retrieval.Exclusive(ctx, func() error {
		if len(ids) == 0 || len(ids) > 4 {
			return errors.New("Select one to four project materials.")
		}
		engine, err := service.retrieval.WithStore(library).WithModel(model)
		if err != nil {
			return err
		}
		for _, id := range ids {
			needsReindex, e := library.NeedsLocalReindex(ctx, id, engine.ModelHash(), retrieval.IndexVersion)
			if e != nil {
				return e
			}
			if needsReindex {
				if e = engine.Reindex(ctx, id, service.parseAttachment); e != nil {
					return e
				}
			}
		}
		var e error
		result, e = engine.SearchRanked(ctx, ids, query, minimum, rerank)
		return e
	})
	return result, err
}

func (service *Service) SearchProjectDocuments(ctx context.Context, project string, ids []string, query string, minimum ...float64) (retrieval.Results, error) {
	cutoff := 0.0
	if len(minimum) > 0 {
		cutoff = minimum[0]
	}
	return service.SearchProjectDocumentsWithModel(ctx, project, ids, query, cutoff, "", false)
}

func (service *Service) PrepareProjectSources(ctx context.Context, project, owner string, selections []retrieval.Selection) ([]PreparedWebSource, error) {
	return service.PrepareProjectSourcesWithModel(ctx, project, owner, selections, "")
}

func (service *Service) PrepareProjectSourcesWithModel(ctx context.Context, project, owner string, selections []retrieval.Selection, model string) ([]PreparedWebSource, error) {
	library, err := service.projectLibrary(project)
	if err != nil {
		return nil, err
	}
	var result []PreparedWebSource
	err = service.retrieval.Exclusive(ctx, func() error {
		engine, err := service.retrieval.WithStore(library).WithModel(model)
		if err != nil {
			return err
		}
		var e error
		result, e = service.prepareRetrievalSources(ctx, owner, selections, engine, project)
		return e
	})
	return result, err
}

func (service *Service) SetProjectSourceUsage(ctx context.Context, project, source string, revision int64, usage string) (persistence.Project, error) {
	store, ok := service.store.(interface {
		SetProjectSourceUsage(context.Context, string, string, int64, string) (persistence.Project, error)
	})
	if !ok {
		return persistence.Project{}, errors.New("Project materials are unavailable.")
	}
	var result persistence.Project
	change := func() error {
		snapshot, e := service.projectSourceSnapshot(ctx, project, source)
		if e != nil {
			return e
		}
		result, e = store.SetProjectSourceUsage(ctx, project, source, revision, usage)
		if result.ID != "" {
			service.invalidateProjectSource(project, snapshot)
		}
		return e
	}
	var err error
	if service.retrieval != nil {
		err = service.retrieval.Exclusive(ctx, change)
	} else {
		err = change()
	}
	return service.projectWithPolicy(result, err)
}

// Source row identities and original snapshot identities are intentionally distinct.
func (service *Service) projectSourceSnapshot(ctx context.Context, project, source string) (string, error) {
	store, err := service.projectStore()
	if err != nil {
		return "", err
	}
	value, err := store.GetProject(ctx, project)
	if err != nil {
		return "", err
	}
	for _, item := range value.Sources {
		if item.ID == source {
			return item.Snapshot.ID, nil
		}
	}
	return "", sql.ErrNoRows
}
func (service *Service) invalidateProjectSource(project, snapshot string) {
	service.webMu.Lock()
	defer service.webMu.Unlock()
	for token, item := range service.webSources {
		if r := item.document.Retrieval; r != nil && r.ProjectID == project && item.document.ID == snapshot {
			delete(service.webSources, token)
		}
	}
}
