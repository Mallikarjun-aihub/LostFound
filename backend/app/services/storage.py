"""Image handling. Files are re-encoded with Pillow, which:
  - proves the file really is an image (not a disguised script),
  - removes EXIF metadata such as GPS location (privacy, PRD section 8),
  - resizes to save storage and bandwidth.
Files live on local disk for now; the same two functions can later point to Cloudinary/S3."""
import io
import secrets
from pathlib import Path

from fastapi import HTTPException
from PIL import Image, ImageOps, UnidentifiedImageError

from app.config import settings

Image.MAX_IMAGE_PIXELS = 40_000_000  # refuse "decompression bombs"
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}


def _dir() -> Path:
    path = Path(settings.upload_dir)
    path.mkdir(parents=True, exist_ok=True)
    return path


def path_for(name: str) -> Path:
    return _dir() / name


def save_image(raw: bytes) -> tuple[str, int, int]:
    """Returns (key, width, height). Writes <key>.jpg and <key>_t.jpg (thumbnail)."""
    if len(raw) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail="image_too_large")
    try:
        with Image.open(io.BytesIO(raw)) as probe:
            if probe.format not in ALLOWED_FORMATS:
                raise HTTPException(status_code=422, detail="image_type_not_allowed")
            img = ImageOps.exif_transpose(probe)
            img = img.convert("RGB")  # new image object: carries no metadata
    except HTTPException:
        raise
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, ValueError):
        raise HTTPException(status_code=422, detail="image_invalid") from None

    key = secrets.token_hex(16)
    full = img.copy()
    full.thumbnail((1600, 1600))
    full.save(path_for(f"{key}.jpg"), "JPEG", quality=85, optimize=True)
    thumb = img.copy()
    thumb.thumbnail((480, 480))
    thumb.save(path_for(f"{key}_t.jpg"), "JPEG", quality=80, optimize=True)
    return key, full.width, full.height


def delete_image(key: str) -> None:
    for name in (f"{key}.jpg", f"{key}_t.jpg"):
        path_for(name).unlink(missing_ok=True)
