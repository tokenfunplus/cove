package persistence

import (
	"context"
	"encoding/json"
	"sort"
	"time"
)

type ModelUsage struct {
	Provider string `json:"provider"`
	Model    string `json:"model"`
	Replies  int    `json:"replies"`
	Metered  int    `json:"metered"`
	Input    int64  `json:"input"`
	Output   int64  `json:"output"`
	First    int64  `json:"first_ms"`
	Timed    int    `json:"timed"`
	Streamed int64  `json:"streamed_tokens"`
	Duration int64  `json:"output_ms"`
}
type UsageReport struct {
	Days   []int        `json:"days"`
	Models []ModelUsage `json:"models"`
	Today  string       `json:"today"`
}

// Aggregate by local calendar date, even across a daylight saving transition.
// A branch inherits snapshots. Only independent model attempts count.
func (s *SQLiteStore) UsageReport(ctx context.Context, now time.Time) (UsageReport, error) {
	const days = 84
	start := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()).AddDate(0, 0, 1-days)
	result := UsageReport{Days: make([]int, days), Models: []ModelUsage{}, Today: now.Format(time.DateOnly)}
	dates := map[string]int{}
	for i := 0; i < days; i++ {
		dates[start.AddDate(0, 0, i).Format(time.DateOnly)] = i
	}
	rows, err := s.db.QueryContext(ctx, `SELECT g.created_at,t.provider_id,t.model_id,g.metrics
 FROM generations g JOIN generation_targets t ON t.id=g.generation_target_id
 WHERE g.state='completed' AND g.client_request_id NOT LIKE 'branch:%' AND g.created_at>=? AND g.created_at<=?`, start.UnixNano(), now.UnixNano())
	if err != nil {
		return result, err
	}
	defer rows.Close()
	models := map[[2]string]*ModelUsage{}
	for rows.Next() {
		var ns int64
		var p, m string
		var raw []byte
		if err := rows.Scan(&ns, &p, &m, &raw); err != nil {
			return result, err
		}
		date := time.Unix(0, ns).In(now.Location()).Format(time.DateOnly)
		result.Days[dates[date]]++
		key := [2]string{p, m}
		if models[key] == nil {
			models[key] = &ModelUsage{Provider: p, Model: m}
		}
		u := models[key]
		u.Replies++
		var v GenerationMetrics
		if json.Unmarshal(raw, &v) != nil || validateGenerationMetrics(&v) != nil {
			continue
		}
		if v.InputTokens != nil && v.OutputTokens != nil {
			u.Metered++
			u.Input += *v.InputTokens
			u.Output += *v.OutputTokens
		}
		if v.TimeToFirstTokenMS != nil {
			u.First += *v.TimeToFirstTokenMS
			u.Timed++
		}
		if v.OutputDurationMS != nil && *v.OutputDurationMS > 0 && v.OutputTokens != nil {
			u.Duration += *v.OutputDurationMS
			u.Streamed += *v.OutputTokens
		}
	}
	for _, m := range models {
		result.Models = append(result.Models, *m)
	}
	sort.Slice(result.Models, func(i, j int) bool {
		a, b := result.Models[i], result.Models[j]
		if a.Replies != b.Replies {
			return a.Replies > b.Replies
		}
		if a.Model != b.Model {
			return a.Model < b.Model
		}
		return a.Provider < b.Provider
	})
	return result, rows.Err()
}
