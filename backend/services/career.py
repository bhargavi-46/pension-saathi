"""Second Innings — work and career pathways for widows who can (or want to) work.

Not every widow is unschooled: many are graduates, ex-teachers, accountants,
nurses or BPO staff who stopped working after marriage. This module

  1. reads her education, past work and what kind of work she wants from her
     own words (Hindi / Telugu / English / Hinglish),
  2. matches her to real pathways:
       • government jobs where widows get age relaxation or preference,
       • compassionate appointment if her husband was a government employee,
       • private / work-from-home roles with typical pay ranges,
       • skill and loan support (PMKVY, Mudra, PMEGP, Stand-Up India, PM Vishwakarma),
  3. turns her spoken work story into a one-page resume.

Every pathway carries its official link and an honest note on what to check —
recruitment rules change with each notification.
"""

from __future__ import annotations

import re

# ───────────────────────────────────────────────────────────── vocabularies
EDUCATION_LEVELS = ["none", "below_10", "10th", "12th", "diploma_iti", "graduate", "post_graduate", "bed_nursing"]
EDU_RANK = {e: i for i, e in enumerate(EDUCATION_LEVELS)}
EDU_RANK["bed_nursing"] = EDU_RANK["graduate"]  # B.Ed / nursing count as graduate-level for job rules

EDU_LABEL = {
    "none": {"en": "No schooling", "hi": "पढ़ाई नहीं की", "te": "చదువు లేదు"},
    "below_10": {"en": "Below 10th", "hi": "10वीं से कम", "te": "10వ తరగతి కంటే తక్కువ"},
    "10th": {"en": "10th pass", "hi": "10वीं पास", "te": "10వ తరగతి"},
    "12th": {"en": "12th pass", "hi": "12वीं पास", "te": "ఇంటర్ / 12వ తరగతి"},
    "diploma_iti": {"en": "Diploma / ITI", "hi": "डिप्लोमा / ITI", "te": "డిప్లొమా / ITI"},
    "graduate": {"en": "Graduate", "hi": "ग्रेजुएट", "te": "డిగ్రీ"},
    "post_graduate": {"en": "Post-graduate", "hi": "पोस्ट-ग्रेजुएट", "te": "పీజీ"},
    "bed_nursing": {"en": "B.Ed / Nursing", "hi": "बी.एड / नर्सिंग", "te": "బి.ఎడ్ / నర్సింగ్"},
}

EXPERIENCES = ["none", "teaching", "accounting", "healthcare", "office_admin", "it_bpo", "tailoring_business",
               "factory_labour"]
EXP_LABEL = {
    "none": {"en": "No job before", "hi": "पहले नौकरी नहीं की", "te": "ఇంతకు ముందు ఉద్యోగం లేదు"},
    "teaching": {"en": "Teaching", "hi": "पढ़ाना", "te": "బోధన"},
    "accounting": {"en": "Accounts / Tally", "hi": "हिसाब-किताब / Tally", "te": "అకౌంట్స్ / Tally"},
    "healthcare": {"en": "Healthcare", "hi": "अस्पताल / नर्सिंग", "te": "ఆరోగ్య సేవ"},
    "office_admin": {"en": "Office / Admin", "hi": "ऑफिस का काम", "te": "ఆఫీసు పని"},
    "it_bpo": {"en": "IT / BPO / Computer", "hi": "कंप्यूटर / कॉल सेंटर", "te": "కంప్యూటర్ / కాల్ సెంటర్"},
    "tailoring_business": {"en": "Tailoring / Small business", "hi": "सिलाई / छोटा धंधा", "te": "కుట్టు / చిన్న వ్యాపారం"},
    "factory_labour": {"en": "Factory / farm / domestic work", "hi": "फ़ैक्ट्री / खेत / घरों में काम",
                       "te": "ఫ్యాక్టరీ / పొలం / ఇళ్లలో పని", "ta": "தொழிற்சாலை / வயல் / வீட்டு வேலை",
                       "kn": "ಕಾರ್ಖಾನೆ / ಹೊಲ / ಮನೆಗೆಲಸ", "mr": "कारखाना / शेत / घरकाम", "bn": "কারখানা / খেত / গৃহকর্ম"},
}

PREFERENCES = ["wfh", "local_govt", "part_time", "self_employed"]
PREF_LABEL = {
    "wfh": {"en": "Work from home", "hi": "घर से काम", "te": "ఇంటి నుండి పని"},
    "local_govt": {"en": "Government / school job nearby", "hi": "पास में सरकारी / स्कूल की नौकरी", "te": "దగ్గరలో ప్రభుత్వ / స్కూల్ ఉద్యోగం"},
    "part_time": {"en": "Part-time", "hi": "कुछ घंटों का काम", "te": "పార్ట్-టైమ్"},
    "self_employed": {"en": "My own work / business", "hi": "अपना काम / धंधा", "te": "సొంత పని / వ్యాపారం"},
}

