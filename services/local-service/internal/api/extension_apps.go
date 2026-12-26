package api

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"

	"github.com/google/uuid"
	"github.com/tokenfunplus/cove/services/local-service/internal/appruntime"
	"github.com/tokenfunplus/cove/services/local-service/internal/localsecurity"
	"github.com/tokenfunplus/cove/services/local-service/internal/persistence"
)

const (
	extensionAppAssets         = "/chrome-app-assets/"
	extensionAppContainer      = "/chrome-app-container/"
	storeExtensionAppContainer = extensionAppContainer + "store/"
	extensionAppHeader         = "X-Cove-App-View"
)

func (s *Server) extensionAppRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET "+extensionPrefix+"apps", s.requireExtension(s.extensionApps))
	mux.HandleFunc("POST "+extensionPrefix+"apps/{copy}/open", s.requireExtension(s.extensionOpenApp))
	mux.HandleFunc("DELETE "+extensionPrefix+"apps/{copy}/view", s.requireExtension(func(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
		s.extensionAccess.CloseApp(grant, r.Header.Get(extensionAppHeader), r.PathValue("copy"))
		w.WriteHeader(http.StatusNoContent)
	}))
	mux.HandleFunc("POST "+extensionPrefix+"apps/{copy}/browser-session", s.checkBrowserSession(appruntime.BrowserTable))
	mux.HandleFunc("POST "+extensionPrefix+"apps/{copy}/tab-session", s.checkBrowserSession(appruntime.BrowserTabs))
	mux.HandleFunc("POST "+extensionPrefix+"apps/{copy}/rpc", s.requireExtension(s.extensionAppRPC))
	mux.HandleFunc("POST "+extensionPrefix+"apps/{copy}/actions/{action}", s.requireExtension(s.extensionAppAction))
	mux.HandleFunc("GET "+extensionPrefix+"apps/{copy}/tasks/{task}", s.requireExtension(s.extensionAppTask))
	mux.HandleFunc("POST "+extensionPrefix+"apps/{copy}/tasks/{task}/cancel", s.requireExtension(s.extensionAppTask))
}

func (s *Server) extensionAppDocuments(mux *http.ServeMux) {
	mux.HandleFunc("GET "+extensionAppAssets+"{release}/{resource...}", func(w http.ResponseWriter, r *http.Request) {
		s.serveBrowserResource(w, r, extensionAppAssets, extensionOrigin+" "+storeExtensionOrigin)
	})
	mux.HandleFunc("GET "+extensionAppContainer+"{release}/{entry...}", func(w http.ResponseWriter, r *http.Request) {
		s.serveBrowserContainer(w, r, extensionAppAssets, extensionOrigin)
	})
	mux.HandleFunc("GET "+storeExtensionAppContainer+"{release}/{entry...}", func(w http.ResponseWriter, r *http.Request) {
		s.serveBrowserContainer(w, r, extensionAppAssets, storeExtensionOrigin)
	})
}

type extensionAppItem struct {
	Accepts          []appruntime.InputDeclaration `json:"accepts"`
	ReleaseID        string                        `json:"releaseId"`
	ID               string                        `json:"id"`
	Name             string                        `json:"name"`
	Description      string                        `json:"description,omitempty"`
	SuggestFor       []string                      `json:"suggestFor,omitempty"`
	IconPath         string                        `json:"iconPath,omitempty"`
	BrowserClippings bool                          `json:"browserClippings,omitempty"`
}

func (s *Server) extensionAppRuntime(w http.ResponseWriter) *appruntime.Service {
	if s.browserAppsUnavailable || s.browserAppsRuntime == nil {
		writeError(w, http.StatusServiceUnavailable, "apps_unavailable", "Mini Apps are unavailable. Open Cove to check the App library.")
		return nil
	}
	return s.browserAppsRuntime
}

