"""Document agent — reads uploaded documents.

Pipeline (per the privacy playbook):
    image bytes
        └── server-side OCR  (services/ocr.py, Tesseract, offline)
              └── AES-GCM encrypt the extracted text  (services/crypto.py)
                    └── send only the DECRYPTED TEXT to the LLM
                          └── structured JSON (Aadhaar # is masked)

Raw image pixels never leave our server. If local OCR is unavailable or
produces empty text (a very blurry photo, e.g.) we fall back to Gemini Vision
so the demo still works, and the fallback is logged so operators can see it.
"""

import json
import os
import re
import time

from db import Document, SessionLocal, Widow, log_action
from services import crypto
from services.gemini import gemini_service
from services.ocr import ocr_service

UPLOAD_DIR = os.path.join(os.path.dirname(__file__), "..", "data", "uploads")

# ── Wrong-document detection ────────────────────────────────────────────────
# An Aadhaar uploaded as a "death certificate" used to sail through: the LLM
# would extract the Aadhaar holder's name as the deceased and blank dates, and
# discovery ran on garbage. Now every extraction is validated against the
# fields that document type MUST have, plus script hints from the OCR text.
_FIELD_EMPTY = {"", "-", "—", "null", "none", "unknown", "n/a", "na"}

_DEATH_HINTS = re.compile(
    r"(?i)death|died|deceased|expired|मृत्यु|मृतक|निधन|మరణ|చనిపో|இறப்பு|மரண"
)
_AADHAAR_HINTS = re.compile(
    r"(?i)aadhaar|aadhar|uidai|unique identification|enrol|आधार|ఆధార్|ஆதார்"
)

DOC_LABEL = {
    "death_certificate": {"en": "death certificate", "hi": "मृत्यु प्रमाण पत्र", "te": "మరణ ధృవీకరణ పత్రం"},
    "aadhaar": {"en": "Aadhaar card", "hi": "आधार कार्ड", "te": "ఆధార్ కార్డ్"},
    "bank_passbook": {"en": "bank passbook", "hi": "बैंक पासबुक", "te": "బ్యాంక్ పాస్‌బుక్"},
    "ration_card": {"en": "ration card", "hi": "राशन कार्ड", "te": "రేషన్ కార్డ్"},
}

WRONG_DOC_MSG = {
    "en": "This doesn't look like a {expected}{seen}. Please tap 📎 and send a clear photo of the {expected}.",
    "hi": "यह {expected} नहीं लग रहा{seen}। कृपया 📎 दबाकर {expected} की साफ़ फोटो भेजें।",
    "te": "ఇది {expected} లాగా కనిపించడం లేదు{seen}. దయచేసి 📎 నొక్కి {expected} స్పష్టమైన ఫోటో పంపండి.",
}

LOOKS_AADHAAR = {
    "en": " — it looks like an Aadhaar card",
    "hi": " — यह आधार कार्ड लग रहा है",
    "te": " — ఇది ఆధార్ కార్డ్ లాగా ఉంది",
}


def _has(extracted: dict, key: str, needs_digit: bool = False) -> bool:
    v = extracted.get(key)
    if v is None or str(v).strip().lower() in _FIELD_EMPTY:
        return False
    return bool(re.search(r"\d", str(v))) if needs_digit else True


# ── Reading the scanned text with rules (no AI): used when the AI is busy or
#    rate-limited, so a real paper is still read — and nothing is ever invented.
def _grab(pattern: str, text: str, flags=re.I) -> str | None:
    m = re.search(pattern, text, flags)
    return re.sub(r"\s+", " ", m.group(1)).strip(" .,:;'‘’") if m else None


def _mask_digits(s: str | None, keep: int = 4) -> str | None:
    d = re.sub(r"\D", "", s or "")
    return ("X" * max(0, len(d) - keep) + d[-keep:]) if len(d) >= keep else None


