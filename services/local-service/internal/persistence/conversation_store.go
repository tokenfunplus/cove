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

const defaultConversationTitle = "New conversation"

func (store *SQLiteStore) CreateConversation(ctx context.Context, title string) (Conversation, error) {
	return store.createConversation(ctx, title, "chat")
}

func (store *SQLiteStore) CreateBrowserConversation(ctx context.Context, title string) (Conversation, error) {
	return store.createConversation(ctx, title, "browser")
}

func (store *SQLiteStore) createConversation(ctx context.Context, title, kind string) (Conversation, error) {
	title = strings.TrimSpace(title)
	if title == "" {
		title = defaultConversationTitle
	}
	now := time.Now().UTC()
	id, err := newID()
	if err != nil {
		return Conversation{}, fmt.Errorf("create conversation ID: %w", err)
	}
	conversation := Conversation{ID: id, Title: title, Kind: kind, CreatedAt: now, UpdatedAt: now}
	if _, err := store.db.ExecContext(ctx, `INSERT INTO conversations (id, title, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`, conversation.ID, conversation.Title, kind, now.UnixNano(), now.UnixNano()); err != nil {
		return Conversation{}, fmt.Errorf("create conversation: %w", err)
	}
	return conversation, nil
}

func (store *SQLiteStore) ListConversations(ctx context.Context) ([]Conversation, error) {
	return store.listConversations(ctx, false)
}

func (store *SQLiteStore) ListArchivedConversations(ctx context.Context) ([]Conversation, error) {
	return store.listConversations(ctx, true)
}

func (store *SQLiteStore) listConversations(ctx context.Context, archived bool) ([]Conversation, error) {
	query := conversationSelect + ` WHERE archived_at IS NULL ORDER BY CASE WHEN pinned_at IS NULL THEN 1 ELSE 0 END, pinned_at DESC, updated_at DESC, id DESC`
	if archived {
		query = conversationSelect + ` WHERE archived_at IS NOT NULL ORDER BY archived_at DESC, updated_at DESC, id DESC`
	}
	return store.readConversations(ctx, query)
}

// ListSidebarPage returns only ungrouped rows. Project, export and search
// readers have independent scopes and must not inherit the sidebar limit.
func (store *SQLiteStore) ListSidebarPage(ctx context.Context, archived bool, limit, offset int) ([]Conversation, error) {
	if limit < 1 || limit > 101 || offset < 0 {
		return nil, fmt.Errorf("invalid sidebar range")
	}
	order := "archived_at IS NULL ORDER BY pinned_at DESC,updated_at DESC,id DESC"
	if archived {
		order = "archived_at IS NOT NULL ORDER BY archived_at DESC,updated_at DESC,id DESC"
	}
	return store.readConversations(ctx, conversationSelect+" WHERE project_id IS NULL AND "+order+" LIMIT ? OFFSET ?", limit, offset)
}

func (store *SQLiteStore) readConversations(ctx context.Context, query string, args ...any) ([]Conversation, error) {
	rows, err := store.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("list conversations: %w", err)
	}
	defer rows.Close()
	conversations := make([]Conversation, 0)
	for rows.Next() {
		conversation, err := scanConversation(rows)
		if err != nil {
			return nil, fmt.Errorf("scan conversation: %w", err)
		}
		conversations = append(conversations, conversation)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate conversations: %w", err)
	}
	return conversations, nil
}

// LoadConversationSummary checks one destination without reading messages or generations.
func (store *SQLiteStore) LoadConversationSummary(ctx context.Context, id string) (Conversation, error) {
	return scanConversation(store.db.QueryRowContext(ctx, conversationSelect+` WHERE id = ?`, id))
}

func (store *SQLiteStore) LoadConversation(ctx context.Context, id string) (ConversationView, error) {
	return store.loadConversation(ctx, id, nil)
}

