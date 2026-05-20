"""Image preprocessing helpers for the OCR pipeline.

OpenAI Vision only accepts a limited set of formats (png/jpeg/gif/webp)
and a bounded resolution. iPhone HEIC/HEIF captures and huge phone
photos fail without re-encoding. This module is the single place where
that normalisation happens.
"""
import base64 as _b64
from io import BytesIO

from core.config import logger


def ensure_jpeg_base64(image_base64: str) -> str:
    """Re-encode whatever image the client sent into a plain JPEG base64
    string (no data:URL prefix).

    Falls back to the original input if Pillow can't decode it — better
    to let OpenAI return a clean rejection than to silently drop the
    user's photo.
    """
    try:
        from PIL import Image, ImageOps

        raw = _b64.b64decode(image_base64, validate=False)
        img = Image.open(BytesIO(raw))
        img = ImageOps.exif_transpose(img)
        if img.mode in ("RGBA", "LA", "P"):
            img = img.convert("RGB")
        # Bound the resolution: enough detail to read tiny receipt text,
        # not so big that OpenAI rejects the payload.
        img.thumbnail((1800, 1800), Image.Resampling.LANCZOS)
        buf = BytesIO()
        img.save(buf, format="JPEG", quality=88, optimize=True)
        out = _b64.b64encode(buf.getvalue()).decode("ascii")
        logger.info(
            "image normalized: %d B raw → %d B jpeg (%dx%d)",
            len(raw), len(buf.getvalue()), img.size[0], img.size[1],
        )
        return out
    except Exception as e:
        logger.warning(f"ensure_jpeg_base64 fallback (passthrough): {e}")
        return image_base64