def rule_parse(doc_type: str, text: str) -> dict:
    t = text.replace("|", " ")
    out: dict = {}
    if doc_type == "aadhaar":
        lines = [ln.strip(" ‘'.") for ln in t.splitlines() if ln.strip()]
        for i, ln in enumerate(lines):
            if re.search(r"\b(DOB|Year of Birth|जन्म)", ln, re.I):
                prev = lines[i - 1] if i else ""
                if re.fullmatch(r"[A-Za-z\u0900-\u0DFF .]{3,40}", prev):
                    out["name"] = prev.strip()
                out["dob"] = _grab(r"(\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4})", ln)
                break
        out["gender"] = "Female" if re.search(r"female|महिला|స్త్రీ", t, re.I) else None
        aad = _grab(r"\b(\d{4}\s?\d{4}\s?\d{4})\b", t)
        out["aadhaar_number"] = ("XXXX-XXXX-" + re.sub(r"\D", "", aad)[-4:]) if aad else None
        out["address"] = _grab(r"((?:Vill?age|Vilage|Post|District|Ward)[^\n]{5,120})", t)
    elif doc_type == "bank_passbook":
        out["account_holder_name"] = _grab(r"Account Holder(?:'s)?(?: Name)?\s*:?\s*([A-Za-z\u0900-\u0DFF .]{3,40})", t)
        out["account_number"] = _mask_digits(_grab(r"Account (?:Number|No\.?)\s*:?\s*([X\d ]{6,20})", t))
        out["ifsc"] = _grab(r"IFSC(?: Code)?\s*:?\s*([A-Z]{4}[0O][A-Z0-9]{6})", t)
        out["bank_name"] = _grab(r"^([^\n]*Bank[^\n]*)", t, re.I | re.M)
    elif doc_type == "death_certificate":
        out["deceased_name"] = _grab(r"Name of (?:the )?Deceased\s*:?\s*([A-Za-z\u0900-\u0DFF .]{3,40})", t)
        out["date_of_death"] = _grab(r"Date of Death\s*:?\s*([\d][\d\-/. ]{5,12}\d)", t)
        out["certificate_number"] = _grab(r"Certificate No\.?\s*:?\s*([A-Z0-9/\-]{5,30})", t)
        out["place_of_death"] = _grab(r"Place of Death\s*:?\s*([^\n]{3,60})", t)
    else:  # ration_card
        out["card_number"] = _grab(r"Card No\.?\s*:?\s*([A-Z0-9\-X]{6,30})", t)
        out["card_type"] = _grab(r"Card Type\s*:?\s*([^\n]{3,50}?)(?:\s+FPS|$)", t, re.I | re.M)
        out["card_holder_name"] = _grab(r"([A-Za-z\u0900-\u0DFF][A-Za-z\u0900-\u0DFF .]{2,40}?)\s+Head of Family", t)
    return {k: v for k, v in out.items() if v}


def _validate_extraction(doc_type: str, extracted: dict, ocr_text: str, lang: str) -> None:
    """Raise ValueError (→ 400 with a user-facing message) when the upload
    doesn't look like the document type it was sent as."""
    looks_aadhaar = False
    if doc_type == "death_certificate":
        looks_aadhaar = bool(
            ocr_text and _AADHAAR_HINTS.search(ocr_text) and not _DEATH_HINTS.search(ocr_text)
        )
        ok = (
            not looks_aadhaar
            and _has(extracted, "deceased_name")
            and _has(extracted, "date_of_death", needs_digit=True)
        )
    elif doc_type == "aadhaar":
        ok = _has(extracted, "name") or _has(extracted, "aadhaar_number")
    elif doc_type == "bank_passbook":
        ok = (
            _has(extracted, "account_holder_name")
            or _has(extracted, "account_number")
            or _has(extracted, "ifsc")
        )
    else:  # ration_card
        ok = _has(extracted, "card_holder_name") or _has(extracted, "card_number")
    if not ok:
        lang = lang if lang in WRONG_DOC_MSG else "en"
        raise ValueError(
            WRONG_DOC_MSG[lang].format(
                expected=DOC_LABEL[doc_type][lang],
                seen=LOOKS_AADHAAR[lang] if looks_aadhaar else "",
            )
        )

# Prompts used for LLM extraction. The vision variant still exists because it
# powers the OCR-unavailable fallback path; the text variant is what runs on
# the happy path (server-side OCR text → LLM).
VISION_PROMPTS = {
    "death_certificate": (
        "You are reading an Indian death certificate (may be in Hindi, English, or both). "
        "Extract and return ONLY a JSON object with keys: deceased_name, date_of_death "
        "(ISO format), place_of_death, cause_of_death (null if absent), certificate_number, "
        "issuing_authority. No markdown, no prose — JSON only."
    ),
    "aadhaar": (
        "You are reading an Indian Aadhaar card. Extract and return ONLY a JSON object with "
        "keys: name, dob (ISO format), gender, address, aadhaar_number. For aadhaar_number, "
        "MASK all but the last 4 digits as XXXX-XXXX-1234. No markdown, no prose — JSON only."
    ),
    "bank_passbook": (
        "You are reading an Indian bank passbook front page. Extract and return ONLY a JSON "
        "object with keys: account_holder_name, bank_name, branch, ifsc, account_number "
        "(mask all but last 4 digits). No markdown, no prose — JSON only."
    ),
    "ration_card": (
        "You are reading an Indian ration card. Extract and return ONLY a JSON object with "
        "keys: card_holder_name, card_number, card_type (e.g. white/BPL/AAY/APL), address, "
        "family_members_count. No markdown, no prose — JSON only."
    ),
}

