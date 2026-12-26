# Back up and restore local work

This extends [schema migration](0052-combine-projects-and-local-model-storage-migrations.md),
[Launcher actions](0043-streamline-launcher-menu-and-onboarding.md) and
[photo storage](0113-store-photos-in-installed-copies.md). The Local Service
requires exclusive access to its data directory for its entire lifetime.
Multiple browser windows can still share the same Local Service. A separately
started service needs its own data directory.

## Use

In the Mac menu bar, open **Backups → Back Up Now…**. Save open drafts
and finish active work first. After confirmation, Cove stops its service,
creates and checks a local copy, then restarts. Open a fresh Chat session
from the menu. **Restore Backup…** offers dated copies with sizes and
reasons. Confirm **Verify and Restore** to replace the current saved work,
privacy policy and Mini App permissions. The displaced data becomes a
**Before restore** copy. Review restored settings before sharing anything.

With the Local Service stopped, the bundled service executable also accepts
`--backup`, `--list-backups` and `--restore-backup <id>`. These commands use
the same directory as normal startup, respect `COVE_DATA_DIR`, open no
network listener and return only local backup metadata. Use the UUID from
the listing. Arbitrary input paths are rejected.

## Scope

Cove stores each copy in a private UUID directory under **Cove Backups**
beside its database. Protected installations keep these folders inside the
mounted Cove volume. Enabling data protection also moves existing backups
inside the volume. A plain installation stores plain local copies. Keep a
separate protected backup off the original disk for hardware failure.

- Included are the main SQLite database and journals, conversations,
  attachment originals, Projects, saved Canvases, memories, document library,
  settings stored in SQLite, project privacy policy, installed Mini App
  releases, databases, permissions, saved photos and pending task records.
- Excluded are Keychain and plaintext test credentials, model downloads,
  extension grants, session tokens, the App transfer identity, network
  preferences, logs, browser-only state, incomplete photo uploads and
  unsaved drafts. Restoring a profile
  never restores its key. Check saved connections before using them.
- Restoring a full copy restores the permissions saved at that point.
  Per-App database backups retain their existing narrower scope.
- Clearing history and uninstalling an App leave earlier backups intact.
  Backups share the original storage device and remain until removed. With
  Cove stopped, a plain installation can remove an unwanted backup by its
  entire UUID directory. Never change an in-progress restore directory.

## Startup and recovery

Before opening SQLite, an existing installation is backed up on its first
run with this feature, on a change of host release or schema, or when an
older database has replaced the current one. The Local Service records the
version only after startup checks. A fresh installation starts without an
empty backup. A backup failure prevents the upgrade. The Launcher allows
additional startup time after an explicit service progress record.

The service walks a fixed set of local stores, rejects symbolic links, and
compares a SHA-256 digest of ordered names, sizes and bytes against an
independent read of the staged copy. This detects accidental damage. It does
not authenticate a backup from an untrusted source. Only restore trusted
local copies.

Restore checks the saved digest and exercises SQLite integrity, schema
migration, project policy decoding and Mini App startup in a disposable copy.
The previous stores move into a recovery directory before any replacement is
installed. A durable marker distinguishes these two phases. A single rename
publishes the previous state as a new backup and commits the replacement.
Until then, failures and subsequent startups run the same idempotent rollback
under the exclusive directory lock. Conflicting or damaged recovery files
block startup instead of overwriting either copy. Saved older databases stay
at their original schema. Restoring through the current build migrates only
the working copy to the current schema.