func (store *SQLiteStore) loadConversation(ctx context.Context, id string, page *ConversationPage) (ConversationView, error) {
	// Read messages, batches and selected attempts from one SQLite snapshot.
	// A completion or retry must not change the target between these queries.
	db := store.db
	if page != nil && store.reader != nil {
		db = store.reader
	}
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return ConversationView{}, fmt.Errorf("begin conversation read: %w", err)
	}
	defer tx.Rollback()
	row := tx.QueryRowContext(ctx, conversationSelect+` WHERE id = ?`, id)
	conversation, err := scanConversation(row)
	if errors.Is(err, sql.ErrNoRows) {
		return ConversationView{}, fmt.Errorf("conversation %q: %w", id, sql.ErrNoRows)
	}
	if err != nil {
		return ConversationView{}, fmt.Errorf("load conversation: %w", err)
	}
	view := ConversationView{Conversation: conversation, Messages: []Message{}, GenerationBatches: []GenerationBatch{}}
	var window *historyWindow
	if page != nil {
		window, err = pageWindow(ctx, tx, &view, *page)
		if err != nil {
			return ConversationView{}, fmt.Errorf("load conversation page: %w", err)
		}
	}
	if window == nil || len(window.prompts) > 0 {
		view.GenerationBatches, err = listConversationGenerationBatches(ctx, tx, id, window, page != nil && page.Compact)
		if err != nil {
			return ConversationView{}, err
		}
		if err := loadConversationMessages(ctx, tx, &view, window); err != nil {
			return ConversationView{}, err
		}
	}
	if window != nil && page.Compact {
		if err := indexWindow(ctx, tx, &view, window, *page); err != nil {
			return ConversationView{}, err
		}
	}
	if window == nil || view.HistoryBatchCount != nil {
		active, activeErr := scanGeneration(tx.QueryRowContext(ctx, generationQuery+` WHERE conversation_id = ? AND state IN (?, ?) ORDER BY created_at DESC, id DESC LIMIT 1`, id, GenerationPending, GenerationStreaming))
		if activeErr == nil {
			view.ActiveGeneration = &active
		} else if !errors.Is(activeErr, sql.ErrNoRows) {
			return ConversationView{}, fmt.Errorf("load active generation: %w", activeErr)
		}
	}
	for i := len(view.GenerationBatches) - 1; i >= 0; i-- {
		batch := &view.GenerationBatches[i]
		if batch.State == GenerationBatchPending || batch.State == GenerationBatchStreaming {
			view.ActiveGenerationBatch = batch
			break
		}
	}
	view.Branch, err = loadConversationBranch(ctx, tx, id)
	if err != nil {
		return ConversationView{}, err
	}
	if err := tx.Commit(); err != nil {
		return ConversationView{}, fmt.Errorf("finish conversation read: %w", err)
	}
	return view, nil
}

