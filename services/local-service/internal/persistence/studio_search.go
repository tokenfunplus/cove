package persistence

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"encoding/json"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/studio"
	"modernc.org/sqlite"
)

// The Studio application owns the query and result shapes.
type StudioQuery = studio.Query
type StudioTiming = studio.StudioTiming
type StudioCandidate = studio.Candidate

var _ studio.Store = (*SQLiteStore)(nil)

// Match the Chat Surface's splitReasoning projection, including an unclosed
// leading block. Keep both the stored message and the sidebar index intact.
var studioReasoning = regexp.MustCompile(`(?is)^[\s\v\p{Z}\x{FEFF}]*(?:<think>.*?(?:</think>|$)|<reasoning>.*?(?:</reasoning>|$)|<analysis>.*?(?:</analysis>|$))`)

func studioMessageBody(role, body string) string {
	if role == "assistant" {
		for {
			match := studioReasoning.FindStringIndex(body)
			if match == nil {
				break
			}
			body = body[match[1]:]
		}
	}
	return body
}

func init() {
	// The shared FTS index also covers embedded reasoning. Verify the visible
	// text before ordering and limiting, so hidden hits cannot crowd out answers.
	sqlite.MustRegisterDeterministicScalarFunction("cove_studio_message_match", -1, func(_ *sqlite.FunctionContext, args []driver.Value) (driver.Value, error) {
		if len(args) < 3 {
			return nil, nil
		}
		role, _ := args[0].(string)
		body, _ := args[1].([]byte)
		visible := strings.ToLower(studioMessageBody(role, string(body)))
		for i, value := range args[2:] {
			term, _ := value.([]byte)
			if strings.Contains(visible, string(term)) {
				return i == 0, nil
			}
		}
		return nil, nil
	})
}

// Only identifiers from the fixed statements below reach SQL. Quote each
// phrase separately, so punctuation and FTS operators remain literal input.
// Short and NUL-containing terms cannot be represented by a trigram.
func studioPredicate(index, row string, columns []string, terms []string) (string, []any) {
	var phrases, clauses []string
	var args []any
	for _, term := range terms {
		if utf8.RuneCountInString(term) >= 3 && !strings.ContainsRune(term, 0) {
			phrases = append(phrases, `"`+strings.ReplaceAll(term, `"`, `""`)+`"`)
			continue
		}
		for _, col := range columns {
			clauses = append(clauses, containsStudioText(col))
			args = append(args, term)
		}
	}
	if len(phrases) > 0 {
		clauses = append(clauses, row+" IN (SELECT rowid FROM "+index+" WHERE "+index+" MATCH ?)")
		args = append(args, strings.Join(phrases, " OR "))
	}
	return "(" + strings.Join(clauses, " OR ") + ")", args
}

func containsStudioText(col string) string {
	return "cove_contains(CAST(NULLIF(" + col + ",'') AS BLOB),CAST(? AS BLOB))=1"
}

func studioTerms(query string, keywords []string) []string {
	terms := []string{query}
	seen := map[string]bool{query: true}
	for _, term := range keywords {
		term = strings.ToLower(term)
		if term != "" && !seen[term] {
			terms = append(terms, term)
			seen[term] = true
		}
	}
	return terms
}

// Prefer an occurrence at a word boundary inside long bodies. A mention of
// COVE-1280 at the top of a canvas should not hide COVE-128 near the end.
// Only the Rust tokenizer decides whether the excerpt is an exact match.
func studioExcerpt(body, lowered string, terms []string) string {
	continues := func(at, step int) bool {
		// Internal dots can join identifiers and amounts. A trailing
		// sentence period should still count as a boundary.
		if at >= 0 && at < len(lowered) && lowered[at] == '.' {
			at += step
		}
		if at < 0 || at >= len(lowered) {
			return false
		}
		b := lowered[at]
		return b >= 'a' && b <= 'z' || b >= '0' && b <= '9' || b == '_' || b == '-'
	}
	var fallback string
	first := -1
	for i, term := range terms {
		if term == "" {
			continue
		}
		for pos := strings.Index(lowered, term); pos >= 0; {
			end := pos + len(term)
			if !continues(pos-1, -1) && !continues(end, 1) {
				return searchExcerptAt(body, lowered, term, pos)
			}
			if first < 0 {
				first, fallback = pos, term
			}
			next := strings.Index(lowered[end:], term)
			if next < 0 {
				break
			}
			pos = end + next
		}
		// Preserve the original phrase. For keyword expansions, check
		// other words before settling for a partial token.
		if i == 0 && first >= 0 {
			break
		}
	}
	if first < 0 {
		return ""
	}
	return searchExcerptAt(body, lowered, fallback, first)
}

