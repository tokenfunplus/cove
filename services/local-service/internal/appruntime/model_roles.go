package appruntime

import (
	"errors"
	"strings"

	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
	"github.com/tokenfunplus/cove/services/local-service/internal/speech"
)

func validateModelRoles(roles []persistence.BrowserModelRole) error {
	seen := make(map[string]bool, len(roles))
	for _, role := range roles {
		if !identifier.MatchString(role.ID) || seen[role.ID] {
			return errors.New("each model role needs a unique lowercase ID starting with a letter")
		}
		seen[role.ID] = true
		if (role.ProviderID == "") != (role.ModelID == "") || strings.TrimSpace(role.ProviderID) != role.ProviderID || strings.TrimSpace(role.ModelID) != role.ModelID {
			return errors.New("choose both a provider and a model or use the app default")
		}
		if role.VoiceID == "" && role.SpeechModelID == "" {
			continue
		}
		model, err := speech.Lookup(role.SpeechModelID)
		if err != nil {
			return err
		}
		if role.VoiceID != "" {
			if _, ok := model.Voice(role.VoiceID); !ok {
				return errors.New("choose a voice available for this speech model")
			}
		}
	}
	return nil
}
