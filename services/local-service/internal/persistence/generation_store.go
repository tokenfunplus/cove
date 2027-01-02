package persistence

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

func (store *SQLiteStore) BeginGeneration(ctx context.Context, input BeginGenerationInput) (Generation, error) {
	input.ClientRequestID = strings.TrimSpace(input.ClientRequestID)
	if input.ConversationID == "" || input.ClientRequestID == "" || strings.TrimSpace(input.Body) == "" {
		return Generation{}, errors.New("generation conversation, client request ID, and body are required")
	}
	if err := validateGenerationConfigurationSnapshot(input.ConfigurationSnapshot); err != nil {
		return Generation{}, err
	}
	snapshot, err := json.Marshal(input.Snapshot)
	if err != nil {
		return Generation{}, fmt.Errorf("encode provider snapshot: %w", err)
	}
	id, err := newID()
	if err != nil {
		return Generation{}, fmt.Errorf("create generation ID: %w", err)
	}
	messageID, err := newID()
	if err != nil {
		return Generation{}, fmt.Errorf("create user message ID: %w", err)
	}
	now := time.Now().UTC()
	generation := Generation{
		ID: id, ConversationID: input.ConversationID, ClientRequestID: input.ClientRequestID,
		State: GenerationPending, Snapshot: input.Snapshot, ConfigurationSnapshot: input.ConfigurationSnapshot, CreatedAt: now, UpdatedAt: now,
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return Generation{}, fmt.Errorf("begin generation transaction: %w", err)
	}
	defer tx.Rollback()
	if existing, err := getGenerationTx(ctx, tx, input.ClientRequestID); err == nil {
		return existing, nil
	} else if !errors.Is(err, sql.ErrNoRows) {
		return Generation{}, err
	}
	var exists int
	if err := tx.QueryRowContext(ctx, `SELECT 1 FROM conversations WHERE id = ?`, input.ConversationID).Scan(&exists); errors.Is(err, sql.ErrNoRows) {
		return Generation{}, fmt.Errorf("conversation %q: %w", input.ConversationID, sql.ErrNoRows)
	} else if err != nil {
		return Generation{}, fmt.Errorf("check generation conversation: %w", err)
	}
	if err := deriveConversationTitle(ctx, tx, input.ConversationID, input.Body); err != nil {
		return Generation{}, err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO messages (id, conversation_id, role, body, provider_snapshot, created_at) VALUES (?, ?, 'user', ?, NULL, ?)`, messageID, input.ConversationID, input.Body, now.UnixNano()); err != nil {
		return Generation{}, fmt.Errorf("save generation user message: %w", err)
	}
	generation.UserMessageID = messageID
	if _, err := tx.ExecContext(ctx, `INSERT INTO generations (id, conversation_id, client_request_id, user_message_id, state, provider_snapshot, system_prompt, temperature, top_p, max_tokens, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, generation.ID, generation.ConversationID, generation.ClientRequestID, generation.UserMessageID, generation.State, snapshot, generation.ConfigurationSnapshot.SystemPrompt, generation.ConfigurationSnapshot.Temperature, generation.ConfigurationSnapshot.TopP, generation.ConfigurationSnapshot.MaxTokens, now.UnixNano(), now.UnixNano()); err != nil {
		return Generation{}, fmt.Errorf("save generation: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `UPDATE conversations SET updated_at = ? WHERE id = ?`, now.UnixNano(), input.ConversationID); err != nil {
		return Generation{}, fmt.Errorf("update generation conversation timestamp: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return Generation{}, fmt.Errorf("commit generation: %w", err)
	}
	return generation, nil
}

func (store *SQLiteStore) GetGeneration(ctx context.Context, id string) (Generation, error) {
	row := store.db.QueryRowContext(ctx, generationQuery+` WHERE id = ?`, id)
	generation, err := scanGeneration(row)
	if errors.Is(err, sql.ErrNoRows) {
		return Generation{}, fmt.Errorf("generation %q: %w", id, sql.ErrNoRows)
	}
	if err != nil {
		return Generation{}, fmt.Errorf("get generation: %w", err)
	}
	return generation, nil
}

func (store *SQLiteStore) GetGenerationByClientRequestID(ctx context.Context, clientRequestID string) (Generation, error) {
	row := store.db.QueryRowContext(ctx, generationQuery+` WHERE client_request_id = ?`, strings.TrimSpace(clientRequestID))
	generation, err := scanGeneration(row)
	if errors.Is(err, sql.ErrNoRows) {
		return Generation{}, fmt.Errorf("generation request %q: %w", clientRequestID, sql.ErrNoRows)
	}
	if err != nil {
		return Generation{}, fmt.Errorf("get generation by client request ID: %w", err)
	}
	return generation, nil
}

func (store *SQLiteStore) GetGenerationByMessageID(ctx context.Context, messageID string) (Generation, error) {
	row := store.db.QueryRowContext(ctx, generationQuery+` WHERE user_message_id = ? OR assistant_message_id = ?`, messageID, messageID)
	generation, err := scanGeneration(row)
	if errors.Is(err, sql.ErrNoRows) {
		return Generation{}, fmt.Errorf("message %q generation: %w", messageID, sql.ErrNoRows)
	}
	if err != nil {
		return Generation{}, fmt.Errorf("get generation by message ID: %w", err)
	}
	return generation, nil
}

func (store *SQLiteStore) MarkGenerationStreaming(ctx context.Context, id string) error {
	return store.updateGenerationState(ctx, id, GenerationStreaming, "", "")
}

func (store *SQLiteStore) MarkGenerationVerifyingEnvironment(ctx context.Context, id string) error {
	generation, err := store.GetGeneration(ctx, id)
	if err != nil {
		return err
	}
	if !generation.Snapshot.IsNearAI() {
		return errors.New("secure verification requires a NearAI generation")
	}
	if isTerminalGenerationState(generation.State) {
		return nil
	}
	if err := store.updateGenerationState(ctx, id, GenerationVerifyingEnvironment, "", ""); err != nil {
		return err
	}
	return store.updateGenerationVerification(ctx, id, GenerationVerification{Status: VerificationPending, Lanes: pendingVerificationLanes(generation.Snapshot.PrivacyMode)})
}

func (store *SQLiteStore) MarkGenerationVerifyingResponse(ctx context.Context, id string) error {
	generation, err := store.GetGeneration(ctx, id)
	if err != nil {
		return err
	}
	if !generation.Snapshot.IsNearAI() {
		return errors.New("secure verification requires a NearAI generation")
	}
	return store.updateGenerationState(ctx, id, GenerationVerifyingResponse, "", "")
}

// ValidateBrowserSettlement applies the shared limits and receipt contract to
// browser-owned inference. Cryptographic checks remain owned by the browser.
func ValidateBrowserSettlement(input SecureGenerationSettlementInput) error {
	if input.Metrics != nil && input.Metrics.Source != "browser" {
		return errors.New("secure generation metrics must describe browser measurements")
	}
	if err := validateGenerationMetrics(input.Metrics); err != nil {
		return err
	}
	if input.Verification.Status != VerificationModel && input.Verification.Status != VerificationGateway && input.Verification.Status != VerificationFailed && input.Verification.Status != VerificationUnsupported {
		return errors.New("secure generation verification status is invalid")
	}
	if input.Verification.Status == VerificationModel && input.Verification.SignatureKind != "provider_tee" {
		return errors.New("model verification requires a provider_tee signature")
	}
	if input.Verification.Status == VerificationGateway && input.Verification.SignatureKind != "gateway" {
		return errors.New("gateway verification requires a gateway signature")
	}
	if (input.Verification.Status == VerificationModel || input.Verification.Status == VerificationGateway) && (strings.TrimSpace(input.Verification.CompletionID) == "" || strings.TrimSpace(input.Verification.SigningAddress) == "" || strings.TrimSpace(input.Verification.SigningAlgorithm) == "" || strings.TrimSpace(input.Verification.SignatureDigest) == "") {
		return errors.New("secure verification receipt summary is incomplete")
	}
	if (input.Verification.Status == VerificationModel || input.Verification.Status == VerificationGateway) && strings.TrimSpace(input.Body) == "" {
		return errors.New("secure generation body is required")
	}
	return nil
}

func (store *SQLiteStore) SettleSecureGeneration(ctx context.Context, input SecureGenerationSettlementInput) error {
	if strings.TrimSpace(input.GenerationID) == "" {
		return errors.New("generation ID is required")
	}
	if err := ValidateBrowserSettlement(input); err != nil {
		return err
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin secure generation settlement: %w", err)
	}
	defer tx.Rollback()
	generation, err := getGenerationByIDTx(ctx, tx, input.GenerationID)
	if err != nil {
		return fmt.Errorf("load generation for secure settlement: %w", err)
	}
	if !generation.Snapshot.IsNearAI() {
		return errors.New("secure settlement requires a NearAI generation")
	}
	if generation.State == GenerationCompleted || generation.State == GenerationStopped || generation.State == GenerationFailed {
		return nil
	}
	if input.Verification.Status != VerificationFailed && input.Verification.Status != VerificationUnsupported && generation.State != GenerationVerifyingResponse {
		return errors.New("secure generation must verify its response before settlement")
	}
	if input.Verification.VerifiedAt == nil && (input.Verification.Status == VerificationModel || input.Verification.Status == VerificationGateway) {
		now := time.Now().UTC()
		input.Verification.VerifiedAt = &now
	}
	normalizeVerificationLanes(&input.Verification, generation.Snapshot.PrivacyMode)
	verification, err := json.Marshal(input.Verification)
	if err != nil {
		return fmt.Errorf("encode secure generation verification: %w", err)
	}
	now := time.Now().UTC()
	state := GenerationCompleted
	errorCode, errorMessage := "", ""
	if input.Verification.Status == VerificationUnsupported || (input.Verification.Status == VerificationFailed && !persistSecureAssistantBody(input, generation.Snapshot.PrivacyMode)) {
		state = GenerationFailed
		errorCode = input.Verification.FailureCode
		if errorCode == "" {
			errorCode = "verification_failed"
		}
		errorMessage = input.Verification.EvidenceSummary
	} else if input.Verification.Status == VerificationFailed {
		errorCode = input.Verification.FailureCode
		if errorCode == "" {
			errorCode = "verification_failed"
		}
		errorMessage = input.Verification.EvidenceSummary
	}
	assistantID := ""
	if persistSecureAssistantBody(input, generation.Snapshot.PrivacyMode) {
		assistantID, err = newID()
		if err != nil {
			return fmt.Errorf("create secure assistant message ID: %w", err)
		}
		snapshot, marshalErr := json.Marshal(generation.Snapshot)
		if marshalErr != nil {
			return fmt.Errorf("encode secure assistant provider snapshot: %w", marshalErr)
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO messages (id, conversation_id, role, body, provider_snapshot, created_at, reasoning) VALUES (?, ?, 'assistant', ?, ?, ?, ?)`, assistantID, generation.ConversationID, input.Body, snapshot, now.UnixNano(), input.Reasoning); err != nil {
			return fmt.Errorf("save secure assistant message: %w", err)
		}
	}
	if assistantID != "" {
		if err := attachWebSourcesTx(ctx, tx, input.GenerationID, assistantID, input.Body); err != nil {
			return err
		}
	}
	metrics, _ := json.Marshal(input.Metrics)
	if _, err := tx.ExecContext(ctx, `UPDATE generations SET state = ?, verification_snapshot = ?, assistant_message_id = NULLIF(?, ''), error_code = NULLIF(?, ''), error_message = NULLIF(?, ''), updated_at = ?, metrics = ? WHERE id = ?`, state, string(verification), assistantID, errorCode, errorMessage, now.UnixNano(), string(metrics), input.GenerationID); err != nil {
		return fmt.Errorf("settle secure generation: %w", err)
	}
	if assistantID != "" {
		if _, err := tx.ExecContext(ctx, `UPDATE conversations SET updated_at = ? WHERE id = ?`, now.UnixNano(), generation.ConversationID); err != nil {
			return fmt.Errorf("update secure conversation timestamp: %w", err)
		}
	}
	if err := refreshGenerationBatchTx(ctx, tx, generation.GenerationBatchID); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit secure generation settlement: %w", err)
	}
	return nil
}

func validGenerationTransition(from, to GenerationState) bool {
	if from == to {
		return true
	}
	switch from {
	case GenerationPending:
		return to == GenerationVerifyingEnvironment || to == GenerationStreaming || to == GenerationStopped || to == GenerationFailed
	case GenerationVerifyingEnvironment:
		return to == GenerationStreaming || to == GenerationStopped || to == GenerationFailed
	case GenerationStreaming:
		return to == GenerationVerifyingResponse || to == GenerationStopped || to == GenerationFailed
	case GenerationVerifyingResponse:
		return to == GenerationStopped || to == GenerationFailed
	default:
		return false
	}
}

func (store *SQLiteStore) CompleteGeneration(ctx context.Context, input CompleteGenerationInput) error {
	if input.Metrics != nil && input.Metrics.Source != "service" {
		return errors.New("ordinary generation metrics must describe Local Service measurements")
	}
	if err := validateGenerationMetrics(input.Metrics); err != nil {
		return err
	}
	if strings.TrimSpace(input.Body) == "" {
		return errors.New("completed generation body is required")
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin complete generation: %w", err)
	}
	defer tx.Rollback()
	generation, err := getGenerationByIDTx(ctx, tx, input.GenerationID)
	if err != nil {
		return fmt.Errorf("load generation for completion: %w", err)
	}
	if generation.State != GenerationStreaming && generation.State != GenerationPending {
		return nil
	}
	messageID, err := newID()
	if err != nil {
		return fmt.Errorf("create assistant message ID: %w", err)
	}
	snapshot, err := json.Marshal(generation.Snapshot)
	if err != nil {
		return fmt.Errorf("encode assistant provider snapshot: %w", err)
	}
	now := time.Now().UTC()
	if _, err := tx.ExecContext(ctx, `INSERT INTO messages (id, conversation_id, role, body, provider_snapshot, created_at, reasoning) VALUES (?, ?, 'assistant', ?, ?, ?, ?)`, messageID, generation.ConversationID, input.Body, snapshot, now.UnixNano(), input.Reasoning); err != nil {
		return fmt.Errorf("save assistant message: %w", err)
	}
	if err := attachWebSourcesTx(ctx, tx, input.GenerationID, messageID, input.Body); err != nil {
		return err
	}
	metrics, _ := json.Marshal(input.Metrics)
	if _, err := tx.ExecContext(ctx, `UPDATE generations SET state = ?, assistant_message_id = ?, updated_at = ?, metrics = ? WHERE id = ?`, GenerationCompleted, messageID, now.UnixNano(), string(metrics), input.GenerationID); err != nil {
		return fmt.Errorf("complete generation state: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `UPDATE conversations SET updated_at = ? WHERE id = ?`, now.UnixNano(), generation.ConversationID); err != nil {
		return fmt.Errorf("update completed conversation timestamp: %w", err)
	}
	if err := refreshGenerationBatchTx(ctx, tx, generation.GenerationBatchID); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit completed generation: %w", err)
	}
	return nil
}

func (store *SQLiteStore) TerminateGeneration(ctx context.Context, input TerminateGenerationInput) error {
	if input.State != GenerationStopped && input.State != GenerationFailed {
		return errors.New("generation terminal state must be stopped or failed")
	}
	return store.updateGenerationState(ctx, input.GenerationID, input.State, input.ErrorCode, input.ErrorMessage)
}

func (store *SQLiteStore) RecoverInterruptedGenerations(ctx context.Context) error {
	if err := store.replayGenerationSettlements(ctx); err != nil {
		return fmt.Errorf("recover pending generation results: %w", err)
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin interrupted generation recovery: %w", err)
	}
	defer tx.Rollback()
	now := time.Now().UTC().UnixNano()
	if _, err := tx.ExecContext(ctx, `UPDATE generations SET state = ?, error_code = ?, error_message = ?, updated_at = ? WHERE state IN (?, ?, ?, ?)`, GenerationFailed, "interrupted", "The Local Service restarted before this Generation completed.", now, GenerationPending, GenerationVerifyingEnvironment, GenerationStreaming, GenerationVerifyingResponse); err != nil {
		return fmt.Errorf("recover interrupted generations: %w", err)
	}
	rows, err := tx.QueryContext(ctx, `SELECT DISTINCT generation_batch_id FROM generations WHERE generation_batch_id IS NOT NULL AND generation_batch_id != '' AND error_code = 'interrupted'`)
	if err != nil {
		return fmt.Errorf("list interrupted generation batches: %w", err)
	}
	batchIDs := make([]string, 0)
	for rows.Next() {
		var batchID string
		if err := rows.Scan(&batchID); err != nil {
			_ = rows.Close()
			return fmt.Errorf("scan interrupted generation batch: %w", err)
		}
		batchIDs = append(batchIDs, batchID)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return fmt.Errorf("iterate interrupted generation batches: %w", err)
	}
	if err := rows.Close(); err != nil {
		return fmt.Errorf("close interrupted generation batches: %w", err)
	}
	for _, batchID := range batchIDs {
		if err := refreshGenerationBatchTx(ctx, tx, batchID); err != nil {
			return fmt.Errorf("refresh interrupted generation batch: %w", err)
		}
	}
	if err := recoverDebatesTx(ctx, tx); err != nil {
		return err
	}
	return tx.Commit()
}

const generationQuery = `SELECT id, conversation_id, client_request_id, user_message_id, state, provider_snapshot, system_prompt, temperature, top_p, max_tokens, verification_snapshot, assistant_message_id, error_code, error_message, created_at, updated_at, generation_batch_id, generation_target_id, metrics, web_search_policy, web_search_info, mini_app_scope FROM generations`

func getGenerationTx(ctx context.Context, tx *sql.Tx, clientRequestID string) (Generation, error) {
	return scanGeneration(tx.QueryRowContext(ctx, generationQuery+` WHERE client_request_id = ?`, clientRequestID))
}

func scanGeneration(row rowScanner) (Generation, error) {
	return scanGenerationWithTarget(row, nil)
}

func scanGenerationWithTarget(row rowScanner, target *GenerationTarget) (Generation, error) {
	var generation Generation
	var snapshot string
	var userMessageID string
	var verificationSnapshot string
	var metrics string
	var webPolicy, webInfo, appScope string
	var assistantID, errorCode, errorMessage, batchID, targetID sql.NullString
	var temperature, topP sql.NullFloat64
	var maxTokens sql.NullInt64
	var state string
	var createdAt, updatedAt int64
	columns := []any{&generation.ID, &generation.ConversationID, &generation.ClientRequestID, &userMessageID, &state, &snapshot, &generation.ConfigurationSnapshot.SystemPrompt, &temperature, &topP, &maxTokens, &verificationSnapshot, &assistantID, &errorCode, &errorMessage, &createdAt, &updatedAt, &batchID, &targetID, &metrics, &webPolicy, &webInfo, &appScope}
	if target != nil {
		columns = append(columns, &target.ID, &target.BatchID, &target.ProviderID, &target.ModelID, &target.Position)
	}
	if err := row.Scan(columns...); err != nil {
		return Generation{}, err
	}
	if webPolicy != "" {
		if err := json.Unmarshal([]byte(webPolicy), &generation.ConfigurationSnapshot.WebSearch); err != nil {
			return Generation{}, err
		}
	}
	if appScope != "" {
		if err := json.Unmarshal([]byte(appScope), &generation.ConfigurationSnapshot.MiniApp); err != nil {
			return Generation{}, err
		}
	}
	if webInfo != "{}" {
		if err := json.Unmarshal([]byte(webInfo), &generation.WebSearch); err != nil {
			return Generation{}, err
		}
	}
	if metrics != "{}" && metrics != "null" {
		if err := json.Unmarshal([]byte(metrics), &generation.Metrics); err != nil {
			return Generation{}, fmt.Errorf("decode generation metrics: %w", err)
		}
	}
	if err := json.Unmarshal([]byte(snapshot), &generation.Snapshot); err != nil {
		return Generation{}, fmt.Errorf("decode generation provider snapshot: %w", err)
	}
	if temperature.Valid {
		generation.ConfigurationSnapshot.Temperature = &temperature.Float64
	}
	if topP.Valid {
		generation.ConfigurationSnapshot.TopP = &topP.Float64
	}
	if maxTokens.Valid {
		value := int(maxTokens.Int64)
		generation.ConfigurationSnapshot.MaxTokens = &value
	}
	if strings.TrimSpace(verificationSnapshot) != "" && verificationSnapshot != "{}" {
		if err := json.Unmarshal([]byte(verificationSnapshot), &generation.Verification); err != nil {
			return Generation{}, fmt.Errorf("decode generation verification snapshot: %w", err)
		}
	}
	if generation.Verification.Status == "" {
		if generation.Snapshot.IsNearAI() {
			generation.Verification.Status = VerificationPending
		} else {
			generation.Verification.Status = VerificationUnsupported
		}
	}
	generation.State = GenerationState(state)
	if generation.WebSearch != nil && isTerminalGenerationState(generation.State) {
		for i := range generation.WebSearch.Steps {
			if generation.WebSearch.Steps[i].Status == "running" {
				generation.WebSearch.Steps[i].Status = "stopped"
				generation.WebSearch.Steps[i].Error = "The Generation ended before this tool completed."
			}
		}
	}
	generation.UserMessageID = userMessageID
	generation.AssistantMessageID = assistantID.String
	generation.GenerationBatchID = batchID.String
	generation.GenerationTargetID = targetID.String
	generation.ErrorCode = errorCode.String
	generation.ErrorMessage = errorMessage.String
	generation.CreatedAt = time.Unix(0, createdAt).UTC()
	generation.UpdatedAt = time.Unix(0, updatedAt).UTC()
	return generation, nil
}

func (store *SQLiteStore) updateGenerationState(ctx context.Context, id string, state GenerationState, errorCode, errorMessage string) error {
	if id == "" {
		return errors.New("generation ID is required")
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin generation state update: %w", err)
	}
	defer tx.Rollback()
	generation, err := getGenerationByIDTx(ctx, tx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return fmt.Errorf("generation %q: %w", id, sql.ErrNoRows)
	}
	if err != nil {
		return fmt.Errorf("load generation state: %w", err)
	}
	if generation.State == GenerationCompleted || generation.State == GenerationStopped || generation.State == GenerationFailed {
		return nil
	}
	if !validGenerationTransition(generation.State, state) {
		return fmt.Errorf("generation cannot transition from %s to %s", generation.State, state)
	}
	now := time.Now().UTC()
	if _, err := tx.ExecContext(ctx, `UPDATE generations SET state = ?, error_code = NULLIF(?, ''), error_message = NULLIF(?, ''), updated_at = ? WHERE id = ?`, state, errorCode, errorMessage, now.UnixNano(), id); err != nil {
		return fmt.Errorf("update generation state: %w", err)
	}
	if err := refreshGenerationBatchTx(ctx, tx, generation.GenerationBatchID); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit generation state: %w", err)
	}
	return nil
}

func (store *SQLiteStore) updateGenerationVerification(ctx context.Context, id string, verification GenerationVerification) error {
	payload, err := json.Marshal(verification)
	if err != nil {
		return fmt.Errorf("encode generation verification: %w", err)
	}
	now := time.Now().UTC().UnixNano()
	result, err := store.db.ExecContext(ctx, `UPDATE generations SET verification_snapshot = ?, updated_at = ? WHERE id = ?`, string(payload), now, id)
	if err != nil {
		return fmt.Errorf("update generation verification: %w", err)
	}
	if count, err := result.RowsAffected(); err != nil || count != 1 {
		return fmt.Errorf("update generation verification: %w", sql.ErrNoRows)
	}
	return nil
}

func getGenerationByIDTx(ctx context.Context, tx *sql.Tx, id string) (Generation, error) {
	return scanGeneration(tx.QueryRowContext(ctx, generationQuery+` WHERE id = ?`, id))
}

func pendingVerificationLanes(privacyMode string) *VerificationLanes {
	lanes := VerificationLanes{Gateway: VerificationLanePending, Response: VerificationLanePending}
	if privacyMode == "private_tee" {
		lanes.Model = VerificationLanePending
	}
	return &lanes
}

func normalizeVerificationLanes(verification *GenerationVerification, privacyMode string) {
	if verification == nil {
		return
	}
	if verification.Lanes != nil && verification.Lanes.Gateway != "" && verification.Lanes.Response != "" {
		return
	}
	lanes := *pendingVerificationLanes(privacyMode)
	switch verification.Status {
	case VerificationModel:
		if verification.SignatureKind == "provider_tee" {
			lanes.Gateway = VerificationLaneVerified
			lanes.Model = VerificationLaneVerified
			lanes.Response = VerificationLaneVerified
		}
	case VerificationGateway:
		if verification.SignatureKind == "gateway" {
			lanes.Gateway = VerificationLaneVerified
			lanes.Response = VerificationLaneVerified
			if privacyMode == "private_tee" {
				lanes.Model = VerificationLaneFailed
			}
		}
	case VerificationFailed, VerificationUnsupported:
		switch verification.FailureCode {
		case "environment_verification_failed", "gateway_verification_failed":
			lanes.Gateway = VerificationLaneFailed
			lanes.Response = VerificationLaneFailed
			if privacyMode == "private_tee" {
				lanes.Model = VerificationLaneFailed
			}
		case "response_verification_failed", "timeout", "verification_stopped", "stream_failed":
			lanes.Gateway = VerificationLaneVerified
			lanes.Response = VerificationLaneFailed
			if privacyMode == "private_tee" {
				lanes.Model = VerificationLaneFailed
			}
		default:
			lanes.Gateway = VerificationLaneFailed
			lanes.Response = VerificationLaneFailed
			if privacyMode == "private_tee" {
				lanes.Model = VerificationLaneFailed
			}
		}
		if verification.Status == VerificationUnsupported && privacyMode == "private_tee" {
			lanes.Model = VerificationLaneFailed
		}
	}
	verification.Lanes = &lanes
}

func persistSecureAssistantBody(input SecureGenerationSettlementInput, privacyMode string) bool {
	if strings.TrimSpace(input.Body) == "" {
		return false
	}
	switch input.Verification.Status {
	case VerificationModel, VerificationGateway:
		return true
	case VerificationFailed:
		if privacyMode == "private_tee" {
			return false
		}
		if privacyMode == "incognito" || privacyMode == "chutes" {
			return true
		}
		return input.Verification.FailureCode == "response_verification_failed" || input.Verification.FailureCode == "gateway_verification_failed"
	default:
		return false
	}
}
