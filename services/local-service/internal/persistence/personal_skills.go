package persistence

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
)

const personalSkillMigration = `
CREATE TABLE IF NOT EXISTS personal_skills (
 id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL, name TEXT NOT NULL, trigger_text TEXT NOT NULL,
 instruction TEXT NOT NULL, steps TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS personal_skills_project ON personal_skills(project_id);
PRAGMA user_version=38;`

var ErrInvalidSkill = errors.New("invalid personal skill")

// A skill is a bounded recipe, never an executable or a copy of its inputs.
type PersonalSkill struct {
	ID          string   `json:"id"`
	Revision    int64    `json:"revision"`
	Name        string   `json:"name"`
	Trigger     string   `json:"trigger"`
	Instruction string   `json:"instruction"`
	Steps       []string `json:"steps"`
}

type PersonalSkillStore interface {
	ListSkills(context.Context, string, string) ([]PersonalSkill, error)
	SaveSkill(context.Context, string, string, PersonalSkill) (PersonalSkill, error)
	DeleteSkill(context.Context, string, string, string, int64) error
}

func validSkill(s PersonalSkill) bool {
	if !validMemoryText(s.Name, 80) || !validMemoryText(s.Trigger, 120) || (s.Instruction != "" && !validMemoryText(s.Instruction, 1000)) || len(s.Steps) == 0 || len(s.Steps) > 8 || s.Revision < 0 || (s.ID == "") != (s.Revision == 0) {
		return false
	}
	for i, step := range s.Steps {
		switch step {
		case "ocr", "transcribe":
			if i != 0 {
				return false
			}
		case "summarize", "translate", "todos", "recall", "flashcard":
		case "custom":
			if s.Instruction == "" {
				return false
			}
		case "receipt", "reading", "japanese", "calendar", "calculate", "cutout", "illustrate", "memory", "draft":
			if i != len(s.Steps)-1 {
				return false
			}
		default:
			return false
		}
	}
	return true
}

func (s *SQLiteStore) ListSkills(ctx context.Context, chat, project string) ([]PersonalSkill, error) {
	skills := []PersonalSkill{}
	err := s.withMemoryScope(ctx, chat, func(tx *sql.Tx, actual string) error {
		if project != actual {
			return ErrMemoryChanged
		}
		rows, err := tx.QueryContext(ctx, `SELECT id,revision,name,trigger_text,instruction,steps FROM personal_skills WHERE COALESCE(project_id,'')=? ORDER BY name,id`, project)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var v PersonalSkill
			var steps string
			if err = rows.Scan(&v.ID, &v.Revision, &v.Name, &v.Trigger, &v.Instruction, &steps); err != nil {
				return err
			}
			if json.Unmarshal([]byte(steps), &v.Steps) != nil || !validSkill(v) {
				return ErrInvalidSkill
			}
			skills = append(skills, v)
		}
		return rows.Err()
	})
	return skills, err
}

func (s *SQLiteStore) SaveSkill(ctx context.Context, chat, project string, v PersonalSkill) (PersonalSkill, error) {
	v.Name, v.Trigger, v.Instruction = strings.TrimSpace(v.Name), strings.TrimSpace(v.Trigger), strings.TrimSpace(v.Instruction)
	if !validSkill(v) {
		return PersonalSkill{}, ErrInvalidSkill
	}
	steps, err := json.Marshal(v.Steps)
	if err != nil {
		return PersonalSkill{}, err
	}
	err = s.withMemoryScope(ctx, chat, func(tx *sql.Tx, actual string) error {
		if project != actual {
			return ErrMemoryChanged
		}
		if v.ID != "" {
			result, err := tx.ExecContext(ctx, `UPDATE personal_skills SET name=?,trigger_text=?,instruction=?,steps=?,revision=revision+1 WHERE id=? AND revision=? AND COALESCE(project_id,'')=?`, v.Name, v.Trigger, v.Instruction, string(steps), v.ID, v.Revision, project)
			if err != nil {
				return err
			}
			if n, err := result.RowsAffected(); err != nil || n != 1 {
				return ErrMemoryChanged
			}
			v.Revision++
			return nil
		}
		var count int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM personal_skills WHERE COALESCE(project_id,'')=?`, project).Scan(&count); err != nil {
			return err
		}
		if count >= 64 {
			return ErrInvalidSkill
		}
		id, err := newID()
		if err != nil {
			return err
		}
		v.ID, v.Revision = id, 1
		_, err = tx.ExecContext(ctx, `INSERT INTO personal_skills(id,project_id,revision,name,trigger_text,instruction,steps) VALUES(?,NULLIF(?,''),1,?,?,?,?)`, id, project, v.Name, v.Trigger, v.Instruction, string(steps))
		return err
	})
	return v, err
}

func (s *SQLiteStore) DeleteSkill(ctx context.Context, chat, project, id string, revision int64) error {
	return s.withMemoryScope(ctx, chat, func(tx *sql.Tx, actual string) error {
		if project != actual {
			return ErrMemoryChanged
		}
		result, err := tx.ExecContext(ctx, `DELETE FROM personal_skills WHERE COALESCE(project_id,'')=? AND id=? AND revision=?`, project, id, revision)
		if err != nil {
			return err
		}
		if n, err := result.RowsAffected(); err != nil || n != 1 {
			return ErrMemoryChanged
		}
		return nil
	})
}