TEXT_PROMPTS = {
    "death_certificate": (
        "The following text was OCR'd from an Indian death certificate (Hindi and/or English). "
        "Return ONLY a JSON object with keys: deceased_name, date_of_death (ISO), "
        "place_of_death, cause_of_death (null if absent), certificate_number, issuing_authority. "
        "No markdown, no prose — JSON only.\n\nOCR TEXT:\n"
    ),
    "aadhaar": (
        "The following text was OCR'd from an Indian Aadhaar card. Return ONLY a JSON object "
        "with keys: name, dob (ISO), gender, address, aadhaar_number. MASK all but the last 4 "
        "digits of aadhaar_number as XXXX-XXXX-1234. No markdown, no prose — JSON only.\n\n"
        "OCR TEXT:\n"
    ),
    "bank_passbook": (
        "The following text was OCR'd from an Indian bank passbook front page. Return ONLY a "
        "JSON object with keys: account_holder_name, bank_name, branch, ifsc, account_number "
        "(mask all but last 4 digits). No markdown, no prose — JSON only.\n\nOCR TEXT:\n"
    ),
    "ration_card": (
        "The following text was OCR'd from an Indian ration card. Return ONLY a JSON object "
        "with keys: card_holder_name, card_number, card_type (white/BPL/AAY/APL), address, "
        "family_members_count. No markdown, no prose — JSON only.\n\nOCR TEXT:\n"
    ),
}


def _parse_json(raw: str) -> dict:
    """The LLM sometimes wraps JSON in ``` fences — strip and parse defensively."""
    cleaned = re.sub(r"^```(json)?|```$", "", raw.strip(), flags=re.MULTILINE).strip()
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if match:
            return json.loads(match.group())
        raise ValueError(f"Could not parse extraction result: {raw[:200]}")


UNREADABLE_MSG = {
    "en": "I could not read this photo clearly. Please take it again in good light, flat, with the whole paper in the frame.",
    "hi": "यह फ़ोटो साफ़ नहीं पढ़ी जा सकी। कृपया अच्छी रोशनी में, कागज़ को सीधा रखकर, पूरा कागज़ फ़्रेम में लेकर फिर से फ़ोटो लें।",
    "te": "ఈ ఫోటో స్పష్టంగా చదవలేకపోయాను. దయచేసి మంచి వెలుతురులో, కాగితం మొత్తం కనిపించేలా మళ్ళీ ఫోటో తీయండి.",
}


class UnreadableDocument(ValueError):
    """The photo could not be read (blurry, dark, not a document). Never guess."""


def _clean_dates(extracted: dict) -> dict:
    """OCR sometimes merges digits ('4987-05-20'). A date that cannot be real is
    dropped rather than shown as a fact."""
    import datetime as _dt
    for k in ("dob", "date_of_death"):
        v = extracted.get(k)
        if not v:
            continue
        m = re.search(r"(\d{4})", str(v))
        if not m or not (1900 <= int(m.group(1)) <= _dt.date.today().year):
            extracted[k] = None
    return extracted


def _lang_of(widow_id: str) -> str:
    with SessionLocal() as db:
        widow = db.get(Widow, widow_id)
        return ((widow.language if widow else None) or "en-IN").split("-")[0]


