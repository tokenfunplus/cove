package api

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/tokenfunplus/cove/services/local-service/internal/phone"
)

func (s *Server) phoneControl(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	r.Body = http.MaxBytesReader(w, r.Body, 128<<10)
	var input phone.Control
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if r.Header.Get("Origin") != "" || decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF {
		writeError(w, 400, "invalid_control", "Invalid phone control request.")
		return
	}
	writeJSON(w, 200, s.phones.Control(input))
}

func (s *Server) ClosePhoneAccess() {
	if s.phones != nil {
		s.phones.Close()
	}
}
