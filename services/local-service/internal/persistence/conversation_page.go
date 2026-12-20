package persistence

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

const MaxHistoryTurns = 100

// ConversationPage selects whole user turns. Before is exclusive. Around
// accepts a message or a comparison target, including an older retry.
type ConversationPage struct {
	Turns   int
	Compact bool
	Start   *int
	Before  string
	Around  string
}

type HistoryEntry struct {
	Position *int   `json:"position,omitempty"`
	ID       string `json:"id"`
	Title    string `json:"title"`
	Gap      bool   `json:"gap,omitempty"`
}

func (store *SQLiteStore) LoadConversationPage(ctx context.Context, id string, page ConversationPage) (ConversationView, error) {
	if (page.Start != nil && (!page.Compact || *page.Start < 0 || page.Before != "" || page.Around != "")) || page.Turns < 1 || page.Turns > MaxHistoryTurns || (page.Before != "" && page.Around != "") {
		return ConversationView{}, errors.New("invalid conversation page")
	}
	return store.loadConversation(ctx, id, &page)
}

type turnCursor struct {
	at int64
	id string
}

type historyWindow struct {
	prompts []turnCursor
	end     *turnCursor // exclusive upper bound for messages without batch metadata
}

// The same (created_at, id) order is used for the index and every keyset
// lookup. Appending new turns cannot move a cursor to a different question.
const countPrompts = `SELECT count(*) FROM messages WHERE conversation_id=? AND role='user'`

