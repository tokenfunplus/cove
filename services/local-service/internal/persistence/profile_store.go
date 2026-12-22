package persistence

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
)

func (store *SQLiteStore) ListProviderProfiles(ctx context.Context) ([]ProviderProfile, error) {
	rows, err := store.db.QueryContext(ctx, `SELECT id, kind, name, endpoint, model_id, auth_method, created_at, updated_at, credential_ref FROM provider_profiles ORDER BY updated_at DESC, id ASC`)
	if err != nil {
		return nil, fmt.Errorf("list provider profiles: %w", err)
	}
	defer rows.Close()
	profiles := make([]ProviderProfile, 0)
	for rows.Next() {
		profile, err := scanProviderProfile(rows)
		if err != nil {
			return nil, fmt.Errorf("scan provider profile: %w", err)
		}
		profiles = append(profiles, profile)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate provider profiles: %w", err)
	}
	return profiles, nil
}

func (store *SQLiteStore) GetProviderProfile(ctx context.Context, id string) (ProviderProfile, error) {
	row := store.db.QueryRowContext(ctx, `SELECT id, kind, name, endpoint, model_id, auth_method, created_at, updated_at, credential_ref FROM provider_profiles WHERE id = ?`, id)
	profile, err := scanProviderProfile(row)
	if errors.Is(err, sql.ErrNoRows) {
		return ProviderProfile{}, fmt.Errorf("provider profile %q: %w", id, sql.ErrNoRows)
	}
	if err != nil {
		return ProviderProfile{}, fmt.Errorf("get provider profile: %w", err)
	}
	return profile, nil
}

var ErrProviderProfileChanged = errors.New("provider profile changed")

func (store *SQLiteStore) UpsertProviderProfile(ctx context.Context, profile ProviderProfile, expected ...time.Time) error {
	if strings.TrimSpace(profile.ID) == "" || strings.TrimSpace(profile.Kind) == "" || strings.TrimSpace(profile.Endpoint) == "" || strings.TrimSpace(profile.AuthMethod) == "" {
		return errors.New("provider profile identity and connection settings are required")
	}
	profile.Name = strings.TrimSpace(profile.Name)
	if profile.Name == "" {
		return errors.New("provider profile name is required")
	}
	now := time.Now().UTC()
	if profile.CreatedAt.IsZero() {
		profile.CreatedAt = now
	}
	if len(expected) != 0 && !now.After(expected[0]) {
		now = expected[0].Add(time.Nanosecond)
	}
	var revision any
	if len(expected) != 0 {
		revision = int64(0)
		if !expected[0].IsZero() {
			revision = expected[0].UnixNano()
		}
	}
	result, err := store.db.ExecContext(ctx, `
INSERT INTO provider_profiles (id, kind, name, endpoint, model_id, auth_method, created_at, updated_at, credential_ref)
SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
WHERE ? IS NULL OR ? = 0 OR EXISTS (SELECT 1 FROM provider_profiles WHERE id = ? AND updated_at = ?)
ON CONFLICT(id) DO UPDATE SET kind=excluded.kind, name=excluded.name, endpoint=excluded.endpoint, model_id=excluded.model_id, auth_method=excluded.auth_method, updated_at=excluded.updated_at, credential_ref=excluded.credential_ref
WHERE ? IS NULL OR provider_profiles.updated_at = ?`,
		profile.ID, profile.Kind, profile.Name, profile.Endpoint, profile.ModelID, profile.AuthMethod, profile.CreatedAt.UTC().UnixNano(), now.UnixNano(), profile.CredentialRef,
		revision, revision, profile.ID, revision, revision, revision)
	if err != nil {
		return fmt.Errorf("save provider profile: %w", err)
	}
	if count, err := result.RowsAffected(); err != nil {
		return fmt.Errorf("check saved provider profile: %w", err)
	} else if count != 1 {
		return ErrProviderProfileChanged
	}
	return nil
}

func (store *SQLiteStore) DeleteProviderProfile(ctx context.Context, id string, expected ...time.Time) error {
	var revision any
	if len(expected) != 0 {
		revision = expected[0].UnixNano()
	}
	result, err := store.db.ExecContext(ctx, `DELETE FROM provider_profiles WHERE id = ? AND (? IS NULL OR updated_at = ?)`, id, revision, revision)
	if err != nil {
		return fmt.Errorf("delete provider profile: %w", err)
	}
	if count, err := result.RowsAffected(); err != nil {
		return fmt.Errorf("check deleted provider profile: %w", err)
	} else if count == 0 {
		if revision != nil {
			return ErrProviderProfileChanged
		}
		return fmt.Errorf("provider profile %q: %w", id, sql.ErrNoRows)
	}
	return nil
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanProviderProfile(row rowScanner) (ProviderProfile, error) {
	var profile ProviderProfile
	var createdAt, updatedAt int64
	if err := row.Scan(&profile.ID, &profile.Kind, &profile.Name, &profile.Endpoint, &profile.ModelID, &profile.AuthMethod, &createdAt, &updatedAt, &profile.CredentialRef); err != nil {
		return ProviderProfile{}, err
	}
	profile.CreatedAt = time.Unix(0, createdAt).UTC()
	profile.UpdatedAt = time.Unix(0, updatedAt).UTC()
	return profile, nil
}
