package chat

// WithModelSelection keeps the usage check and settings write in one admission
// interval. A batch that was resolving providers must recheck its selection.
func (s *Service) WithModelSelection(change func(bool) error) error {
	s.startMu.Lock()
	defer s.startMu.Unlock()
	return change(s.ActiveModelSetInUse())
}
