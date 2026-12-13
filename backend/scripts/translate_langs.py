"""Pre-translate everything Saathi says or shows into more Indian languages,
so they work without the AI at demo time.

Writes backend/data/i18n_extra.json (spoken lines, questions, labels) and
frontend/lib/ui-extra.json (screen text). Every {placeholder}, ₹ amount and
product name must survive, or the line is retried; anything that still fails
falls back to English at runtime.

Run: python -m scripts.translate_langs ui_en.json   (needs an AI key)
"""
import json
import os
import re
import sys
import time

from agents import voice_agent as va
from services import career, eligibility
from services.gemini import gemini_service

LANGS = {"ta": "Tamil", "kn": "Kannada", "mr": "Marathi", "bn": "Bengali"}
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(HERE, "data", ".translate_cache.json")
KEEP = re.compile(r"\{[a-z_]+\}|₹[\d,]+|\d+|Wispr Flow|Saathi|PMJJBY|PMSBY|BPL|CSC|DigiLocker|Aadhaar|EPFO|PF|WhatsApp|myScheme")


def sources(ui_en: dict) -> dict[str, str]:
    src: dict[str, str] = {}
    for k, v in ui_en.items():
        if isinstance(v, list):
            for i, x in enumerate(v):
                src[f"ui.{k}#{i}"] = x
        else:
            src[f"ui.{k}"] = v
    for k, v in {"yes": "yes", "no": "no", "dunno": "don't know"}.items():
        src[f"answer.{k}"] = v
    for k, v in {"aadhaar": "Aadhaar", "death_certificate": "Death certificate", "bank_passbook": "Bank passbook",
                 "ration_card": "Ration card"}.items():
        src[f"doc.{k}"] = v
    for k, t in va.SAY.items():
        src[f"say.{k}"] = t["en"]
    for k, f in eligibility.FACTS.items():
        src[f"fact_q.{k}"] = f["q"]["en"]
        src[f"fact_check.{k}"] = f["check"]["en"]
    for table in ("HEARD_LABEL", "GUIDE_LABEL"):
        for k, v in getattr(va, table)["en"].items():
            src[f"{table}.{k}"] = v
    for k, v in va.OCC_LABEL.items():
        src[f"occ.{k}"] = v["en"]
    for name in ("EDU_LABEL", "EXP_LABEL", "PREF_LABEL"):
        for k, v in getattr(career, name).items():
            src[f"{name}.{k}"] = v["en"]
    for item in career.GOVT + career.PRIVATE + career.SUPPORT + career.FAST:
        src[f"title.{item['id']}"] = item["title"]["en"]
    return src


def ok(en: str, out: str) -> bool:
    return bool(out.strip()) and sorted(KEEP.findall(en)) == sorted(KEEP.findall(out))


def main() -> None:
    ui_en = json.load(open(sys.argv[1], encoding="utf-8"))
    src = sources(ui_en)
    cache = json.load(open(CACHE, encoding="utf-8")) if os.path.exists(CACHE) else {}
    for lang, name in LANGS.items():
        done = cache.setdefault(lang, {})
        for attempt in range(3):
            todo = [k for k, en in src.items() if not ok(en, done.get(k, ""))]
            if not todo:
                break
            for i in range(0, len(todo), 18):
                chunk = {k: src[k] for k in todo[i:i + 18]}
                prompt = (
                    f"Translate each value of this JSON object into simple, warm, spoken {name} for a rural widow "
                    "(respectful, short). Keep EXACTLY unchanged: anything in curly braces like {name}, numbers, "
                    "₹ amounts, and the words Wispr Flow, Saathi, PMJJBY, PMSBY, BPL, CSC, DigiLocker, Aadhaar, EPFO, PF, "
                    "WhatsApp, myScheme. Return ONLY a JSON object with the same keys.\n"
                    + json.dumps(chunk, ensure_ascii=False))
                try:
                    raw = gemini_service.chat(prompt)
                    m = re.search(r"\{.*\}", raw, re.S)
                    out = json.loads(m.group(0)) if m else {}
                except Exception as e:
                    print(f"  {lang}: batch failed ({str(e)[:80]})")
                    out = {}
                for k, v in out.items():
                    if k in chunk and isinstance(v, str) and ok(chunk[k], v):
                        done[k] = v.strip()
                json.dump(cache, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False)
                time.sleep(2.5)
        good = sum(1 for k, en in src.items() if ok(en, done.get(k, "")))
        print(f"{lang}: {good}/{len(src)}")

    # backend tables
    be: dict = {}
    fe: dict = {}
    for lang in LANGS:
        d = {k: v for k, v in cache.get(lang, {}).items() if k in src and ok(src[k], v)}
        for k, v in d.items():
            group, key = k.split(".", 1)
            if group in ("ui", "answer", "doc"):
                fe.setdefault(lang, {}).setdefault(group, {})[key] = v
            else:
                be.setdefault(group, {}).setdefault(key, {})[lang] = v
    json.dump(be, open(os.path.join(HERE, "data", "i18n_extra.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    fe_path = os.path.join(os.path.dirname(HERE), "frontend", "lib", "ui-extra.json")
    json.dump(fe, open(fe_path, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print("wrote", len(be), "backend groups and", list(fe), "frontend languages")


if __name__ == "__main__":
    main()
