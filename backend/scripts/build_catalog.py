"""Build data/catalog.json from researched myScheme records.

Input:  data/catalog_raw/*.json   — records copied from myScheme pages
        data/catalog_overrides.json — hand corrections keyed by myScheme slug
Output: data/catalog.json         — what the eligibility engine reads

Each raw record keeps the facts exactly as the myScheme page states them.
This script only turns them into machine-checkable conditions:

  state                  -> scheme is for residents of that state
  applicant age range    -> her age must be inside it
  annual income limit    -> family income must be under it
  requires BPL           -> she must hold a BPL / Antyodaya ration card
  'husband must have...' -> PMJJBY member, construction worker card,
                            EPF member, land owner, government employee,
                            died in an accident, age at death
  child age / girls / school -> checked per child

Run:  python -m scripts.build_catalog
"""

from __future__ import annotations

import datetime as dt
import glob
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "data")

STATE_FIX = {
    "nct of delhi": "Delhi", "delhi": "Delhi", "jammu & kashmir": "Jammu and Kashmir", "j&k": "Jammu and Kashmir",
    "andaman & nicobar islands": "Andaman and Nicobar", "andaman and nicobar islands": "Andaman and Nicobar",
    "the dadra and nagar haveli and daman and diu": "Dadra and Nagar Haveli and Daman and Diu",
    "dadra & nagar haveli and daman & diu": "Dadra and Nagar Haveli and Daman and Diu",
    "pondicherry": "Puducherry", "orissa": "Odisha", "all india": "Central", "india": "Central",
    "central government": "Central", "central": "Central",
}


def norm_state(s: str | None) -> str:
    s = (s or "").strip()
    if not s:
        return "Central"
    return STATE_FIX.get(s.lower(), s)


def slug_of(url: str) -> str:
    m = re.search(r"/schemes/([\w-]+)", url or "")
    return m.group(1) if m else re.sub(r"\W+", "-", (url or "x").lower())[:40]


def husband_conditions(text: str) -> list[dict]:
    t = (text or "").lower()
    out = []
    if "pmjjby" in t or "jeevan jyoti" in t:
        out.append({"fact": "husband_pmjjby", "op": "is", "value": True})
    if "pmsby" in t or "suraksha bima" in t:
        out.append({"fact": "husband_pmsby", "op": "is", "value": True})
    if "accident" in t:
        out.append({"fact": "husband_accident", "op": "is", "value": True})
    if re.search(r"construction|bocw|building and other|registered (worker|labour)|labour card", t):
        out.append({"fact": "husband_bocw", "op": "is", "value": True})
    if re.search(r"\bepf\b|provident fund|epfo|eps member", t):
        out.append({"fact": "husband_pf", "op": "is", "value": True})
    if re.search(r"land|pattadar|farmer", t):
        out.append({"fact": "husband_land", "op": "is", "value": True})
    if re.search(r"government (employee|servant)|govt\.? employee|central government employee|state government employee", t):
        out.append({"fact": "husband_govt", "op": "is", "value": True})
    m = re.search(r"(\d{2})\s*(?:-|to|–)\s*(\d{2})\s*years", t)
    if m:
        out.append({"fact": "husband_age", "op": "between", "value": [int(m.group(1)), int(m.group(2))]})
    elif re.search(r"below (the age of )?60|less than 60", t):
        out.append({"fact": "husband_age", "op": "between", "value": [18, 59]})
    return out


def where_type(how: str, name: str) -> str:
    t = f"{how} {name}".lower()
    if re.search(r"pmjjby|pmsby|insurance|bima|bank branch|bank where", t):
        return "bank"
    if re.search(r"epfo|form 10d|form 20|uan", t):
        return "epfo"
    if re.search(r"head of office|ddo|department where|employer|parent department", t):
        return "employer"
    if re.search(r"labour (department|office|welfare board)|welfare board|bocw|construction", t):
        return "labour"
    if re.search(r"agricultur|krishi|rythu|mandal agricultur", t):
        return "agriculture"
    if re.search(r"scholarship|school|college|institute|nsp", t):
        return "school"
    if re.search(r"anganwadi|child welfare|district child protection|dcpu|icds|women and child", t):
        return "child_welfare"
    return "csc"


