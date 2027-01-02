package persistence

import (
	"encoding/json"
	"fmt"

	"github.com/tokenfunplus/cove/services/local-service/internal/websearch"
)

const schemaVersion = 42

func (store *SQLiteStore) migrate() error {
	version, err := readPragmaInt(store.db, "user_version")
	if err != nil {
		return fmt.Errorf("read SQLite schema version: %w", err)
	}
	if version > schemaVersion {
		return fmt.Errorf("unsupported SQLite schema version %d", version)
	}
	if version == 30 || version == 31 {
		return fmt.Errorf("unsupported unreleased Mini App schema %d; use a schema-32 development build to export data before resetting this development database", version)
	}
	if version == schemaVersion {
		return nil
	}
	tx, err := store.db.Begin()
	if err != nil {
		return fmt.Errorf("begin SQLite migration: %w", err)
	}
	defer tx.Rollback()
	// Private task previews used 34/35 before the mainline migrations. Inspect
	// the actual tables, including previews reopened by a newer host.
	var preview, hasKind, hasLibrary, hasSkills bool
	if err = tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_memories'),
 EXISTS(SELECT 1 FROM pragma_table_info('conversations') WHERE name='kind'),
 EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='chat_library'),
 EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_skills')`).Scan(&preview, &hasKind, &hasLibrary, &hasSkills); err != nil {
		return err
	}
	if preview {
		if _, err = tx.Exec("ALTER TABLE local_memories RENAME TO preview_memories"); err != nil {
			return err
		}
	}
	// A mainline 34 opened in the task preview can have skills but no library.
	if preview || (version >= 35 && hasSkills && hasKind && !hasLibrary) {
		if !hasKind {
			if _, err = tx.Exec(conversationKindMigration); err != nil {
				return err
			}
		}
		if !hasLibrary {
			if _, err = tx.Exec(libraryMigration); err != nil {
				return err
			}
		}
		version = max(version, 35)
	}
	if version == 23 {
		// The unreleased local-model preview also used version 23, before
		// Projects landed. Identify that shape without changing either payload.
		var localPreview bool
		if err := tx.QueryRow(`SELECT
  (SELECT count(*) FROM sqlite_master WHERE type='table' AND name IN ('local_documents','local_document_chunks'))=2
  AND NOT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name IN ('projects','project_source_blobs','project_sources','generation_project_contexts','batch_project_sources'))
  AND NOT EXISTS(SELECT 1 FROM pragma_table_info('conversations') WHERE name IN ('project_id','membership_revision'))
  AND NOT EXISTS(SELECT 1 FROM pragma_table_info('generation_batches') WHERE name='project_context_required')`).Scan(&localPreview); err != nil {
			return fmt.Errorf("identify SQLite preview schema: %w", err)
		}
		if localPreview {
			version = 22
		}
	}
	if version == 0 {
		if _, err := tx.Exec(`
CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX messages_conversation_created_idx ON messages(conversation_id, created_at, id);
PRAGMA user_version = 1;
		`); err != nil {
			return fmt.Errorf("apply SQLite migration 1: %w", err)
		}
		version = 1
	}
	if version == 1 {
		if _, err := tx.Exec(`
CREATE TABLE provider_profiles (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  model_id TEXT NOT NULL,
  auth_method TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
PRAGMA user_version = 2;
`); err != nil {
			return fmt.Errorf("apply SQLite migration 2: %w", err)
		}
		version = 2
	}
	if version == 2 {
		if _, err := tx.Exec(`
ALTER TABLE messages ADD COLUMN provider_snapshot TEXT;
CREATE TABLE generations (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  client_request_id TEXT NOT NULL UNIQUE,
  user_message_id TEXT NOT NULL REFERENCES messages(id),
  state TEXT NOT NULL,
  provider_snapshot TEXT NOT NULL,
  assistant_message_id TEXT REFERENCES messages(id),
  error_code TEXT,
  error_message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX generations_conversation_created_idx ON generations(conversation_id, created_at, id);
PRAGMA user_version = 3;
`); err != nil {
			return fmt.Errorf("apply SQLite migration 3: %w", err)
		}
		version = 3
	}
	if version == 3 {
		if _, err := tx.Exec(`
CREATE TABLE app_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  theme TEXT NOT NULL,
  locale TEXT NOT NULL,
  system_prompt TEXT NOT NULL
);
INSERT INTO app_settings (id, theme, locale, system_prompt) VALUES (1, 'system', 'system', '');
PRAGMA user_version = 4;
`); err != nil {
			return fmt.Errorf("apply SQLite migration 4: %w", err)
		}
		version = 4
	}
	if version == 4 {
		if _, err := tx.Exec(`
ALTER TABLE app_settings ADD COLUMN active_provider_id TEXT NOT NULL DEFAULT '';
ALTER TABLE app_settings ADD COLUMN active_model_id TEXT NOT NULL DEFAULT '';
PRAGMA user_version = 5;
`); err != nil {
			return fmt.Errorf("apply SQLite migration 5: %w", err)
		}
		version = 5
	}
	if version == 5 {
		if _, err := tx.Exec(`
ALTER TABLE conversations ADD COLUMN pinned_at INTEGER;
ALTER TABLE conversations ADD COLUMN archived_at INTEGER;
CREATE INDEX conversations_active_order_idx ON conversations(archived_at, pinned_at, updated_at, id);
CREATE INDEX conversations_archived_order_idx ON conversations(archived_at, updated_at, id);
PRAGMA user_version = 6;
`); err != nil {
			return fmt.Errorf("apply SQLite migration 6: %w", err)
		}
		version = 6
	}
	if version == 6 {
		if _, err := tx.Exec(`
ALTER TABLE app_settings ADD COLUMN active_model_set TEXT NOT NULL DEFAULT '[]';
CREATE TABLE generation_batches (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  client_request_id TEXT NOT NULL UNIQUE,
  user_message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  state TEXT NOT NULL,
  selected_generation_id TEXT,
  context_skipped INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX generation_batches_conversation_created_idx ON generation_batches(conversation_id, created_at, id);
CREATE TABLE generation_targets (
  id TEXT PRIMARY KEY,
  generation_batch_id TEXT NOT NULL REFERENCES generation_batches(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL,
  model_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  latest_generation_id TEXT,
  UNIQUE(generation_batch_id, position)
);
CREATE TABLE batch_context_items (
  generation_batch_id TEXT NOT NULL REFERENCES generation_batches(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  user_message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  selected_generation_id TEXT NOT NULL REFERENCES generations(id),
  PRIMARY KEY(generation_batch_id, position)
);
ALTER TABLE generations ADD COLUMN generation_batch_id TEXT REFERENCES generation_batches(id) ON DELETE CASCADE;
ALTER TABLE generations ADD COLUMN generation_target_id TEXT REFERENCES generation_targets(id) ON DELETE CASCADE;
CREATE INDEX generations_batch_target_created_idx ON generations(generation_batch_id, generation_target_id, created_at, id);
PRAGMA user_version = 7;
`); err != nil {
			return fmt.Errorf("apply SQLite migration 7: %w", err)
		}
		version = 7
	}
	if version == 7 {
		if _, err := tx.Exec(`
CREATE INDEX generation_targets_latest_generation_idx ON generation_targets(latest_generation_id);
PRAGMA user_version = 8;
`); err != nil {
			return fmt.Errorf("apply SQLite migration 8: %w", err)
		}
		version = 8
	}
	if version == 8 {
		if _, err := tx.Exec(`
ALTER TABLE generation_batches ADD COLUMN system_prompt TEXT NOT NULL DEFAULT '';
PRAGMA user_version = 9;
`); err != nil {
			return fmt.Errorf("apply SQLite migration 9: %w", err)
		}
		version = 9
	}
	if version == 9 {
		if _, err := tx.Exec(`
ALTER TABLE generation_batches ADD COLUMN context_frozen INTEGER NOT NULL DEFAULT 0;
PRAGMA user_version = 10;
`); err != nil {
			return fmt.Errorf("apply SQLite migration 10: %w", err)
		}
		version = 10
	}
	if version == 10 {
		if _, err := tx.Exec(`
ALTER TABLE app_settings ADD COLUMN temperature REAL;
ALTER TABLE app_settings ADD COLUMN top_p REAL;
ALTER TABLE app_settings ADD COLUMN max_tokens INTEGER;
ALTER TABLE generation_batches ADD COLUMN temperature REAL;
ALTER TABLE generation_batches ADD COLUMN top_p REAL;
ALTER TABLE generation_batches ADD COLUMN max_tokens INTEGER;
PRAGMA user_version = 11;
`); err != nil {
			return fmt.Errorf("apply SQLite migration 11: %w", err)
		}
		version = 11
	}
	if version == 11 {
		if _, err := tx.Exec(`
ALTER TABLE generations ADD COLUMN system_prompt TEXT NOT NULL DEFAULT '';
ALTER TABLE generations ADD COLUMN temperature REAL;
ALTER TABLE generations ADD COLUMN top_p REAL;
ALTER TABLE generations ADD COLUMN max_tokens INTEGER;
PRAGMA user_version = 12;
`); err != nil {
			return fmt.Errorf("apply SQLite migration 12: %w", err)
		}
		version = 12
	}
	if version == 12 {
		if _, err := tx.Exec(`
ALTER TABLE generations ADD COLUMN verification_snapshot TEXT NOT NULL DEFAULT '{}';
PRAGMA user_version = 13;
`); err != nil {
			return fmt.Errorf("apply SQLite migration 13: %w", err)
		}
		version = 13
	}
	if version == 13 {
		if _, err := tx.Exec(`
ALTER TABLE generation_batches ADD COLUMN input_content TEXT NOT NULL DEFAULT '';
ALTER TABLE generation_batches ADD COLUMN attachments TEXT NOT NULL DEFAULT '[]';
ALTER TABLE generation_batches ADD COLUMN attachment_data TEXT NOT NULL DEFAULT '[]';
PRAGMA user_version = 14;
`); err != nil {
			return fmt.Errorf("apply SQLite migration 14: %w", err)
		}
		version = 14
	}
	if version == 14 {
		if _, err := tx.Exec(`
ALTER TABLE provider_profiles ADD COLUMN credential_ref TEXT NOT NULL DEFAULT '';
PRAGMA user_version = 15;
`); err != nil {
			return fmt.Errorf("apply SQLite migration 15: %w", err)
		}
		version = 15
	}
	if version == 15 {
		if _, err := tx.Exec(conversationSearchMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 16: %w", err)
		}
		version = 16
	}
	if version == 16 {
		if _, err := tx.Exec(`ALTER TABLE generations ADD COLUMN metrics TEXT NOT NULL DEFAULT '{}'; PRAGMA user_version = 17;`); err != nil {
			return fmt.Errorf("apply SQLite migration 17: %w", err)
		}
		version = 17
	}
	if version == 17 {
		if _, err := tx.Exec(`ALTER TABLE messages ADD COLUMN reasoning TEXT NOT NULL DEFAULT ''; PRAGMA user_version = 18;`); err != nil {
			return fmt.Errorf("apply SQLite migration 18: %w", err)
		}
		version = 18
	}
	if version == 18 {
		if _, err := tx.Exec(`CREATE TABLE conversation_branches (conversation_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE, source_conversation_id TEXT NOT NULL, source_batch_id TEXT NOT NULL, source_title TEXT NOT NULL); PRAGMA user_version = 19;`); err != nil {
			return fmt.Errorf("apply SQLite migration 19: %w", err)
		}
		version = 19
	}
	if version == 19 {
		if _, err := tx.Exec(debateMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 20: %w", err)
		}
		version = 20
	}
	if version == 20 {
		if _, err := tx.Exec(`PRAGMA user_version = 21;`); err != nil {
			return fmt.Errorf("apply SQLite migration 21: %w", err)
		}
	}
	if version == 20 {
		version = 21
	}
	if version == 21 {
		if _, err := tx.Exec(`ALTER TABLE generation_batches ADD COLUMN web_search_policy TEXT NOT NULL DEFAULT '';
ALTER TABLE generations ADD COLUMN web_search_policy TEXT NOT NULL DEFAULT '';
ALTER TABLE generations ADD COLUMN web_search_run TEXT NOT NULL DEFAULT '{}';
ALTER TABLE generations ADD COLUMN web_search_info TEXT NOT NULL DEFAULT '{}';
ALTER TABLE messages ADD COLUMN web_sources TEXT NOT NULL DEFAULT '[]';
ALTER TABLE messages ADD COLUMN context_body TEXT NOT NULL DEFAULT '';
CREATE TABLE web_search_settings (id INTEGER PRIMARY KEY CHECK(id=1), configuration TEXT NOT NULL);
PRAGMA user_version=22;`); err != nil {
			return fmt.Errorf("apply SQLite migration 22: %w", err)
		}
		configuration, _ := json.Marshal(websearch.Defaults())
		if _, err := tx.Exec(`INSERT INTO web_search_settings(id,configuration) VALUES(1,?)`, string(configuration)); err != nil {
			return err
		}
		version = 22
	}
	if version == 22 {
		if _, err := tx.Exec(projectMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 23: %w", err)
		}
	}
	if version == 22 {
		version = 23
	}
	if version == 23 {
		if _, err := tx.Exec(`CREATE INDEX project_context_project_idx ON generation_project_contexts(json_extract(payload,'$.project_id')); CREATE INDEX project_sources_blob_idx ON project_sources(blob_hash); CREATE INDEX batch_project_sources_blob_idx ON batch_project_sources(blob_hash); PRAGMA user_version=24;`); err != nil {
			return fmt.Errorf("apply SQLite migration 24: %w", err)
		}
	}
	if version == 23 {
		version = 24
	}
	if version == 24 {
		if _, err := tx.Exec(localDocumentsMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 25: %w", err)
		}
	}
	if version == 24 {
		version = 25
	}
	if version == 25 {
		if _, err := tx.Exec(localCapabilitiesMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 26: %w", err)
		}
		version = 26
	}
	if version == 26 {
		if _, err := tx.Exec(speechMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 27: %w", err)
		}
		version = 27
	}
	if version == 27 {
		if _, err := tx.Exec(projectSearchSnapshotsMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 28: %w", err)
		}
		version = 28
	}
	if version == 28 {
		if err := migrateInteractive(tx); err != nil {
			return fmt.Errorf("apply SQLite migration 29: %w", err)
		}
		version = 29
	}
	if version == 29 {
		if _, err := tx.Exec(miniAppsMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 32: %w", err)
		}
		version = 32
	}
	if version == 32 {
		if _, err := tx.Exec(imageTurnSearchMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 33: %w", err)
		}
		version = 33
	}
	if version == 33 {
		if _, err := tx.Exec(conversationKindMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 34: %w", err)
		}
		version = 34
	}
	if version == 34 {
		if _, err := tx.Exec(libraryMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 35: %w", err)
		}
		version = 35
	}
	if version == 35 {
		if _, err := tx.Exec(visualMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 36: %w", err)
		}
		version = 36
	}
	if version == 36 {
		if err := migrateAttachmentHeaders(tx); err != nil {
			return fmt.Errorf("apply SQLite migration 37: %w", err)
		}
		version = 37
	}
	if version == 37 {
		if _, err = tx.Exec(memoryMigration + personalSkillMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 38: %w", err)
		}
		if preview {
			if _, err = tx.Exec(`INSERT INTO chat_library(id,project_id,kind,title,body,paused,revision,updated_at)
   SELECT id,project_id,'memory',substr(replace(replace(trim(body),char(10),' '),char(13),' '),1,48),body,0,revision,updated_at/1000000
   FROM preview_memories WHERE scope IN ('project','global');
   INSERT INTO conversation_memories(id,conversation_id,body,revision,updated_at)
   SELECT id,conversation_id,body,revision,updated_at/1000000 FROM preview_memories WHERE scope='conversation';
   DROP TABLE preview_memories;`); err != nil {
				return fmt.Errorf("import preview memories: %w", err)
			}
		}
		version = 38
	}
	if version == 38 {
		if _, err = tx.Exec(studioSearchMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 39: %w", err)
		}
		version = 39
	}
	if version == 39 {
		if _, err = tx.Exec(studioAudioMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 40: %w", err)
		}
		version = 40
	}
	if version == 40 {
		if _, err = tx.Exec(searchGraphMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 41: %w", err)
		}
		version = 41
	}
	if version == 41 {
		if _, err = tx.Exec(contextPrefixMigration); err != nil {
			return fmt.Errorf("apply SQLite migration 42: %w", err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit SQLite migration: %w", err)
	}
	return nil
}