# ───────────────────────────────────────────────── reading it from her words
_EDU_RULES: list[tuple[str, str]] = [
    ("post_graduate", r"\b(m\.?\s?a|m\.?\s?com|m\.?\s?sc|mba|mca|post[\s-]?grad\w*|pg)\b|एम\.?\s?ए|एमकॉम|एमबीए|पोस्ट ग्रेजुएट|स्नातकोत्तर|పీజీ|ఎంబీఏ"),
    ("bed_nursing", r"\b(b\.?\s?ed|d\.?\s?el\.?\s?ed|gnm|anm|b\.?\s?sc nursing|nursing)\b|बी\.?\s?एड|बीएड|नर्सिंग|బి\.?ఎడ్|నర్సింగ్"),
    ("graduate", r"\b(b\.?\s?a|b\.?\s?com|b\.?\s?sc|bca|bba|b\.?\s?tech|graduat\w*|degree)\b|बी\.?\s?ए|बीए|बी\.?\s?कॉम|बीकॉम|बीएससी|ग्रेजुएट|ग्रैजुएट|स्नातक|डिग्री|డిగ్రీ|గ్రాడ్యుయేట్|బీకాం|బీఏ"),
    ("diploma_iti", r"\b(iti|diploma|polytechnic)\b|आईटीआई|डिप्लोमा|ఐటీఐ|డిప్లొమా"),
    ("12th", r"\b(12th|12 ?वीं|twelfth|inter(mediate)?|hsc|plus two)\b|12वीं|बारहवीं|इंटर|ఇంటర్|12వ"),
    ("10th", r"\b(10th|tenth|matric\w*|ssc|high school)\b|10वीं|दसवीं|मैट्रिक|हाई ?स्कूल|పదో తరగతి|10వ|టెన్త్"),
    ("below_10", r"\b(8th|5th|class [1-9]|primary)\b|आठवीं|पाँचवीं|पांचवीं|थोड़ा पढ़ी|ఎనిమిదో|ఐదో"),
    ("none", r"\b(never studied|no schooling|illiterate|anpadh)\b|अनपढ़|पढ़ी नहीं|पढ़ाई नहीं|स्कूल नहीं गई|చదువుకోలేదు|చదువు లేదు"),
]

_EXP_RULES: list[tuple[str, str]] = [
    ("accounting", r"\b(tally|account\w*|bookkeep\w*|gst|billing|cashier)\b|टैली|अकाउंट|हिसाब|लेखा|బిల్లింగ్|అకౌంట్స్|టాలీ"),
    ("teaching", r"\b(teach\w*|tuition|tutor)\b|पढ़ाती|पढ़ाया|टीचर|शिक्षिका|ट्यूशन|అధ్యాపక|టీచర్|ట్యూషన్|బోధించ"),
    ("healthcare", r"\b(nurse|hospital|clinic|pharmacy|caretaker|caregiver)\b|नर्स|अस्पताल|क्लिनिक|దవాఖాన|ఆసుపత్రి|నర్సు"),
    ("it_bpo", r"\b(bpo|call cent\w*|computer|software|it company|data entry|customer care)\b|कॉल सेंटर|कंप्यूटर|डेटा एंट्री|సాఫ్ట్‌వేర్|కంప్యూటర్|కాల్ సెంటర్"),
    ("office_admin", r"\b(office|reception\w*|clerk|admin\w*|typist)\b|ऑफिस|दफ़्तर|दफ्तर|क्लर्क|రిసెప్షన్|ఆఫీసు"),
    ("factory_labour", r"\b(factory|mill|packing|garment|maid|domestic|housework|farm work|labou?r work)\b|फ़ैक्ट्री|फैक्ट्री|"
                       r"कारखान|मज़दूरी करती|मजदूरी करती|खेत में काम|घरों में काम|बर्तन|ఫ్యాక్టరీ|కూలి పని|ఇళ్లలో పని|"
                       r"தொழிற்சாலை|ಕಾರ್ಖಾನೆ|कारखाना|কারখানা"),
    ("tailoring_business", r"\b(tailor\w*|stitch\w*|boutique|shop|business|beauty parlou?r)\b|सिलाई|दर्ज़ी|दुकान|धंधा|ब्यूटी पार्लर|కుట్టు|టైలర్|షాప్|వ్యాపారం"),
]

_PREF_RULES: list[tuple[str, str]] = [
    ("wfh", r"\b(work from home|from home|online work|wfh)\b|घर से|घर बैठे|ఇంటి నుండి|ఇంట్లో నుండి"),
    ("local_govt", r"\b(govt|government|sarkari) (job|naukri)\b|सरकारी नौकरी|सरकारी काम|ప్రభుత్వ ఉద్యోగం"),
    ("part_time", r"\b(part[\s-]?time|few hours)\b|कुछ घंटे|पार्ट टाइम|పార్ట్ టైమ్"),
    ("self_employed", r"\b(own business|my own work|start a business|self[\s-]?employ\w*)\b|अपना काम|अपना धंधा|खुद का काम|సొంత వ్యాపారం|సొంత పని"),
]

_YEARS = re.compile(r"(\d{1,2})\s*(?:years?|yrs|saal|sal|साल|वर्ष|ఏళ్ళు|సంవత్సరాలు)", re.I)


def _first(rules: list[tuple[str, str]], text: str) -> str | None:
    for key, pat in rules:
        if re.search(pat, text, re.I):
            return key
    return None


_HUSBAND = re.compile(r"\b(husband|pati|patiji|unka|unki|woh|wo)\b|पति|उनका|उनकी|उनके|वो |वह |भर्ता|భర్త|ఆయన|వారి", re.I)


def _her_clauses(text: str) -> str:
    """Drop sentences about her husband so his job is not read as hers."""
    parts = re.split(r"[।!?;\n]+|\.(?=\s|$)", text or "")
    return " . ".join(p for p in parts if not _HUSBAND.search(p))


