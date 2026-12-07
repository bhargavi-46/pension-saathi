"""Case agent — trust, the counter, and tracking.

Trust is not decided by Saathi alone. It comes from:
  1. government-issued records (DigiLocker pull, with her consent),
  2. the CSC / office operator who sees the originals at the counter,
  3. duplicate checks (the same death certificate or Aadhaar in two cases),
  4. the officer's own approval, which we only track.

Privacy: a case opens only with its secret key; the counter opens it with
the short case code she shows plus the operator PIN. Every action is written
to an audit trail (who, what, when).

Tracking shows only real events — filed at the counter with an
acknowledgement number, status updates from the counter, and her own
check-ins ("पैसा आया?"). When an application passes its expected date,
Saathi drafts a grievance letter for her.

The DigiLocker connection is SIMULATED until Pension Saathi is registered as
a DigiLocker requester (https://www.digilocker.gov.in/web/partners/requesters);
documents it returns are labelled so on every screen.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import re
import secrets

from db import Claim, ClaimEvent, Document, SessionLocal, VoiceProfile, Widow, log_action, utcnow
from services import crypto
from services import eligibility

COUNTER_PIN = os.getenv("COUNTER_PIN", "4321")  # demo PIN; set a real one in production
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no 0/O/1/I confusion when read aloud

# Typical days from a complete application to a decision. Real limits are
# set per state under Right to Service laws; these are conservative defaults.
EXPECTED_DAYS = {
    "pension": 45, "family_benefit": 30, "insurance": 30, "worker_death_benefit": 45,
    "children": 45, "housing": 90, "marriage": 45, "livelihood": 60, "other": 45,
}

STATUS_LABEL = {
    "discovered": {"hi": "आवेदन बाकी", "te": "దరఖాస్తు చేయాలి", "en": "Not applied yet"},
    "possible": {"hi": "जाँच बाकी", "te": "తనిఖీ చేయాలి", "en": "Needs a check first"},
    "filed": {"hi": "आवेदन जमा", "te": "దరఖాస్తు సమర్పించారు", "en": "Application submitted"},
    "pending_office": {"hi": "दफ़्तर में जाँच", "te": "ఆఫీసులో పరిశీలన", "en": "Being checked at the office"},
    "approved": {"hi": "मंज़ूर", "te": "మంజూరు", "en": "Approved"},
    "rejected": {"hi": "अस्वीकार", "te": "తిరస్కరణ", "en": "Rejected"},
    "received": {"hi": "पैसा आया ✓", "te": "డబ్బు వచ్చింది ✓", "en": "Money received ✓"},
}


class AccessDenied(Exception):
    pass


# ───────────────────────────────────────────────────────── keys & consent
def new_credentials(widow: Widow) -> None:
    widow.secret = secrets.token_urlsafe(16)
    with SessionLocal() as db:
        while True:
            code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
            if not db.query(Widow).filter_by(case_code=code).first():
                break
    widow.case_code = code


def check_key(widow_id: str, key: str | None) -> Widow:
    with SessionLocal() as db:
        w = db.get(Widow, widow_id)
        if w is None:
            raise AccessDenied("unknown case")
        if w.secret and not (key and secrets.compare_digest(w.secret, key)):
            raise AccessDenied("this case needs its private link")
        return w


def audit(widow_id: str, actor: str, action: str, details: dict | None = None) -> None:
    log_action(widow_id, f"audit:{actor}", action, details)


def record_consent(widow_id: str, lang: str, said: str | None = None) -> str:
    with SessionLocal() as db:
        w = db.get(Widow, widow_id)
        w.consent_at = utcnow()
        db.commit()
        at = w.consent_at
    audit(widow_id, "widow", "Gave consent to use her information for scheme applications",
          {"lang": lang, "said": said, "at": at})
    return at


# ─────────────────────────────────────────────────────────── documents
def _key_for(doc_type: str, data: dict) -> str | None:
    if doc_type == "death_certificate":
        num = re.sub(r"\W", "", str(data.get("certificate_number") or "")).upper()
        if len(num) >= 6:
            return "dc:" + hashlib.sha256(num.encode()).hexdigest()[:24]
        name = (data.get("deceased_name") or "").strip().lower()
        date = (data.get("date_of_death") or "").strip()
        if name and date:
            return "dcn:" + hashlib.sha256(f"{name}|{date}".encode()).hexdigest()[:24]
    if doc_type == "aadhaar":
        last4 = re.sub(r"\D", "", str(data.get("aadhaar_number") or ""))[-4:]
        name = (data.get("name") or "").strip().lower()
        if last4 and name:
            return "ad:" + hashlib.sha256(f"{last4}|{name}".encode()).hexdigest()[:24]
    if doc_type == "bank_passbook":
        last4 = re.sub(r"\D", "", str(data.get("account_number") or ""))[-4:]
        ifsc = (data.get("ifsc") or "").upper()
        if last4 and ifsc:
            return "bk:" + hashlib.sha256(f"{last4}|{ifsc}".encode()).hexdigest()[:24]
    return None


def save_document(widow_id: str, doc_type: str, data: dict, source: str, verified: int = 0) -> int:
    """Store one document (encrypted) with where it came from."""
    with SessionLocal() as db:
        old = db.query(Document).filter_by(widow_id=widow_id, doc_type=doc_type).all()
        for o in old:
            db.delete(o)
        d = Document(widow_id=widow_id, doc_type=doc_type, storage_path=None,
                     extracted_data=crypto.encrypt(json.dumps(data, ensure_ascii=False)),
                     source=source, verified=verified, doc_key=_key_for(doc_type, data))
        db.add(d)
        db.commit()
        return d.id


def tag_document(doc_id: int, source: str, verified: int = 0) -> None:
    """Called after a photo upload: record its source and duplicate key."""
    with SessionLocal() as db:
        d = db.get(Document, doc_id)
        if not d:
            return
        raw = d.extracted_data or "{}"
        try:
            data = json.loads(crypto.decrypt(raw) if crypto.is_encrypted(raw) else raw)
        except Exception:
            data = {}
        d.source, d.verified, d.doc_key = source, verified, _key_for(d.doc_type, data)
        db.commit()


def duplicates(widow_id: str) -> list[dict]:
    """Documents of this case that also appear in another case."""
    out = []
    with SessionLocal() as db:
        mine = db.query(Document).filter(Document.widow_id == widow_id, Document.doc_key.isnot(None)).all()
        for d in mine:
            others = db.query(Document).filter(Document.doc_key == d.doc_key, Document.widow_id != widow_id).all()
            if others:
                out.append({"doc_type": d.doc_type, "other_cases": sorted({o.widow_id for o in others})})
    return out


def documents_view(widow_id: str) -> list[dict]:
    with SessionLocal() as db:
        rows = db.query(Document).filter_by(widow_id=widow_id).order_by(Document.id).all()
        return [{"doc_type": r.doc_type, "source": r.source or "photo", "verified": r.verified or 0,
                 "uploaded_at": r.uploaded_at} for r in rows]


def digilocker_pull(widow_id: str) -> dict:
    """SIMULATED DigiLocker requester flow: with her consent, government-issued
    documents are pulled already verified. Personalised from her own answers so
    the demo flows; every record is marked 'digilocker_simulated'."""
    with SessionLocal() as db:
        w = db.get(Widow, widow_id)
        vp = db.get(VoiceProfile, widow_id)
        facts = json.loads(vp.data) if vp and vp.data else {}
        name = w.name or "Applicant"
        husband = facts.get("husband_name") or "Late husband"
        place = ", ".join(x for x in (w.district, w.state) if x)
        state_code = (w.state or "IN")[:2].upper()
    stamp = dt.date.today()
    issued = {
        "aadhaar": {"name": name, "dob": None, "gender": "Female", "address": place,
                    "aadhaar_number": f"XXXX-XXXX-{secrets.randbelow(9000) + 1000}", "issuer": "UIDAI"},
        "death_certificate": {"deceased_name": husband, "date_of_death": None, "place_of_death": place,
                              "certificate_number": f"CRS-{state_code}-{stamp.year}-{secrets.randbelow(900000) + 100000}",
                              "issuing_authority": f"Registrar of Births & Deaths, {w.district or w.state or ''}".strip(", ")},
        "ration_card": {"card_holder_name": name, "card_type": None, "address": place,
                        "card_number": f"RC-{state_code}-{secrets.randbelow(9000000) + 1000000}"},
    }
    for dtype, data in issued.items():
        data["source"] = "DigiLocker (simulated)"
        save_document(widow_id, dtype, data, source="digilocker_simulated", verified=1)
    audit(widow_id, "system", "Pulled Aadhaar, death certificate and ration card from DigiLocker (SIMULATED)",
          {"docs": list(issued)})
    return {"pulled": list(issued), "simulated": True}


def certificate_check(number: str) -> dict:
    """Paper death certificate: a sanity check of the number, plus where to
    verify it officially. (No public CRS verification API is available.)"""
    n = re.sub(r"\s", "", number or "")
    ok = bool(re.fullmatch(r"[A-Za-z0-9/\-]{6,40}", n))
    return {"number": n, "format_ok": ok,
            "verify_at": "https://crsorgi.gov.in (state Civil Registration System) or the issuing registrar"}


# ───────────────────────────────────────────────────────────── counter
def check_pin(pin: str | None) -> None:
    if not pin or not secrets.compare_digest(str(pin), COUNTER_PIN):
        raise AccessDenied("wrong counter PIN")


def find_by_code(code: str) -> str:
    with SessionLocal() as db:
        w = db.query(Widow).filter_by(case_code=(code or "").strip().upper()).first()
        if not w:
            raise AccessDenied("no case with this code")
        return w.id


def counter_view(code: str) -> dict:
    widow_id = find_by_code(code)
    cat = eligibility.by_id()
    with SessionLocal() as db:
        w = db.get(Widow, widow_id)
        claims = db.query(Claim).filter_by(widow_id=widow_id).order_by(Claim.estimated_annual_value.desc()).all()
        out_claims = []
        for c in claims:
            s = cat.get(c.scheme_id, {})
            out_claims.append({
                "id": c.id, "scheme_id": c.scheme_id, "name": c.scheme_name, "status": c.status,
                "value": c.estimated_annual_value, "period": s.get("period"), "to_check": c.reasoning,
                "documents": s.get("documents", []), "how_to_apply": s.get("how_to_apply"),
                "source_url": s.get("source_url"), "ack_number": c.ack_number, "office": c.office,
                "expected_by": c.expected_by,
            })
        profile = {"name": w.name, "state": w.state, "district": w.district, "age": w.age,
                   "children_count": w.children_count, "husband_occupation": w.husband_occupation,
                   "consent_at": w.consent_at, "case_code": w.case_code}
    return {"widow_id": widow_id, "profile": profile, "claims": out_claims,
            "documents": documents_view(widow_id), "duplicates": duplicates(widow_id)}


def originals_seen(code: str, doc_types: list[str], operator: str) -> dict:
    widow_id = find_by_code(code)
    with SessionLocal() as db:
        for d in db.query(Document).filter(Document.widow_id == widow_id, Document.doc_type.in_(doc_types)).all():
            d.verified = 2  # 2 = original seen in person at the counter
        existing = {d.doc_type for d in db.query(Document).filter_by(widow_id=widow_id).all()}
        db.commit()
    for t in doc_types:  # paper seen at the counter that was never photographed
        if t not in existing:
            save_document(widow_id, t, {"note": "original seen at counter"}, source="counter", verified=2)
    audit(widow_id, f"counter:{operator}", f"Saw the original documents: {', '.join(doc_types)}", {"docs": doc_types})
    return counter_view(code)


def file_claim(code: str, claim_id: int, ack_number: str, office: str, operator: str) -> dict:
    widow_id = find_by_code(code)
    with SessionLocal() as db:
        docs = db.query(Document).filter_by(widow_id=widow_id).all()
        seen = {d.doc_type for d in docs if (d.verified or 0) >= 2}
        if not {"aadhaar", "death_certificate"} <= seen:
            raise ValueError("See her original Aadhaar and death certificate before filing.")
        if duplicates(widow_id):
            raise ValueError("A document in this case is also used in another case — resolve that before filing.")
        c = db.get(Claim, claim_id)
        if not c or c.widow_id != widow_id:
            raise ValueError("unknown claim")
        cat = eligibility.by_id().get(c.scheme_id, {})
        days = EXPECTED_DAYS.get(cat.get("category", "other"), 45)
        c.status, c.ack_number, c.office = "filed", ack_number.strip(), office.strip()
        c.filed_at = utcnow()
        c.expected_by = (dt.date.today() + dt.timedelta(days=days)).isoformat()
        db.add(ClaimEvent(claim_id=c.id, widow_id=widow_id, status="filed", source="counter",
                          note=f"Acknowledgement {c.ack_number} at {c.office}"))
        db.commit()
    audit(widow_id, f"counter:{operator}", f"Filed application, acknowledgement {ack_number}",
          {"claim_id": claim_id, "office": office})
    return counter_view(code)


def update_status(code: str, claim_id: int, status: str, note: str, operator: str) -> dict:
    if status not in ("pending_office", "approved", "rejected", "received"):
        raise ValueError("unknown status")
    widow_id = find_by_code(code)
    with SessionLocal() as db:
        c = db.get(Claim, claim_id)
        if not c or c.widow_id != widow_id:
            raise ValueError("unknown claim")
        c.status = status
        db.add(ClaimEvent(claim_id=c.id, widow_id=widow_id, status=status, source="counter", note=note or None))
        db.commit()
    audit(widow_id, f"counter:{operator}", f"Status of claim {claim_id} → {status}", {"note": note})
    return counter_view(code)


# ──────────────────────────────────────────────────────────── tracking
def track(widow_id: str, lang: str = "hi") -> dict:
    today = dt.date.today()
    with SessionLocal() as db:
        w = db.get(Widow, widow_id)
        claims = db.query(Claim).filter_by(widow_id=widow_id).order_by(Claim.estimated_annual_value.desc()).all()
        rows = []
        for c in claims:
            events = db.query(ClaimEvent).filter_by(claim_id=c.id).order_by(ClaimEvent.id).all()
            overdue = bool(c.expected_by and c.status in ("filed", "pending_office")
                           and dt.date.fromisoformat(c.expected_by) < today)
            rows.append({
                "id": c.id, "scheme_id": c.scheme_id, "name": c.scheme_name, "status": c.status,
                "status_label": STATUS_LABEL.get(c.status, {}).get(lang, c.status),
                "value": c.estimated_annual_value, "ack_number": c.ack_number, "office": c.office,
                "filed_at": c.filed_at, "expected_by": c.expected_by, "overdue": overdue,
                "events": [e.to_dict() for e in events],
                "grievance": grievance_letter(w, c, lang) if overdue else None,
            })
    return {"case_code": w.case_code, "claims": rows}


def checkin(widow_id: str, claim_id: int, received: bool) -> dict:
    with SessionLocal() as db:
        c = db.get(Claim, claim_id)
        if not c or c.widow_id != widow_id:
            raise ValueError("unknown claim")
        if received:
            c.status = "received"
        db.add(ClaimEvent(claim_id=c.id, widow_id=widow_id, status="received" if received else c.status,
                          source="widow", note="She said the money arrived" if received else "She said: not yet"))
        db.commit()
    audit(widow_id, "widow", f"Check-in on claim {claim_id}: {'money received' if received else 'not yet'}")
    return track(widow_id)


def grievance_letter(w: Widow, c: Claim, lang: str) -> str:
    filed = (c.filed_at or "")[:10]
    en = (
        f"To,\nThe Officer in charge, {c.office or '__________'}\n\n"
        f"Subject: Delay in my application for {c.scheme_name} (Acknowledgement No. {c.ack_number})\n\n"
        f"Respected Sir/Madam,\n\nI, {w.name or '__________'}, a widow from {', '.join(x for x in (w.district, w.state) if x)}, "
        f"submitted my application for {c.scheme_name} on {filed} (Acknowledgement No. {c.ack_number}). "
        f"It was expected to be decided by {c.expected_by}, but I have not received any decision or payment.\n\n"
        "I request you to kindly process my application at the earliest and inform me of its status.\n\n"
        "If it is not resolved, I will file a complaint on the state public grievance portal / CPGRAMS "
        "(pgportal.gov.in) and may seek information under the Right to Information Act, 2005.\n\n"
        f"Yours faithfully,\n{w.name or '__________'}\nCase code: {w.case_code}\nDate: {dt.date.today().isoformat()}"
    )
    return en
