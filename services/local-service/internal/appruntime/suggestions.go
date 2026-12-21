package appruntime

import (
	"context"

	"github.com/tokenfunplus/cove/services/local-service/internal/intent"
)

// SuggestionApps reads manifest metadata only. It never loads an App guide,
// opens the instance database, or forwards the draft to App code.
func (s *Service) SuggestionApps(ctx context.Context) []intent.Candidate {
	var result []intent.Candidate
	for _, row := range s.Store.List() {
		if ctx.Err() != nil {
			break
		}
		if !row.Enabled {
			continue
		}
		release, err := s.Store.Release(row.ReleaseID)
		var manifest Manifest
		if err != nil || decodeStrict(release.Manifest, &manifest) != nil {
			continue
		}
		examples := []string{manifest.Name, manifest.App}
		app := intent.Candidate{
			Kind: intent.App, ID: row.ID, Name: row.Name,
			Description: manifest.Description, Examples: examples,
		}
		if manifest.Views != nil {
			app.SuggestFor = manifest.Views.SuggestFor
		}
		for _, action := range manifest.Actions {
			app.Actions = append(app.Actions, action.Name)
			app.Examples = append(app.Examples, action.Description)
		}
		result = append(result, app)
	}
	return result
}