def read_background(text: str) -> dict:
    """Education, past work and preference from her own words (rules only;
    fast and works offline). Returns only what she actually mentioned."""
    t = _her_clauses(text or "")
    out: dict = {}
    edu = _first(_EDU_RULES, t)
    if edu:
        out["education_level"] = edu
    exp = _first(_EXP_RULES, t)
    if exp:
        out["past_experience"] = exp
        m = None
        for k, pat in _EXP_RULES:
            if k == exp:
                m = re.search(pat, t, re.I)
        near = t[m.start():m.start() + 80] if m else t
        y = _YEARS.search(near) or _YEARS.search(t[max(0, (m.start() if m else 0) - 60):(m.start() if m else 0)])
        if y and 0 < int(y.group(1)) <= 40:
            out["experience_years"] = int(y.group(1))
    pref = _first(_PREF_RULES, t)
    if pref:
        out["work_preference"] = pref
    return out


# ─────────────────────────────────────────────────────────── the pathways
# Widows who have not remarried get upper-age relaxation for central Group C
# posts (DoPT rules, followed by SSC and RRB notices): up to 35 (General),
# 38 (OBC) and 40 (SC/ST).
WIDOW_AGE_LIMIT = {"general": 35, "obc": 38, "sc_st": 40}

GOVT = [
    {
        "id": "compassionate", "kind": "govt",
        "title": {"en": "Compassionate appointment", "hi": "अनुकंपा नियुक्ति", "te": "కారుణ్య నియామకం"},
        "what": "A government job (Group C/D) in your husband's department for you or one dependent child.",
        "needs": {"husband_govt": True},
        "how": "Apply to your husband's office (Head of Office) quickly — departments set time limits.",
        "link": "https://dopt.gov.in", "pay": "Regular government salary",
    },
    {
        "id": "ssc_mts", "kind": "govt",
        "title": {"en": "SSC Multi-Tasking Staff (MTS)", "hi": "SSC मल्टी-टास्किंग स्टाफ (MTS)", "te": "SSC మల్టీ-టాస్కింగ్ స్టాఫ్"},
        "what": "Central government office jobs. One exam a year, in Hindi or English.",
        "min_edu": "10th", "widow_age": True,
        "how": "Apply online at ssc.gov.in when the yearly notice opens. Free coaching is often available at district libraries.",
        "link": "https://ssc.gov.in", "pay": "₹18,000 basic + allowances",
    },
    {
        "id": "ssc_chsl", "kind": "govt",
        "title": {"en": "SSC CHSL (clerk / data entry)", "hi": "SSC CHSL (क्लर्क / डेटा एंट्री)", "te": "SSC CHSL (క్లర్క్ / డేటా ఎంట్రీ)"},
        "what": "Lower Division Clerk and Data Entry Operator posts in central offices.",
        "min_edu": "12th", "widow_age": True,
        "how": "Apply online at ssc.gov.in. Typing speed is tested.",
        "link": "https://ssc.gov.in", "pay": "₹19,900–₹29,200 basic + allowances",
    },
    {
        "id": "ssc_cgl", "kind": "govt",
        "title": {"en": "SSC CGL (graduate-level posts)", "hi": "SSC CGL (ग्रेजुएट स्तर की नौकरियाँ)", "te": "SSC CGL (డిగ్రీ స్థాయి ఉద్యోగాలు)"},
        "what": "Assistant, auditor, accountant and inspector posts in central ministries.",
        "min_edu": "graduate", "widow_age": True, "boost": ["accounting", "office_admin"],
        "how": "Apply online at ssc.gov.in when the notice opens.",
        "link": "https://ssc.gov.in", "pay": "₹25,500–₹47,600 basic + allowances",
    },
    {
        "id": "rrb", "kind": "govt",
        "title": {"en": "Railway jobs (RRB Group D / NTPC)", "hi": "रेलवे नौकरी (RRB ग्रुप D / NTPC)", "te": "రైల్వే ఉద్యోగాలు (RRB గ్రూప్ D / NTPC)"},
        "what": "Railway posts across India; Group D needs 10th or ITI, NTPC needs 12th or a degree.",
        "min_edu": "10th", "widow_age": True,
        "how": "Apply on your region's RRB website when the notice opens.",
        "link": "https://indianrailways.gov.in", "pay": "₹18,000–₹35,400 basic + allowances",
    },
    {
        "id": "bank_clerk", "kind": "govt",
        "title": {"en": "Bank clerk (IBPS / SBI)", "hi": "बैंक क्लर्क (IBPS / SBI)", "te": "బ్యాంక్ క్లర్క్ (IBPS / SBI)"},
        "what": "Clerk posts in public-sector banks.",
        "min_edu": "graduate", "max_age": 37, "boost": ["accounting", "office_admin"],
        "note": "Normal age limit 20–28. IBPS notices give widows who have not remarried up to 9 years extra (about 37 for General) — confirm in the notice.",
        "how": "Apply at ibps.in or sbi.co.in/careers.",
        "link": "https://www.ibps.in", "pay": "About ₹30,000–₹40,000 a month in hand",
    },
    {
        "id": "teacher", "kind": "govt",
        "title": {"en": "Government school teacher (TET)", "hi": "सरकारी स्कूल शिक्षिका (TET)", "te": "ప్రభుత్వ పాఠశాల టీచర్ (TET)"},
        "what": "Primary or upper-primary teacher after passing the state TET or CTET and the state recruitment.",
        "min_edu": "12th", "need_exp_or_edu": ["teaching", "bed_nursing"], "boost": ["teaching"],
        "note": "Needs D.El.Ed or B.Ed. Many states give extra age relaxation to widows — check your state's notice.",
        "how": "CTET at ctet.nic.in; state TET on your state education board site.",
        "link": "https://ctet.nic.in", "pay": "₹25,000–₹45,000 a month (state pay scales)",
    },
    {
        "id": "anganwadi", "kind": "govt",
        "title": {"en": "Anganwadi worker / supervisor", "hi": "आंगनवाड़ी कार्यकर्ता / सुपरवाइज़र", "te": "అంగన్‌వాడీ కార్యకర్త / సూపర్‌వైజర్"},
        "what": "Local job in your own village or ward with children and mothers. Many states give preference to widows.",
        "min_edu": "10th", "local": True,
        "note": "Rules (education, age, local residence) are set by each state; posts are announced by the district Women & Child office.",
        "how": "Watch the notice at your district Women & Child Development (ICDS) office or block office.",
        "link": "https://wcd.nic.in", "pay": "Honorarium about ₹7,000–₹15,000 a month (varies by state)",
    },
    {
        "id": "nurse_govt", "kind": "govt",
        "title": {"en": "Staff nurse / ANM (state health dept)", "hi": "स्टाफ नर्स / ANM (राज्य स्वास्थ्य विभाग)", "te": "స్టాఫ్ నర్స్ / ANM (రాష్ట్ర ఆరోగ్య శాఖ)"},
        "what": "Nursing posts in government hospitals and health centres.",
        "need_exp_or_edu": ["healthcare", "bed_nursing"], "boost": ["healthcare"],
        "how": "Apply when your state's health recruitment board or NHM announces posts.",
        "link": "https://nhm.gov.in", "pay": "₹20,000–₹45,000 a month",
    },
]

