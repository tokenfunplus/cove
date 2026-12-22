package persistence

import (
	"fmt"
	"path/filepath"
	"testing"
)

// These definitions are frozen fixtures from the two private preview builds.
const previewMemoryDDL = `
CREATE TABLE local_memories (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  revision INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (
    (scope='global' AND project_id IS NULL AND conversation_id IS NULL) OR
    (scope='project' AND project_id IS NOT NULL AND conversation_id IS NULL) OR
    (scope='conversation' AND project_id IS NULL AND conversation_id IS NOT NULL)
  )
);
CREATE INDEX local_memories_scope ON local_memories(scope,project_id,conversation_id);
CREATE INDEX local_memories_project ON local_memories(project_id);
CREATE INDEX local_memories_conversation ON local_memories(conversation_id);
CREATE TABLE intent_corrections (
  id INTEGER PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  kinds TEXT NOT NULL
);
CREATE INDEX intent_corrections_project ON intent_corrections(project_id);
CREATE UNIQUE INDEX intent_corrections_text ON intent_corrections(COALESCE(project_id,''),body);
PRAGMA user_version=34;`
const previewSkillDDL = `
CREATE TABLE personal_skills (
 id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL, name TEXT NOT NULL, trigger_text TEXT NOT NULL,
 instruction TEXT NOT NULL, steps TEXT NOT NULL
);
CREATE INDEX personal_skills_project ON personal_skills(project_id);
PRAGMA user_version=35;`

func TestTaskUpgrade(t *testing.T) {
	for _, tc := range []struct {
		name            string
		version         int
		preview, skills bool
	}{
		{"main34", 34, false, false}, {"main35", 35, false, false}, {"main36", 36, false, false}, {"main37", 37, false, false},
		{"preview34", 34, true, false}, {"preview35", 35, true, true}, {"main34ThenPreview35", 35, false, true},
		{"previewThenMain37", 37, true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx := t.Context()
			path := filepath.Join(t.TempDir(), "existing.sqlite")
			s, err := OpenSQLite(path)
			if err != nil {
				t.Fatal(err)
			}
			exec := func(sql string, args ...any) {
				t.Helper()
				if _, err := s.db.Exec(sql, args...); err != nil {
					t.Fatal(err)
				}
			}
			project, err := s.SaveProject(ctx, "", ProjectInput{Name: "Migration"})
			if err != nil {
				t.Fatal(err)
			}
			chat := memoryTestChat(t, s, project.ID)
			if _, err = s.AddMessage(ctx, chat.ID, MessageInput{Role: "user", Body: "Saved message"}); err != nil {
				t.Fatal(err)
			}
			exec(removeMemorySchema)
			if tc.version < 37 {
				exec("DROP TABLE generation_attachment_headers; DROP INDEX messages_prompt_idx;")
			}
			if tc.version < 36 {
				exec("DROP TABLE visual_records")
			}
			if tc.preview {
				exec("ALTER TABLE conversations DROP COLUMN kind")
			}
			hasLibrary := tc.version >= 35 && !(tc.version == 35 && tc.skills)
			var canvas LibraryItem
			if !hasLibrary {
				exec("DROP TABLE canvas_versions; DROP TABLE chat_library;")
			} else {
				canvas, err = s.SaveLibraryItem(ctx, LibraryItem{Kind: "canvas", Title: "Outline", Body: "First"})
				if err != nil {
					t.Fatal(err)
				}
				canvas.Body = "Second"
				if _, err = s.SaveLibraryItem(ctx, canvas); err != nil {
					t.Fatal(err)
				}
				if _, err = s.SaveLibraryItem(ctx, LibraryItem{Kind: "memory", Title: "Paused", Body: "Stay paused", Paused: true}); err != nil {
					t.Fatal(err)
				}
			}
			if tc.preview {
				exec(previewMemoryDDL)
				exec(`INSERT INTO local_memories VALUES
 ('one','global',NULL,NULL,'Personal',3,1000000,2000000),
 ('two','project',?,NULL,'Project',4,1000000,2000000),
 ('three','conversation',NULL,?,'Private',5,1000000,2000000)`, project.ID, chat.ID)
				exec(`INSERT INTO intent_corrections VALUES(1,?,'review this','["app"]')`, project.ID)
			}
			if tc.skills {
				exec(previewSkillDDL)
				exec(`INSERT INTO personal_skills VALUES ('plan',?,2,'Review','save book','','["reading"]')`, project.ID)
			}
			exec(fmt.Sprintf("PRAGMA user_version=%d", tc.version))
			if err = s.Close(); err != nil {
				t.Fatal(err)
			}
			for range 2 {
				s, err = OpenSQLite(path)
				if err != nil {
					t.Fatal(err)
				}
				if pragmaInt(t, s.db, "user_version") != schemaVersion {
					t.Fatal("schema version")
				}
				var failures int
				if err = s.db.QueryRow("SELECT count(*) FROM pragma_foreign_key_check").Scan(&failures); err != nil || failures != 0 {
					t.Fatal("foreign keys", err)
				}
				view, err := s.LoadConversation(ctx, chat.ID)
				if err != nil || view.ProjectID != project.ID || len(view.Messages) != 1 || view.Messages[0].Body != "Saved message" {
					t.Fatal("history", err)
				}
				if hasLibrary {
					items, err := s.Library(ctx, "", "memory")
					if err != nil {
						t.Fatal(err)
					}
					paused := false
					for _, item := range items {
						if item.Body == "Stay paused" && item.Paused {
							paused = true
						}
					}
					if !paused {
						t.Fatal("lost paused memory")
					}
					versions, err := s.CanvasVersions(ctx, canvas.ID)
					if err != nil || len(versions) != 2 || versions[0].Body != "Second" || versions[1].Body != "First" {
						t.Fatal("versions", err, len(versions))
					}
				}
				if tc.preview {
					personal := Memory{ID: "one", Scope: "global", Text: "Personal", Revision: 3}
					requireMemories(t, s, "", personal)
					requireMemories(t, s, chat.ID, personal, Memory{ID: "two", Scope: "project", Text: "Project", Revision: 4}, Memory{ID: "three", Scope: "conversation", Text: "Private", Revision: 5})
					if examples, err := s.ListIntentCorrections(ctx, chat.ID); err != nil || len(examples) != 1 || examples[0].Text != "review this" {
						t.Fatal("corrections", err)
					}
				} else {
					requireMemories(t, s, chat.ID)
				}
				if tc.skills {
					if skills, err := s.ListSkills(ctx, chat.ID, project.ID); err != nil || len(skills) != 1 || skills[0].Revision != 2 {
						t.Fatal("skills", err)
					}
				}
				if err = s.Close(); err != nil {
					t.Fatal(err)
				}
			}
		})
	}
}
