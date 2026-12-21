package localmodels

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"math"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"
)

type Rank struct {
	Index int     `json:"index"`
	Score float64 `json:"score"`
}

func checkRankingInput(query string, texts []string) error {
	if strings.TrimSpace(query) == "" || utf8.RuneCountInString(query) > 400 || len(texts) < 1 || len(texts) > 20 {
		return errors.New("Enter a question up to 400 characters and one to twenty passages.")
	}
	for _, s := range texts {
		if strings.TrimSpace(s) == "" || utf8.RuneCountInString(s) > 1024 {
			return errors.New("Each passage must contain 1 to 1,024 characters.")
		}
	}
	return nil
}

func (manager *Manager) Rerank(ctx context.Context, query string, texts []string) ([]Rank, error) {
	if err := checkRankingInput(query, texts); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	stop := context.AfterFunc(manager.lifetime, cancel)
	defer stop()
	if err := manager.acquire(ctx); err != nil {
		return nil, err
	}
	defer manager.release()
	defer func() {
		if ctx.Err() != nil {
			manager.stopWorker(RerankID)
		}
	}()
	w, err := manager.startWorker(ctx, RerankID)
	if err != nil {
		return nil, err
	}
	payload, _ := json.Marshal(map[string]any{"model": RerankID, "query": query, "documents": texts})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, w.endpoint+"/v1/rerank", bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+w.key)
	req.Header.Set("Content-Type", "application/json")
	res, err := w.client.Do(req)
	if err != nil {
		return nil, errors.New("Local reranking failed or was stopped.")
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, errors.New("The reranker rejected the input. Try shorter passages.")
	}
	return decodeRanks(io.LimitReader(res.Body, 1<<20), len(texts))
}

func decodeRanks(r io.Reader, n int) ([]Rank, error) {
	var data struct {
		Results []struct {
			Index *int     `json:"index"`
			Score *float64 `json:"relevance_score"`
		} `json:"results"`
	}
	invalid := errors.New("Invalid result from the local reranker.")
	if err := json.NewDecoder(r).Decode(&data); err != nil || len(data.Results) != n {
		return nil, invalid
	}
	ranks := make([]Rank, n)
	seen := make([]bool, n)
	for i, v := range data.Results {
		if v.Index == nil || v.Score == nil || *v.Index < 0 || *v.Index >= n || seen[*v.Index] || math.IsNaN(*v.Score) || math.IsInf(*v.Score, 0) || (i > 0 && *v.Score > ranks[i-1].Score) {
			return nil, invalid
		}
		seen[*v.Index] = true
		ranks[i] = Rank{*v.Index, *v.Score}
	}
	return ranks, nil
}