PRIVATE = [
    {"id": "accountant", "kind": "private",
     "title": {"en": "Accountant (Tally / GST)", "hi": "अकाउंटेंट (Tally / GST)", "te": "అకౌంటెంట్ (Tally / GST)"},
     "what": "Accounts for shops, small firms and CA offices; part-time and home-based work is common.",
     "fits": ["accounting"], "min_edu": "12th", "modes": ["wfh", "part_time", "local_govt"],
     "pay": "₹12,000–₹25,000 a month", "bridge": "Refresh with a short GST + Tally Prime course (many free ones under Skill India)."},
    {"id": "school_teacher_pvt", "kind": "private",
     "title": {"en": "Private school teacher / home tuition", "hi": "प्राइवेट स्कूल शिक्षिका / घर पर ट्यूशन", "te": "ప్రైవేట్ స్కూల్ టీచర్ / ఇంటి ట్యూషన్"},
     "what": "Teach in a nearby school, or take tuition classes at home.",
     "fits": ["teaching"], "min_edu": "12th", "modes": ["part_time", "wfh", "local_govt"],
     "pay": "₹8,000–₹20,000 a month (tuition ₹300–₹800 per child)", "bridge": "A D.El.Ed/B.Ed raises pay; online teaching needs only a phone and a quiet corner."},
    {"id": "online_tutor", "kind": "private",
     "title": {"en": "Online tutor (Hindi / Telugu / English medium)", "hi": "ऑनलाइन ट्यूटर", "te": "ఆన్‌లైన్ ట్యూటర్"},
     "what": "Teach school subjects over video calls from home.",
     "fits": ["teaching"], "min_edu": "graduate", "modes": ["wfh", "part_time"],
     "pay": "₹200–₹600 an hour", "bridge": "Practise on video calls; a basic smartphone and earphones are enough to start."},
    {"id": "nurse_pvt", "kind": "private",
     "title": {"en": "Nurse / home-care attendant", "hi": "नर्स / घर पर देखभाल", "te": "నర్సు / ఇంటి సంరక్షణ"},
     "what": "Private hospitals, clinics and home-care agencies.",
     "fits": ["healthcare"], "modes": ["part_time", "local_govt"],
     "pay": "₹12,000–₹30,000 a month", "bridge": "A short refresher in basic life support helps you return after a break."},
    {"id": "customer_support", "kind": "private",
     "title": {"en": "Customer support in your language (incl. work from home)", "hi": "कस्टमर सपोर्ट (घर से भी)", "te": "కస్టమర్ సపోర్ట్ (ఇంటి నుండి కూడా)"},
     "what": "Answer calls and chats for companies that serve Hindi / Telugu speaking customers.",
     "fits": ["it_bpo", "office_admin"], "min_edu": "12th", "modes": ["wfh", "part_time"],
     "pay": "₹12,000–₹22,000 a month", "bridge": "Basic computer and typing; companies train you on the product."},
    {"id": "data_entry", "kind": "private",
     "title": {"en": "Data entry / back office", "hi": "डेटा एंट्री / बैक ऑफिस", "te": "డేటా ఎంట్రీ / బ్యాక్ ఆఫీస్"},
     "what": "Computer work for offices, hospitals and banks' outsourced teams.",
     "fits": ["it_bpo", "office_admin", "accounting"], "min_edu": "12th", "modes": ["wfh", "part_time", "local_govt"],
     "pay": "₹10,000–₹18,000 a month", "bridge": "Typing speed of 30+ words a minute; free practice apps help.",
     "warn": "Never pay money to get a 'work from home' job — real employers don't ask for fees."},
    {"id": "it_return", "kind": "private",
     "title": {"en": "IT / software return-to-work programme", "hi": "IT / सॉफ्टवेयर — करियर ब्रेक के बाद वापसी", "te": "IT / సాఫ్ట్‌వేర్ — కెరీర్ బ్రేక్ తర్వాత"},
     "what": "Many IT companies run paid 'return after a career break' programmes for women.",
     "fits": ["it_bpo"], "min_edu": "graduate", "modes": ["wfh", "local_govt", "part_time"],
     "pay": "₹25,000–₹60,000+ a month", "bridge": "Search 'career break programme for women' on company career pages; refresh one current skill first."},
    {"id": "office_admin_pvt", "kind": "private",
     "title": {"en": "Office assistant / receptionist", "hi": "ऑफिस असिस्टेंट / रिसेप्शनिस्ट", "te": "ఆఫీస్ అసిస్టెంట్ / రిసెప్షనిస్ట్"},
     "what": "Front desk and admin work in clinics, schools and offices nearby.",
     "fits": ["office_admin"], "min_edu": "12th", "modes": ["local_govt", "part_time"],
     "pay": "₹10,000–₹18,000 a month", "bridge": "Basic computer (MS Office) course — free under PMKVY."},
    {"id": "tailoring", "kind": "private",
     "title": {"en": "Tailoring / boutique from home", "hi": "घर से सिलाई / बुटीक", "te": "ఇంటి నుండి కుట్టు / బొటీక్"},
     "what": "Stitching for neighbours, boutiques and online sellers.",
     "fits": ["tailoring_business"], "modes": ["wfh", "self_employed", "part_time"],
     "pay": "₹5,000–₹20,000 a month", "bridge": "PM Vishwakarma gives tailors free training, a toolkit voucher and cheap loans."},
    {"id": "factory_job", "kind": "private",
     "title": {"en": "Factory / packing / garment unit job", "hi": "फ़ैक्ट्री / पैकिंग / गारमेंट यूनिट की नौकरी",
               "te": "ఫ్యాక్టరీ / ప్యాకింగ్ / గార్మెంట్ యూనిట్ ఉద్యోగం", "ta": "தொழிற்சாலை / பேக்கிங் / ஆடை ஆலை வேலை",
               "kn": "ಕಾರ್ಖಾನೆ / ಪ್ಯಾಕಿಂಗ್ / ಗಾರ್ಮೆಂಟ್ ಕೆಲಸ", "mr": "कारखाना / पॅकिंग / गारमेंट युनिट नोकरी",
               "bn": "কারখানা / প্যাকিং / পোশাক কারখানার কাজ"},
     "what": "Regular shift work in packing, food processing or garment units near home.",
     "fits": ["factory_labour", "tailoring_business"], "modes": ["part_time", "local_govt"],
     "pay": "Minimum wage, about ₹8,000–₹14,000 a month (varies by state)",
     "bridge": "Ask for a written wage slip with ESI and PF. A free PMKVY course (sewing machine operator, packaging) helps you get hired.",
     "warn": "Never pay an agent to get a factory job."},
    {"id": "domestic_care", "kind": "private",
     "title": {"en": "Cooking / housekeeping / elderly care", "hi": "खाना बनाना / घर का काम / बुज़ुर्गों की देखभाल",
               "te": "వంట / ఇంటి పని / వృద్ధుల సంరక్షణ", "ta": "சமையல் / வீட்டு வேலை / முதியோர் பராமரிப்பு",
               "kn": "ಅಡುಗೆ / ಮನೆಗೆಲಸ / ವೃದ್ಧರ ಆರೈಕೆ", "mr": "स्वयंपाक / घरकाम / वृद्धांची काळजी",
               "bn": "রান্না / গৃহকর্ম / বয়স্কদের যত্ন"},
     "what": "Work in nearby homes, part-time, often paid per household.",
     "fits": ["factory_labour", "none"], "modes": ["part_time"],
     "pay": "About ₹4,000–₹12,000 a month per household",
     "bridge": "A short caregiver or cook course under PMKVY usually raises pay."},
    {"id": "home_food", "kind": "private",
     "title": {"en": "Home food / tiffin service", "hi": "घर का खाना / टिफ़िन सेवा", "te": "ఇంటి భోజనం / టిఫిన్ సేవ"},
     "what": "Cook for students, workers and offices nearby.",
     "fits": ["none", "tailoring_business"], "modes": ["wfh", "self_employed", "part_time"],
     "pay": "₹5,000–₹15,000 a month", "bridge": "Start small with 5–10 regular customers; an FSSAI basic registration is cheap and quick."},
]

