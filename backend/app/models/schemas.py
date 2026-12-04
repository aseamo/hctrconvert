"""
HctrConvert — Pydantic Models & API Contracts (Schemas)
───────────────────────────────────────────────────────
Contract-first request/response schemas and boundary validators for the API layer.
"""
from __future__ import annotations

import re
from enum import Enum
from pydantic import BaseModel, Field, field_validator

ALLOWED_PAGE_SIZES = {"A4", "A3", "Letter", "Legal"}
RESOLUTION_RE = re.compile(r"^\d{2,5}x\d{2,5}$")
MIN_VIDEO_DIM = 16
MAX_VIDEO_WIDTH = 7680
MAX_VIDEO_HEIGHT = 4320


class FileCategory(str, Enum):
    DOCUMENT = "document"
    IMAGE = "image"
    AUDIO = "audio"
    VIDEO = "video"


SUPPORTED_FORMATS: dict[FileCategory, set[str]] = {
    FileCategory.DOCUMENT: {"pdf", "docx", "odt", "rtf", "txt", "xlsx", "ods", "csv", "pptx", "odp", "html"},
    FileCategory.IMAGE:    {"jpg", "jpeg", "png", "webp", "gif", "bmp", "tiff", "avif", "ico", "tga", "heic", "heif", "jxl", "pdf", "eps"},
    FileCategory.AUDIO:    {"mp3", "wav", "flac", "aac", "ogg", "opus", "m4a", "wma", "aiff"},
    FileCategory.VIDEO:    {"mp4", "mkv", "avi", "mov", "webm", "wmv", "flv", "3gp", "ts", "ogv", "gif"},
}

INPUT_EXTENSIONS: dict[FileCategory, set[str]] = {
    FileCategory.DOCUMENT: {
        ".pdf", ".docx", ".doc", ".odt", ".rtf", ".txt", ".xlsx", ".xls",
        ".ods", ".csv", ".pptx", ".ppt", ".odp", ".html", ".md", ".epub",
    },
    FileCategory.IMAGE: {
        ".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp", ".tiff", ".tif",
        ".avif", ".ico", ".svg", ".heic", ".heif", ".psd", ".eps",
        ".tga", ".pcx", ".jxl", ".qoi", ".dds", ".ppm",
    },
    FileCategory.AUDIO: {
        ".mp3", ".wav", ".flac", ".aac", ".ogg", ".opus", ".m4a", ".wma",
        ".aiff", ".aif", ".ape", ".wv", ".mka", ".au", ".mp2",
    },
    FileCategory.VIDEO: {
        ".mp4", ".mkv", ".avi", ".mov", ".wmv", ".flv", ".webm", ".m4v",
        ".3gp", ".ts", ".ogv", ".mpg", ".mpeg", ".asf", ".rmvb",
    },
}


def detect_category(extension: str) -> FileCategory | None:
    """Detect file category from its extension."""
    ext = extension.lower()
    for cat, exts in INPUT_EXTENSIONS.items():
        if ext in exts:
            return cat
    return None


class ConvertOptions(BaseModel):
    """Boundary contract for conversion parameters validated before reading upload bytes."""

    quality: int = Field(90, ge=1, le=100)
    width: int = Field(0, ge=0, le=16384)
    height: int = Field(0, ge=0, le=16384)
    bitrate: str = "192"
    sample_rate: str = "44100"
    resolution: str = "original"
    fps: str = "original"
    crf: int = Field(23, ge=0, le=51)
    page_size: str = "A4"

    @field_validator("bitrate")
    @classmethod
    def validate_bitrate(cls, v: str) -> str:
        if not v.isdigit() or not (32 <= int(v) <= 1500):
            raise ValueError(f"Invalid audio bitrate: {v}")
        return v

    @field_validator("sample_rate")
    @classmethod
    def validate_sample_rate(cls, v: str) -> str:
        if not v.isdigit() or not (8000 <= int(v) <= 192000):
            raise ValueError(f"Invalid audio sample rate: {v}")
        return v

    @field_validator("resolution")
    @classmethod
    def validate_resolution(cls, v: str) -> str:
        if v == "original":
            return v
        if not RESOLUTION_RE.match(v):
            raise ValueError(f"Invalid video resolution: {v}")
        w_val, h_val = (int(part) for part in v.split("x"))
        if not (MIN_VIDEO_DIM <= w_val <= MAX_VIDEO_WIDTH and MIN_VIDEO_DIM <= h_val <= MAX_VIDEO_HEIGHT):
            raise ValueError(
                f"Video resolution out of bounds (max {MAX_VIDEO_WIDTH}x{MAX_VIDEO_HEIGHT}): {v}"
            )
        return v

    @field_validator("fps")
    @classmethod
    def validate_fps(cls, v: str) -> str:
        if v != "original" and (not v.isdigit() or not (1 <= int(v) <= 240)):
            raise ValueError(f"Invalid video frame rate: {v}")
        return v

    @field_validator("page_size")
    @classmethod
    def validate_page_size(cls, v: str) -> str:
        if v not in ALLOWED_PAGE_SIZES:
            raise ValueError(f"Invalid page size: {v}")
        return v


class ServiceLimits(BaseModel):
    max_file_size_mb: int
    rate_limit_requests: int
    rate_limit_window_seconds: int
    max_concurrent_jobs: int


class HealthResponse(BaseModel):
    status: str = "ok"
    version: str
    dependencies: dict[str, bool] = Field(default_factory=dict)
    limits: ServiceLimits


class FormatCapability(BaseModel):
    inputs: list[str]
    outputs: list[str]


class ErrorFieldDetail(BaseModel):
    field: str
    message: str


class ErrorResponse(BaseModel):
    detail: str
    error_code: str
    request_id: str | None = None
    errors: list[ErrorFieldDetail] | None = None