func (s *Server) extensionApps(w http.ResponseWriter, _ *http.Request, _ localsecurity.ExtensionGrant) {
	rt := s.extensionAppRuntime(w)
	if rt == nil {
		return
	}
	items := []extensionAppItem{}
	for _, row := range rt.Store.List() {
		if !row.Enabled {
			continue
		}
		app, err := rt.Describe(row)
		if err != nil {
			continue
		}
		manifest := app.Manifest
		item := extensionAppItem{
			ID: row.ID, Name: row.Name, ReleaseID: row.ReleaseID,
			Accepts:          rt.ExtensionInputs(row.ReleaseID, manifest),
			Description:      manifest.Description,
			BrowserClippings: browserClippingAction(manifest) != nil,
		}
		if manifest.Views != nil && slices.Contains(item.Accepts, appruntime.InputDeclaration{Type: appruntime.BrowserSelection}) {
			item.SuggestFor = manifest.Views.SuggestFor
		}
		if manifest.Icon != "" {
			item.IconPath = extensionAppAssets + row.ReleaseID + "/" + appruntime.EncodeResourcePath(manifest.Icon)
		}
		items = append(items, item)
	}
	// Report host capabilities even when no apps are enabled.
	writeJSON(w, http.StatusOK, map[string]any{
		"supportsBrowserClippings": true,
		"supportedInputTypes":      appruntime.SupportedExtensionInputTypes(),
		"apps":                     items,
	})
}

func browserClippingAction(manifest appruntime.Manifest) *appruntime.Action {
	if manifest.Publisher == "bookshelf" && manifest.App == "reading-inbox" {
		for _, action := range manifest.Actions {
			if action.Name == "inbox.browserClippings" {
				return &action
			}
		}
	}
	return nil
}

func (s *Server) extensionAppAction(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
	rt, view := s.requireExtensionAppView(w, r, grant)
	if rt == nil {
		return
	}
	app, err := rt.Check(view.CopyID, view.Generation, "")
	if err != nil {
		browserReply(w, nil, err)
		return
	}
	action := browserClippingAction(app.Manifest)
	if action == nil || action.Name != r.PathValue("action") {
		writeError(w, http.StatusNotFound, "action_unavailable", "This Reading Inbox copy does not support browser clippings.")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 80<<10)
	var input struct {
		Input  map[string]any  `json:"input"`
		Result json.RawMessage `json:"result"`
	}
	if decodeJSON(r, &input) != nil || (input.Input == nil) == (input.Result == nil) {
		writeError(w, http.StatusBadRequest, "invalid_app_action", "Send either an action input or an action result.")
		return
	}
	if input.Input != nil {
		err := appruntime.ValidateInputs(*action, input.Input)
		browserReply(w, map[string]bool{"ok": err == nil}, err)
		return
	}
	result, err := appruntime.ValidateResult(input.Result, app.Manifest)
	browserReply(w, result, err)
}

func (s *Server) extensionOpenApp(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
	rt := s.extensionAppRuntime(w)
	if rt == nil {
		return
	}
	row, err := rt.Store.Instance(r.PathValue("copy"))
	if err != nil || !row.Enabled {
		writeError(w, http.StatusNotFound, "app_unavailable", "This Mini App is unavailable. Refresh the Apps list.")
		return
	}
	app, err := rt.Describe(row)
	if err != nil {
		browserReply(w, nil, err)
		return
	}
	entry := app.Manifest.Entry
	if app.Manifest.Views != nil && app.Manifest.Views.Panel != "" {
		entry = app.Manifest.Views.Panel
	}
	token, err := s.extensionAccess.OpenApp(grant, localsecurity.ExtensionAppView{
		CopyID: row.ID, Generation: row.Generation, Revision: row.Revision,
	})
	if errors.Is(err, localsecurity.ErrExtensionGrantExpired) {
		writeError(w, http.StatusUnauthorized, "extension_disconnected", "Reconnect the extension in Cove Settings.")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "app_unavailable", "Cove could not open this Mini App.")
		return
	}
	localAI := rt.Chat != nil && rt.Tasks != nil && rt.Providers != nil && slices.Contains(row.Grants, "ai.generate")
	roles := make([]string, 0, len(row.ModelRoles))
	for _, role := range row.ModelRoles {
		roles = append(roles, role.ID)
	}
	container := extensionAppContainer
	if r.Header.Get("Origin") == storeExtensionOrigin {
		container = storeExtensionAppContainer
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"dataVersion": true,
		"view":        token,
		"releaseId":   row.ReleaseID,
		"accepts":     rt.ExtensionInputs(app.ReleaseID, app.Manifest),
		"path":        container + app.ReleaseID + "/" + appruntime.EncodeResourcePath(entry),
		"localAI":     localAI,
		"modelRoles":  roles,
	})
}

