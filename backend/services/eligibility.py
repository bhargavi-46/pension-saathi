"""Eligibility engine over the scheme catalogue.

Every scheme in data/catalog.json carries machine-readable conditions copied
from its official myScheme page (with the page link and the date it was
checked). For her facts, each condition is PASS, FAIL or UNKNOWN:

  any FAIL            -> not eligible (dropped)
  all PASS            -> confirmed: counted in the total she is told
  some UNKNOWN        -> possible: shown separately with what to check

Unknown facts that decide the most money become Saathi's next spoken
question ("Was ₹436 deducted from your husband's bank account every year?"),
so one paragraph of her story plus 2-4 answers gives an honest result
instead of assuming everything.

Children's schemes are checked per child (age, girl, in school) and their
amount multiplied by the number of children who qualify.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field

DATA_DIR = os.path.join(os.path.dirname(__file__), "..", "data")
CATALOG_PATH = os.path.join(DATA_DIR, "catalog.json")

# ─────────────────────────────────────────────────────── the facts we ask
# type: yes_no | number | children ; asked only when they decide money.
FACTS: dict[str, dict] = {
    "bpl": {
        "type": "yes_no",
        "q": {
            "hi": "क्या आपके पास BPL या अंत्योदय (गरीबी रेखा वाला) राशन कार्ड है? हाँ या ना बोलिए।",
            "te": "మీ దగ్గర BPL లేదా అంత్యోదయ (తెల్ల) రేషన్ కార్డు ఉందా? అవును లేదా లేదు చెప్పండి.",
            "en": "Do you have a BPL or Antyodaya (below poverty line) ration card? Please say yes or no.",
        },
        "check": {"hi": "राशन कार्ड BPL / अंत्योदय है या नहीं", "te": "రేషన్ కార్డు BPL / అంత్యోదయ అవునా", "en": "whether the ration card is BPL / Antyodaya"},
    },
    "annual_income": {
        "type": "number", "scale": 12,
        "q": {
            "hi": "घर की महीने की कमाई लगभग कितने रुपये है? कोई कमाई न हो तो 'कुछ नहीं' बोलिए।",
            "te": "ఇంటి నెల ఆదాయం సుమారు ఎంత రూపాయలు? ఆదాయం లేకపోతే 'ఏమీ లేదు' అని చెప్పండి.",
            "en": "Roughly how many rupees does your household earn in a month? Say 'nothing' if there is no income.",
        },
        "check": {"hi": "परिवार की आय", "te": "కుటుంబ ఆదాయం", "en": "family income"},
    },
    "husband_pmjjby": {
        "type": "yes_no",
        "q": {
            "hi": "क्या पति के बैंक खाते से हर साल ₹436 बीमा के लिए कटते थे? पासबुक में 'PMJJBY' लिखा होता है।",
            "te": "మీ భర్త బ్యాంక్ ఖాతా నుండి ప్రతి సంవత్సరం ₹436 బీమాకు కట్ అయ్యేవా? పాస్‌బుక్‌లో 'PMJJBY' అని ఉంటుంది.",
            "en": "Was ₹436 deducted from your husband's bank account every year for insurance? The passbook shows 'PMJJBY'.",
        },
        "check": {"hi": "पति की पासबुक में ₹436 (PMJJBY) की कटौती", "te": "భర్త పాస్‌బుక్‌లో ₹436 (PMJJBY) కోత", "en": "a ₹436 PMJJBY deduction in the husband's passbook"},
    },
    "husband_pmsby": {
        "type": "yes_no",
        "q": {
            "hi": "क्या पति के खाते से हर साल ₹20 दुर्घटना बीमा (PMSBY) के लिए कटते थे?",
            "te": "మీ భర్త ఖాతా నుండి ప్రతి సంవత్సరం ₹20 ప్రమాద బీమా (PMSBY) కు కట్ అయ్యేవా?",
            "en": "Was ₹20 deducted from your husband's account every year for accident insurance (PMSBY)?",
        },
        "check": {"hi": "पासबुक में ₹20 (PMSBY) की कटौती", "te": "పాస్‌బుక్‌లో ₹20 (PMSBY) కోత", "en": "a ₹20 PMSBY deduction in the passbook"},
    },
    "husband_accident": {
        "type": "yes_no",
        "q": {
            "hi": "क्या पति की मौत किसी दुर्घटना में हुई थी?",
            "te": "మీ భర్త ఏదైనా ప్రమాదంలో చనిపోయారా?",
            "en": "Did your husband die in an accident?",
        },
        "check": {"hi": "मृत्यु दुर्घटना में हुई — FIR / पोस्टमार्टम रिपोर्ट", "te": "ప్రమాద మరణం — FIR / పోస్ట్‌మార్టం రిపోర్ట్", "en": "accidental death — FIR / post-mortem report"},
    },
    "husband_bocw": {
        "type": "yes_no",
        "q": {
            "hi": "क्या पति का निर्माण मज़दूर वाला लेबर कार्ड (श्रम कार्ड) बना था?",
            "te": "మీ భర్తకు భవన నిర్మాణ కార్మికుల లేబర్ కార్డు ఉందా?",
            "en": "Did your husband have a construction workers' labour card (BOCW registration)?",
        },
        "check": {"hi": "पति का BOCW लेबर कार्ड और सदस्यता शुल्क", "te": "భర్త BOCW లేబర్ కార్డు, సభ్యత్వ రుసుము", "en": "the husband's BOCW labour card and paid membership"},
    },
    "husband_pf": {
        "type": "yes_no",
        "q": {
            "hi": "क्या पति की तनख़्वाह से PF कटता था?",
            "te": "మీ భర్త జీతం నుండి PF కట్ అయ్యేదా?",
            "en": "Was PF deducted from your husband's salary?",
        },
        "check": {"hi": "पति का PF / UAN नंबर", "te": "భర్త PF / UAN నంబర్", "en": "the husband's PF / UAN number"},
    },
    "husband_land": {
        "type": "yes_no",
        "q": {
            "hi": "क्या पति के नाम पर खेती की ज़मीन थी?",
            "te": "మీ భర్త పేరు మీద వ్యవసాయ భూమి ఉందా?",
            "en": "Was there farm land in your husband's name?",
        },
        "check": {"hi": "पति के नाम ज़मीन के कागज़ (पट्टा / खतौनी)", "te": "భర్త పేరు మీద భూమి పత్రాలు (పట్టా)", "en": "land records in the husband's name"},
    },
    "husband_age": {
        "type": "number",
        "q": {
            "hi": "पति की उम्र कितनी थी, जब वे गुज़रे?",
            "te": "మీ భర్త చనిపోయినప్పుడు వారి వయస్సు ఎంత?",
            "en": "How old was your husband when he died?",
        },
        "check": {"hi": "मृत्यु के समय पति की उम्र", "te": "మరణ సమయంలో భర్త వయస్సు", "en": "the husband's age at death"},
    },
    "children": {
        "type": "children",
        "q": {
            "hi": "बच्चों की उम्र बताइए, और कौन बेटी है। जैसे — 'बेटा 8 साल, बेटी 5 साल'।",
            "te": "పిల్లల వయస్సు చెప్పండి, ఎవరు అమ్మాయి అని కూడా. ఉదా: 'అబ్బాయి 8 ఏళ్ళు, అమ్మాయి 5 ఏళ్ళు'.",
            "en": "Tell me your children's ages and which are girls. For example: 'son 8 years, daughter 5 years'.",
        },
        "check": {"hi": "बच्चों का जन्म प्रमाण पत्र / आधार", "te": "పిల్లల జనన ధృవీకరణ / ఆధార్", "en": "the children's birth certificates / Aadhaar"},
    },
    "children_in_school": {
        "type": "yes_no",
        "q": {
            "hi": "क्या बच्चे स्कूल या आंगनवाड़ी जाते हैं?",
            "te": "పిల్లలు బడికి లేదా అంగన్‌వాడీకి వెళ్తారా?",
            "en": "Do the children go to school or an anganwadi?",
        },
        "check": {"hi": "स्कूल / आंगनवाड़ी में नाम का प्रमाण", "te": "బడి / అంగన్‌వాడీ నమోదు ధృవీకరణ", "en": "proof of school / anganwadi enrolment"},
    },
}

# Facts derived from what she already said, so we don't ask the obvious.
OCC_GOVT = {"government job"}


def derived_facts(f: dict) -> dict:
    out = dict(f)
    occ = (f.get("husband_occupation") or "").lower()
    if occ:
        out.setdefault("husband_govt", occ in OCC_GOVT)
        out.setdefault("husband_farmer", occ == "farmer")
        out.setdefault("husband_laborer", occ == "laborer")
        # Informal work and government service are not EPF-covered (government
        # staff are on GPF/NPS); a private-company worker or driver is asked.
        if out.get("husband_pf") is None and occ in {"farmer", "laborer", "unemployed", "shopkeeper", "government job"}:
            out["husband_pf"] = False
        # BOCW welfare boards cover construction workers only.
        if out.get("husband_bocw") is None and occ != "laborer":
            out["husband_bocw"] = False
    if f.get("annual_income") is not None and f.get("bpl") is None and f["annual_income"] > 300000:
        out["bpl"] = False
    return out


# ─────────────────────────────────────────────────────────── evaluation
PASS, FAIL, UNKNOWN = "pass", "fail", "unknown"


def _cmp(op: str, have, want) -> str:
    if have is None:
        return UNKNOWN
    try:
        if op == "eq":
            return PASS if str(have).strip().lower() == str(want).strip().lower() else FAIL
        if op == "in":
            return PASS if str(have).strip().lower() in [str(w).lower() for w in want] else FAIL
        if op == "is":
            return PASS if bool(have) == bool(want) else FAIL
        if op == "gte":
            return PASS if float(have) >= float(want) else FAIL
        if op == "lte":
            return PASS if float(have) <= float(want) else FAIL
        if op == "between":
            lo, hi = want
            return PASS if (lo is None or float(have) >= lo) and (hi is None or float(have) <= hi) else FAIL
    except (TypeError, ValueError):
        return UNKNOWN
    return UNKNOWN


def annual_value(amount: float | None, period: str | None) -> int:
    if not amount:
        return 0
    if period == "month":
        return int(amount * 12)
    return int(amount)


@dataclass
class Result:
    scheme: dict
    status: str                      # confirmed | possible | excluded
    unknown: list[str] = field(default_factory=list)
    failed: list[str] = field(default_factory=list)
    children: int = 0                # how many children qualify (child schemes)
    value: int = 0                   # yearly value (or one-time amount)

    def to_dict(self, lang: str = "en") -> dict:
        s = self.scheme
        return {
            "scheme_id": s["id"], "name": s["name"], "state": s["state"], "category": s.get("category"),
            "beneficiary": s.get("beneficiary"), "status": self.status, "children": self.children,
            "amount": s.get("amount"), "period": s.get("period"), "value": self.value,
            "one_time": s.get("period") == "one_time",
            "to_check": [FACTS[f]["check"].get(lang, FACTS[f]["check"]["en"]) for f in self.unknown if f in FACTS]
                        + ([s["always_check"].get(lang, s["always_check"]["en"])] if s.get("always_check") else []),
            "unknown_facts": self.unknown,
            "benefit": s.get("benefit"), "source_url": s.get("source_url"), "checked": s.get("checked"),
            "where": s.get("where"),
            # CSC and EPFO claims are filed online (CSC is assisted online filing);
            # bank, labour, agriculture, employer and school claims need a visit.
            "online": s.get("where") in ("csc", "epfo"),
        }


def _scheme_conditions(s: dict, f: dict) -> tuple[list[str], list[str]]:
    unknown, failed = [], []
    st = (f.get("state") or "").strip().lower()
    if s["state"].lower() != "central":
        if not st:
            # Her state isn't known (she didn't say, or didn't know): show only
            # national schemes rather than every state's as "possible".
            failed.append("state")
        elif st != s["state"].lower():
            failed.append("state")
    for c in s.get("conditions", []):
        r = _cmp(c["op"], f.get(c["fact"]), c.get("value"))
        if r == FAIL:
            failed.append(c["fact"])
        elif r == UNKNOWN:
            unknown.append(c["fact"])
    return unknown, failed


def _children_qualifying(s: dict, f: dict) -> tuple[int, list[str]]:
    """How many of her children qualify for a child scheme, plus which facts
    are still unknown."""
    rule = s.get("child") or {}
    kids = f.get("children")
    count = f.get("children_count")
    if count == 0:
        return 0, []
    if not kids:
        return 0, ["children"] if count else ["children"]
    n, unknown = 0, set()
    for k in kids:
        age, girl = k.get("age"), k.get("girl")
        if age is None:
            unknown.add("children")
            continue
        if rule.get("age_min") is not None and age < rule["age_min"]:
            continue
        if rule.get("age_max") is not None and age > rule["age_max"]:
            continue
        if rule.get("girls_only"):
            if girl is None:
                unknown.add("children")
                continue
            if not girl:
                continue
        if rule.get("in_school") and k.get("in_school", f.get("children_in_school")) is None:
            unknown.add("children_in_school")
        elif rule.get("in_school") and not k.get("in_school", f.get("children_in_school")):
            continue
        n += 1
    if rule.get("max_children"):
        n = min(n, rule["max_children"])
    return n, sorted(unknown)


def evaluate(catalog: list[dict], facts: dict) -> list[Result]:
    f = derived_facts(facts)
    out: list[Result] = []
    for s in catalog:
        unknown, failed = _scheme_conditions(s, f)
        if failed:
            out.append(Result(s, "excluded", unknown, failed))
            continue
        kids = 1
        if s.get("beneficiary") == "child":
            kids, kid_unknown = _children_qualifying(s, f)
            unknown += kid_unknown
            if kids == 0 and not kid_unknown:
                out.append(Result(s, "excluded", unknown, ["children"]))
                continue
        per = annual_value(s.get("amount"), s.get("period"))
        value = per * max(kids, 1)
        # Some schemes are decided by a committee or a list we can't see:
        # never call those "confirmed".
        status = "possible" if unknown or s.get("always_check") else "confirmed"
        out.append(Result(s, status, sorted(set(unknown)), [], kids if s.get("beneficiary") == "child" else 0, value))
    _one_per_group(out)
    out.sort(key=lambda r: ({"confirmed": 0, "possible": 1, "excluded": 2}[r.status], -r.value))
    return out


def _one_per_group(results: list[Result]) -> None:
    """Keep the best confirmed scheme of each group (e.g. one widow pension);
    a 'possible' one that would pay more stays visible as an alternative."""
    groups: dict[str, list[Result]] = {}
    for r in results:
        g = r.scheme.get("group")
        if g and r.status != "excluded":
            groups.setdefault(g, []).append(r)
    for rs in groups.values():
        conf = sorted([r for r in rs if r.status == "confirmed"], key=lambda r: -r.value)
        best = conf[0] if conf else None
        poss = sorted([r for r in rs if r.status == "possible"], key=lambda r: -r.value)
        keep = {id(best)} if best else set()
        if poss and (not best or poss[0].value > best.value):
            keep.add(id(poss[0]))
        for r in rs:
            if id(r) not in keep:
                r.status, r.failed = "excluded", ["group:" + (best.scheme["id"] if best else poss[0].scheme["id"])]


def next_question(results: list[Result], asked: list[str]) -> str | None:
    """The unknown fact that decides the most money among possible schemes."""
    stake: dict[str, int] = {}
    for r in results:
        if r.status != "possible":
            continue
        for fct in r.unknown:
            if fct in FACTS and fct not in asked:
                stake[fct] = stake.get(fct, 0) + max(r.value, 1000)
    if not stake:
        return None
    return max(stake, key=stake.get)


def summary(results: list[Result]) -> dict:
    conf = [r for r in results if r.status == "confirmed"]
    poss = [r for r in results if r.status == "possible"]
    return {
        "confirmed": conf, "possible": poss,
        "confirmed_yearly": sum(r.value for r in conf if r.scheme.get("period") != "one_time"),
        "confirmed_one_time": sum(r.value for r in conf if r.scheme.get("period") == "one_time"),
        "possible_value": sum(r.value for r in poss),
    }


_CATALOG: list[dict] | None = None


def catalog() -> list[dict]:
    global _CATALOG
    if _CATALOG is None:
        with open(CATALOG_PATH, encoding="utf-8") as fh:
            _CATALOG = json.load(fh)["schemes"]
    return _CATALOG


def by_id() -> dict[str, dict]:
    return {s["id"]: s for s in catalog()}
