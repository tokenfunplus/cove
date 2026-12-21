"""Offline Cove backups. Restore only to a new directory, preserving both originals."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile


def require(condition, message):
    if not condition:
        raise ValueError(message)


def closed(root):
    require(root.is_dir() and (root / "cove.sqlite").is_file(), "Expected a Cove data directory.")
    probe = subprocess.run(["lsof", "-nP", "-t", "+D", str(root)], capture_output=True)
    require(probe.returncode == 1 and not probe.stdout and not probe.stderr,
            "Cannot confirm an idle directory. Quit Cove and stop all Local Services.")


def inventory(root):
    require(not root.is_symlink() and root.is_dir(), "Expected an ordinary directory.")
    files = {}
    for item in sorted(root.rglob("*")):
        require(not item.is_symlink(), "Symbolic links are unsupported.")
        name = item.relative_to(root).as_posix()
        if item.is_dir():
            files[name] = None
            continue
        require(item.is_file(), "Unsupported entry in the data directory.")
        require(not name.endswith(("-wal", "-journal")) or item.stat().st_size == 0,
                "An uncheckpointed journal remains. Reopen and quit the original version first.")
        digest = hashlib.sha256()
        with item.open("rb") as source:
            for block in iter(lambda: source.read(1024 * 1024), b""):
                digest.update(block)
        files[name] = digest.hexdigest()
    require("cove.sqlite" in files and files["cove.sqlite"], "Missing main database.")
    return files


def check_database(data):
    database = data / "cove.sqlite"
    db = sqlite3.connect(database.as_uri() + "?mode=ro&immutable=1", uri=True)
    try:
        require(db.execute("PRAGMA user_version").fetchone()[0] > 0 and
                db.execute("PRAGMA integrity_check").fetchall() == [("ok",)] and
                not db.execute("PRAGMA foreign_key_check").fetchone(),
                "Cove database verification failed.")
    finally:
        db.close()


def verified(backup):
    manifest = backup / "inventory.json"
    require(not manifest.is_symlink() and manifest.is_file(), "Missing backup inventory.")
    data = backup / "data"
    files = inventory(data)
    require(files == json.loads(manifest.read_text()), "Backup contents have changed.")
    check_database(data)
    return files


def run(mode, src, dest):
    require(not src.is_symlink(), "Use the original directory.")
    src = src.resolve(strict=True)
    if mode == "verify":
        require(dest is None, "Verification takes one argument.")
        verified(src)
        return
    require(dest and not dest.is_symlink() and not dest.exists(), "Choose a new, unused destination.")
    dest = dest.resolve()
    require(src not in dest.parents, "Keep the backup and data directories separate.")
    if mode == "create":
        closed(src)
        data = src
        expected = inventory(data)
    else:
        expected = verified(src)
        data = src / "data"
    with tempfile.TemporaryDirectory(dir=dest.parent, prefix=".cove-copy-") as tmp:
        stage = Path(tmp)
        output = stage / "data"
        shutil.copytree(data, output, symlinks=True)
        output.chmod(0o700)
        require(inventory(output) == expected == inventory(data), "Data changed while copying. Retry offline.")
        check_database(output)
        if mode == "create":
            closed(src)
            (stage / "inventory.json").write_text(json.dumps(expected, sort_keys=True))
        # Reserve the destination without ever replacing a user's existing directory.
        dest.mkdir(mode=0o700)
        try:
            (stage if mode == "create" else output).rename(dest)
        except OSError:
            dest.rmdir()
            raise


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["create", "verify", "restore"])
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path, nargs="?")
    args = parser.parse_args()
    try:
        run(args.mode, args.source, args.destination)
    except (ValueError, OSError, sqlite3.Error) as error:
        description = str(error) if type(error) is ValueError else "Check permissions, lsof, storage and database integrity."
        sys.exit("Cove backup failed. " + description)
    print("Cove " + args.mode + " completed and verified.")