func loadConversationMessages(ctx context.Context, tx *sql.Tx, view *ConversationView, window *historyWindow) error {
	rows, err := conversationMessageRows(ctx, tx, *view, window)
	if err != nil {
		return fmt.Errorf("load conversation messages: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var message Message
		var snapshot sql.NullString
		var webSources string
		var createdAt int64
		if err := rows.Scan(&message.ID, &message.ConversationID, &message.Role, &message.Body, &snapshot, &createdAt, &message.GenerationBatchID, &message.Reasoning, &webSources); err != nil {
			return fmt.Errorf("scan message: %w", err)
		}
		if err := json.Unmarshal([]byte(webSources), &message.WebSources); err != nil {
			return err
		}
		if snapshot.Valid {
			var value ProviderSnapshot
			if err := json.Unmarshal([]byte(snapshot.String), &value); err != nil {
				return fmt.Errorf("decode message provider snapshot: %w", err)
			}
			message.ProviderSnapshot = &value
		}
		message.CreatedAt = time.Unix(0, createdAt).UTC()
		view.Messages = append(view.Messages, message)
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate messages: %w", err)
	}
	if window != nil && len(view.GenerationBatches) > 0 {
		return groupTurnMessages(view, window)
	}
	return nil
}

func (store *SQLiteStore) DeleteConversation(ctx context.Context, id string) error {
	result, err := store.db.ExecContext(ctx, `DELETE FROM conversations WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("delete conversation: %w", err)
	}
	if count, err := result.RowsAffected(); err != nil {
		return fmt.Errorf("check deleted conversation: %w", err)
	} else if count == 0 {
		return fmt.Errorf("conversation %q: %w", id, sql.ErrNoRows)
	}
	return nil
}

func (store *SQLiteStore) ClearChatData(ctx context.Context) error {
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin clear chat data: %w", err)
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `DELETE FROM intent_corrections; DELETE FROM conversations; DELETE FROM local_documents; DELETE FROM project_source_indexes;`); err != nil {
		return fmt.Errorf("clear conversation history: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit clear chat data: %w", err)
	}
	return nil
}

func (store *SQLiteStore) AddMessage(ctx context.Context, conversationID string, input MessageInput) (Message, error) {
	input.Role = strings.TrimSpace(input.Role)
	if input.Role != "user" && input.Role != "assistant" {
		return Message{}, errors.New("message role must be user or assistant")
	}
	if strings.TrimSpace(input.Body) == "" {
		return Message{}, errors.New("message body is required")
	}
	now := time.Now().UTC()
	id, err := newID()
	if err != nil {
		return Message{}, fmt.Errorf("add message ID: %w", err)
	}
	message := Message{ID: id, ConversationID: conversationID, Role: input.Role, Body: input.Body, CreatedAt: now}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return Message{}, fmt.Errorf("begin add message: %w", err)
	}
	defer tx.Rollback()
	var exists int
	if err := tx.QueryRowContext(ctx, `SELECT 1 FROM conversations WHERE id = ?`, conversationID).Scan(&exists); errors.Is(err, sql.ErrNoRows) {
		return Message{}, fmt.Errorf("conversation %q: %w", conversationID, sql.ErrNoRows)
	} else if err != nil {
		return Message{}, fmt.Errorf("check conversation: %w", err)
	}
	if input.Role == "user" {
		if err := deriveConversationTitle(ctx, tx, conversationID, input.Body); err != nil {
			return Message{}, err
		}
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO messages (id, conversation_id, role, body, created_at) VALUES (?, ?, ?, ?, ?)`, message.ID, message.ConversationID, message.Role, message.Body, now.UnixNano()); err != nil {
		return Message{}, fmt.Errorf("add message: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `UPDATE conversations SET updated_at = ? WHERE id = ?`, now.UnixNano(), conversationID); err != nil {
		return Message{}, fmt.Errorf("update conversation timestamp: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return Message{}, fmt.Errorf("commit message: %w", err)
	}
	return message, nil
}

func (store *SQLiteStore) RenameConversation(ctx context.Context, id, title string) error {
	title = strings.TrimSpace(title)
	if title == "" {
		return errors.New("conversation title is required")
	}
	result, err := store.db.ExecContext(ctx, `UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?`, title, time.Now().UTC().UnixNano(), id)
	if err != nil {
		return fmt.Errorf("rename conversation: %w", err)
	}
	if count, err := result.RowsAffected(); err != nil {
		return fmt.Errorf("check renamed conversation: %w", err)
	} else if count == 0 {
		return fmt.Errorf("conversation %q: %w", id, sql.ErrNoRows)
	}
	return nil
}

// SetConversationPinned changes only navigation priority. It deliberately does
// not change updated_at, which remains the time of the latest conversation activity.
func (store *SQLiteStore) SetConversationPinned(ctx context.Context, id string, pinned bool) error {
	var pinnedAt any
	if pinned {
		pinnedAt = time.Now().UTC().UnixNano()
	}
	return store.updateConversationState(ctx, `pinned_at = ?`, pinnedAt, id)
}

// SetConversationArchived keeps the Conversation History locally while moving
// it out of the active conversation list.
func (store *SQLiteStore) SetConversationArchived(ctx context.Context, id string, archived bool) error {
	var archivedAt any
	if archived {
		archivedAt = time.Now().UTC().UnixNano()
	}
	return store.updateConversationState(ctx, `archived_at = ?`, archivedAt, id)
}

func (store *SQLiteStore) updateConversationState(ctx context.Context, assignment string, value any, id string) error {
	result, err := store.db.ExecContext(ctx, `UPDATE conversations SET `+assignment+` WHERE id = ?`, value, id)
	if err != nil {
		return fmt.Errorf("update conversation state: %w", err)
	}
	if count, err := result.RowsAffected(); err != nil {
		return fmt.Errorf("check updated conversation: %w", err)
	} else if count == 0 {
		return fmt.Errorf("conversation %q: %w", id, sql.ErrNoRows)
	}
	return nil
}

func deriveConversationTitle(ctx context.Context, tx *sql.Tx, conversationID, body string) error {
	var userMessageCount int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM messages WHERE conversation_id = ? AND role = 'user'`, conversationID).Scan(&userMessageCount); err != nil {
		return fmt.Errorf("count conversation user messages: %w", err)
	}
	if userMessageCount > 0 {
		return nil
	}
	title := conversationTitleFromMessage(body)
	if title == "" {
		return nil
	}
	if _, err := tx.ExecContext(ctx, `UPDATE conversations SET title = ? WHERE id = ? AND title = ?`, title, conversationID, defaultConversationTitle); err != nil {
		return fmt.Errorf("derive conversation title: %w", err)
	}
	return nil
}

func conversationTitleFromMessage(body string) string {
	title := strings.Join(strings.Fields(body), " ")
	runes := []rune(title)
	const maxTitleRunes = 80
	if len(runes) > maxTitleRunes {
		return string(runes[:maxTitleRunes-1]) + "…"
	}
	return title
}

const conversationSelect = `SELECT id, title, kind, CASE WHEN pinned_at IS NULL THEN 0 ELSE 1 END, CASE WHEN archived_at IS NULL THEN 0 ELSE 1 END, created_at, updated_at, COALESCE((SELECT id FROM debate_sessions WHERE id=conversations.id),''), COALESCE((SELECT status FROM debate_sessions WHERE id=conversations.id),''), COALESCE((SELECT json_extract(record,'$.round') FROM debate_sessions WHERE id=conversations.id),0), COALESCE(project_id,''), membership_revision, COALESCE((SELECT revision FROM projects WHERE id=conversations.project_id),0) FROM conversations`

func scanConversation(row rowScanner) (Conversation, error) {
	var conversation Conversation
	var pinned, archived int
	var createdAt, updatedAt int64
	if err := row.Scan(&conversation.ID, &conversation.Title, &conversation.Kind, &pinned, &archived, &createdAt, &updatedAt, &conversation.DebateID, &conversation.DebateStatus, &conversation.DebateRound, &conversation.ProjectID, &conversation.MembershipRevision, &conversation.ProjectRevision); err != nil {
		return Conversation{}, err
	}
	conversation.Pinned = pinned != 0
	conversation.Archived = archived != 0
	conversation.CreatedAt = time.Unix(0, createdAt).UTC()
	conversation.UpdatedAt = time.Unix(0, updatedAt).UTC()
	return conversation, nil
}
