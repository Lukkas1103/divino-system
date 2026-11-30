"""Cria uma cópia do projeto para o Lucas OS, sem segredos locais."""

from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / ".drive-sync" / "frangueira-source.zip"
ROOT_FILES = (
    ".env.example",
    ".gitignore",
    "AGENTS.md",
    "FRANGUEIRA_CONTEXTO.md",
    "README.md",
    "index.html",
    "ruff.toml",
    "backend/pytest.ini",
    "backend/requirements-local.txt",
    "backend/pyproject.toml",
    "backend/worker.py",
    "backend/wrangler.jsonc",
)
SOURCE_DIRS = ("backend/app", "backend/tests", "backend/scripts", "backend/migrations", "frontend", "tools/wrangler", "Documentações")
EXCLUDED_PARTS = {".git", ".venv", ".env", ".env.local", "__pycache__", ".pytest_cache", ".ruff_cache", ".drive-sync", "node_modules", "dist"}
EXCLUDED_SUFFIXES = {".pyc", ".pyo", ".pem", ".key"}


def included_files() -> list[Path]:
    files = [ROOT / name for name in ROOT_FILES if (ROOT / name).is_file()]
    for directory in SOURCE_DIRS:
        source = ROOT / directory
        if source.is_dir():
            files.extend(path for path in source.rglob("*") if path.is_file())
    return sorted(
        {
            path
            for path in files
            if not path.is_symlink()
            and not any(part in EXCLUDED_PARTS for part in path.relative_to(ROOT).parts)
            and path.suffix.lower() not in EXCLUDED_SUFFIXES
        },
        key=lambda path: path.relative_to(ROOT).as_posix(),
    )


def main() -> None:
    OUTPUT.parent.mkdir(exist_ok=True)
    manifest = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "files": {},
    }
    with ZipFile(OUTPUT, "w", compression=ZIP_DEFLATED) as archive:
        for path in included_files():
            name = path.relative_to(ROOT).as_posix()
            data = path.read_bytes()
            archive.writestr(name, data)
            manifest["files"][name] = sha256(data).hexdigest()
        archive.writestr("snapshot-manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
    print(f"{OUTPUT} | {len(manifest['files'])} arquivos | sha256={sha256(OUTPUT.read_bytes()).hexdigest()}")


if __name__ == "__main__":
    main()