# Work she can get quickly, whatever her schooling. Widows and single women
# get priority in both under the programme guidelines.
FAST = [
    {"id": "mgnrega", "kind": "fast",
     "title": {"en": "Guaranteed village work (MGNREGA)", "hi": "गाँव में पक्का काम (मनरेगा)", "te": "గ్రామంలో హామీ పని (ఉపాధి హామీ)"},
     "what": "By law the panchayat must give work within 15 days of your written request, up to 100 days a year per household, "
             "with wages paid into your bank account. If no work comes in 15 days, you are owed an unemployment allowance.",
     "pay": "State wage, about ₹250–₹370 a day", "how": "Ask the Gram Panchayat for a job card (free), then give a written "
             "request for work and keep the dated receipt.", "link": "https://nrega.nic.in", "note": "For village areas."},
    {"id": "nrlm", "kind": "fast",
     "title": {"en": "Join a women's self-help group (DAY-NRLM)", "hi": "महिला स्वयं सहायता समूह से जुड़ें (आजीविका मिशन)", "te": "మహిళా స్వయం సహాయక సంఘంలో చేరండి (NRLM)"},
     "what": "Groups of 10–20 women save together and get a revolving fund of ₹20,000–₹30,000, then low-interest bank loans and "
             "training for small work like tailoring, dairy or a shop.",
     "how": "Ask the village community resource person or the block Aajeevika / NRLM office.", "link": "https://aajeevika.gov.in"},
]

