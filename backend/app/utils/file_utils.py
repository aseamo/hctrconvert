"""
HctrConvert — File Utilities
────────────────────────────
Helpers for file I/O, path sanitization, upload magic-byte verification,
contained destructive cleanup, and orphan temp-file sweeping.
"""
from __future__ import annotations

import re
import time
import uuid
import shutil
from pathlib import Path
from contextlib import contextmanager
from typing import Generator

from app.core.config import get_settings
from app.core.exceptions import UnsupportedFormatError
from app.core.logging import get_logger

logger = get_logger(__name__)

_JOB_ID_RE = re.compile(r"^[a-f0-9]{16}$")
_EXECUTABLE_MAGICS = (
    b"MZ",
    b"\x7fELF",
    b"\xcf\xfa\xed\xfe",
    b"\xfe\xed\xfa\xcf",
    b"\xce\xfa\xed\xfe",
    b"\xfe\xed\xfa\xce",
    b"\xca\xfe\xba\xbe",
)
_TEXT_EXTS = {".txt", ".md", ".csv", ".html"}
_ZIP_CONTAINER_EXTS = {".docx", ".xlsx", ".pptx", ".odt", ".ods", ".odp", ".epub"}


def generate_job_id() -> str:
    """Generate a unique job identifier."""
    return uuid.uuid4().hex[:16]


def sanitize_filename(filename: str) -> str:
    """
    Strip dangerous characters from a filename.
    Prevents directory traversal, leading-dot hidden names, and special char injection.
    """
    name = Path(filename).name
    name = re.sub(r"[^\w\-.]", "_", name)
    name = re.sub(r"\.{2,}", ".", name)
    name = re.sub(r"_{2,}", "_", name)
    name = name.lstrip(".")
    return name or "unnamed"


def _allowed_roots() -> tuple[Path, Path]:
    settings = get_settings()
    return settings.UPLOAD_DIR.resolve(), settings.OUTPUT_DIR.resolve()


def _is_strictly_within_allowed_root(path: Path) -> bool:
    """
    Verify `path` sits strictly below UPLOAD_DIR or OUTPUT_DIR (at least one level deep).
    For symlinks, inspect the resolved parent directory so symlinked paths inside the root
    cannot point deletions outside it.
    """
    try:
        candidate = path.parent.resolve() / path.name if path.is_symlink() else path.resolve()
    except OSError:
        return False

    for root in _allowed_roots():
        if candidate != root and candidate.is_relative_to(root):
            return True
    return False


def get_input_path(job_id: str, extension: str) -> Path:
    """Build and verify the input file path for a conversion job."""
    if not _JOB_ID_RE.fullmatch(job_id):
        raise ValueError("Invalid job identifier.")
    settings = get_settings()
    target = settings.UPLOAD_DIR / f"{job_id}{extension}"
    if not _is_strictly_within_allowed_root(target):
        raise ValueError("Input path escaped allowed directory.")
    return target


def get_output_path(job_id: str, stem: str, target_format: str) -> Path:
    """Build and verify the output file path for a conversion job."""
    if not _JOB_ID_RE.fullmatch(job_id):
        raise ValueError("Invalid job identifier.")
    settings = get_settings()
    safe_stem = sanitize_filename(stem).replace(".", "_") or "output"
    target = settings.OUTPUT_DIR / f"{job_id}_{safe_stem}.{target_format}"
    if not _is_strictly_within_allowed_root(target):
        raise ValueError("Output path escaped allowed directory.")
    return target


def validate_file_signature(path: Path, ext: str) -> None:
    """
    Verify magic bytes / structural headers against the declared extension and
    block disguised executable binaries or XXE-bearing SVG payloads.
    """
    with path.open("rb") as f:
        header = f.read(4096)

    if any(header.startswith(magic) for magic in _EXECUTABLE_MAGICS):
        raise UnsupportedFormatError("Executable binaries are not permitted.")

    ext_l = ext.lower()
    if ext_l not in _TEXT_EXTS and header.startswith(b"#!"):
        raise UnsupportedFormatError("Executable script payloads are not permitted.")

    if ext_l == ".pdf" and not header.startswith(b"%PDF-"):
        raise UnsupportedFormatError("Invalid PDF signature.")
    if ext_l == ".png" and not header.startswith(b"\x89PNG\r\n\x1a\n"):
        raise UnsupportedFormatError("Invalid PNG signature.")
    if ext_l in (".jpg", ".jpeg") and not header.startswith(b"\xff\xd8\xff"):
        raise UnsupportedFormatError("Invalid JPEG signature.")
    if ext_l == ".gif" and not (header.startswith(b"GIF87a") or header.startswith(b"GIF89a")):
        raise UnsupportedFormatError("Invalid GIF signature.")
    if ext_l == ".bmp" and not header.startswith(b"BM"):
        raise UnsupportedFormatError("Invalid BMP signature.")
    if ext_l == ".webp" and not (len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP"):
        raise UnsupportedFormatError("Invalid WebP signature.")
    if ext_l in _ZIP_CONTAINER_EXTS and not header.startswith(b"PK"):
        raise UnsupportedFormatError(f"Invalid {ext_l.lstrip('.').upper()} archive signature.")

    if ext_l == ".svg":
        head_text = header.decode("utf-8", errors="ignore").lower()
        if "<!entity" in head_text:
            raise UnsupportedFormatError("SVG XML entity declarations are not allowed.")
        if "<svg" not in head_text:
            raise UnsupportedFormatError("Invalid SVG document header.")


def cleanup_files(*paths: Path) -> None:
    """Safely delete temporary files/directories strictly within allowed temp roots."""
    for p in paths:
        if not _is_strictly_within_allowed_root(p):
            logger.warning(f"Refused destructive cleanup outside allowed roots: {p}")
            continue
        try:
            if p.is_symlink() or p.is_file():
                p.unlink(missing_ok=True)
                logger.debug(f"Cleaned up: {p}")
            elif p.is_dir():
                shutil.rmtree(p, ignore_errors=True)
                logger.debug(f"Cleaned up dir: {p}")
        except Exception as e:
            logger.warning(f"Failed to clean up {p}: {e}")


def sweep_stale_temp_files(max_age_seconds: int | None = None) -> int:
    """
    Remove orphaned temporary files/directories older than `max_age_seconds`.
    Returns the number of removed entries.
    """
    settings = get_settings()
    ttl = settings.CLEANUP_AFTER_SECONDS if max_age_seconds is None else max_age_seconds
    cutoff = time.time() - ttl
    removed = 0

    for folder in (settings.UPLOAD_DIR, settings.OUTPUT_DIR):
        if not folder.exists():
            continue
        for entry in list(folder.iterdir()):
            if not _is_strictly_within_allowed_root(entry):
                logger.warning(f"Skipped unsafe sweep target: {entry}")
                continue
            try:
                stat_res = entry.lstat() if entry.is_symlink() else entry.stat()
                if stat_res.st_mtime <= cutoff:
                    cleanup_files(entry)
                    removed += 1
            except FileNotFoundError:
                continue
            except Exception as e:
                logger.warning(f"Stale sweep skipped {entry}: {e}")

    if removed:
        logger.info(f"Swept {removed} stale temporary item(s)")
    return removed


@contextmanager
def temp_file_context(*paths: Path) -> Generator[None, None, None]:
    """Context manager that cleans up temp files if an exception occurs."""
    try:
        yield
    except Exception:
        cleanup_files(*paths)
        raise