func pageWindow(ctx context.Context, tx *sql.Tx, view *ConversationView, page ConversationPage) (*historyWindow, error) {
	id := view.ID
	var pivot turnCursor
	var newer []turnCursor
	switch {
	case page.Start != nil:
		// Absolute jumps need an exact count for the outline. Reuse it and
		// seek from whichever end of the covering prompt index is nearer.
		if err := tx.QueryRowContext(ctx, countPrompts, id).Scan(&view.HistoryTotal); err != nil {
			return nil, err
		}
		offset := *page.Start
		remaining := view.HistoryTotal - offset
		if remaining <= 0 {
			return &historyWindow{}, nil
		}
		limit := min(page.Turns+1, remaining)
		forward := offset <= remaining-limit
		if !forward {
			offset = remaining - limit
		}
		keys, err := promptKeys(ctx, tx, id, pivot, forward, limit, offset)
		if err != nil {
			return nil, err
		}
		window := &historyWindow{prompts: keys}
		if len(keys) > page.Turns {
			window.end = &keys[page.Turns]
			window.prompts = keys[:page.Turns]
		}
		return window, nil
	case page.Before != "":
		err := tx.QueryRowContext(ctx, `SELECT created_at, id FROM messages
 WHERE conversation_id = ? AND id = ? AND role = 'user'`, id, page.Before).Scan(&pivot.at, &pivot.id)
		if err != nil {
			return nil, err
		}
	case page.Around != "":
		// Resolve actual ownership before falling back to the closest preceding
		// question for older messages that predate generation batches.
		err := tx.QueryRowContext(ctx, `SELECT created_at, id FROM messages
 WHERE conversation_id = ? AND role = 'user' AND id = COALESCE(
    (SELECT user_message_id FROM generations WHERE assistant_message_id = ? AND conversation_id = ? AND generation_batch_id IS NOT NULL),
    (SELECT b.user_message_id FROM generation_targets t JOIN generation_batches b ON b.id = t.generation_batch_id
        WHERE t.id = ? AND b.conversation_id = ?),
    (SELECT id FROM messages WHERE conversation_id = ? AND role = 'user'
        AND (created_at, id) <= (SELECT created_at, id FROM messages WHERE conversation_id = ? AND id = ?)
        ORDER BY created_at DESC, id DESC LIMIT 1)
 )`, id, page.Around, id, page.Around, id, id, id, page.Around).Scan(&pivot.at, &pivot.id)
		if err != nil {
			return nil, err
		}
		newer, err = promptKeys(ctx, tx, id, pivot, true, page.Turns+1, 0)
		if err != nil {
			return nil, err
		}
	default:
		// An imported thread with an orphan prefix has no first prompt to
		// anchor that content. Preserve the complete legacy view.
		var orphan bool
		err := tx.QueryRowContext(ctx, `SELECT COALESCE((SELECT role != 'user' FROM messages WHERE conversation_id = ? ORDER BY created_at, id LIMIT 1), 0)`, id).Scan(&orphan)
		if err != nil || orphan {
			return nil, err
		}
	}

	older, err := promptKeys(ctx, tx, id, pivot, false, page.Turns+1, 0)
	if err != nil {
		return nil, err
	}
	if pivot.id == "" {
		if len(older) <= page.Turns {
			return nil, nil
		}
		older = older[1:]
		// An old comparison may be active again during a retry. Let the
		// existing recovery path observe its complete batch and messages.
		var active string
		err = tx.QueryRowContext(ctx, `SELECT COUNT(*), COALESCE(MAX(CASE WHEN state IN ('pending', 'streaming') THEN user_message_id END), '')
 FROM generation_batches WHERE conversation_id = ?`, id).Scan(&view.HistoryBatchCount, &active)
		if err != nil {
			return nil, err
		}
		if active != "" && !slices.ContainsFunc(older, func(c turnCursor) bool { return c.id == active }) {
			view.HistoryBatchCount = nil
			return nil, nil
		}
		if page.Compact {
			return &historyWindow{prompts: older}, nil
		}
		view.HistoryIndex, err = promptIndex(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		return &historyWindow{prompts: older}, nil
	}
	if page.Before != "" {
		return &historyWindow{prompts: older[max(0, len(older)-page.Turns):], end: &pivot}, nil
	}
	// Keep the requested turn near the middle, filling either edge with
	// extra neighbors when there are too few turns on the other side.
	left := min(len(older), max(page.Turns/2, page.Turns-len(newer)))
	right := min(len(newer), page.Turns-left)
	window := &historyWindow{prompts: append(older[len(older)-left:], newer[:right]...)}
	if right < len(newer) {
		window.end = &newer[right]
	}
	return window, nil
}

func promptKeys(ctx context.Context, tx *sql.Tx, id string, pivot turnCursor, forward bool, limit, offset int) ([]turnCursor, error) {
	query := `SELECT created_at, id FROM messages WHERE conversation_id = ? AND role = 'user'`
	args := []any{id}
	if pivot.id != "" {
		if forward {
			query += " AND (created_at, id) >= (?, ?)"
		} else {
			query += " AND (created_at, id) < (?, ?)"
		}
		args = append(args, pivot.at, pivot.id)
	}
	if forward {
		query += " ORDER BY created_at, id LIMIT ?"
	} else {
		query += " ORDER BY created_at DESC, id DESC LIMIT ?"
	}
	args = append(args, limit)
	if offset != 0 {
		query += " OFFSET ?"
		args = append(args, offset)
	}
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	keys := make([]turnCursor, 0, limit)
	for rows.Next() {
		var key turnCursor
		if err := rows.Scan(&key.at, &key.id); err != nil {
			return nil, err
		}
		keys = append(keys, key)
	}
	if !forward {
		slices.Reverse(keys)
	}
	return keys, rows.Err()
}

// A compact page carries only its own positions. Count via the covering
// prompt index and reuse the bodies already read in this transaction.
func indexWindow(ctx context.Context, tx *sql.Tx, view *ConversationView, window *historyWindow, page ConversationPage) error {
	if page.Start == nil {
		if err := tx.QueryRowContext(ctx, countPrompts, view.ID).Scan(&view.HistoryTotal); err != nil {
			return err
		}
	}
	start := view.HistoryTotal - len(window.prompts)
	if page.Start != nil {
		start = *page.Start
	} else if window.end != nil && len(window.prompts) > 0 {
		first := window.prompts[0]
		if err := tx.QueryRowContext(ctx, countPrompts+" AND (created_at,id)<(?,?)", view.ID, first.at, first.id).Scan(&start); err != nil {
			return err
		}
	}
	var last time.Time
	for _, m := range view.Messages {
		if m.Role != "user" {
			continue
		}
		pos := start + len(view.HistoryIndex)
		title := m.Body
		n := 0
		for i := range title {
			if n == 72 {
				title = title[:i]
				break
			}
			n++
		}
		view.HistoryIndex = append(view.HistoryIndex, HistoryEntry{ID: m.ID, Position: &pos, Title: strings.Join(strings.Fields(title), " "), Gap: !last.IsZero() && m.CreatedAt.Sub(last) >= time.Hour})
		last = m.CreatedAt
	}
	return nil
}

func promptIndex(ctx context.Context, tx *sql.Tx, id string) ([]HistoryEntry, error) {
	rows, err := tx.QueryContext(ctx, `SELECT id, substr(body, 1, 72), created_at FROM messages
 WHERE conversation_id = ? AND role = 'user' ORDER BY created_at, id`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var entries []HistoryEntry
	var previous int64
	for rows.Next() {
		var entry HistoryEntry
		var at int64
		if err := rows.Scan(&entry.ID, &entry.Title, &at); err != nil {
			return nil, err
		}
		entry.Title = strings.Join(strings.Fields(entry.Title), " ")
		entry.Gap = len(entries) > 0 && at-previous >= int64(time.Hour)
		entries = append(entries, entry)
		previous = at
	}
	return entries, rows.Err()
}

func jsonIDs(ids []string) string {
	encoded, _ := json.Marshal(ids)
	return string(encoded)
}

func batchIDsJSON(batches []GenerationBatch) string {
	ids := make([]string, len(batches))
	for i := range batches {
		ids[i] = batches[i].ID
	}
	return jsonIDs(ids)
}

const messageColumns = `SELECT m.id, m.conversation_id, m.role, m.body, m.provider_snapshot, m.created_at,
 COALESCE(g.generation_batch_id, ''), m.reasoning, m.web_sources`

func conversationMessageRows(ctx context.Context, tx *sql.Tx, view ConversationView, window *historyWindow) (*sql.Rows, error) {
	query := messageColumns + `
 FROM messages m LEFT JOIN generations g ON g.assistant_message_id = m.id WHERE m.conversation_id = ?`
	args := []any{view.ID}
	if window != nil {
		// Timestamp ranges alone would misplace retries finished after a later
		// prompt. Read batch-owned answers by their actual parent IDs instead.
		start := window.prompts[0]
		query += " AND g.generation_batch_id IS NULL AND (m.created_at, m.id) >= (?, ?)"
		args = append(args, start.at, start.id)
		if window.end != nil {
			query += " AND (m.created_at, m.id) < (?, ?)"
			args = append(args, window.end.at, window.end.id)
		}
		if len(view.GenerationBatches) != 0 {
			// Without the batch index SQLite prefers scanning all attempts in
			// this conversation, even for a one-turn window.
			query += " UNION ALL " + messageColumns + `
 FROM generations g INDEXED BY generations_batch_target_created_idx JOIN messages m ON m.id = g.assistant_message_id
 WHERE g.generation_batch_id IN (SELECT value FROM json_each(?)) AND m.conversation_id = ? AND g.conversation_id = ?`
			args = append(args, batchIDsJSON(view.GenerationBatches), view.ID, view.ID)
		}
	}
	return tx.QueryContext(ctx, query+" ORDER BY m.created_at, m.id", args...)
}

// A late retry retains its timestamp within the original turn. Returning
// contiguous groups also lets the client merge pages without a time sort.
func groupTurnMessages(view *ConversationView, window *historyWindow) error {
	owners := make(map[string]string, len(view.GenerationBatches))
	for _, b := range view.GenerationBatches {
		owners[b.ID] = b.UserMessageID
	}
	current := ""
	for _, m := range view.Messages {
		if m.Role == "user" {
			current = m.ID
		} else if m.GenerationBatchID != "" && owners[m.GenerationBatchID] != current {
			return reorderAttempts(view, window, owners)
		}
	}
	return nil
}

func reorderAttempts(view *ConversationView, window *historyWindow, owners map[string]string) error {
	prompts := make(map[string]Message, len(window.prompts))
	replies := make(map[string][]Message, len(window.prompts))
	current := ""
	for _, m := range view.Messages {
		if m.Role == "user" {
			current = m.ID
			prompts[m.ID] = m
			continue
		}
		owner := current
		if m.GenerationBatchID != "" {
			owner = owners[m.GenerationBatchID]
		}
		replies[owner] = append(replies[owner], m)
	}
	count := len(view.Messages)
	view.Messages = view.Messages[:0]
	for _, key := range window.prompts {
		prompt, ok := prompts[key.id]
		if !ok {
			return fmt.Errorf("history prompt: %w", sql.ErrNoRows)
		}
		view.Messages = append(view.Messages, prompt)
		view.Messages = append(view.Messages, replies[key.id]...)
	}
	if len(view.Messages) != count {
		return errors.New("inconsistent conversation turn ownership")
	}
	return nil
}