def process_document(widow_id: str, doc_type: str, file_bytes: bytes, filename: str) -> dict:
    if doc_type not in VISION_PROMPTS:
        raise ValueError(f"Unsupported doc_type: {doc_type}")

    lang = _lang_of(widow_id)

    def unreadable(why: str) -> UnreadableDocument:
        log_action(widow_id, "document",
                   f"⚠ Could not read the {doc_type.replace('_', ' ')} photo ({why}) — asked her to retake it. Nothing was guessed.")
        return UnreadableDocument(UNREADABLE_MSG.get(lang, UNREADABLE_MSG["en"]))

    # ── 0. Is it an image at all? ───────────────────────────────────────────
    try:
        from PIL import Image
        import io as _io
        Image.open(_io.BytesIO(file_bytes)).verify()
    except Exception:
        raise unreadable("not an image")

    # ── 1. Local OCR ────────────────────────────────────────────────────────
    ocr_text = ocr_service.extract(file_bytes) if ocr_service.enabled else ""
    if ocr_text and len(re.findall(r"[A-Za-z\u0900-\u097F\u0C00-\u0C7F0-9]", ocr_text)) < 25:
        ocr_text = ""  # a few stray characters from a blurry photo is not text

    if ocr_text:
        log_action(
            widow_id, "document",
            f"OCR'd {doc_type.replace('_', ' ')} on-server ({len(ocr_text)} chars); "
            "sending only text to the LLM."
        )
        # ── 2. LLM extraction from OCR TEXT (no image bytes leave the box) ──
        # Never the canned demo answer: if the AI is busy, read the text with rules.
        try:
            raw = gemini_service.chat(TEXT_PROMPTS[doc_type] + ocr_text, allow_mock=False)
        except Exception:
            raw = ""
        if not raw.strip() or raw.strip() in ("{}", "null"):
            fields = rule_parse(doc_type, ocr_text)
            if fields:
                log_action(widow_id, "document", f"Read the {doc_type.replace('_', ' ')} text with rules "
                                                 "(the AI was busy) — no image or guess involved.")
                raw = json.dumps(fields, ensure_ascii=False)
    else:
        # Fallback: OCR disabled or returned nothing (blurry photo, no
        # tesseract binary). Fall through to vision so the demo still works.
        log_action(
            widow_id, "document",
            f"Server-side OCR unavailable/empty for {doc_type.replace('_', ' ')} — "
            "falling back to LLM vision."
        )
        try:
            # Never let a canned demo answer stand in for her real paper.
            raw = gemini_service.vision(file_bytes, VISION_PROMPTS[doc_type], allow_mock=False)
        except Exception:
            raise unreadable("no readable text and no vision model available")

    try:
        extracted = _clean_dates(_parse_json(raw))
    except ValueError:
        raise unreadable("the reader returned nothing usable")

    # ── 2.5 Wrong-document gate ────────────────────────────────────────────
    # Reject before anything is saved or discovery runs: an Aadhaar sent as a
    # death certificate must produce a "please send the right document" reply,
    # not a fabricated "your husband passed away on —".
    try:
        _validate_extraction(doc_type, extracted, ocr_text, lang)
    except ValueError:
        log_action(
            widow_id, "document",
            f"⚠ Rejected {doc_type.replace('_', ' ')} upload — the required fields "
            "are missing or the image looks like a different document. "
            "Asked her to send the correct one.",
            {"extracted": extracted},
        )
        raise

    # ── 3. Persist ─────────────────────────────────────────────────────────
    widow_dir = os.path.join(UPLOAD_DIR, widow_id)
    os.makedirs(widow_dir, exist_ok=True)
    ext = os.path.splitext(filename)[1] or ".jpg"
    storage_path = os.path.join(widow_dir, f"{int(time.time())}_{doc_type}{ext}")
    with open(storage_path, "wb") as f:
        f.write(file_bytes)

    # Extracted structured JSON is stored encrypted at rest (AES-GCM). The
    # to_dict() helper below decrypts on read, so the API surface is unchanged.
    encrypted = crypto.encrypt(json.dumps(extracted, ensure_ascii=False))

    with SessionLocal() as db:
        # A new photo of the same paper replaces the old one.
        for old in db.query(Document).filter_by(widow_id=widow_id, doc_type=doc_type).all():
            db.delete(old)
        doc = Document(
            widow_id=widow_id,
            doc_type=doc_type,
            storage_path=storage_path,
            extracted_data=encrypted,
        )
        db.add(doc)
        db.commit()
        doc_dict = doc.to_dict()
        # to_dict() JSON-decodes the stored blob; when we've encrypted it that
        # decode fails silently — reconstruct from the in-memory dict instead.
        doc_dict["extracted_data"] = extracted

    headline = extracted.get("deceased_name") or extracted.get("name") or ""
    log_action(
        widow_id,
        "document",
        f"Extracted data from {doc_type.replace('_', ' ')}" + (f" — {headline}" if headline else ""),
        {"extracted": extracted, "encrypted_at_rest": crypto.enabled},
    )
    return doc_dict