// Use the same WAL snapshot for all candidate lists. Each has an
// independent cap so a large chat cannot displace a saved library item.
// Release the snapshot before invoking the worker.
func (s *SQLiteStore) StudioCandidates(ctx context.Context, input StudioQuery, keywords []string) ([]StudioCandidate, error) {
	db := s.reader
	if db == nil {
		db = s.db
	}
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	literal := strings.ToLower(input.Query)
	terms := studioTerms(literal, keywords)
	var candidates []StudioCandidate
	read := func(source, statement string, args ...any) error {
		rows, err := tx.QueryContext(ctx, statement, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var hit StudioCandidate
			var body, role string
			fields := []any{&hit.Kind, &hit.ID, &hit.ProjectID, &hit.Title, &hit.MessageID, &hit.Revision, &hit.UpdatedAt, &body}
			switch source {
			case "message":
				fields = append(fields, &role)
			case "audio":
				hit.StudioTiming = &StudioTiming{}
				fields = append(fields, &hit.SegmentIndex, &hit.Start, &hit.End)
			}
			if err := rows.Scan(fields...); err != nil {
				return err
			}
			// Verify against the saved originals, including NULs, and extract
			// just the window around the best applicable search term.
			title := ""
			if hit.MessageID == "" && (hit.StudioTiming == nil || hit.SegmentIndex == 0) {
				title = strings.ToLower(hit.Title)
				// Conversation titles have no length cap. A fixed prefix can
				// lose a match or turn a truncated ID into a false exact hit.
				hit.RankingTitle = hit.Title
				if hit.Kind == "chat" && utf8.RuneCountInString(title) > 640 {
					hit.RankingTitle = studioExcerpt(hit.Title, title, terms)
				}
			}
			body = studioMessageBody(role, body)
			lowered := strings.ToLower(body)
			hit.Literal = strings.Contains(title, literal) || strings.Contains(lowered, literal)
			hit.Excerpt = studioExcerpt(body, lowered, terms)
			for _, term := range terms {
				if hit.Excerpt != "" || strings.Contains(title, term) {
					candidates = append(candidates, hit)
					break
				}
			}
		}
		return rows.Err()
	}

	all := input.Source == "" || input.Source == "all"
	if all || input.Source == "chat" {
		// Take one turn per chat before its next matching turn. Retain
		// alternatives so a substring in an early message cannot mask
		// an exact token in a later one. Chat deduplicates after ranking.
		predicate, args := studioPredicate("message_search", "m.rowid", []string{"m.body"}, terms)
		matchArgs := make([]any, 0, len(terms)+1+len(args))
		for _, term := range terms {
			matchArgs = append(matchArgs, []byte(term))
		}
		matchArgs = append(matchArgs, input.Archived)
		statement := `WITH matches AS MATERIALIZED (
 SELECT m.rowid AS message_row,c.rowid AS chat_row,m.created_at,m.id,
        cove_studio_message_match(m.role,CAST(NULLIF(m.body,'') AS BLOB)` + strings.Repeat(",?", len(terms)) + `) AS full_match
 FROM messages m JOIN conversations c ON c.id=m.conversation_id
 WHERE (c.archived_at IS NOT NULL)=? AND m.role IN ('user','assistant') AND ` + predicate + `
), ranked AS (
 SELECT *, row_number() OVER (PARTITION BY chat_row ORDER BY full_match DESC,created_at,id) AS position FROM matches
 WHERE full_match IS NOT NULL
)
SELECT 'chat',c.id,coalesce(c.project_id,''),c.title,m.id,0,c.updated_at,m.body,m.role
FROM ranked r JOIN conversations c ON c.rowid=r.chat_row JOIN messages m ON m.rowid=r.message_row
ORDER BY r.full_match DESC,r.position,c.archived_at DESC,c.pinned_at DESC,c.updated_at DESC,c.id LIMIT 64`
		if err := read("message", statement, append(matchArgs, args...)...); err != nil {
			return nil, err
		}
		predicate, args = studioPredicate("conversation_title_search", "c.rowid", []string{"c.title"}, terms)
		statement = `SELECT 'chat',c.id,coalesce(c.project_id,''),c.title,'',0,c.updated_at,''
FROM conversations c WHERE (c.archived_at IS NOT NULL)=? AND ` + predicate + `
ORDER BY ` + containsStudioText("c.title") + ` DESC,c.archived_at DESC,c.pinned_at DESC,c.updated_at DESC,c.id LIMIT 64`
		if err := read("title", statement, append(append([]any{input.Archived}, args...), literal)...); err != nil {
			return nil, err
		}
	}
	for _, kind := range []string{"memory", "canvas"} {
		if !all && input.Source != kind {
			continue
		}
		predicate, args := studioPredicate("library_search", "l.rowid", []string{"l.title", "l.body"}, terms)
		statement := `SELECT l.kind,l.id,coalesce(l.project_id,''),l.title,'',l.revision,l.updated_at,l.body
FROM chat_library l WHERE l.kind=? AND l.paused=0 AND (l.project_id IS NULL OR l.project_id=?) AND ` + predicate + `
ORDER BY (` + containsStudioText("l.title") + " OR " + containsStudioText("l.body") + `) DESC,l.updated_at DESC,l.id LIMIT 64`
		if err := read(kind, statement, append(append([]any{kind, input.ProjectID}, args...), literal, literal)...); err != nil {
			return nil, err
		}
	}
	if all || input.Source == "audio" {
		predicate, args := studioPredicate("audio_search", "s.rowid", []string{"s.title", "s.body"}, terms)
		statement := `SELECT 'audio',a.id,'',a.title,'',0,a.created_at,s.body,s.ordinal,s.start,s.end
FROM studio_audio_segments s JOIN studio_audio a ON a.id=s.audio_id WHERE ` + predicate + `
ORDER BY (` + containsStudioText("s.title") + " OR " + containsStudioText("s.body") + `) DESC,a.created_at DESC,a.id,s.ordinal LIMIT 64`
		if err := read("audio", statement, append(args, literal, literal)...); err != nil {
			return nil, err
		}
	}
	return candidates, tx.Commit()
}