SUPPORT = [
    {"id": "pmkvy", "kind": "support",
     "title": {"en": "Free skill training (PMKVY / Skill India)", "hi": "मुफ़्त कौशल प्रशिक्षण (PMKVY)", "te": "ఉచిత నైపుణ్య శిక్షణ (PMKVY)"},
     "what": "Free short courses with a government certificate — computers, accounts, nursing aide, tailoring, beauty and more.",
     "how": "Find a centre on skillindiadigital.gov.in or ask at the block office.", "link": "https://www.skillindiadigital.gov.in"},
    {"id": "mudra", "kind": "support",
     "title": {"en": "PM Mudra loan", "hi": "प्रधानमंत्री मुद्रा लोन", "te": "ప్రధానమంత్రి ముద్ర రుణం"},
     "what": "Loans without collateral for a small business: Shishu up to ₹50,000, Kishore up to ₹5 lakh, Tarun up to ₹10 lakh.",
     "how": "Ask any bank branch or apply at jansamarth.in.", "link": "https://www.mudra.org.in", "for": ["self_employed", "tailoring_business"]},
    {"id": "pmegp", "kind": "support",
     "title": {"en": "PMEGP business subsidy", "hi": "PMEGP — व्यवसाय पर सब्सिडी", "te": "PMEGP — వ్యాపార సబ్సిడీ"},
     "what": "Women get 25% (city) or 35% (village) of the project cost as subsidy on a bank loan for a new unit.",
     "how": "Apply online at kviconline.gov.in.", "link": "https://www.kviconline.gov.in", "for": ["self_employed"]},
    {"id": "standup", "kind": "support",
     "title": {"en": "Stand-Up India", "hi": "स्टैंड-अप इंडिया", "te": "స్టాండ్-అప్ ఇండియా"},
     "what": "Bank loans of ₹10 lakh to ₹1 crore for women starting a new business.",
     "how": "Apply at standupmitra.in.", "link": "https://www.standupmitra.in", "for": ["self_employed"], "min_edu": "12th"},
    {"id": "vishwakarma", "kind": "support",
     "title": {"en": "PM Vishwakarma (tailors and artisans)", "hi": "पीएम विश्वकर्मा (दर्ज़ी और कारीगर)", "te": "పీఎం విశ్వకర్మ (దర్జీలు, కళాకారులు)"},
     "what": "Training with a daily stipend, a ₹15,000 toolkit voucher and low-interest loans for tailors and other trades.",
     "how": "Register at pmvishwakarma.gov.in through a CSC.", "link": "https://pmvishwakarma.gov.in", "fits": ["tailoring_business"]},
    {"id": "eshram", "kind": "support",
     "title": {"en": "e-Shram card (workers without PF)", "hi": "ई-श्रम कार्ड (बिना PF वाले कामगार)",
               "te": "ఈ-శ్రమ్ కార్డు (PF లేని కార్మికులు)", "ta": "இ-ஷ்ரம் அட்டை (PF இல்லாத தொழிலாளர்)",
               "kn": "ಇ-ಶ್ರಮ್ ಕಾರ್ಡ್ (PF ಇಲ್ಲದ ಕಾರ್ಮಿಕರು)", "mr": "ई-श्रम कार्ड (PF नसलेले कामगार)",
               "bn": "ই-শ্রম কার্ড (PF ছাড়া শ্রমিক)"},
     "what": "Free national registration for unorganised workers (factory, farm, domestic, tailoring) not covered by EPFO or ESIC. "
             "It gives a worker ID and accident cover of up to ₹2 lakh; confirm current terms when you register.",
     "how": "Register free at eshram.gov.in or any CSC with Aadhaar, a bank account and a mobile number.",
     "link": "https://eshram.gov.in", "fits": ["factory_labour", "tailoring_business", "none"]},
    {"id": "ncs", "kind": "support",
     "title": {"en": "National Career Service job portal", "hi": "नेशनल करियर सर्विस पोर्टल", "te": "నేషనల్ కెరీర్ సర్వీస్ పోర్టల్"},
     "what": "Free government portal listing government and private jobs, job fairs and counselling.",
     "how": "Register free at ncs.gov.in.", "link": "https://www.ncs.gov.in"},
]


def _edu_ok(have: str | None, need: str | None) -> bool | None:
    if not need:
        return True
    if not have:
        return None  # unknown
    return EDU_RANK.get(have, 0) >= EDU_RANK.get(need, 0)


def _lbl(table: dict, key: str | None, lang: str) -> str | None:
    row = table.get(key or "")
    return (row.get(lang) or row.get("en")) if row else None


def _t(item: dict, lang: str) -> str:
    return item["title"].get(lang) or item["title"]["en"]