func (s *Server) requireExtensionAppView(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) (*appruntime.Service, localsecurity.ExtensionAppView) {
	rt := s.extensionAppRuntime(w)
	if rt == nil {
		return nil, localsecurity.ExtensionAppView{}
	}
	view, ok := s.extensionAccess.AppView(grant, r.Header.Get(extensionAppHeader), r.PathValue("copy"))
	if !ok {
		writeError(w, http.StatusForbidden, "app_view_expired", "Reopen the Mini App to continue.")
		return nil, view
	}
	row, err := rt.Store.Instance(view.CopyID)
	if err != nil || !row.Enabled || row.Generation != view.Generation || row.Revision != view.Revision {
		writeError(w, http.StatusConflict, "refresh_required", "This Mini App changed in Cove. Reopen it to continue.")
		return nil, view
	}
	return rt, view
}

// checkBrowserSession validates a view without opening its SQL database.
// The extension owns foreground review, tab data and ephemeral handles.
func (s *Server) checkBrowserSession(input string) http.HandlerFunc {
	return s.requireExtension(func(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
		rt, view := s.requireExtensionAppView(w, r, grant)
		if rt == nil {
			return
		}
		if input == appruntime.BrowserTabs && (r.ContentLength != 0 || r.URL.RawQuery != "") {
			writeError(w, http.StatusBadRequest, "invalid_tab_session", "Send a tab session check without a body or query.")
			return
		}
		app, err := rt.Check(view.CopyID, view.Generation, "")
		if err != nil {
			browserReply(w, nil, err)
			return
		}
		if app.Revision != view.Revision || view.Context.Err() != nil {
			writeError(w, http.StatusConflict, "refresh_required", "Reopen this Mini App to continue.")
			return
		}
		if !slices.Contains(rt.ExtensionInputs(app.ReleaseID, app.Manifest), appruntime.InputDeclaration{Type: input}) {
			writeError(w, http.StatusForbidden, "app_operation_unavailable", "This Mini App does not accept this browser input.")
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	})
}

func (s *Server) extensionAppRPC(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
	rt, view := s.requireExtensionAppView(w, r, grant)
	if rt == nil {
		return
	}
	var in appruntime.Request
	if !appInput(w, r, &in) {
		return
	}
	in.Generation, in.Revision = view.Generation, view.Revision
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	stop := context.AfterFunc(view.Context, cancel)
	defer stop()
	key := r.Header.Get(extensionAppHeader)
	switch in.Method {
	case "sql.dataVersion", "sql.query", "sql.execute", "sql.transaction", "sql.migrate":
		value, err := rt.RPCInLocalView(ctx, view.Context, grant.ConversationID, view.CopyID, in)
		browserReply(w, value, err)
	case "ai.generate", "ai.generateLocal":
		requestID := in.ID
		taskID, ok := extensionAppTaskID(key, requestID)
		if !ok {
			writeError(w, http.StatusBadRequest, "validation", "Invalid Mini App task identifier.")
			return
		}
		in.ID = taskID
		value, err := rt.RPCInLocalView(ctx, view.Context, grant.ConversationID, view.CopyID, in)
		if task, ok := value.(persistence.AppTask); ok && err == nil {
			task.ID = requestID
			value = task
		}
		browserReply(w, value, err)
	default:
		writeError(w, http.StatusForbidden, "app_operation_unavailable", "Open the Mini App in Cove to use this feature.")
	}
}

func extensionAppTaskID(viewToken, id string) (string, bool) {
	parsed, err := uuid.Parse(id)
	if err != nil {
		return "", false
	}
	scope := sha256.Sum256([]byte(viewToken))
	return fmt.Sprintf("%x-%s", scope[:12], parsed), true
}

func (s *Server) extensionAppTask(w http.ResponseWriter, r *http.Request, grant localsecurity.ExtensionGrant) {
	rt, view := s.requireExtensionAppView(w, r, grant)
	if rt == nil {
		return
	}
	id, ok := extensionAppTaskID(r.Header.Get(extensionAppHeader), r.PathValue("task"))
	if !ok || rt.Tasks == nil || rt.Chat == nil {
		writeError(w, http.StatusNotFound, "app_task_not_found", "This Mini App task is unavailable.")
		return
	}
	instance := "browser:" + view.CopyID
	task, found, err := rt.Chat.ReadAppTask(r.Context(), instance, id)
	if err != nil {
		browserReply(w, nil, err)
		return
	}
	if !found {
		writeError(w, http.StatusNotFound, "app_task_not_found", "This Mini App task is unavailable.")
		return
	}
	if r.Method == http.MethodPost {
		rt.Chat.StopAppTask(instance, id)
		w.WriteHeader(http.StatusNoContent)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		State  string `json:"state"`
		Result string `json:"result,omitempty"`
		Error  string `json:"error,omitempty"`
	}{State: task.State, Result: task.Result, Error: task.Error})
}