// Ranking happens outside the read transaction. Recheck the bounded set in
// one statement so edits, pauses, archive moves and deletes during ranking
// cannot expose a stale excerpt. Only references go back to SQLite.
func (s *SQLiteStore) CurrentStudioCandidates(ctx context.Context, input StudioQuery, candidates []StudioCandidate) ([]bool, error) {
	refs := make([][7]any, len(candidates))
	for i, c := range candidates {
		refs[i] = [7]any{c.Kind, c.ID, c.ProjectID, c.MessageID, c.Revision, c.UpdatedAt, nil}
		if c.StudioTiming != nil {
			refs[i][6] = c.SegmentIndex
		}
	}
	data, err := json.Marshal(refs)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, `WITH requested AS (
 SELECT key AS pos,value->>0 AS kind,value->>1 AS id,value->>2 AS project,value->>3 AS message,
        value->>4 AS revision,value->>5 AS updated,value->>6 AS segment FROM json_each(?)
)
SELECT r.pos FROM requested r JOIN conversations c ON r.kind='chat' AND c.id=r.id
WHERE (c.archived_at IS NOT NULL)=? AND coalesce(c.project_id,'')=r.project AND c.updated_at=r.updated
AND (r.message='' OR EXISTS(SELECT 1 FROM messages m WHERE m.id=r.message AND m.conversation_id=c.id AND m.role IN ('user','assistant')))
UNION ALL
SELECT r.pos FROM requested r JOIN chat_library l ON l.id=r.id AND r.kind=l.kind
WHERE l.paused=0 AND (l.project_id IS NULL OR l.project_id=?) AND coalesce(l.project_id,'')=r.project
AND l.revision=r.revision AND l.updated_at=r.updated
UNION ALL
SELECT r.pos FROM requested r JOIN studio_audio a ON r.kind='audio' AND a.id=r.id
JOIN studio_audio_segments s ON s.audio_id=a.id AND s.ordinal=r.segment
WHERE a.created_at=r.updated`, string(data), input.Archived, input.ProjectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	valid := make([]bool, len(candidates))
	for rows.Next() {
		var i int
		if err := rows.Scan(&i); err != nil {
			return nil, err
		}
		valid[i] = true
	}
	return valid, rows.Err()
}