def match(profile: dict, lang: str = "en") -> dict:
    """profile: age, education_level, past_experience, work_preference,
    husband_govt (bool), state."""
    edu = profile.get("education_level")
    exp = profile.get("past_experience")
    raw_pref = profile.get("work_preference")
    prefs = [x for x in (raw_pref if isinstance(raw_pref, list) else [raw_pref]) if x]  # she can choose several
    pref = prefs[0] if prefs else None
    age = profile.get("age")
    lang = lang if lang in EDU_LABEL["none"] else "en"

    govt = []
    for g in GOVT:
        needs = g.get("needs") or {}
        if needs.get("husband_govt") and not profile.get("husband_govt"):
            continue
        need_any = g.get("need_exp_or_edu")
        if need_any and not (exp in need_any or edu in need_any):
            continue
        ok = _edu_ok(edu, g.get("min_edu"))
        if ok is False:
            continue
        notes = []
        age_status = "ok"
        if g.get("widow_age"):
            lim = WIDOW_AGE_LIMIT
            if age and age > lim["sc_st"]:
                continue  # over every widow limit for these exams
            notes.append(f"As a widow (not remarried) you can apply up to age {lim['general']} (General), "
                         f"{lim['obc']} (OBC) or {lim['sc_st']} (SC/ST).")
            if age:
                notes.append({"hi": f"आपकी उम्र {age} है।", "te": f"మీ వయస్సు {age}.", "ta": f"உங்கள் வயது {age}.",
                              "kn": f"ನಿಮ್ಮ ವಯಸ್ಸು {age}.", "mr": f"तुमचे वय {age} आहे.", "bn": f"আপনার বয়স {age}।"}
                             .get(lang, f"You are {age}."))
            if age and age > lim["general"]:
                age_status = "category"
                notes.append("At your age this depends on your category — check the notice.")
        if g.get("max_age") and age and age > g["max_age"]:
            age_status = "check"
        if g.get("note"):
            notes.append(g["note"])
        if ok is None:
            notes.append(f"Needs at least {EDU_LABEL[g['min_edu']]['en'].lower()}.")
        score = 3 if g["id"] == "compassionate" else 1
        score += 2 if exp in (g.get("boost") or []) else 0
        score += 1 if "local_govt" in prefs else 0
        score -= 2 if age_status == "check" else 0
        govt.append({"id": g["id"], "kind": "govt", "title": _t(g, lang), "title_en": g["title"]["en"], "what": g["what"],
                     "notes": notes, "how": g["how"], "link": g["link"], "pay": g.get("pay"),
                     "age_status": age_status, "score": score})

    private = []
    for p in PRIVATE:
        fits = exp in p["fits"] or (exp in (None, "none") and "none" in p["fits"])
        if not fits:
            continue
        if _edu_ok(edu, p.get("min_edu")) is False:
            continue
        score = 2 + 2 * sum(1 for x in prefs if x in p.get("modes", []))
        private.append({"id": p["id"], "kind": "private", "title": _t(p, lang), "title_en": p["title"]["en"],
                        "what": p["what"], "pay": p["pay"], "bridge": p.get("bridge"), "warn": p.get("warn"),
                        "modes": p.get("modes", []), "wfh": "wfh" in p.get("modes", []), "score": score})
    if not private:  # nothing matched her past work: offer the gentlest starts
        for pid in ("home_food", "tailoring") if EDU_RANK.get(edu or "none", 0) < EDU_RANK["12th"] else ("data_entry", "customer_support"):
            p = next(x for x in PRIVATE if x["id"] == pid)
            private.append({"id": p["id"], "kind": "private", "title": _t(p, lang), "title_en": p["title"]["en"],
                            "what": p["what"], "pay": p["pay"], "bridge": p.get("bridge"), "warn": p.get("warn"),
                            "modes": p.get("modes", []), "wfh": "wfh" in p.get("modes", []), "score": 1})

    support = []
    for s in SUPPORT:
        if s.get("fits") and exp not in s["fits"]:
            continue
        if s.get("for") and not (any(x in s["for"] for x in prefs) or exp in s["for"]):
            continue
        if _edu_ok(edu, s.get("min_edu")) is False:
            continue
        support.append({"id": s["id"], "kind": "support", "title": _t(s, lang), "title_en": s["title"]["en"],
                        "what": s["what"], "how": s["how"], "link": s["link"]})

    fast = []
    for f in FAST:
        fast.append({"id": f["id"], "kind": "fast", "title": _t(f, lang), "title_en": f["title"]["en"], "what": f["what"],
                     "how": f["how"], "link": f["link"], "pay": f.get("pay"), "notes": [f["note"]] if f.get("note") else []})

    govt.sort(key=lambda x: -x["score"])
    private.sort(key=lambda x: -x["score"])
    return {
        "profile": {
            "education_level": edu, "past_experience": exp, "work_preference": prefs, "age": age,
            "education_label": _lbl(EDU_LABEL, edu, lang), "experience_label": _lbl(EXP_LABEL, exp, lang),
            "preference_label": " · ".join(_lbl(PREF_LABEL, x, lang) or "" for x in prefs) or None,
        },
        "complete": bool(edu and exp and prefs),
        "fast": fast, "govt": govt[:6], "private": private[:5], "support": support,
        "count": len(fast) + len(govt[:6]) + len(private[:5]),
        "note": "Recruitment rules change with each notification. Always confirm age limits, fees and qualifications "
                "in the official notice before applying.",
    }


_NO_WORK = re.compile(r"\b(no|nahi|nahin|never|kabhi nahi|nothing|none)\b|नहीं|नही|कभी नहीं|कुछ नहीं|లేదు|చేయలేదు|இல்லை|ಇಲ್ಲ|नाही|না", re.I)
_EDU_NUM = [(r"\b(1[0-9]|[0-9])\b", None)]


