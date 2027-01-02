package persistence

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"unicode/utf8"
)

func (store *SQLiteStore) GetSettings(ctx context.Context) (Settings, error) {
	return readSettings(ctx, store.db)
}

// EditSettings reads, checks and publishes a patch in one transaction, including
// the readback of normalized targets. Only UpdateSettings accepts legacy columns.
func (store *SQLiteStore) EditSettings(ctx context.Context, change func(*Settings) error) (Settings, error) {
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return Settings{}, err
	}
	defer tx.Rollback()
	current, err := readSettings(ctx, tx)
	if err != nil {
		return Settings{}, err
	}
	if err = change(&current); err != nil {
		return Settings{}, err
	}
	current.ActiveProviderID, current.ActiveModelID = "", ""
	if err = writeSettings(ctx, tx, current); err != nil {
		return Settings{}, err
	}
	saved, err := readSettings(ctx, tx)
	if err != nil {
		return Settings{}, err
	}
	if err = tx.Commit(); err != nil {
		return Settings{}, err
	}
	return saved, nil
}

func readSettings(ctx context.Context, db interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}) (Settings, error) {
	var settings Settings
	var activeModelSet string
	var temperature, topP sql.NullFloat64
	var maxTokens sql.NullInt64
	if err := db.QueryRowContext(ctx, `SELECT theme, locale, system_prompt, temperature, top_p, max_tokens, active_provider_id, active_model_id, active_model_set FROM app_settings WHERE id = 1`).Scan(&settings.Theme, &settings.Locale, &settings.SystemPrompt, &temperature, &topP, &maxTokens, &settings.ActiveProviderID, &settings.ActiveModelID, &activeModelSet); err != nil {
		return Settings{}, fmt.Errorf("get workspace settings: %w", err)
	}
	if temperature.Valid {
		settings.Temperature = &temperature.Float64
	}
	if topP.Valid {
		settings.TopP = &topP.Float64
	}
	if maxTokens.Valid {
		value := int(maxTokens.Int64)
		settings.MaxTokens = &value
	}
	if err := json.Unmarshal([]byte(activeModelSet), &settings.ActiveModelSet); err != nil {
		return Settings{}, fmt.Errorf("decode workspace active model set: %w", err)
	}
	return settings, nil
}

func (store *SQLiteStore) UpdateSettings(ctx context.Context, settings Settings) error {
	return writeSettings(ctx, store.db, settings)
}

var ErrInvalidSettings = errors.New("invalid workspace settings")

func writeSettings(ctx context.Context, db interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}, settings Settings) error {
	if !validTheme(settings.Theme) || !validLocale(settings.Locale) {
		return fmt.Errorf("%w: invalid theme or locale", ErrInvalidSettings)
	}
	if utf8.RuneCountInString(settings.SystemPrompt) > 8192 {
		return fmt.Errorf("%w: system prompt exceeds 8192 Unicode characters", ErrInvalidSettings)
	}
	if err := validateGenerationParameters(settings.GenerationParameters); err != nil {
		return fmt.Errorf("%w: %w", ErrInvalidSettings, err)
	}
	activeModelSet, err := normalizeActiveModelSet(settings.ActiveModelSet)
	if err != nil {
		return fmt.Errorf("%w: %w", ErrInvalidSettings, err)
	}
	if len(activeModelSet) == 0 && (strings.TrimSpace(settings.ActiveProviderID) != "" || strings.TrimSpace(settings.ActiveModelID) != "") {
		legacy := []ActiveModelTarget{{ProviderID: strings.TrimSpace(settings.ActiveProviderID), ModelID: strings.TrimSpace(settings.ActiveModelID)}}
		activeModelSet, err = normalizeActiveModelSet(legacy)
		if err != nil {
			return fmt.Errorf("%w: %w", ErrInvalidSettings, err)
		}
	}
	encodedSet, err := json.Marshal(activeModelSet)
	if err != nil {
		return fmt.Errorf("encode workspace active model set: %w", err)
	}
	activeProviderID, activeModelID := "", ""
	if len(activeModelSet) > 0 {
		activeProviderID = activeModelSet[0].ProviderID
		activeModelID = activeModelSet[0].ModelID
	}
	if _, err := db.ExecContext(ctx, `UPDATE app_settings SET theme = ?, locale = ?, system_prompt = ?, temperature = ?, top_p = ?, max_tokens = ?, active_provider_id = ?, active_model_id = ?, active_model_set = ? WHERE id = 1`, settings.Theme, settings.Locale, settings.SystemPrompt, settings.Temperature, settings.TopP, settings.MaxTokens, activeProviderID, activeModelID, string(encodedSet)); err != nil {
		return fmt.Errorf("update workspace settings: %w", err)
	}
	return nil
}

func validateGenerationParameters(parameters GenerationParameters) error {
	if parameters.Temperature != nil && (math.IsNaN(*parameters.Temperature) || math.IsInf(*parameters.Temperature, 0) || *parameters.Temperature < 0 || *parameters.Temperature > 2) {
		return errors.New("workspace temperature must be between 0 and 2")
	}
	if parameters.TopP != nil && (math.IsNaN(*parameters.TopP) || math.IsInf(*parameters.TopP, 0) || *parameters.TopP < 0 || *parameters.TopP > 1) {
		return errors.New("workspace top_p must be between 0 and 1")
	}
	if parameters.MaxTokens != nil && *parameters.MaxTokens < 1 {
		return errors.New("workspace max_tokens must be at least 1")
	}
	return nil
}

func validateGenerationConfigurationSnapshot(snapshot GenerationConfigurationSnapshot) error {
	if utf8.RuneCountInString(snapshot.SystemPrompt) > 32768 {
		return errors.New("captured system prompt exceeds 32768 characters")
	}
	return validateGenerationParameters(snapshot.GenerationParameters)
}

func normalizeActiveModelSet(values []ActiveModelTarget) ([]ActiveModelTarget, error) {
	if len(values) > 4 {
		return nil, errors.New("workspace active model set cannot contain more than four targets")
	}
	if len(values) == 0 {
		return []ActiveModelTarget{}, nil
	}
	normalized := make([]ActiveModelTarget, 0, len(values))
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		value.ProviderID = strings.TrimSpace(value.ProviderID)
		value.ModelID = strings.TrimSpace(value.ModelID)
		if value.ProviderID == "" || value.ModelID == "" {
			return nil, errors.New("each active model target requires a provider and model")
		}
		key := value.ProviderID + "\x00" + value.ModelID
		if _, exists := seen[key]; exists {
			return nil, errors.New("workspace active model set cannot contain duplicate targets")
		}
		seen[key] = struct{}{}
		normalized = append(normalized, value)
	}
	return normalized, nil
}

func validTheme(theme string) bool {
	return theme == "system" || theme == "light" || theme == "dark"
}

func validLocale(locale string) bool {
	return locale == "system" || locale == "en" || locale == "zh" || locale == "ja"
}
