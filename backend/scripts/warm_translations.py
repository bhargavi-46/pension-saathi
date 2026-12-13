"""Translate every scheme's guide text (benefit, how to apply, papers, office)
into Hindi and Telugu once, and save it to data/translations.json so the
app never needs the AI for this during a demo.

Run: python -m scripts.warm_translations   (needs an AI key)
"""
import re
import time

from agents import voice_agent as va
from services import eligibility
from services.documents import DEFAULT_OFFICE, STATE_OFFICE


def texts() -> list[str]:
    out = set(va.OFFICE_BY_WHERE.values()) | set(STATE_OFFICE.values()) | {DEFAULT_OFFICE}
    for docs in va.DEFAULT_DOCS.values():
        out |= set(docs)
    for s in eligibility.catalog():
        out |= {s.get("benefit") or "", s.get("how_to_apply") or ""} | set(s.get("documents") or [])
    from services import career
    for lang in ("hi", "te"):
        for prof in ({"age": 30}, {"age": 38, "education_level": "graduate", "past_experience": "accounting"},
                     {"age": 30, "education_level": "bed_nursing", "past_experience": "teaching", "husband_govt": True},
                     {"age": 30, "education_level": "12th", "past_experience": "healthcare"},
                     {"age": 30, "education_level": "10th", "past_experience": "tailoring_business", "work_preference": "self_employed"},
                     {"age": 30, "education_level": "graduate", "past_experience": "it_bpo"},
                     {"age": 30, "education_level": "12th", "past_experience": "office_admin"},
                     {"age": 30, "education_level": "none", "past_experience": "none"}):
            m = career.match(prof, lang)
            out.add(m["note"])
            for item in m["fast"] + m["govt"] + m["private"] + m["support"]:
                out |= {item.get(f) or "" for f in ("what", "how", "bridge", "warn", "pay")}
                out |= set(item.get("notes") or [])
    for g in career.GOVT + career.PRIVATE + career.SUPPORT + career.FAST:
        out |= {g.get(f) or "" for f in ("what", "how", "bridge", "warn", "pay", "note")}
    out |= {s["name"] for s in eligibility.catalog()}  # scheme names, for languages without hand-written ones
    out = {t for t in out if t and not re.search(r"[ऀ-෿]", t)}  # already in her language
    return sorted(t for t in out if t)


def main() -> None:
    all_texts = texts()
    for lang in ("hi", "te", "ta", "kn", "mr", "bn"):
        for i in range(0, len(all_texts), 20):
            chunk = [t for t in all_texts[i:i + 20] if (lang, t) not in va._TRANSLATION_CACHE]
            if not chunk:
                continue
            va.translate_many(chunk, lang)
            va.save_translations()
            time.sleep(3)
        missing = sum(1 for t in all_texts if (lang, t) not in va._TRANSLATION_CACHE)
        print(f"{lang}: {len(all_texts) - missing}/{len(all_texts)} translated")


if __name__ == "__main__":
    main()