def understand(field: str, text: str, lang: str = "en") -> str | list[str] | None:
    """Her spoken answer to one career question → the card id(s) it means."""
    t = (text or "").strip()
    if not t:
        return None
    low = t.lower()
    labels = {"education_level": EDU_LABEL, "past_experience": EXP_LABEL, "work_preference": PREF_LABEL}[field]
    if field == "work_preference":
        found = [k for k, pat in _PREF_RULES if re.search(pat, t, re.I)]
        found += [k for k, row in labels.items() if k not in found and any(v and v.lower() in low for v in row.values())]
        extra = [("wfh", r"\bghar\b|घर|ఇంటి|ఇంట్లో|வீட்டில்|ಮನೆ|घरून|বাড়ি"), ("local_govt", r"sarkari|सरकारी|government|govt|ప్రభుత్వ|அரசு|ಸರ್ಕಾರ|सरकारी|সরকারি"),
                 ("part_time", r"part|कुछ घंटे|थोड़ा समय|పార్ట్"), ("self_employed", r"dhandha|business|dukan|धंधा|दुकान|अपना काम|వ్యాపారం|சொந்த|ಸ್ವಂತ|व्यवसाय|ব্যবসা")]
        found += [k for k, pat in extra if k not in found and re.search(pat, t, re.I)]
        return found or None
    rules = _EDU_RULES if field == "education_level" else _EXP_RULES
    hit = _first(rules, t)
    if hit:
        return hit
    for k, row in labels.items():
        if any(v and v.lower() in low for v in row.values()):
            return k
    if field == "education_level":
        m = re.search(r"\b(1[0-9]|[0-9])\b", t)
        if m:
            n = int(m.group(1))
            return "12th" if n >= 12 else "10th" if n >= 10 else "below_10" if n >= 1 else "none"
        if _NO_WORK.search(t):
            return "none"
    if field == "past_experience" and _NO_WORK.search(t):
        return "none"
    return None


def options(lang: str = "en") -> dict:
    """Choices for the big cards in the app."""
    lang = lang if lang in EDU_LABEL["none"] else "en"
    return {
        "education_level": [{"id": e, "label": _lbl(EDU_LABEL, e, lang)} for e in EDUCATION_LEVELS],
        "past_experience": [{"id": e, "label": _lbl(EXP_LABEL, e, lang)} for e in EXPERIENCES],
        "work_preference": [{"id": e, "label": _lbl(PREF_LABEL, e, lang)} for e in PREFERENCES],
    }


# ──────────────────────────────────────────────────────── speak-to-resume
_SKILLS = {
    "accounting": ["Tally Prime", "GST billing", "Bookkeeping", "MS Excel"],
    "teaching": ["Classroom teaching", "Lesson planning", "Parent communication"],
    "healthcare": ["Patient care", "First aid", "Medicine records"],
    "office_admin": ["Front desk", "Filing and records", "MS Office"],
    "it_bpo": ["Customer support", "Computer use", "Data entry"],
    "tailoring_business": ["Stitching and alterations", "Customer handling", "Managing a small shop"],
    "factory_labour": ["Packing and sorting", "Machine operation", "Working in shifts", "Teamwork"],
    "none": ["Household management", "Budgeting", "Caring for family"],
}
_LANG_NAMES = {"hi": "Hindi", "te": "Telugu", "en": "English", "ta": "Tamil", "kn": "Kannada", "mr": "Marathi",
               "bn": "Bengali"}


def build_resume(profile: dict, story: str = "", lang: str = "hi") -> dict:
    """A one-page resume from what she told Saathi. Only facts she gave are
    used; anything unknown is left for her to fill in."""
    bg = read_background(story) if story else {}
    edu = profile.get("education_level") or bg.get("education_level")  # what she tapped wins
    exp = profile.get("past_experience") or bg.get("past_experience")
    years = profile.get("experience_years") or bg.get("experience_years")
    pref = profile.get("work_preference") or bg.get("work_preference")
    pref = pref[0] if isinstance(pref, list) and pref else (pref or None)
    spoken = (profile.get("spoken_lang") or lang or "hi")[:2]
    langs = [_LANG_NAMES.get(spoken, "Hindi")]
    deg = re.search(r"\b(B\.?\s?Com|B\.?\s?Sc(?: Nursing)?|B\.?\s?A|BCA|BBA|B\.?\s?Tech|B\.?\s?Ed|M\.?\s?Com|M\.?\s?A|MBA|MCA|M\.?\s?Sc|D\.?El\.?Ed|GNM|ANM|ITI)\b", story or "")
    if "English" not in langs and (re.search(r"\b(english|angrezi)\b|अंग्रेज़ी|అంగ్లం|ఇంగ్లీష్", story or "", re.I) or edu in ("graduate", "post_graduate", "bed_nursing")):
        langs.append("English")
    place = ", ".join(x for x in (profile.get("district"), profile.get("state")) if x)
    exp_line = None
    if exp and exp != "none":
        exp_line = {
            "role": EXP_LABEL[exp]["en"],
            "duration": f"{years} years" if years else "Duration: ____",
            "details": _SKILLS.get(exp, [])[:3],
        }
    goal = {
        "wfh": "Looking for work I can do from home",
        "local_govt": "Looking for a government or school job near home",
        "part_time": "Looking for part-time work",
        "self_employed": "Planning to start my own small business",
    }.get(pref or "", "Looking for steady work")
    summary_bits = []
    if edu:
        summary_bits.append(EDU_LABEL[edu]["en"])
    if exp_line:
        summary_bits.append(f"{exp_line['role']} experience" + (f" ({years} years)" if years else ""))
    summary = (", ".join(summary_bits) + ". " if summary_bits else "") + goal + ". Returning to work after a family break; reliable, careful and eager to learn."
    return {
        "name": profile.get("name") or "",
        "location": place,
        "phone": "",
        "objective": goal,
        "summary": summary,
        "education": [{"level": (deg.group(1).replace(" ", "") if deg else EDU_LABEL[edu]["en"]),
                       "detail": "Institution / year: ____"}] if edu and edu != "none" else [],
        "experience": [exp_line] if exp_line else [],
        "skills": _SKILLS.get(exp or "none", _SKILLS["none"]),
        "languages": langs,
        "career_break": "Career break for family responsibilities." if exp and exp != "none" else None,
        "to_fill": [x for x, v in (("phone", 1), ("institution and year", edu), ("employer names", exp_line)) if v],
    }
