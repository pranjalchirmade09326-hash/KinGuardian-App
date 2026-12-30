"""Local-only PDF and image text/OCR reader for KinGuardian (Task C).

Supports PDF (digital via pypdf, scanned pages via pypdfium2 + Tesseract),
PNG, and JPEG validated strictly by magic bytes. Sends zero bytes or text
to any external network service.
"""

from __future__ import annotations

from io import BytesIO
import os
from typing import Any

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_PDF_PAGES = 10
MAX_IMAGE_PIXELS = 36_000_000


class DocumentValidationError(Exception):
    """Structured validation or local OCR failure with HTTP status code."""

    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


def sniff_document_mime(raw_bytes: bytes) -> str:
    """Detect supported clinical file type strictly from file header bytes."""
    if raw_bytes.startswith(b"%PDF-"):
        return "application/pdf"
    if raw_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if raw_bytes.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    raise DocumentValidationError(
        415,
        "UNSUPPORTED_DOCUMENT_TYPE",
        "Unsupported file content. Only valid PDF, PNG, and JPEG files are allowed.",
    )


def _run_tesseract_ocr(image: Any) -> str:
    """Run local Tesseract OCR on a PIL Image without external network calls."""
    import pytesseract

    custom_cmd = (os.getenv("TESSERACT_CMD") or "").strip()
    if custom_cmd:
        pytesseract.pytesseract.tesseract_cmd = custom_cmd
    try:
        return pytesseract.image_to_string(image, lang="eng") or ""
    except pytesseract.TesseractNotFoundError as exc:
        raise DocumentValidationError(
            503,
            "OCR_UNAVAILABLE",
            "Local Tesseract OCR is not installed; install Tesseract OCR to process images or scanned PDFs.",
        ) from exc
    except Exception as exc:
        raise DocumentValidationError(
            422,
            "OCR_FAILED",
            f"Unable to read image locally ({type(exc).__name__}).",
        ) from exc


def _read_pdf_text(raw_bytes: bytes) -> tuple[str, int, int]:
    """Extract embedded text from PDF pages, falling back to local OCR for scanned pages."""
    import pypdf

    try:
        reader = pypdf.PdfReader(BytesIO(raw_bytes), strict=False)
    except Exception as exc:
        raise DocumentValidationError(
            422,
            "INVALID_PDF",
            "Uploaded PDF could not be opened locally.",
        ) from exc

    if getattr(reader, "is_encrypted", False):
        raise DocumentValidationError(
            422,
            "ENCRYPTED_PDF_UNSUPPORTED",
            "Password-protected PDFs are not supported; please upload an unencrypted clinical PDF.",
        )

    page_count = len(reader.pages)
    if page_count == 0:
        raise DocumentValidationError(422, "EMPTY_PDF", "Uploaded PDF contains no pages.")
    if page_count > MAX_PDF_PAGES:
        raise DocumentValidationError(
            422,
            "PDF_PAGE_LIMIT_EXCEEDED",
            f"PDF exceeds the {MAX_PDF_PAGES}-page local processing limit ({page_count} pages).",
        )

    page_texts: list[str] = []
    ocr_pages = 0
    pdfium_doc = None
    try:
        for idx, page in enumerate(reader.pages):
            embedded = (page.extract_text() or "").strip()
            if len(embedded) >= 20:
                page_texts.append(embedded)
                continue

            # Scanned/image page fallback rendered locally via pypdfium2 + Tesseract
            if pdfium_doc is None:
                import pypdfium2 as pdfium

                pdfium_doc = pdfium.PdfDocument(raw_bytes)
            bitmap = pdfium_doc[idx].render(scale=2.0)
            pil_img = bitmap.to_pil()
            ocr_text = _run_tesseract_ocr(pil_img).strip()
            ocr_pages += 1
            if ocr_text:
                page_texts.append(ocr_text)
    finally:
        if pdfium_doc is not None and hasattr(pdfium_doc, "close"):
            pdfium_doc.close()

    return "\n".join(page_texts), page_count, ocr_pages


def _read_image_text(raw_bytes: bytes) -> str:
    """Validate raster image integrity/size and run local Tesseract OCR."""
    from PIL import Image, ImageOps

    previous_max = Image.MAX_IMAGE_PIXELS
    Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
    try:
        with Image.open(BytesIO(raw_bytes)) as img:
            width, height = img.size
            if width <= 0 or height <= 0 or (width * height) > MAX_IMAGE_PIXELS:
                raise DocumentValidationError(
                    422,
                    "IMAGE_DIMENSIONS_EXCEEDED",
                    "Image resolution is invalid or exceeds safety limits.",
                )
            normalized = ImageOps.exif_transpose(img).convert("RGB")
            return _run_tesseract_ocr(normalized).strip()
    except DocumentValidationError:
        raise
    except Exception as exc:
        raise DocumentValidationError(
            422,
            "INVALID_IMAGE",
            f"Uploaded image could not be decoded locally ({type(exc).__name__}).",
        ) from exc
    finally:
        Image.MAX_IMAGE_PIXELS = previous_max


def read_document_bytes(raw_bytes: bytes, *, declared_mime: str | None = None) -> dict[str, Any]:
    """Validate size and magic-byte type, then extract text locally without external calls."""
    if not raw_bytes:
        raise DocumentValidationError(400, "EMPTY_DOCUMENT", "Uploaded file is empty.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise DocumentValidationError(
            413,
            "DOCUMENT_TOO_LARGE",
            f"Uploaded file exceeds the {MAX_UPLOAD_BYTES // (1024 * 1024)} MB size limit.",
        )

    detected_mime = sniff_document_mime(raw_bytes)
    if detected_mime == "application/pdf":
        text, page_count, ocr_pages = _read_pdf_text(raw_bytes)
        return {
            "detected_mime": detected_mime,
            "declared_mime": declared_mime,
            "page_count": page_count,
            "ocr_pages": ocr_pages,
            "text": text,
        }

    text = _read_image_text(raw_bytes)
    return {
        "detected_mime": detected_mime,
        "declared_mime": declared_mime,
        "page_count": 1,
        "ocr_pages": 1,
        "text": text,
    }