def category_of(r: dict) -> str:
    t = f"{r.get('name','')} {r.get('benefit_summary','')}".lower()
    if r.get("beneficiary") in ("child", "girl_child", "student"):
        return "children"
    if re.search(r"insurance|bima|pmjjby|pmsby|death claim|accident", t):
        return "insurance"
    if re.search(r"construction|bocw|labour|worker", t):
        return "worker_death_benefit"
    if re.search(r"family benefit|nfbs|funeral|cremation", t):
        return "family_benefit"
    if re.search(r"pension", t):
        return "pension"
    if re.search(r"house|housing|awas|awaas", t):
        return "housing"
    if re.search(r"marriage", t):
        return "marriage"
    if re.search(r"job|appointment|employment|skill|livelihood|loan", t):
        return "livelihood"
    return "other"


def build_one(r: dict, today: str, overrides: dict) -> dict | None:
    url = r.get("myscheme_url") or ""
    if "myscheme.gov.in" not in url:
        return None
    sid = slug_of(url)
    state = norm_state(r.get("state"))
    ben = r.get("beneficiary") or "widow"
    if ben in ("girl_child", "student"):
        ben = "child"
    conds: list[dict] = []
    lo, hi = r.get("applicant_age_min"), r.get("applicant_age_max")
    if ben != "child" and (lo or hi):
        conds.append({"fact": "age", "op": "between", "value": [lo, hi]})
    if r.get("annual_income_limit"):
        conds.append({"fact": "annual_income", "op": "lte", "value": r["annual_income_limit"]})
    if r.get("requires_bpl") is True:
        conds.append({"fact": "bpl", "op": "is", "value": True})
    conds += husband_conditions(" ".join([str(r.get("husband_must_have_been") or "")] + list(r.get("other_conditions") or [])))
    child = None
    if ben == "child":
        child = {"age_min": r.get("child_age_min"), "age_max": r.get("child_age_max"),
                 "girls_only": bool(r.get("girls_only")) or r.get("beneficiary") == "girl_child",
                 "in_school": bool(r.get("must_be_in_school"))}
    out = {
        "id": sid,
        "name": (r.get("name") or "").strip(),
        "state": state,
        "category": category_of(r),
        "beneficiary": "child" if ben == "child" else ("family" if ben == "family" else "widow"),
        "amount": r.get("amount_rupees"),
        "period": r.get("amount_period"),
        "benefit": (r.get("benefit_summary") or "").strip(),
        "conditions": conds,
        "child": child,
        "eligibility_text": r.get("other_conditions") or [],
        "documents": r.get("documents") or [],
        "how_to_apply": (r.get("how_to_apply") or "").strip(),
        "where": where_type(r.get("how_to_apply") or "", r.get("name") or ""),
        "claim_deadline": r.get("claim_deadline"),
        "source_url": url,
        "checked": today,
    }
    o = overrides.get(sid)
    if o == "drop":
        return None
    if isinstance(o, dict):
        out.update({k: v for k, v in o.items() if k != "add"})
    return with_group(out)


def with_group(s: dict) -> dict:
    """A widow gets ONE social widow pension (state pensions absorb the
    national one), so they share a group and only the best one counts."""
    if "group" not in s:
        s["group"] = "widow_pension" if (s.get("category") == "pension" and s.get("beneficiary") == "widow") else None
    return s


def main() -> None:
    today = dt.date.today().isoformat()
    overrides = {}
    op = os.path.join(DATA, "catalog_overrides.json")
    if os.path.exists(op):
        overrides = json.load(open(op, encoding="utf-8"))
    seen: dict[str, dict] = {}
    for path in sorted(glob.glob(os.path.join(DATA, "catalog_raw", "*.json"))):
        raw = json.load(open(path, encoding="utf-8"))
        for r in raw.get("schemes", raw if isinstance(raw, list) else []):
            s = build_one(r, today, overrides)
            if s and s["id"] not in seen:
                seen[s["id"]] = s
    for sid, o in overrides.items():  # schemes added by hand (with their myScheme link)
        if isinstance(o, dict) and o.get("add") and sid not in seen:
            s = {k: v for k, v in o.items() if k != "add"}
            s.setdefault("id", sid)
            s.setdefault("checked", today)
            s.setdefault("child", None)
            s.setdefault("documents", [])
            seen[sid] = with_group(s)
    schemes = sorted(seen.values(), key=lambda s: (s["state"] != "Central", s["state"], s["category"], s["name"]))
    json.dump({"generated": today, "source": "myscheme.gov.in", "count": len(schemes), "schemes": schemes},
              open(os.path.join(DATA, "catalog.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    by_state: dict[str, int] = {}
    for s in schemes:
        by_state[s["state"]] = by_state.get(s["state"], 0) + 1
    print(f"{len(schemes)} schemes →", ", ".join(f"{k}: {v}" for k, v in sorted(by_state.items())))


if __name__ == "__main__":
    main()
