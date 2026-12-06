package localmodels

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"
)

const PetInstID = "petinst-270m"

var petInst = Model{
	ID: PetInstID, Name: "PetInst 270M", Role: "pet_action",
	Revision: "intent-v2.2-companion-contrast-step300",
	SHA256:   "537af3cf4a555cd6c9cb39ddff515cae3a643f7327000c2006e2c362124228e9",
	Bytes:    291557760, Filename: "petinst-functiongemma-270m-intent-v2.2-step300-q8_0.gguf",
	URL: "https://huggingface.co/manfye/PetInst-LLM-270M-Intent-v2.2-GGUF",
}

var petActions = []struct{ name, description string }{
	{"pet_eat", "Eat food when offered or hungry."},
	{"pet_rest", "Settle and rest when tired."},
	{"pet_play", "Play or move around when invited or energetic."},
	{"pet_seek_attention", "Go over and ask for affection or attention."},
	{"pet_comfort_owner", "Stay close to gently comfort the owner."},
	{"pet_celebrate", "Express joy when the owner shares good news."},
	{"pet_acknowledge", "Acknowledge a greeting or affectionate interaction."},
	{"pet_idle", "Stay nearby without asking for attention."},
}

func (manager *Manager) ImportPetInst(ctx context.Context, input io.Reader) error {
	if !manager.RuntimeReady() {
		return errors.New("The bundled inference runtime is unavailable.")
	}
	manager.mutations.Lock()
	defer manager.mutations.Unlock()
	return manager.files.Install(ctx, petInst.ID, petInst.SHA256, petInst.Bytes, input, nil)
}

func ValidPetContext(value string) bool {
	return len(value) > 0 && len(value) <= 2048 && utf8.ValidString(value) && strings.TrimSpace(value) != ""
}

// Prefill the fixed function-call prefix and constrain the remaining completion
// to one declared FunctionGemma call with an empty argument object.
func petCompletion(value string) (string, string) {
	var prompt strings.Builder
	prompt.WriteString("<start_of_turn>developer\nYou are a model that can do function calling with the following functions")
	alternatives := make([]string, 0, len(petActions))
	for _, action := range petActions {
		fmt.Fprintf(&prompt, "<start_function_declaration>declaration:%s{description:<escape>%s<escape>,parameters:{properties:{},required:[],type:<escape>OBJECT<escape>}}<end_function_declaration>", action.name, action.description)
		alternatives = append(alternatives, fmt.Sprintf("%q", action.name+"{}"))
	}
	prompt.WriteString("<end_of_turn>\n<start_of_turn>user\n")
	prompt.WriteString(strings.NewReplacer("<", " ", ">", " ").Replace(strings.TrimSpace(value)))
	prompt.WriteString("<end_of_turn>\n<start_of_turn>model\n<start_function_call>call:")
	return prompt.String(), "root ::= " + strings.Join(alternatives, " | ")
}

func (manager *Manager) SelectPetAction(ctx context.Context, value string) (string, error) {
	if !ValidPetContext(value) {
		return "", errors.New("Provide up to 2 KiB of pet context.")
	}
	ctx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	if err := manager.acquire(ctx); err != nil {
		return "", err
	}
	defer manager.release()
	defer func() {
		if ctx.Err() != nil {
			manager.stopWorker(PetInstID)
		}
	}()
	w, err := manager.startWorker(ctx, PetInstID)
	if err != nil {
		return "", err
	}
	prompt, grammar := petCompletion(value)
	body, err := json.Marshal(map[string]any{
		"prompt": prompt, "grammar": grammar, "n_predict": 40, "temperature": 0,
		"cache_prompt": false, "stream": false,
	})
	if err != nil {
		return "", err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, w.endpoint+"/completion", bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+w.key)
	response, err := w.client.Do(request)
	if err != nil {
		return "", errors.New("PetInst inference could not complete.")
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", errors.New("PetInst inference rejected the request.")
	}
	var result struct {
		Content string `json:"content"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 64<<10)).Decode(&result); err != nil {
		return "", errors.New("PetInst returned an invalid response.")
	}
	return parsePetAction(result.Content)
}

func parsePetAction(value string) (string, error) {
	for _, action := range petActions {
		if value == action.name+"{}" {
			return action.name, nil
		}
	}
	return "", errors.New("PetInst did not return a supported action.")
}
